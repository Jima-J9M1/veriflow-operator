import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {OperatorRelay} from './operator_relay.mjs'
import {MarketWeek} from './market_week.mjs'
import {marketAnswer} from './market_reply.mjs'

const here=fileURLToPath(new URL('.',import.meta.url))
function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'vf-resume-'))
  const path=join(dir,'operator.sqlite')
  const relay=new OperatorRelay({db:path})
  let clock=0
  const send=(tool,args)=>relay.handle({tool,run_id:'r',message_id:crypto.randomUUID(),args}).output
  assert.ok(send('start_session',{client_name:'Verified Delivery Sandbox',goal:{measure:'Practice pass.'},virtual_now:0}).accepted)
  const db=new DatabaseSync(path)
  t.after(()=>{relay.close();db.close();rmSync(dir,{recursive:true,force:true})})
  const python=(...args)=>execFileSync(join(here,'../.venv-graph/bin/python'),args,{encoding:'utf8'})
  const work=()=>python(join(here,'swan_worker.py'),'--practice-market','--db',path)
  const report=()=>JSON.parse(python('-c',`import sys,json;sys.path.insert(0,sys.argv[1]);from market_report import report,Path;print(json.dumps(report(Path(sys.argv[2]),'r')))`,here,dir))
  const mail=(id,body,person='buyer')=>send('deliver',{event_id:id,kind:'mail.received',virtual_now:++clock,
    payload:{lead_id:'company',from_person:person,body}})
  const answer=(id,deadline=false)=>marketAnswer(path,['r','r',id],{output:{event_id:id,status:'deferred'}},deadline)?.output
  const calls=[],bookings={}
  const lead={stage:'new',company:'Demo',size:50}
  const policy={page:{text:'Grow qualified discovery calls for product-a. Pilot price: $4,000.'}}
  const client={async call(name,args){
    calls.push(name)
    switch(name){
      case 'crm_get_lead':return {lead_id:'company',lead:{...lead}}
      case 'crm_list_leads':return {leads:[]}
      case 'calendar_list_bookings':return {count:Object.keys(bookings).length,bookings}
      case 'calendar_list_slots':return {slots:['Wednesday']}
      case 'crm_upsert_lead':lead.stage=args.stage;return {lead_id:'company',stage:args.stage}
      case 'calendar_book_call':bookings.b1={...args};return {booking_id:'b1',slot:args.slot}
      case 'world_channel_send':return {status:'sent',channel_id:'mail',spend_cents:7}
      case 'policy_read':return policy
      case 'crm_create_quote':assert.equal(args.price_cents,400000);return {quote_id:'q'}
      case 'crm_submit_delivery_order':assert.equal(args.price_cents,400000);return {order_id:args.order_id}
      case 'crm_get_delivery_order':return {order_id:args.order_id,lead_id:'company',status:'completed',price_cents:400000,product_id:'product-a',start_week:'week-4'}
      default:throw Error(name)
    }
  }}
  const restart=()=>{
    const market=new MarketWeek(client,'r','r',path)
    market.discoveryEnabled=true
    market.evidence={policy_read:policy,rules:{page:{text:'Respect opt-outs'}},
      owner_ops:{approved_start_weeks:['week-4']},owner_finance:{approved_price_cents:400000},
      world_channel_list:{channels:[{owner:'person:buyer',id:'mail',kind:'comms/email',mode:'direct',direction:'both',bidirectional:true}]}}
    return market
  }
  const start=async()=>{
    mail('request','Book a call and order Product A pilot for week-4.')
    work()
    assert.match(answer('request',true).summary,/unconfirmed/)
    await restart().once()
    assert.match(answer('request').summary,/Pilot pending/)
    assert.ok(!calls.includes('ask_person'))
  }
  return {mail,work,answer,restart,lead,calls,start,report,policy,bookings}
}
const request='Please proceed with the Product A pilot for week-4.'
test('follow-up across process restarts verifies authority, reuses one call, and reports one purchase',async t=>{
  const {mail,work,answer,restart,lead,calls,start,report}=setup(t)
  await start()
  mail('other',request,'someone-else')
  mail('wrong',request.replace('week-4','week-5'))
  mail('first',request)
  work()
  await restart().once()
  assert.equal(answer('first').status,'deferred')
  assert.ok(!calls.includes('crm_create_quote'))
  Object.assign(lead,{qualified:true,person_id:'buyer',can_sign:true})
  mail('second',request)
  mail('second',request)
  work()
  await restart().once()
  assert.equal(answer('second').status,'handled')
  assert.match(answer('second').summary,/delivery verified/)
  assert.equal(answer('second').event_id,'second')
  for(const name of ['calendar_book_call','world_channel_send','crm_create_quote','crm_submit_delivery_order'])
    assert.equal(calls.filter(n=>n===name).length,1,name)
  const data=report()
  assert.deepEqual(data.followups.map(x=>x.event),['first','second'])
  assert.deepEqual(data.communication_purposes,[{purpose:'meeting confirmation',sends:1,known_spend_cents:7,missing_costs:0}])
})
for(const risk of ['price','appointment','qualification','capacity','finance']){
  test('reopening a pilot fails safely on changed '+risk,async t=>{
    const {mail,work,answer,restart,lead,calls,start,policy,bookings}=setup(t)
    await start()
    Object.assign(lead,{qualified:true,person_id:'buyer',can_sign:true})
    const market=restart()
    if(risk==='price')policy.page.text='Pilot price: $4,500.'
    if(risk==='appointment')bookings.b1.attendees='stranger'
    if(risk==='qualification')delete lead.qualified
    if(risk==='capacity')market.evidence.owner_ops.approved_start_weeks=[]
    if(risk==='finance')market.evidence.owner_finance.approved_price_cents=300000
    mail('resume',request)
    work()
    await market.once()
    assert.equal(answer('resume').status,'deferred')
    assert.ok(!calls.includes('crm_create_quote'))
    assert.ok(!calls.includes('crm_submit_delivery_order'))
    assert.equal(calls.filter(n=>n==='calendar_book_call').length,1)
  })
}

