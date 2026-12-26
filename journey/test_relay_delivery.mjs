import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {RelayReplies,listen} from './relay_delivery.mjs'

test('restart after ack replays the same reply without reprocessing credentials',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'vf-relay-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  let time=0,acks=0
  const path=join(dir,'queue.sqlite')
  let q=new RelayReplies(path,()=>time)
  const answer={output:{accepted:true}}
  q.save({message_id:'start',tool:'start_session',args:{operator_token:'private'}},answer)
  assert.ok(!JSON.stringify(q.next()).includes('private'))
  const link={async ack(){acks++},async reply(){throw Error('lost reply')}}
  await assert.rejects(q.send(link,q.next(),()=>{}))
  q.close()
  time+=500
  q=new RelayReplies(path,()=>time)
  link.reply=async(id,payload)=>{assert.equal(id,'start');assert.deepEqual(payload,answer)}
  await q.send(link,q.next(),()=>{})
  assert.equal(acks,1)
  assert.equal(q.next(),undefined)
  q.close()
})
test('failed acknowledgement still returns the stored response and expired replies are removed',async()=>{
  let now=0,sent=0
  const q=new RelayReplies(':memory:',()=>now)
  const link={async ack(){throw Error('timeout')},async reply(){sent++}}
  for(const id of ['first','late']){
    q.save({message_id:id,tool:'status'},{output:{state:'idle'}})
    if(id==='late')now=6000
    await q.send(link,q.next(),()=>{})
  }
  assert.equal(sent,1)
  assert.equal(q.next(),undefined)
  q.close()
})
test('poll failures use bounded backoff then process one delivery once',async()=>{
  const control=new AbortController(),delays=[]
  let connections=0,handled=0
  const q=new RelayReplies(':memory:')
  await listen({connect:async()=>({
    async inboxNext(){
      if(++connections<=6)throw Object.assign(Error(),{code:-32001})
      return {message_id:'mail',tool:'deliver'}
    },
    async ack(){},async reply(){control.abort()},async close(){}
  }),operator:{handle(){handled++;return {output:{status:'deferred'}}}},signal:control.signal,
    replies:q,log:()=>{},wait:async ms=>delays.push(ms)})
  assert.deepEqual(delays,[500,1000,2000,4000,4000,4000])
  assert.equal(handled,1)
  q.close()
})
test('stability check detects a gap, an expired answer or a stopped listener',async()=>{
  const {summarize}=await import('./relay_report.mjs')
  const rows=Array.from({length:45},(_,i)=>({at:new Date(4000*(i+1)).toISOString(),event:'poll',gap_ms:4000}))
  assert.equal(summarize(rows,180000).stable,true)
  assert.equal(summarize(rows,210000).stable,false)
  assert.equal(summarize([...rows,{event:'reply_expired',at:rows[3].at}],180000).stable,false)
  rows[10].gap_ms=39425
  assert.equal(summarize(rows,180000).stable,false)
})

test('one refused reply cannot block a subsequent stop command',async()=>{
  const control=new AbortController(),handled=[]
  const q=new RelayReplies(':memory:',()=>0)
  q.save({message_id:'bad',tool:'deliver'},{output:{status:'deferred'}})
  await listen({connect:async()=>({
    async inboxNext(){return {message_id:'kill',tool:'stop'}},
    async ack(){},async reply(id){
      if(id==='bad')throw Error('rejected')
      assert.equal(id,'kill')
      control.abort()
    },async close(){}
  }),operator:{handle(item){handled.push(item.tool);return {output:{stopped:true}}}},
    signal:control.signal,replies:q,log:()=>{}})
  assert.deepEqual(handled,['stop'])
  q.close()
})

test('ack immediately, allow stop traffic, freeze a confirmed answer across duplicate deliveries',async()=>{
  let now=0,ready=false
  const replies=[],acks=[]
  const deferred={output:{event_id:'mail',status:'deferred'}}
  const handled={output:{event_id:'mail',status:'handled'}}
  const scope=['run','session','mail']
  const q=new RelayReplies(':memory:',()=>now,()=>ready?handled:null)
  const link={async ack(id){acks.push(id)},async reply(id,result){replies.push(result)}}
  const send=()=>q.send(link,q.next(),()=>{})
  q.save({message_id:'a',tool:'deliver'},deferred,scope)
  await send()
  assert.deepEqual(acks,['a'])
  assert.equal(replies.length,0)
  q.save({message_id:'b',tool:'status'},{output:{state:'working'}})
  await send()
  ready=true
  now=1000
  await send()
  ready=false
  q.save({message_id:'c',tool:'deliver'},deferred,scope)
  await send()
  assert.deepEqual(replies,[{output:{state:'working'}},handled,handled])
  assert.deepEqual(acks,['a','b','c'])
  assert.equal(q.db.prepare('SELECT count(*) n FROM awaiting_answer').get().n,0)
  q.close()
})

test('an overdue answer remains deferred after a lost reply and later completion',async()=>{
  let now=0,ready=false
  const deferred={output:{event_id:'mail',status:'deferred'}}
  const q=new RelayReplies(':memory:',()=>now,()=>ready?{output:{status:'handled'}}:null)
  q.save({message_id:'a',tool:'deliver'},deferred,['r','s','mail'])
  now=43000
  await assert.rejects(q.send({async ack(){},async reply(){throw Error('lost')}},q.next(),()=>{}))
  ready=true
  now+=1000
  await q.send({async reply(id,result){assert.deepEqual(result,deferred)}},q.next(),()=>{})
  q.close()
})

test('stalled poll closes before reconnect and a later event receives one answer',async()=>{
  const signal=new AbortController(),events=[],q=new RelayReplies(':memory:')
  let attempts=0,closed=0
  await listen({connect:async()=>{
    assert.equal(attempts,closed)
    const n=++attempts
    return {inboxNext:async()=>n===1?new Promise(()=>{}):{message_id:'next',tool:'deliver'},
      async ack(){},async reply(){signal.abort()},async close(){closed++}}
  },operator:{handle:()=>({output:{status:'deferred'}})},replies:q,signal:signal.signal,
    pollTimeout:10,log:e=>events.push(e),wait:async()=>{}})
  assert.equal(events.filter(e=>e.code==='poll_timeout').length,1)
  assert.equal(events.filter(e=>e.event==='reply_sent').length,1)
  assert.equal(closed,2)
  q.close()
})
