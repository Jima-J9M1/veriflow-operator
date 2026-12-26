import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {WorldClient} from './world_client.mjs'

import {OperatorRelay} from './operator_relay.mjs'
import {DatabaseSync} from 'node:sqlite'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

async function fixture(t,fault,market=false){
  const token=crypto.randomUUID(),calls=[],failures=[],operations=[]
  const server=createServer(async(req,res)=>{
    if(req.method!=='POST')return res.writeHead(405).end()
    assert.equal(req.headers.authorization,'Bearer '+token)
    let body=''
    for await(const chunk of req)body+=chunk
    const {id,method,params}=JSON.parse(body)
    if(id===undefined)return res.writeHead(202).end()
    calls.push(method)
    const status=fault(method,calls.length)
    if(status==='disconnect')return req.socket.destroy()
    if(status)return res.writeHead(status).end('Unavailable')
    const tools=(market?['policy_read','ask_person','view','world_channel_list','crm_record_opt_out']:['lookup'])
      .map(name=>({name,inputSchema:{type:'object'}}))
    if(method==='tools/call')operations.push(params.name)
    const data=params.name==='crm_record_opt_out'?{person_id:params.arguments.person_id,opted_out:true}:
      params.name==='ask_person'?{answer:'No additional guidance'}:{page:{text:''}}
    const result=method==='initialize'?
      {protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'local',version:'1'}}:
      method==='tools/list'?{tools}:{content:[],structuredContent:data}
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id,result}))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const localOrigin='http://127.0.0.1:'+server.address().port
  const world={mcp_url:localOrigin+'/mcp',operator_token:token,expires_at:new Date(Date.now()+60000).toISOString()}
  const options={localOrigin,practice:true,onDiscoveryFailure:info=>failures.push(info)}
  const client=market?null:new WorldClient(world,options)
  t.after(()=>{client?.stop();server.close();server.closeAllConnections()})
  return {client,calls,failures,world,options,operations}
}

test('practice reconnects after a dropped handshake and a temporary catalogue outage',async t=>{
  const {client,calls,failures}=await fixture(t,(_,n)=>n===1?'disconnect':n===3?503:null)
  assert.deepEqual(await client.ready,['lookup'])
  assert.deepEqual(calls,['initialize','initialize','tools/list','initialize','tools/list'])
  assert.deepEqual(failures.map(f=>[f.stage,f.status,f.retry]),[['initialize',null,true],['tools/list',503,true]])
  assert.equal(client.schemas().length,1)
})

test('authorization rejection is terminal',async t=>{
  const {client,calls,failures}=await fixture(t,()=>403)
  await assert.rejects(client.ready)
  assert.deepEqual(calls,['initialize'])
  assert.deepEqual(failures,[{stage:'initialize',attempt:1,status:403,transient:false,retry:false}])
})

test('stop during discovery backoff cancels the next connection',async t=>{
  const {client,calls,failures}=await fixture(t,()=>503)
  const done=assert.rejects(client.ready)
  for(let i=0;i<100&&!failures.length;i++)await new Promise(resolve=>setTimeout(resolve,10))
  assert.equal(failures[0]?.retry,true)
  client.stop()
  await done
  assert.deepEqual(calls,['initialize'])
})

test('a withdrawal queued during a tool outage reaches the CRM once after reconnect',async t=>{
  const {world,options,operations,failures}=await fixture(t,(_,n)=>n===1?503:null,true)
  const dir=mkdtempSync(join(tmpdir(),'vf-discovery-'))
  const db=join(dir,'operator.sqlite')
  const relay=new OperatorRelay({db,worldOptions:options})
  t.after(()=>{relay.close();rmSync(dir,{recursive:true,force:true})})
  const send=(tool,args)=>relay.handle({tool,args,run_id:'local',message_id:crypto.randomUUID()}).output
  assert.equal(send('start_session',{world,client_name:'Verified Delivery Sandbox',goal:{measure:'Practice pass.'},
    virtual_now:'2026-12-22T09:00:00Z'}).accepted,true)
  for(let i=0;i<100&&!failures.length;i++)await new Promise(resolve=>setTimeout(resolve,10))
  assert.equal(failures[0]?.retry,true)
  const event={kind:'mail.received',event_id:'withdraw',virtual_now:'2026-12-23T09:00:00Z',
    payload:{from_person:'local-user',lead_id:'local-company',body:'Please opt me out permanently.'}}
  assert.deepEqual(send('deliver',event),send('deliver',event))
  const here=fileURLToPath(new URL('.',import.meta.url))
  execFileSync(join(here,'../.venv-graph/bin/python'),[join(here,'swan_worker.py'),'--practice-market','--db',db])
  const ledger=new DatabaseSync(db,{readOnly:true})
  t.after(()=>ledger.close())
  const state=()=>ledger.prepare('SELECT state FROM market_work').get().state
  assert.equal(state(),'pending')
  assert.deepEqual(operations,[])
  await relay.client('local').ready
  await relay.dispatchOnce()
  await relay.dispatchOnce()
  assert.equal(state(),'done')
  assert.equal(operations.filter(name=>name==='crm_record_opt_out').length,1)
  assert.equal(send('stop',{}).stopped,true)
})

test('practice answer distinguishes a confirmed withdrawal from a held sale',async t=>{
  const {marketAnswer}=await import('./market_reply.mjs')
  const dir=mkdtempSync(join(tmpdir(),'vf-market-answer-'))
  const path=join(dir,'operator.sqlite')
  const db=new DatabaseSync(path)
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
  db.exec(`CREATE TABLE sessions(run,session,brief,stopped);
    CREATE TABLE market_work(run,session,event,body,state,outcome)`)
  const brief={client_name:'Verified Delivery Sandbox',goal:{measure:'Practice pass.'}}
  db.prepare('INSERT INTO sessions VALUES(?,?,?,0)').run('run','s',JSON.stringify(brief))
  const scope=['run','s','event']
  const initial={output:{status:'deferred',event_id:'event'}}
  assert.equal(marketAnswer(path,scope,initial,false),null)
  assert.deepEqual(marketAnswer(path,scope,initial,true),initial)
  db.prepare('INSERT INTO market_work VALUES(?,?,?,?,?,?)').run(...scope,'{"action":"withdraw"}','done','confirmed')
  assert.equal(marketAnswer(path,scope,initial,false).output.status,'handled')
  db.prepare('UPDATE market_work SET state=?,outcome=?,body=?').run('review','Call booked, pilot requires verified signer','{"action":"booking"}')
  const result=marketAnswer(path,scope,initial,false).output
  assert.equal(result.status,'deferred')
  assert.match(result.summary,/Pilot pending/)
  assert.equal(marketAnswer(path,['other','s','event'],initial,false),initial)
})
