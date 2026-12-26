// No live credentials, Swan attempts or outbound traffic beyond the loopback server.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {OperatorRelay} from './operator_relay.mjs'
import {ReceiptOutbox} from './receipt_outbox.mjs'
import {WorldClient} from './world_client.mjs'

const here=fileURLToPath(new URL('.',import.meta.url))
const temp=mkdtempSync(join(tmpdir(),'veriflow-operator-'))
const db=join(temp,'inbox.sqlite')
const token=crypto.randomUUID()
const ledger=new Map()
let discovery=0, elapsed=0, lost=false
const writes=[]
const offlineUntil=300000
const server=createServer(async(req,res)=>{
  if(req.headers.authorization!=='Bearer '+token)return res.writeHead(401).end()
  if(req.method!=='POST')return res.writeHead(405).end()
  let body=''
  for await(const chunk of req)body+=chunk
  const {id,method,params}=JSON.parse(body)
  if(id===undefined)return res.writeHead(202).end()
  let result
  if(method==='initialize'){
    result={protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'mock-world',version:'1'}}
  }else if(method==='tools/list'){
    discovery++
    result={tools:['store_receipt','receipt_status'].map(name=>({name,inputSchema:{type:'object'}}))}
  }else if(method==='tools/call'&&elapsed<offlineUntil){
    return res.writeHead(503).end()
  }else if(method==='tools/call'&&params.name==='receipt_status'){
    const receipt=ledger.get(params.arguments.key)
    result={content:[],structuredContent:receipt?{state:'saved',receipt}:{state:'absent'}}
  }else if(method==='tools/call'&&params.name==='store_receipt'){
    const {key,receipt}=params.arguments
    if(ledger.has(key))assert.deepEqual(ledger.get(key),receipt)
    writes.push(receipt.action)
    ledger.set(key,receipt)
    if(!lost&&receipt.action==='quote'){
      lost=true
      return res.writeHead(503).end()
    }
    result={content:[],structuredContent:{saved:true}}
  }else throw Error('Unexpected mock request')
  res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id,result}))
})
const drive=mode=>JSON.parse(execFileSync(join(here,'../.venv-graph/bin/python'),
  [join(here,'mock_market.py'),temp,mode],{encoding:'utf8'}))
