import assert from 'node:assert/strict'
import test from 'node:test'
import {EventEmitter} from 'node:events'
import {ReceiptOutbox} from './receipt_outbox.mjs'
import {supervise} from './worker_supervisor.mjs'
import {OperatorRelay} from './operator_relay.mjs'

test('supervisor retries a crash and terminates the replacement on stop',async()=>{
  const shutdown=new AbortController()
  let tries=0,kills=0
  const waits=[]
  await supervise('python','worker',shutdown.signal,{
    launch(){
      const child=new EventEmitter()
      child.kill=()=>{kills++;child.emit('exit',0)}
      if(++tries<3)queueMicrotask(()=>child.emit('exit',1))
      else queueMicrotask(()=>shutdown.abort())
      return child
    },
    wait:async ms=>waits.push(ms)
  })
  assert.deepEqual(waits,[1000,2000])
  assert.equal(kills,1)
  assert.equal(tries,3)
})

test('default profile has no write authorization',async()=>{
  const relay=new OperatorRelay()
  assert.deepEqual(await relay.dispatchOnce(),[])
  relay.close()
})

test('expired lease, uncertain lookup and mismatched receipt never cause blind writes',async t=>{
  let now=100,lookups=0
  const queue=new ReceiptOutbox(':memory:','run','session',()=>now)
  t.after(()=>queue.close())
  queue.db.exec("CREATE TABLE sessions(run,session,stopped);INSERT INTO sessions VALUES('run','session',0)")
  queue.enqueue('quote',{action:'quote',cents:15500})
  queue.db.exec("UPDATE outbound SET lease='old',until_ms=200,attempts=1")
  const calls=[]
  const client={async call(name){
    calls.push(name)
    if(++lookups===1)return {state:'unknown'}
    if(lookups===2)return {state:'saved',receipt:{action:'quote',cents:18000}}
    return {state:'saved',receipt:{action:'quote',cents:15500}}
  }}
  assert.equal(await queue.once(client),null)
  now=201
  for(const result of ['retry','retry','reconciled']){
    const outcome=await queue.once(client)
    assert.equal(outcome.result,result)
    now+=outcome.delay
  }
  assert.deepEqual(calls,Array(3).fill('receipt_status'))
  assert.equal(await queue.once(client),null)
})

test('a held session cannot dispatch a pending receipt',async t=>{
  const queue=new ReceiptOutbox(':memory:','run','session')
  t.after(()=>queue.close())
  queue.db.exec("CREATE TABLE sessions(run,session,stopped);INSERT INTO sessions VALUES('run','session',0)")
  queue.enqueue('quote',{action:'quote'})
  queue.db.exec("INSERT INTO outbound_holds VALUES('run','session','x','Receipt conflict')")
  assert.equal(await queue.once({}),null)
  assert.equal(queue.db.prepare('SELECT attempts FROM outbound').get().attempts,0)
})

test('a worker retry pauses outbound receipts for its session only',async t=>{
  const queue=new ReceiptOutbox(':memory:','run','session')
  t.after(()=>queue.close())
  queue.db.exec("CREATE TABLE sessions(run,session,stopped);INSERT INTO sessions VALUES('run','session',0)")
  queue.enqueue('quote',{action:'quote'})
  queue.db.exec("INSERT INTO worker_retries VALUES('run','other','x',1,5,'TimeoutError')")
  assert.equal(queue.active(),true)
  queue.db.exec("INSERT INTO worker_retries VALUES('run','session','y',1,5,'TimeoutError')")
  assert.equal(await queue.once({}),null)
  assert.equal(queue.db.prepare('SELECT attempts FROM outbound').get().attempts,0)
  queue.db.exec("DELETE FROM worker_retries WHERE session='session'")
  assert.equal(queue.active(),true)
})
