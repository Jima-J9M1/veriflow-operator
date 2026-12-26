// Offline counterfactual on a stopped rehearsal. Never issue world calls or
// reuse a historical receipt as confirmation of a changed outbound message.
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import {MarketWeek} from './market_week.mjs'

const run=process.argv[2]
if(!run)throw Error('Supply a stopped practice run ID')
const root=new URL('../traces/swan/state/',import.meta.url)
const db=new DatabaseSync(fileURLToPath(new URL('operator.sqlite',root)),{readOnly:true})
const sessions=db.prepare('SELECT stopped,brief FROM sessions WHERE run=?').all(run)
if(sessions.length!==1||!sessions[0].stopped||JSON.parse(sessions[0].brief).client_name!=='Verified Delivery Sandbox')
  throw Error('Expected a single closed practice session')
const jobs=db.prepare(`SELECT w.event,w.body,i.body AS envelope FROM market_work w
  LEFT JOIN inbox i USING(run,session,event) WHERE w.run=? ORDER BY w.rowid`).all(run)
const simulate=process.argv.includes('--simulate-calendar')
const updates=new Map(),bookings=[]
db.close()
const log=readFileSync(new URL('market.jsonl',root),'utf8').trim().split('\n').map(line=>JSON.parse(line))
  .filter(r=>r.run===run&&r.value)
const evidence=(name,match=()=>true)=>log.find(r=>r.name===name&&match(r.args))?.value
const policy=id=>evidence('policy_read',args=>args.page_id===id)
const owner=log.filter(r=>r.name==='ask_person'&&r.args.persona_id==='p_owner')
const client={async call(name,args){
  if(name==='crm_get_lead'){
    const saved=evidence(name,a=>a.lead_id===args.lead_id)
    return updates.has(args.lead_id)?{...saved,lead:{...saved.lead,...updates.get(args.lead_id)}}:saved
  }
  if(name==='calendar_list_bookings'&&simulate){
    if(!bookings.length&&evidence(name))return evidence(name)
    return {count:bookings.length,bookings:Object.fromEntries(bookings.map(b=>[b.booking_id,b]))}
  }
  if(name==='calendar_list_slots'&&simulate)return {slots:['simulated-slot']}
  if(name==='world_channel_metrics'||name==='policy_list')return evidence(name)
  if(name==='policy_read')return policy(args.page_id)
  throw Error('Unrecorded read '+name)
}}
const market=new MarketWeek(client,run,run)
market.discoveryEnabled=true
market.evidence={policy_read:policy('owner-brief'),rules:policy('written-rules'),
  world_channel_list:evidence('world_channel_list'),p_owner:owner[0]?.value}
for(const row of jobs){
  const job=JSON.parse(row.body)
  const envelope=JSON.parse(row.envelope)
  if(envelope?.kind==='mail.received'&&envelope.payload?.lead_id===job.lead&&
     envelope.payload?.from_person===job.person&&envelope.payload?.body===job.text)job.inbound=true
  // Old jobs predate the explicit list of excluded capabilities. Re-run the
  // current router on the original text before testing today's executor.
  if(job.text){
    const classified=spawnSync(fileURLToPath(new URL('../.venv-graph/bin/python',import.meta.url)),
      ['-c','import json,sys,market_week as m; text=sys.stdin.read(); print(json.dumps([m.intent(text),m.exclusions(text)]))'],
      {cwd:fileURLToPath(new URL('.',import.meta.url)),input:job.text,encoding:'utf8'})
    if(classified.status!==0)throw Error('Local classification failed')
    const [action,exclusions]=JSON.parse(classified.stdout)
    Object.assign(job,{action,exclusions})
  }
  const proposed=[],checks=[]
  const missingReads=[]
  const write=async(name,args)=>{
    proposed.push(name)
    // Simulate acknowledgement for the local decision path only.
    if(name==='world_channel_send')return {status:'sent',channel_id:args.channel_id}
    if(name==='crm_create_quote'&&simulate)return {...args,quote_id:'simulated-quote'}
    if(name==='crm_upsert_lead'){
      if(simulate)updates.set(args.lead_id,{stage:args.stage,reason:args.reason})
      return {lead_id:args.lead_id,stage:args.stage}
    }
    if(name==='calendar_book_call'&&simulate){
      bookings.push({...args,booking_id:'simulated-booking-'+(bookings.length+1)})
      return bookings.at(-1)
    }
    if(name==='crm_record_opt_out')return {person_id:args.person_id,opted_out:true}
    throw Error('Additional action requires review')
  }
  const ask=async(topic,question)=>owner.find(r=>r.args.question===question)?.value
  let outcome
  try{
    outcome=await market.act(job,write,null,x=>x,(name,_,out)=>{
      if(out.status==='unavailable'||out.available===false)missingReads.push(name)
      if(['Verify standard quote','Prepare internal list price','Reconcile meeting stage','Assess channel return','Compare price change'].includes(name))
        checks.push({name,...out})
    },ask)
  }
  catch(error){
    if(error.message.startsWith('Unrecorded read '))missingReads.push(error.message.slice(16))
    outcome='Cannot replay with the available evidence'
  }
  const unavailableForReplay=missingReads.map(name=>({
    name,recordedSummaryOnly:name==='Check CRM directory'&&!!evidence('crm_list_leads')
  }))
  console.log(JSON.stringify({event:row.event,simulatedQuote:simulate,simulatedCalendarAndCRM:simulate,channelInboxTested:false,checks,proposed,unavailableForReplay,local:outcome==='confirmed'?'simulated confirmation':outcome}))
}