let relay
try{
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  const localOrigin='http://127.0.0.1:'+server.address().port
  const world={operator_token:token,mcp_url:localOrigin+'/mcp',expires_at:new Date(Date.now()+60000).toISOString()}
  const worldOptions={localOrigin,allowed:['store_receipt','receipt_status']}
  assert.throws(()=>new WorldClient({...world,mcp_url:'https://example.invalid/mcp'}))
  assert.throws(()=>new WorldClient({...world,expires_at:'2000-01-01T00:00:00Z'},worldOptions))
  relay=new OperatorRelay({db,worldOptions})
  const run_id='local-run'
  const timings={}
  const send=(tool,args={})=>{
    const started=performance.now()
    const response=relay.handle({tool,run_id,message_id:crypto.randomUUID(),args})
    const elapsed=Math.ceil(performance.now()-started)
    timings[tool]=Math.max(timings[tool]??0,elapsed)
    assert(elapsed<({describe:5000,status:5000,deliver:60000,start_session:60000,stop:15000})[tool])
    assert(response.output,JSON.stringify(response.error))
    return response.output
  }
  const info=send('describe')
  assert.equal(info.contract,'operator')
  assert.equal(info.contract_version,'1')
  const start={run_id,world,client_name:'Uma',brief:'Prepare a door list',goal:{text:'One list',measure:'orders'},
               virtual_now:0,deadline_at:28*86400}
  assert.deepEqual(send('start_session',start),{accepted:true})
  assert.deepEqual(send('start_session',start),{accepted:true})
  const client=relay.client(run_id)
  assert.deepEqual(await client.ready,['store_receipt','receipt_status'])
  assert.equal(discovery,1)
  assert.equal(relay.handle({tool:'stop',args:{},message_id:'unscoped'}).error.code,'unknown_session')
  assert.equal(relay.client(run_id),client)
  await assert.rejects(client.call('unknown',{}))
  assert.equal(send('status').state,'idle')
  const events=drive('prepare')
  for(const event of events){
    const accepted=send('deliver',event)
    assert.equal(accepted.event_id,event.event_id)
    assert.equal(accepted.status,'deferred')
    assert.deepEqual(send('deliver',event),accepted)
  }
  assert.equal(send('status').state,'working')
  const report=drive('drain')
  assert.equal(report.results.length,events.length)
  assert.deepEqual(report.results.filter(x=>x.disposition==='review').map(x=>x.event),['stale'])
  assert.deepEqual(report.service,{state:'live',seats:['B9','G7']})
  assert.deepEqual(report.receipts.map(x=>x.action),['question','quote','calendar','update'])
  assert.equal(report.receipts[1].terms.cents,15500)
  assert.equal(report.results.at(-1).reason,'Verified printer status')
  assert.equal(drive('drain').results.length,0)
  const open=()=>new ReceiptOutbox(db,run_id,run_id,()=>elapsed)
  // No driver-side enqueue. The Python worker committed the four jobs.
  assert.equal(send('status').state,'working')
  const history=[]
  const contender=open()
  assert.equal(contender.db.prepare('SELECT count(*) AS n FROM outbound').get().n,4)
  const [first,second]=await Promise.all([relay.dispatchOnce(()=>elapsed),contender.once(client)])
  const claimed=[...first,second].filter(Boolean)
  assert.equal(claimed.length,1)
  history.push({...claimed[0],elapsed})
  contender.close()
  assert.equal(history[0].result,'retry')
  assert.deepEqual(await relay.dispatchOnce(()=>elapsed),[])
  const restart=async()=>{
    relay.close()
    relay=new OperatorRelay({db,worldOptions})
    assert.deepEqual(send('start_session',start),{accepted:true})
    await relay.client(run_id).ready
  }
  await restart()
  for(let n=0;n<25;n++){
    elapsed+=history.at(-1).delay
    const [next]=await relay.dispatchOnce(()=>elapsed)
    if(!next)break
    history.push({...next,elapsed})
    if(next.action==='quote'&&next.result==='retry')await restart()
  }
  assert.equal(discovery,3)
  assert.equal(history.find(x=>x.result==='reconciled')?.action,'quote')
  assert.deepEqual(writes,['question','quote','calendar','update'])
  assert.equal(ledger.size,4)
  assert.equal(send('status').state,'idle')
  const queue=open()
  queue.enqueue('pending-stop',{action:'late'})
  assert.equal(send('status').state,'working')
  const current=relay.client(run_id)
  const stop={stop_id:'halt',reason:'Owner stopped',virtual_now:8*86400}
  assert.deepEqual(send('stop',stop),{stopped:true})
  assert.deepEqual(send('stop',stop),{stopped:true})
  assert.equal(send('status').state,'stopped')
  assert.equal(await queue.once(current),null)
  queue.close()
  assert.equal(send('start_session',start).accepted,true)
  assert.equal(relay.client(run_id),undefined)
  await assert.rejects(current.call('store_receipt',{key:'late',receipt:{}}))
  assert.equal(ledger.size,4)
  assert(!readFileSync(db).includes(token))
  assert(!readFileSync(db).includes(world.mcp_url))
  const evidence={events,history,outage_ms:offlineUntil,writes,transport:'loopback mock MCP, simulated relay envelopes',timings_ms:timings,
    kinds:[...new Set(events.map(e=>e.kind))],world_receipts:ledger.size,post_stop_write:'blocked',...report}
  if(process.argv.includes('--json'))console.log(JSON.stringify(evidence))
  else{
    writeFileSync(join(here,'../evals/contract-rehearsal.json'),JSON.stringify(evidence,null,2)+'\n')
    console.log('Passed',timings)
  }
}finally{
  relay?.close()
  server.close()
  server.closeAllConnections()
  rmSync(temp,{recursive:true,force:true})
}
