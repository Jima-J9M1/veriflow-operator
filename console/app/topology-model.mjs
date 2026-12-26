// Grid positions describe the architecture. Only report records describe execution.
export const domains=[
 ['Interface','#77c8ff',0,0,2,1],
 ['Orchestration','#62e1ca',2,0,4,1],
 ['Intelligence','#c0a6ff',0,1,4,2],
 ['Governance','#ffbd86',4,1,2,2],
 ['Memory','#f1d979',0,3,2,2],
 ['Execution','#69d8ee',2,3,4,2]
]
const rows=[
 ['source','Event source','Trial controller','adapter.py','Supplies one simulated customer or business event at a time.'],
 ['operator','Operator','Python · operator v1','swan_operator.py','Acknowledges delivery and rejects conflicting event identities.'],
 ['inbox','Event inbox','SQLite','swan_operator.py','Persists events before processing. Repeated IDs can reuse a saved result.'],
 ['route','Graph router','LangGraph','swan_worker.py','Checks the virtual clock, source and event type before routing.'],
 ['apply','Market adapter','Python · binding','mock_market.py','Applies verified payloads to the desk. A withdrawal can stop the workflow here.'],
 ['plan','Action planner','Python · rules','inbox_market.py','Chooses a missing question or requests price approval.'],
 ['outreach','Outreach','Specialist','intelligence.py','Checks whether a scheduled follow-up is due in the campaign.'],
 ['lead','Lead agent','Local rules','intelligence.py','Routes a channel to its configured specialist. Routing alone does not imply a model call.'],
 ['context','Context builder','Agent recipes','agents.json','Selects fields and limits the size of each specialist request.'],
 ['research','Research','Specialist','runtime.py','Assesses fit using the buyer’s need and example.'],
 ['approval','Approval requests','Owner controls','planner.py','Saves proposed terms while waiting for a separate owner decision.'],
 ['control','Consent & holds','Business rules','consent.py','Records holds, policy stops and handoffs. See the market adapter for suppressed events.'],
 ['model','Model provider','Offline replay','example_replay.py','Matches exact archived prompts. No external inference or model spend.'],
 ['discovery','Discovery','Specialist','discovery.py','Interprets buying intent and restrictions from customer text.'],
 ['conversation','Conversation','Specialist','intelligence.py','Interprets a reply. The booking must also match the supplied calendar record.'],
 ['delivery','Delivery','Specialist','intelligence.py','Assesses the signed scope. Owner approval is still required.'],
 ['policy','Policy engine','Dispatch guard','runtime.py','Checks current consent, terms and permissions before a local action.'],
 ['notice','Owner notice','Audit log','desk.py','Records a confirmed appointment for the owner in the local log.'],
 ['memory','Working memory','SQLite · facts','runtime.py','Stores changed customer and price snapshots. Reads are not counted.'],
 ['audit','Event outcomes','SQLite · processing','swan_worker.py','Records the final disposition and reason for each processed event.'],
 ['intent','Desk outbox','SQLite · intents','desk.py','Holds work before dispatch. Recorded statuses are snapshots at event completion.'],
 ['dispatch','Dispatcher','Python · worker','desk.py','Sends authorized work and follows up on uncertain outcomes. Duration includes nested service calls.'],
 ['calendar','Calendar','Service · local','services.py','Checks slot availability and records a reservation or refusal.'],
 ['mail','Receipt ledger','Service · local','services.py','Records questions, quotes, booking receipts and customer updates.'],
 ['weekly','Business memory','Weekly aggregates','business_memory.py','Stores weekly outcomes across campaigns. These trials use isolated customer sessions.'],
 ['learning','Learning loop','Campaign planner','learning.py','Evaluates approved outreach strategies over multiple weeks.'],
 ['outbound','Relay queue','SQLite · pending','swan_worker.py','Stages completed receipts. The local trial does not transmit them to Swan.'],
 ['reconcile','Recovery','Read-back','desk.py','Reconciles an uncertain service outcome from its saved status.'],
 ['printer','List printer','Service · local','services.py','Submits a batch or looks it up by ID. A timeout can be followed by a successful read.'],
 ['relay','Swan relay','External · MCP','swan_relay.mjs','Connects external sessions and handles remote delivery when configured. The trial bypasses this route.']
]
export const components=Object.fromEntries(rows.map(([id,name,tech,file,about],i)=>{
 const x=i%6,y=Math.floor(i/6)
 const [domain,color]=domains.find(([,c,a,b,w,h])=>x>=a&&x<a+w&&y>=b&&y<b+h)
 return [id,{id,name,tech,file,about,x,y,domain,color}]
}))
export const links=[
 ['source','operator'],['operator','inbox','store'],['inbox','route'],['route','apply'],['apply','plan'],
 ['apply','lead'],['lead','context'],['context','research','query'],['context','conversation','query'],
 ['context','discovery','query'],['context','delivery','query'],['lead','outreach','query'],
 ['discovery','model','query'],['outreach','model','query'],['plan','approval'],['plan','dispatch'],
 ['apply','control'],['approval','policy'],['delivery','policy'],['policy','notice'],
 ['policy','intent','store'],['intent','dispatch'],['memory','audit','store'],['memory','weekly','batch'],
 ['weekly','learning','batch'],['audit','outbound','store'],['dispatch','reconcile','query'],
 ['dispatch','calendar','query'],['dispatch','printer','query'],['dispatch','mail','query'],
 ['dispatch','audit','store'],['outbound','relay','batch'],['apply','memory','store']
]
export function parseTrace(report){
 const visits=Object.fromEntries(rows.map(([id])=>[id,[]]))
 const frames=[]
 const events=[]
 for(const t of report.trace){
   if(!t.input?.event)continue
   const index=events.length, event=t.input.event.event_id
   events.push({index,event,step:t.step,start:frames.length,active:new Set()})
   function add(rec,play=false){
     const entry={...rec,index,event,position:play?frames.length:null}
     visits[rec.node].push(entry)
     events[index].active.add(rec.node)
     if(play)frames.push(entry)
   }
   add({node:'source',label:t.input.source,input:t.input,output:t.input.event,state:'done'},true)
   const roles=new Set()
   for(const f of t.frames){
     for(const proposal of f.proposals||[]){
       const {role,context,request,answer,duration_ms}=proposal
       roles.add(role)
       add({node:'context',from:f.node,label:role+' fields',input:{role},output:context,state:'done'},true)
       add({node:role,from:'context',label:'Evaluate '+role,input:context,output:{request},state:'waiting'},true)
       add({node:'model',from:role,label:'Archived response',input:{request},output:answer,duration_ms,state:'cached'},true)
       add({node:role,from:'model',label:answer.choice,input:context,output:{answer,request,replay:true},state:'done'},true)
     }
     add(f,true)
   }
   for(const e of t.evidence){
     if(roles.has(e.node))continue
     add(e)
     if(e.output?.replay)add({node:'model',label:e.node,input:{request:e.output.request},output:e.output.answer})
   }
 }
 return {visits,frames,events}
}
export function metrics(items){
 const times=items.map(i=>i.duration_ms).filter(Number.isFinite).sort((a,b)=>a-b)
 const failures=items.filter(i=>i.state==='failed').length
 const events=new Set(items.map(i=>i.index)).size
 const median=times.length?(times[Math.floor((times.length-1)/2)]+times[Math.floor(times.length/2)])/2:null
 const submissions=items.filter(i=>i.input?.op==='submit')
 const retries=submissions.length-new Set(submissions.map(i=>i.input.key)).size
 return {events,failures,median,retries,lookups:items.filter(i=>i.input?.op==='status').length}
}