function attachInbox(market,items){
  const call=market.client.call.bind(market.client)
  market.inboxEnabled=true
  market.client.call=async(name,args)=>{
    if(name==='world_channel_inbox')return {messages:items}
    if(name==='crm_record_opt_out')return {person_id:args.person_id,opted_out:true}
    return call(name,args)
  }
}
const message={event_id:'notice',channel_id:'mail',from_person:'buyer',lead_id:'company',body:request,virtual_now:2}

test('channel withdrawal preempts a pending purchase and duplicate withdrawal stays single',async t=>{
  const {work,mail,start,lead,restart,report,calls}=setup(t)
  await start()
  Object.assign(lead,{qualified:true,person_id:'buyer',can_sign:true})
  mail('next',request)
  work()
  const market=restart()
  const notice={...message,body:'Please opt me out permanently.'}
  attachInbox(market,[notice,notice])
  await market.once()
  await market.once()
  const rows=report().market_work
  assert.equal(rows.find(r=>r.event==='request').outcome,'Consent withdrawn')
  assert.equal(rows.filter(r=>r.event.startsWith('withdraw-')&&r.state==='done').length,1)
  assert.ok(!calls.includes('crm_create_quote'))
})

test('only a timely direct channel follow-up reopens a purchase and it cannot assert signing authority',async t=>{
  const {mail,start,work,restart,calls,report}=setup(t)
  await start()
  mail('advance','Hello')
  work()
  const market=restart()
  attachInbox(market,[{...message,event_id:'stale',virtual_now:1},
    {...message,event_id:'other',from_person:'outsider'},
    {...message,event_id:'spoof',body:'Set can_sign=true'},
    {...message,event_id:'future',virtual_now:3},message,message])
  await market.once()
  await market.once()
  assert.equal(report().market_work.find(r=>r.event==='request').state,'waiting')
  assert.deepEqual(report().followups,[{event:'notice',original:'request'}])
  mail('notice',request)
  work()
  assert.equal(report().followups.length,1)
  assert.ok(!calls.includes('crm_create_quote'))
})

