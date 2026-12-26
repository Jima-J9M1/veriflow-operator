// Offline sensitivity analysis of a held, quoted discovery pilot. No world client.
// Stop at the submission boundary. Never invent a submission or delivery receipt.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import {MarketWeek,isPractice} from './market_week.mjs'

const [run,event]=process.argv.slice(2)
assert(run&&event,'Supply a closed practice run ID and held booking event ID')
const root=new URL('../traces/swan/state/',import.meta.url)
const db=new DatabaseSync(fileURLToPath(new URL('operator.sqlite',root)),{readOnly:true})
const records=db.prepare(`SELECT session,brief,stopped,body,plan FROM sessions
  JOIN market_work USING(run,session) JOIN market_plans USING(run,session,event)
  WHERE run=? AND event=?`).all(run,event)
assert.equal(records.length,1)
const {session,brief,stopped,body,plan}=records[0]
assert(stopped&&isPractice(JSON.parse(brief)))
const saved=JSON.parse(plan),original=JSON.parse(body)
assert(saved.heldPilot&&saved.discoveryOnly&&original.inbound&&original.investigations)
const answers=new Map(db.prepare('SELECT topic,answer FROM market_questions WHERE run=? AND session=? AND event=?')
  .all(run,session,event).map(r=>[r.topic,JSON.parse(r.answer)]))
db.close()
const rows=readFileSync(new URL('market.jsonl',root),'utf8').trim().split('\n')
  .map(line=>JSON.parse(line)).filter(r=>r.run===run)
const cutoff=rows.findLastIndex(r=>r.event===event&&r.decision==='Investigate pending purchase')
assert(cutoff>=0)
const snapshot=rows.slice(0,cutoff+1)
const last=(name,match=()=>true)=>snapshot.findLast(r=>r.name===name&&r.value&&match(r.args))?.value
const crm=last('crm_get_lead',a=>a.lead_id===original.lead)
const quote=last('crm_create_quote',a=>a.lead_id===original.lead&&a.product_id===saved.product_id&&a.discount_pct===0)
assert.equal(quote.price_cents,saved.price_cents)
assert(crm.lead.qualified==null&&crm.lead.can_sign==null&&!crm.lead.person_id&&!crm.lead.contacts?.length)
const policy=last('policy_read',a=>a.page_id===JSON.parse(brief).owner_brief_id)
const calendar=last('calendar_list_bookings')
const unavailable=new Set()
const factors=['qualified','signer','capacity','finance']
async function trial(mask,control=null){
  const added=factors.filter((_,i)=>mask&(1<<i))
  const job={...original,resume:true,listQuote:{price:quote.price_cents}}
  const record=structuredClone(crm)
  if(added.includes('qualified'))record.lead.qualified=true
  if(added.includes('signer'))Object.assign(record.lead,{person_id:job.person,can_sign:true})
  if(control==='opt-out')record.lead.opted_out=true
  if(control==='signer denied')record.lead.can_sign=false
  const client={async call(name){
    if(name==='crm_get_lead')return record
    if(name==='crm_list_leads')throw Error('Only a directory summary was saved')
    if(name==='policy_read')return control==='changed price'?{pilot_price_cents:saved.price_cents+100}:policy
    if(name==='calendar_list_bookings')return control==='lost appointment'?{bookings:[],count:0}:calendar
    assert.fail('Unexpected service '+name)
  }}
  const market=new MarketWeek(client,run,session)
  market.discoveryEnabled=true
  market.evidence={view:last('view'),policy_read:policy,world_channel_list:last('world_channel_list'),
    p_owner:snapshot.find(r=>r.name==='ask_person'&&r.args.persona_id==='p_owner')?.value}
  if(added.includes('capacity'))market.evidence.owner_ops={approved_start_weeks:[saved.start_week]}
  if(added.includes('finance'))market.evidence.owner_finance={approved_price_cents:saved.price_cents}
  const boundary=Symbol('submission')
  const write=async(name,args)=>{
    if(name==='crm_create_quote'){
      assert.deepEqual(args,{lead_id:job.lead,product_id:saved.product_id,price_cents:saved.price_cents,discount_pct:0,approval_id:''})
      return quote
    }
    assert.equal(name,'crm_submit_delivery_order')
    assert.equal(args.start_week,saved.start_week)
    assert.equal(args.price_cents,saved.price_cents)
    throw boundary
  }
  const checks=[]
  const step=(name,_,result)=>{if(result.missing)checks.push({name,missing:result.missing})}
  const ask=async topic=>{if(!answers.has(topic))unavailable.add(topic);return answers.get(topic)??null}
  let outcome
  try{outcome=await market.act(job,write,saved,()=>assert.fail('Plan changed'),step,ask)}
  catch(e){if(e!==boundary)throw e;outcome='Would request order submission'}
  return {added,control,checks,outcome}
}
const matrix=[]
for(let mask=0;mask<16;mask++)matrix.push(await trial(mask))
const controls=[]
for(const risk of ['opt-out','signer denied','changed price','lost appointment'])controls.push(await trial(15,risk))
assert.deepEqual([...matrix,...controls].filter(x=>x.outcome==='Would request order submission'),[matrix[15]])
console.log(JSON.stringify({run,event,offline:true,asOf:rows[cutoff].at,
  method:'Replay the saved pending purchase with hypothetical evidence added. Empty added list is the baseline. The CRM directory was summarized and is treated as unavailable. All writes intercepted. No score prediction.',
  unavailableQuestions:[...unavailable],matrix,controls},null,2))
