import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {components,metrics,parseTrace} from './app/topology-model.mjs'
const read=k=>JSON.parse(readFileSync(new URL('./public/topology/'+k+'.json',import.meta.url)))
const keys=read('catalog')
assert.equal(new Set(keys).size,50)
let checks=0
for(const key of keys){
 const r=read(key)
 assert.equal(r.case,key)
 assert.equal(r.passed,r.total)
 checks+=r.total
 const {events,visits,frames}=parseTrace(r)
 for(const f of frames){
   assert.ok(components[f.node]&&(!f.from||components[f.from]))
   assert.equal(events[f.index].event,f.event)
 }
 assert.equal(visits.model.length,r.trace.flatMap(t=>t.output.recordings||[]).length)
 assert.equal(visits.relay.length,0)
 assert.ok(visits.outbound.every(v=>v.output.state==='pending'))
 assert.ok(metrics(visits.route).median>=0)
}
assert.equal(checks,426)
const after=metrics(parseTrace(read('31-lost-ack')).visits.printer)
assert.equal(after.failures,1)
assert.equal(after.lookups,1)
assert.equal(after.retries,0)
assert.equal(metrics(parseTrace(read('32-offline')).visits.printer).retries,1)
console.log('Validated 50 topology traces, 426 checks, recorded model calls and printer retry counts.')