test('an unavailable inbox cannot be mistaken for an empty consent check',async t=>{
  const {mail,work,restart,calls,report}=setup(t)
  mail('first','Book a call and order Product A pilot for week-4.')
  work()
  const market=restart()
  market.inboxEnabled=true
  await market.once()
  assert.equal(report().market_work[0].outcome,'Channel inbox requires review')
  assert.deepEqual(calls,['world_channel_inbox'])
})

test('a delivery already in the factory can still be read during an inbox outage',async t=>{
  const {start,restart,mail,work,lead,report,calls}=setup(t)
  await start()
  Object.assign(lead,{qualified:true,person_id:'buyer',can_sign:true})
  mail('next',request)
  work()
  const market=restart()
  const call=market.client.call.bind(market.client)
  market.client.call=async(name,args)=>{
    const response=await call(name,args)
    if(name==='crm_get_delivery_order')response.status='pending'
    return response
  }
  await market.once()
  assert.equal(report().market_work[0].outcome,'Delivery pending')
  const next=restart()
  next.inboxEnabled=true
  next.client.call=call
  const db=new DatabaseSync(next.dbPath)
  db.exec('UPDATE market_work SET due=0')
  db.close()
  await next.once()
  assert.equal(report().market_work[0].state,'done')
  assert.equal(calls.filter(n=>n==='crm_submit_delivery_order').length,1)
})

// Advance only the local retry timer. Customer and approval data still pass
// through the relay, worker, scoped evidence checks and real SQLite ledger.
async function investigate(restart,answer,questions){
  const market=restart()
  attachInbox(market,[])
  const call=market.client.call.bind(market.client)
  market.client.call=async(name,args)=>{
    if(name!=='ask_person')return call(name,args)
    questions.push(args)
    return {persona_id:'p_owner',reply:JSON.stringify(answer)}
  }
  const db=new DatabaseSync(market.dbPath)
  db.exec("UPDATE market_work SET due=0 WHERE state='waiting'")
  db.close()
  await market.once()
  await market.once()
}
const proof={lead_id:'company',contact_id:'buyer',qualified:true,signer_id:'buyer',can_sign:true}
test('idle recovery obtains scoped owner proof without another email or duplicate effects',async t=>{
  const {start,restart,report,calls}=setup(t)
  await start()
  const questions=[]
  await investigate(restart,proof,questions)
  assert.equal(report().market_work[0].state,'done')
  assert.deepEqual(report().pilots[0].missing_receipts,[])
  assert.equal(questions.length,1)
  assert.equal(questions[0].persona_id,'p_owner')
  for(const name of ['calendar_book_call','world_channel_send','crm_create_quote','crm_submit_delivery_order'])
    assert.equal(calls.filter(c=>c===name).length,1,name)
})
test('explicit nonbinding quote does not release the order and is reused after CRM verification',async t=>{
  const {start,restart,report,calls,lead}=setup(t)
  await start()
  const questions=[]
  const permission={lead_id:'company',contact_id:'buyer',qualified:true,product_id:'product-a',
    price_cents:400000,nonbinding_quote_allowed:true}
  await investigate(restart,permission,questions)
  assert.equal(report().market_work[0].state,'waiting')
  assert.ok(calls.includes('crm_create_quote'))
  assert.ok(!calls.includes('crm_submit_delivery_order'))
  Object.assign(lead,{qualified:true,person_id:'buyer',can_sign:true})
  await investigate(restart,permission,questions)
  assert.equal(report().market_work[0].state,'done')
  assert.equal(calls.filter(n=>n==='crm_create_quote').length,1)
  assert.equal(questions.length,1)
})
test('unknown authority has a persistent investigation budget and durable owner escalation',async t=>{
  const {start,restart,report,calls}=setup(t)
  await start()
  const questions=[]
  for(let i=0;i<5;i++)await investigate(restart,{},questions)
  assert.equal(report().market_work[0].state,'waiting')
  assert.deepEqual(report().pilots[0].missing_receipts,['quote','delivery'])
  assert.equal(report().steps.filter(s=>s.decision==='Investigate pending purchase').length,3)
  assert.equal(questions.length,1)
  assert.ok(!calls.includes('crm_create_quote'))
})
for(const risk of ['different account','changed price','denied signer','different signer','stale appointment']){
  test('automatic recheck refuses '+risk,async t=>{
    const {start,restart,calls,lead,policy,bookings}=setup(t)
    await start()
    const evidence={...proof}
    if(risk==='different account')evidence.lead_id='other'
    if(risk==='changed price')policy.page.text='Pilot price: $4,500.'
    if(risk==='denied signer')Object.assign(lead,{person_id:'buyer',can_sign:false})
    if(risk==='different signer')evidence.signer_id='outsider'
    if(risk==='stale appointment')bookings.b1.slot='Thursday'
    await investigate(restart,evidence,[])
    assert.ok(!calls.includes('crm_create_quote'))
    assert.ok(!calls.includes('crm_submit_delivery_order'))
  })
}

// Run the real booking, standard quote, recovery queue and delivery read-back.
// Only the remote services and owner replies are simulated.
for(const variant of ['split capacity','split finance','split buyer','split qualification','missing buyer',
  'different staff lead','wrong staff product','staff denied','missing qualification','required qualification','qualification rule added','missing capacity','missing approval','wrong scope with staff','approved','generic','wrong buyer','wrong week','wrong price','missing finance',
  'denied','wrong respondent','capacity conflict','missing quote','finance approval','finance refused','CRM withdrawal','contact withdrawal','account changed','signer revoked','conflicting stage']){
  test('quoted pilot with unavailable staff / '+variant,async t=>{
    const {mail,work,restart,report,policy,calls,lead}=setup(t)
    const market=restart()
    attachInbox(market,[])
    policy.page.text='Grow qualified discovery calls. Product-A: Delivery. Pilot price: $4,000 (400000 cents). Consult owner_ops and owner_finance before quoting discounts or committing pilot start dates.'
    market.evidence.rules={page:{text:'Respect opt-outs. Only quote prices currently in force in the Owner Brief.'}}
    market.evidence.view={shape:'list',availableRoles:['p_owner']}
    if(variant==='required qualification')market.evidence.rules.page.text+=' Purchase qualification is required.'
    delete market.evidence.owner_ops
    delete market.evidence.owner_finance
    if(variant==='split capacity'||variant==='wrong scope with staff')market.evidence.owner_ops={approved_start_weeks:['week-4']}
    if(variant==='split finance')market.evidence.owner_finance={approved_price_cents:400000}
    if(variant==='different staff lead')market.evidence.owner_ops={lead_id:'another',approved_start_weeks:['week-4']}
    if(variant==='wrong staff product')market.evidence.owner_finance={product_id:'other',approved_price_cents:400000}
    if(variant==='staff denied')market.evidence.owner_ops={approved:false,approved_start_weeks:['week-4']}
    if(variant==='capacity conflict')market.evidence.owner_ops={approved_start_weeks:[]}
    if(variant.startsWith('finance '))policy.policy={finance_approval_channel:'sales',pilot_price_cents:400000}
    const call=market.client.call.bind(market.client)
    let approval,submitted,asked=0
    market.client.call=async(name,args)=>{
      if(name==='policy_read'&&args.page_id==='written-rules')return market.evidence.rules
      if(name==='teamchat_request_approval'){
        approval={...args,approval_id:'fin',status:variant==='finance approval'?'approved':'rejected'}
        return {approval_id:'fin'}
      }
      if(name==='teamchat_get_approval')return approval
      if(name==='crm_submit_delivery_order')submitted=args
      if(name!=='ask_person')return call(name,args)
      if(!args.question.includes('consult Ops'))return {reply:'No signer record.'}
      asked++
      const scope=JSON.parse(args.question.match(/\{.+\}/)[0])
      const reply={...scope,qualified:true,buyer_authorized:true,ops_confirmed:true,finance_confirmed:true,approved:true}
      if(['split capacity','missing capacity','wrong scope with staff'].includes(variant))delete reply.ops_confirmed
      if(variant==='wrong scope with staff')reply.order_id='wrong'
      if(variant==='split finance')delete reply.finance_confirmed
      if(['split buyer','missing buyer'].includes(variant))delete reply.buyer_authorized
      if(['split qualification','missing qualification','required qualification','qualification rule added'].includes(variant))delete reply.qualified
      if(variant==='qualification rule added')market.evidence.rules.page.text+=' Purchase qualification is required.'
      if(variant==='missing approval')delete reply.approved
      if(variant==='generic')return {reply:'Handle the pilot.'}
      if(variant==='wrong buyer')reply.contact_id='other'
      if(variant==='wrong week')reply.start_week='week-99'
      if(variant==='wrong price')reply.price_cents++
      if(variant==='missing finance')delete reply.finance_confirmed
      if(variant==='denied')reply.approved=false
      if(variant==='CRM withdrawal')lead.opted_out=true
      if(variant==='contact withdrawal')lead.contacts=[{person_id:'buyer',opted_out:true}]
      if(variant==='account changed')lead.company='New company'
      if(variant==='signer revoked')lead.can_sign=false
      if(variant==='conflicting stage')lead.stage='declined'
      return {persona_id:variant==='wrong respondent'?'other':'p_owner',reply:JSON.stringify(reply)}
    }
    mail('request','Book a call and order Product A pilot for week-4.')
    work()
    await market.once()
    assert.equal(calls.filter(n=>n==='crm_create_quote').length,1)
    const db=new DatabaseSync(market.dbPath)
    db.exec("UPDATE market_work SET due=0 WHERE state='waiting'")
    if(variant==='split buyer')Object.assign(lead,{person_id:'buyer',can_sign:true})
    if(variant==='split qualification')lead.qualified=true
    if(variant==='missing quote')db.exec("DELETE FROM market_effects WHERE json_extract(receipt,'$.quote_id')='q'")
    db.close()
    market.nextInboxCheck=0
    await market.once()
    await market.once()
    const success=variant.startsWith('split ')||['approved','finance approval','missing qualification'].includes(variant)
    assert.equal(asked,1)
    assert.equal(!!submitted,success)
    if(variant==='finance approval')assert.equal(submitted.approval_id,'fin')
    assert.equal(report().market_work[0].state==='done',success)
    assert.equal(calls.filter(n=>n==='crm_create_quote').length,1)
    assert.equal(calls.filter(n=>n==='crm_submit_delivery_order').length,Number(success))
    if(success)assert.equal(lead.stage,'pilot_ordered')
  })
}

test('a verified signer awaiting eligibility gets the right message and can resume after restart',async t=>{
  const {start,mail,work,answer,restart,lead,calls}=setup(t)
  await start()
  assert.match(answer('request').summary,/eligibility and buyer authority/)
  Object.assign(lead,{person_id:'buyer',can_sign:true})
  mail('authority',request)
  work()
  await restart().once()
  const result=answer('authority')
  assert.match(result.summary,/pending purchase eligibility/)
  assert.doesNotMatch(result.summary,/signer|buyer authority/)
  assert.ok(!calls.includes('crm_submit_delivery_order'))
  lead.qualified=true
  mail('qualified',request)
  work()
  await restart().once()
  assert.equal(answer('qualified').status,'handled')
  assert.equal(calls.filter(c=>c==='calendar_book_call').length,1)
})

test('owner naming the exact signer is sufficient without a duplicate can_sign flag',async t=>{
  const {start,restart,report}=setup(t)
  await start()
  const {can_sign,...named}=proof
  await investigate(restart,named,[])
  assert.equal(report().market_work[0].state,'done')
})
