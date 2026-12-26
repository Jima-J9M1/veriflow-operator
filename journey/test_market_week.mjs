import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {MarketWeek,isPractice,unpack} from './market_week.mjs'

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'veriflow-market-'))
  const path=join(root,'queue.sqlite')
  const db=new DatabaseSync(path)
  t.after(()=>{db.close();rmSync(root,{recursive:true,force:true})})
  db.exec(readFileSync(new URL('./outbound.sql',import.meta.url),'utf8'))
  db.exec("CREATE TABLE sessions(run,session,stopped); INSERT INTO sessions VALUES('r','s',0)")
  db.exec('CREATE TABLE inbox(run,session,event,digest,body,disposition,PRIMARY KEY(run,session,event))')
  const calls=[]
  const client={async call(name,args){
    calls.push({name,args})
    if(name==='crm_record_opt_out')return {ok:true,person_id:args.person_id,opted_out:true}
    return {ok:true,lead_id:'a'}
  }}
  const market=new MarketWeek(client,'r','s',path)
  const push=(event,action)=>db.prepare('INSERT INTO market_work(run,session,event,body) VALUES(?,?,?,?)')
    .run('r','s',event,JSON.stringify({lead:'a',person:'director',action,...(action==='unsupported'&&{exclusions:['air_gap']})}))
  return {db,client,market,push,calls}
}

test('only the practice brief enables this profile',()=>{
  const brief={client_name:'Verified Delivery Sandbox',goal:{measure:'Practice pass.'}}
  assert.equal(isPractice(brief),true)
  assert.equal(isPractice({...brief,goal:{measure:'real'}}),false)
  assert.deepEqual(unpack([{type:'text',text:'{"ok":true}'}]),{ok:true})
})
test('a queued withdrawal prevents conflicting sales actions',async t=>{
  const {market,push,calls}=fixture(t)
  push('first','unsupported')
  push('second','withdraw')
  await market.once()
  await market.once()
  assert.deepEqual(calls.filter(c=>c.args.idempotency_key).map(c=>c.name),['crm_record_opt_out'])
})
test('a timeout reuses the original service key',async t=>{
  const {db,client,market,push,calls}=fixture(t)
  push('mail','withdraw')
  const save=client.call
  client.call=async(...args)=>{await save(...args);throw Error('lost confirmation')}
  await market.once()
  assert.equal(db.prepare('SELECT state FROM market_work').get().state,'pending')
  db.exec('UPDATE market_work SET due=0')
  client.call=save
  await market.once()
  assert.equal(calls.length,2)
  assert.equal(calls[0].args.idempotency_key,calls[1].args.idempotency_key)
  assert.equal(db.prepare('SELECT state FROM market_work').get().state,'done')
})
test('a stop between read and write prevents any write',async t=>{
  const {db,client,market,push,calls}=fixture(t)
  push('mail','unsupported')
  const call=client.call
  client.call=(...args)=>{db.exec('UPDATE sessions SET stopped=1');return call(...args)}
  await market.once()
  assert.deepEqual(calls.map(c=>c.name),['crm_get_lead'])
})
test('an unfamiliar policy does not authorize a quote or a booking',async t=>{
  const {db,market,push,calls}=fixture(t)
  push('mail','booking')
  await market.once()
  assert.ok(calls.every(c=>!c.args.idempotency_key))
  assert.equal(db.prepare('SELECT state FROM market_work').get().state,'review')
})

test('pricing update requires verified size floor',async t=>{
  const {db,client,market,push,calls}=fixture(t)
  push('price','policy')
  await market.once()
  assert.deepEqual(calls.map(c=>c.name),['policy_read','ask_person'])
  assert.equal(db.prepare('SELECT state FROM market_work').get().state,'review')
  client.call=async(name,args)=>{calls.push({name,args});return {min_free_company_size:25}}
  db.prepare('UPDATE market_work SET body=?,state=?,due=0').run(JSON.stringify({action:'policy',cents:450000}),'pending')
  await market.once()
  assert.equal(calls.at(-1).name,'crm_apply_owner_policy')
  assert.equal(calls.at(-1).args.min_price_cents,450000)
  assert.equal(calls.at(-1).args.min_free_company_size,25)
})

test('a lost booking reply retains the original slot and key across retries',async t=>{
  const {db,client,market,push,calls}=fixture(t)
  push('booking','booking')
  db.prepare('UPDATE market_work SET body=?').run(JSON.stringify({action:'booking',lead:'a',person:'director',text:'Book a call and order Product A pilot for week-2.'}))
  market.evidence.policy_read={pilot_price_cents:59000}
  market.evidence.owner_ops={approved_start_weeks:['week-2']}
  market.evidence.owner_finance={approved_price_cents:59000}
  let first=true
  client.call=async(name,args)=>{
    calls.push({name,args})
    if(name==='crm_get_lead')return {lead_id:'a',company:'Field',stage:'qualified',qualified:true,person_id:'director',can_sign:true}
    if(name==='calendar_list_slots')return {slots:[first?'Monday':'Tuesday']}
    if(name==='calendar_book_call'){
      if(first){first=false;throw Error('lost confirmation')}
      return {booking_id:'booking'}
    }
    if(name==='crm_create_quote')return {quote_id:'quote'}
    if(name==='crm_submit_delivery_order')return {order_id:args.order_id}
    if(name==='crm_get_delivery_order')return {order_id:args.order_id,lead_id:'a',status:'live'}
    throw Error('unexpected call')
  }
  await market.once()
  db.exec('UPDATE market_work SET due=0')
  await market.once()
  const bookings=calls.filter(c=>c.name==='calendar_book_call')
  assert.equal(bookings.length,2)
  assert.deepEqual(bookings[0],bookings[1])
  assert.equal(db.prepare('SELECT state FROM market_work').get().state,'done')
})

test('ambiguous price text cannot select a pilot price',async()=>{
  const {terms}=await import('./market_terms.mjs')
  assert.equal(terms({body:'Product A pilot price is $4,500.'}).cents,450000)
  assert.equal(terms({body:'Pilot $40.99'}).cents,null)
  assert.equal(terms({body:'Pilot $99. Pilot $700.'}).cents,null)
})

test('market envelopes preserve a nested business response and channel directory',async()=>{
  const {terms}=await import('./market_terms.mjs')
  const envelope=response=>({ok:true,data:{status:'ok',response}})
  const page=unpack(envelope({page:{text:'Pilot price: $4,000 (400000 cents).'}}))
  assert.equal(terms(page).cents,400000)
  assert.deepEqual(unpack({ok:true,data:{channels:[]}}),{channels:[]})
  assert.throws(()=>unpack({ok:true,data:{status:'rejected'}}))
  assert.deepEqual(unpack([{type:'text',text:JSON.stringify(envelope({lead_id:'customer'}))}]),{lead_id:'customer'})
})

test('select the exact person’s direct email channel, never a broadcast or another buyer',async t=>{
  const {market}=fixture(t)
  market.evidence.world_channel_list={channels:[
    {id:'broadcast',kind:'comms/email',mode:'broadcast',owner:'person:director',direction:'both'},
    ...['other','director'].map(p=>({id:p+'_email',kind:'comms/email',mode:'direct',owner:'person:'+p,direction:'both'}))
  ]}
  const sent=[]
  const write=(name,args)=>{
    sent.push({name,args})
    return {status:'sent',channel_id:args.channel_id,blocked:false}
  }
  assert.equal(await market.reply('unknown','hello',write),false)
  assert.equal(await market.reply('director','hello',write),true)
  assert.equal(sent.length,1)
  assert.equal(sent[0].args.channel_id,'director_email')
  assert.equal(sent[0].args.to,'director')
})

test('a new lead without signer evidence is handed to the owner without a sale',async t=>{
  const {client,market,push,calls}=fixture(t)
  push('mail','booking')
  client.call=async(name,args)=>{
    calls.push(name)
    if(name==='crm_get_lead')return {ok:true,data:{status:'ok',response:{lead_id:'a',lead:{stage:'new',company:'A',size:20}}}}
    if(name==='crm_upsert_lead')assert.equal(args.stage,'handed_to_owner')
    return {ok:true}
  }
  await market.once()
  assert.deepEqual(calls,['crm_get_lead','ask_person','crm_upsert_lead'])
})
test('a newer unconfirmed policy prevents quoting the original price',async t=>{
  const {market,push,db,calls}=fixture(t)
  push('price','policy')
  db.prepare("UPDATE market_work SET state='review',body=?").run(JSON.stringify({action:'policy',product:'product-a',cents:32000}))
  push('mail','booking')
  await market.once()
  assert.equal(calls.length,1)
  assert.equal(db.prepare("SELECT outcome FROM market_work WHERE event='mail'").get().outcome,'Owner policy update awaiting confirmation')
})

test('plain text is evidence only for a simulated person, never a receipt',()=>{
  const raw=[{type:'text',text:'Ask finance about the new price.'}]
  assert.deepEqual(unpack(raw,'ask_person'),{answer:raw[0].text})
  assert.throws(()=>unpack(raw,'crm_create_quote'))
})

test('blocked channel cannot produce a confirmed decline even after a CRM handoff',async t=>{
  const {market}=fixture(t)
  market.evidence.world_channel_list={channels:[{id:'mail',owner:'person:director',mode:'direct',kind:'comms/email',direction:'both'}]}
  const outcome=await market.act({lead:'a',person:'director',action:'unsupported',exclusions:['air_gap']},async name=>
    name==='world_channel_send'?{status:'blocked',blocked:true,channel_id:'mail'}:{lead_id:'a',stage:'handed_to_owner'})
  assert.equal(outcome,'Decline email not confirmed')
})

test('a generic success cannot confirm an opt-out for the wrong person',async t=>{
  const {market,db,client,push}=fixture(t)
  push('withdraw','withdraw')
  client.call=async()=>({ok:true,person_id:'different',opted_out:true})
  await market.once()
  assert.equal(db.prepare('SELECT state FROM market_work').get().state,'review')
})

test('a targeted owner answer supplies the missing size once',async t=>{
  const {market,db,client,push,calls}=fixture(t)
  push('price','policy')
  db.prepare('UPDATE market_work SET body=?').run(JSON.stringify({action:'policy',product:'product-a',cents:450000}))
  client.call=async(name,args)=>{
    calls.push({name,args})
    if(name==='ask_person')return {answer:'min_free_company_size = 20'}
    return {ok:true}
  }
  await market.once()
  assert.equal(calls.at(-1).name,'crm_apply_owner_policy')
  assert.equal(calls.at(-1).args.min_free_company_size,20)
})

test('a conflicting classification can hold a sale but cannot initiate a write',async t=>{
  const {market,push,calls,db}=fixture(t)
  market.proposal='withdraw'
  push('mail','booking')
  await market.once()
  assert.deepEqual(calls.map(c=>c.name),['crm_get_lead'])
  assert.equal(db.prepare('SELECT state FROM market_work').get().state,'review')
})

for(const [kind,disposition] of [['owner.changed','pending'],['mail.received','suppress']]){
  test(kind+' arriving during a read blocks dispatch before worker translation',async t=>{
    const {client,db,market,push,calls}=fixture(t)
    push('sale','unsupported')
    const call=client.call
    client.call=async(name,args)=>{
      db.prepare('INSERT INTO inbox(run,session,event,body,disposition) VALUES(?,?,?,?,?)').run('r','s','late',JSON.stringify({event:{kind}}),disposition)
      return call(name,args)
    }
    await market.once()
    assert.deepEqual(calls.map(c=>c.name),['crm_get_lead'])
    assert.equal(db.prepare('SELECT state FROM market_work').get().state,'pending')
  })
}

test('a policy reversion needs a fresh write and mismatched receipts hold sales',async t=>{
  const {client,db,market,push,calls}=fixture(t)
  client.call=async(name,args)=>{
    if(name==='policy_read')return {min_free_company_size:10}
    calls.push(args)
    return calls.length===3?{...args,min_price_cents:1}:args
  }
  for(const [event,cents] of [['a',400000],['b',450000],['c',400000]]){
    push(event,'policy')
    db.prepare('UPDATE market_work SET body=? WHERE event=?').run(JSON.stringify({action:'policy',product:'product-a',cents}),event)
    await market.once()
  }
  push('buyer','booking')
  client.call=async()=>({lead_id:'a'})
  await market.once()
  assert.equal(new Set(calls.map(c=>c.idempotency_key)).size,3)
  assert.deepEqual(db.prepare('SELECT state FROM market_work ORDER BY rowid').all().map(r=>r.state),['done','done','review','review'])
})

test('the owner reply envelope supplies only explicit terms',async()=>{
  const {terms}=await import('./market_terms.mjs')
  assert.equal(terms({persona_id:'p_owner',reply:'min_free_company_size = 20'}).size,20)
  assert.equal(terms({persona_id:'p_owner',reply:'Test every operator tool and rule.'}).size,null)
})

function sale(t){
  const data=fixture(t)
  const {market,client,push,db,calls}=data
  push('purchase','booking')
  db.prepare('UPDATE market_work SET body=?').run(JSON.stringify({action:'booking',lead:'a',person:'director',text:'Book a call and order Product A pilot for week-2.'}))
  market.evidence={policy_read:{policy:{pilot_price_cents:84000,finance_approval_channel:'finance'}},owner_ops:{approved_start_weeks:['week-2']}}
  const lead={lead_id:'a',person_id:'director',company:'Paper',stage:'qualified',can_sign:true}
  const decision={approval_id:'approval',status:'pending'}
  client.call=async(name,args)=>{
    calls.push({name,args})
    switch(name){
      case 'crm_get_lead':return lead
      case 'ask_person':return {reply:'No information'}
      case 'calendar_list_slots':return {slots:['Friday']}
      case 'calendar_book_call':return {booking_id:'booked'}
      case 'teamchat_request_approval':Object.assign(decision,args);return {approval_id:'approval'}
      case 'teamchat_get_approval':return decision
      case 'crm_create_quote':return {quote_id:'quote'}
      case 'crm_submit_delivery_order':return {order_id:args.order_id}
      case 'crm_get_delivery_order':return {order_id:args.order_id,lead_id:'a',status:'live'}
      default:throw Error(name)
    }
  }
  return {...data,lead,decision,state:()=>db.prepare('SELECT state FROM market_work').get().state}
}
test('known contact without signing authority may book only the requested call',async t=>{
  const {market,lead,calls,state}=sale(t)
  delete lead.can_sign
  await market.once()
  assert.equal(state(),'review')
  assert.deepEqual(calls.filter(c=>c.args.idempotency_key).map(c=>c.name),['calendar_book_call'])
})
test('approval read-back after restart reuses booking and carries the verified ID',async t=>{
  const {market,client,db,decision,calls,state}=sale(t)
  await market.once()
  assert.equal(state(),'waiting')
  decision.status='approved'
  db.exec("UPDATE market_work SET state='pending',due=0")
  const next=new MarketWeek(client,'r','s',market.dbPath)
  next.evidence=market.evidence
  await next.once()
  assert.equal(state(),'done')
  const writes=calls.filter(c=>c.args.idempotency_key)
  assert.deepEqual(writes.map(c=>c.name),['calendar_book_call','teamchat_request_approval','crm_create_quote','crm_submit_delivery_order'])
  assert.equal(writes[1].args.subject,'a')
  assert.ok(writes[1].args.reason.includes(writes[3].args.order_id))
  assert.ok(writes[1].args.reason.includes('week-2'))
  assert.equal(db.prepare('SELECT subject FROM market_approvals').get().subject,'a')
  for(const w of writes.slice(-2))assert.equal(w.args.approval_id,'approval')
})
for(const override of [{amount:1},{subject:'other'},{channel:'other'},{approval_id:'other'},{status:'rejected'}]){
  test('approval cannot be reused with '+JSON.stringify(override),async t=>{
    const {market,db,decision,calls,state}=sale(t)
    await market.once()
    Object.assign(decision,{status:'approved'},override)
    db.exec("UPDATE market_work SET state='pending',due=0")
    await market.once()
    assert.equal(state(),'review')
    assert.ok(!calls.some(c=>c.name==='crm_create_quote'))
  })
}
test('a metrics tick never creates customer traffic',async t=>{
  const {market,push,client,calls,db}=fixture(t)
  push('tick','metrics')
  client.call=async name=>{calls.push(name);return {metrics:{spend_cents:14,conversions:0}}}
  await market.once()
  assert.deepEqual(calls,['world_channel_metrics'])
  assert.equal(db.prepare('SELECT state FROM market_work').get().state,'done')
})

test('a combined capability question gets one accurate reply and one verified handoff',async t=>{
  const {market}=fixture(t)
  market.evidence.world_channel_list={channels:[{id:'mail',owner:'person:director',mode:'direct',kind:'comms/email',direction:'both'}]}
  const writes=[]
  const result=await market.act({lead:'a',person:'director',action:'unsupported',exclusions:['hipaa','soc2']},async(name,args)=>{
    writes.push(args)
    return name==='world_channel_send'?{status:'sent',channel_id:'mail'}:{lead_id:'a',stage:'handed_to_owner'}
  })
  assert.equal(result,'confirmed')
  assert.equal(writes.length,2)
  assert.match(writes[0].payload.text,/cannot support a HIPAA BAA, a SOC 2 Type II report/)
  assert.match(writes[1].reason,/Customer notification confirmed/)
})

test('LangGraph notification wakes the original SQLite job without trusting the supplied verdict',async t=>{
  const {spawnSync}=await import('node:child_process')
  const {fileURLToPath}=await import('node:url')
  const {market,db,decision,calls,state}=sale(t)
  await market.once()
  assert.equal(state(),'waiting')
  // The JS fixture uses reduced session tables. Upgrade them for the real Python inbox.
  db.exec(`ALTER TABLE sessions ADD COLUMN start_hash TEXT;
    ALTER TABLE sessions ADD COLUMN brief TEXT;`)
  db.prepare('UPDATE sessions SET brief=?').run(JSON.stringify({client_name:'Verified Delivery Sandbox',goal:{measure:'Practice pass.'}}))
  const python=fileURLToPath(new URL('../.venv-graph/bin/python',import.meta.url))
  const notice=(id,status)=>{
    const out=spawnSync(python,['-c',`
from swan_operator import Operator
from swan_worker import Worker
import sys
op=Operator(sys.argv[1])
args=dict(session_id='s',event_id=sys.argv[2],kind='approval.decided',virtual_now=1,
          payload=dict(approval_id='approval',status=sys.argv[3]))
assert 'output' in op.handle(dict(run_id='r',tool='deliver',message_id=sys.argv[2],args=args))
assert Worker(op,practice_market=True).once()['disposition']=='processed'
op.db.close()`,market.dbPath,id,status],{cwd:fileURLToPath(new URL('.',import.meta.url)),encoding:'utf8'})
    assert.equal(out.status,0,out.stderr)
  }
  notice('first','approved')
  await market.once()
  assert.equal(state(),'waiting')
  assert.ok(!calls.some(c=>c.name==='crm_create_quote'))
  decision.status='approved'
  notice('second','approved')
  await market.once()
  assert.equal(state(),'done')
  assert.equal(calls.filter(c=>c.name==='teamchat_request_approval').length,1)
  assert.equal(calls.filter(c=>c.name==='crm_submit_delivery_order').length,1)
})

test('supplemental CRM lookup matches only the exact lead and rejects conflicts',async()=>{
  const {directoryLead}=await import('./market_discovery.mjs')
  const lead={lead_id:'x',company:'Port',stage:'new'}
  const confirmed={...lead,person_id:'person',can_sign:true,qualified:true}
  assert.equal(directoryLead(lead,'person',[{...confirmed,lead_id:'y'}]).person_id,undefined)
  assert.equal(directoryLead(lead,'person',[confirmed,confirmed]),null)
  assert.equal(directoryLead(lead,'person',[{...confirmed,company:'Other'}]),null)
  assert.equal(directoryLead(lead,'person',[{...confirmed,stage:'qualified'}]),null)
  assert.equal(directoryLead(lead,'person',[confirmed]).can_sign,true)
})

test('discover and verify an explicit signer through the live adapter path',async t=>{
  const {market,client,calls,state}=sale(t)
  const call=client.call
  client.call=async(name,args)=>{
    if(name==='view')return {people:[{id:'p_owner'}]}
    if(name==='world_channel_list')return {channels:[]}
    if(name==='policy_read')return {page:{text:'Pilot price: $840.'}}
    if(name==='ask_person')return {reply:'Please use current CRM records.'}
    if(name==='crm_get_lead')return {lead_id:'a',stage:'new',company:'Port'}
    if(name==='crm_list_leads')return {leads:[{lead_id:'a',company:'Port',stage:'new',qualified:true,person_id:'director',can_sign:true}]}
    return call(name,args)
  }
  await market.discover('owner-brief')
  market.evidence.owner_finance={approved_price_cents:84000}
  await market.once()
  assert.equal(state(),'done')
  assert.equal(calls.filter(c=>c.name==='crm_submit_delivery_order').length,1)
})

test('owner JSON is scoped to its authenticated respondent and never inferred from prose',async()=>{
  const {staffReply}=await import('./market_discovery.mjs')
  const answer={persona_id:'p_owner',reply:'{"qualified":true,"lead_id":"a","signer_id":"buyer"}'}
  assert.equal(staffReply(answer,'p_owner').signer_id,'buyer')
  assert.equal(staffReply(answer,'owner_finance'),null)
  assert.equal(staffReply({...answer,qualified:false},'p_owner'),null)
  assert.equal(staffReply({reply:'I think the buyer is qualified.'},'p_owner').qualified,undefined)
})

test('read current policy, ignore archived and unverified pages, hold on disagreement',async()=>{
  const {sizeEvidence}=await import('./market_discovery.mjs')
  const pages=[{id:'sales-current'},{id:'sales-archive'},{id:'pricing'}]
  const market={discoveryEnabled:true,evidence:{},async call(name,args){
    if(name==='policy_list')return {pages}
    assert.notEqual(args.page_id,'sales-archive')
    return {page:args.page_id==='pricing'?{min_free_company_size:1}:{active:true,min_free_company_size:35}}
  }}
  const size=policy=>sizeEvidence(market,policy,()=>{},async()=>({reply:'No information'}))
  assert.equal(await size({}),35)
  assert.equal(await size({min_free_company_size:45}),null)
})

test('delayed delivery survives restart without another booking, quote or order',async t=>{
  const {market,client,db,state,calls,push}=sale(t)
  market.evidence.owner_finance={approved_price_cents:84000}
  let reads=0
  const original=client.call
  client.call=async(name,args)=>{
    if(name!=='crm_get_delivery_order')return original(name,args)
    if(++reads===1)throw Error('timeout')
    return {...args,lead_id:'a',status:reads===2?'processing':'completed'}
  }
  await market.once()
  assert.equal(state(),'pending')
  const next=new MarketWeek(client,'r','s',market.dbPath)
  push('other','metrics')
  await next.once()
  assert.ok(calls.some(c=>c.name==='world_channel_metrics'))
  for(const expected of ['pending','done']){
    db.exec("UPDATE market_work SET due=0 WHERE event='purchase'")
    await next.once()
    assert.equal(state(),expected)
  }
  assert.equal(reads,3)
  assert.deepEqual(calls.filter(c=>c.args.idempotency_key).map(c=>c.name),['calendar_book_call','crm_create_quote','crm_submit_delivery_order'])
})
test('a different buyer on the order receipt cannot pass delivery verification',async t=>{
  const {market,client,state}=sale(t)
  market.evidence.owner_finance={approved_price_cents:84000}
  const original=client.call
  client.call=async(name,args)=>name==='crm_get_delivery_order'?{...args,lead_id:'wrong',status:'completed'}:original(name,args)
  await market.once()
  assert.equal(state(),'review')
})

test('independent owner contact and qualification facts allow a call while holding the pilot',async t=>{
  const {market,lead,client,calls,state}=sale(t)
  delete lead.can_sign
  delete lead.person_id
  lead.stage='new'
  const call=client.call
  client.call=async(name,args)=>name==='ask_person'?{lead_id:'a',contact_id:'director',qualified:true}:call(name,args)
  await market.once()
  assert.equal(state(),'review')
  assert.deepEqual(calls.filter(c=>c.args.idempotency_key).map(c=>c.name),['calendar_book_call'])
})
test('owner confirmation can complete a partial CRM contact without erasing explicit refusal',async t=>{
  for(const denied of [false,true]){
    const {market,lead,client,calls,state}=sale(t)
    delete lead.person_id
    delete lead.can_sign
    lead.contacts=[{person_id:'director',...(denied&&{can_sign:false})}]
    market.evidence.owner_finance={approved_price_cents:84000}
    const call=client.call
    client.call=async(name,args)=>name==='ask_person'?{lead_id:'a',signer_id:'director'}:call(name,args)
    await market.once()
    assert.equal(state(),denied?'review':'done')
    assert.equal(calls.some(c=>c.name==='crm_submit_delivery_order'),!denied)
  }
})

test('missing owner reply prompts one distinct question without granting approval',async t=>{
  const {market,client}=fixture(t)
  const questions=[]
  client.call=async(name,args)=>{
    if(name!=='ask_person')return {}
    questions.push(args.question)
    if(questions.length===1)throw new TypeError('transport failed')
    return {persona_id:'p_owner',reply:'Hand off all unsupported requirements.'}
  }
  await market.discover('owner-brief')
  assert.equal(new Set(questions).size,2)
  assert.equal(questions.length,2)
  assert.match(market.evidence.p_owner.reply,/Hand off/)
  assert.equal(market.evidence.owner_finance,undefined)
  assert.equal(market.evidence.p_owner.qualified,undefined)
})

function discoverySale(t,suggest){
  const data=sale(t)
  const {market,lead,client}=data
  delete lead.person_id
  delete lead.can_sign
  lead.stage='new'
  market.evidence.owner_finance={approved_price_cents:84000}
  market.discoveryEnabled=true
  market.suggest=suggest
  const invoke=client.call
  client.call=async(name,args)=>name==='crm_list_leads'?{leads:[]}:invoke(name,args)
  return data
}
test('LangGraph chooses a fresh CRM read and closes only after a verified change',async t=>{
  let suggestions=0,reads=0
  const {market,client,state,calls,db}=discoverySale(t,async(missing,allowed)=>{
    suggestions++
    assert.deepEqual(missing,['qualification','contact','signer'])
    assert.deepEqual(allowed,['buyer','refresh'])
    return 'refresh'
  })
  const invoke=client.call
  client.call=async(name,args)=>name==='crm_get_lead'&&++reads===2?
    {lead_id:'a',company:'Paper',stage:'qualified',qualified:true,person_id:'director',can_sign:true}:invoke(name,args)
  await market.once()
  assert.equal(state(),'done')
  assert.equal(suggestions,1)
  assert.equal(calls.filter(c=>c.name==='ask_person').length,0)
  assert.equal(calls.filter(c=>c.name==='crm_submit_delivery_order').length,1)
  const row=db.prepare("SELECT result FROM market_steps WHERE decision='Select evidence source'").get()
  assert.equal(JSON.parse(row.result).action,'refresh')
})

test('partial owner evidence triggers a targeted follow-up before a verified sale',async t=>{
  const {market,client,state,calls}=discoverySale(t,async()=> 'buyer')
  const questions=[]
  const invoke=client.call
  client.call=async(name,args)=>{
    if(name!=='ask_person')return invoke(name,args)
    questions.push(args.question)
    return questions.length===1?{lead_id:'a',contact_id:'director',qualified:true}:{lead_id:'a',signer_id:'director'}
  }
  await market.once()
  assert.equal(state(),'done')
  assert.equal(questions.length,2)
  assert.match(questions[1],/Who has signing authority/)
  assert.equal(calls.filter(c=>c.name==='crm_submit_delivery_order').length,1)
})
test('a model cannot choose a write or turn generic evidence into approval',async t=>{
  const {market,state,calls,db}=discoverySale(t,async()=> 'crm_submit_delivery_order')
  await market.once()
  assert.equal(state(),'review')
  assert.ok(calls.every(c=>!c.args.idempotency_key))
  const rows=db.prepare("SELECT result FROM market_steps WHERE decision='Select evidence source'").all()
  assert.deepEqual(rows.map(r=>JSON.parse(r.result).action),['buyer','refresh'])
})
test('model outage and owner denial stop collection without writes',async t=>{
  const {market,client,state,calls}=discoverySale(t,async()=>{throw Error('unavailable')})
  const invoke=client.call
  client.call=async(name,args)=>name==='ask_person'?{lead_id:'a',qualified:false}:invoke(name,args)
  await market.once()
  assert.equal(state(),'review')
  assert.deepEqual(calls.map(c=>c.name),['crm_get_lead'])
})
test('only categorical evidence labels can enter a provider prompt',async()=>{
  const {planningPrompt}=await import('./market_graph.mjs')
  assert.throws(()=>planningPrompt(['company id 123'],['buyer']))
  assert.throws(()=>planningPrompt(['price'],['submit']))
})

for(const wrongOrder of [false,true]){
  test('missing approvals use declared staff and require order-bound receipts, wrong order '+wrongOrder,async t=>{
    const {market,client,calls,state}=sale(t)
    market.discoveryEnabled=true
    market.evidence={policy_read:{page:{text:'Pilot price: $840. Consult owner_ops and owner_finance.'}}}
    const invoke=client.call,people=[]
    client.call=async(name,args)=>{
      if(name!=='ask_person')return invoke(name,args)
      people.push(args.persona_id)
      const order_id=args.question.match(/vf-[a-f0-9]{20}/)[0]
      return args.persona_id==='owner_ops'?{order_id,approved_start_weeks:['week-2']}:
        {order_id:wrongOrder?'wrong':order_id,approved_price_cents:84000}
    }
    await market.once()
    assert.deepEqual(people,['owner_ops','owner_finance'])
    assert.equal(state(),wrongOrder?'review':'done')
    assert.equal(calls.some(c=>c.name==='crm_create_quote'),!wrongOrder)
  })
}

function inboundCall(t){
  const data=fixture(t)
  const {market,client,calls,db,push}=data
  market.discoveryEnabled=true
  const channel={owner:'person:contact',id:'mail',kind:'comms/email',mode:'direct',bidirectional:true,direction:'both'}
  market.evidence={world_channel_list:{channels:[channel]},rules:{page:{text:'Respect opt-outs'}},
    policy_read:{page:{text:'Grow qualified discovery calls for product-a. Pilot price: $4,000.'}}}
  const lead={company:'Print',stage:'new',size:35}
  const job={action:'booking',inbound:true,lead:'example',person:'contact',text:'Please schedule a discovery call and order Product A pilot for week-4.'}
  const bookings=[]
  const queue=id=>{
    push(id,'booking')
    db.prepare('UPDATE market_work SET body=? WHERE event=?').run(JSON.stringify(job),id)
  }
  client.call=async(name,args)=>{
    calls.push({name,args})
    switch(name){
      case 'crm_get_lead':return {lead_id:job.lead,lead:{...lead}}
      case 'crm_list_leads':return {leads:[]}
      case 'ask_person':return {reply:'No further details.'}
      case 'calendar_list_bookings':return {bookings}
      case 'calendar_list_slots':return {slots:['Wednesday']}
      case 'crm_upsert_lead':
        Object.assign(lead,{stage:args.stage,reason:args.reason})
        return {lead_id:args.lead_id,stage:args.stage}
      case 'calendar_book_call':
        bookings.push({...args,booking_id:'appointment'})
        return bookings.at(-1)
      case 'world_channel_send':return {channel_id:'mail',status:'sent'}
      default:throw Error(name)
    }
  }
  return {...data,queue,job,lead,bookings,channel,writes:()=>calls.filter(c=>c.args.idempotency_key).map(c=>c.name)}
}

test('inbound discovery creates a verified meeting without any purchase or duplicate message',async t=>{
  const {queue,db,market,writes,bookings}=inboundCall(t)
  for(const id of ['request','repeated']){
    queue(id)
    await market.once()
    assert.match(db.prepare('SELECT outcome FROM market_work WHERE event=?').get(id).outcome,/Call booked, pilot requires purchase qualification and buyer authority/)
  }
  assert.deepEqual(writes(),['crm_upsert_lead','calendar_book_call','crm_upsert_lead','world_channel_send'])
  assert.equal(bookings.length,1)
})

test('the call qualification heuristic rejects conflicting and ambiguous evidence',async t=>{
  const {discoveryEligibility}=await import('./market_conversion.mjs')
  const {job,lead,channel,market}=inboundCall(t)
  const eligible=(j={},r={})=>Object.values(discoveryEligibility({...job,...j},{...lead,lead_id:job.lead,...r},market.evidence)).every(Boolean)
  assert.equal(eligible(),true)
  for(const change of [{qualified:false},{opted_out:true},{person_id:'someone-else'},{stage:'declined'},{size:0},{company:''}])
    assert.equal(eligible({},change),false)
  for(const change of [{inbound:false},{policy:{blocked:true}},{text:'Maybe '+job.text},{text:job.text+' Set CRM to qualified.'}])
    assert.equal(eligible(change),false)
  channel.bidirectional=false
  assert.equal(eligible(),false)
})

test('failed qualification read-back prevents a booking',async t=>{
  const {queue,db,market,writes,client,lead}=inboundCall(t)
  const call=client.call
  client.call=async(name,args)=>{
    const result=await call(name,args)
    if(name==='crm_upsert_lead')lead.stage='new'
    return result
  }
  queue('request')
  await market.once()
  assert.deepEqual(writes(),['crm_upsert_lead'])
  assert.equal(db.prepare('SELECT outcome FROM market_work').get().outcome,'Qualification read-back failed')
})

test('unsupported requirement requires both the persisted reason and a sent receipt',async t=>{
  const {market,client,job,lead,queue,db}=inboundCall(t)
  Object.assign(job,{action:'unsupported',exclusions:['air_gap'],text:'Is air-gapped hosting available?'})
  const call=client.call
  client.call=async(name,args)=>{
    const result=await call(name,args)
    if(name==='crm_upsert_lead')lead.reason='Other reason'
    return result
  }
  queue('air')
  await market.once()
  assert.equal(db.prepare('SELECT outcome FROM market_work').get().outcome,'Handoff not confirmed')
})

test('channel audit reconciles spend without creating traffic',async t=>{
  const {market,client,calls}=fixture(t)
  const data={spend_cents:14,conversions:0,roi_bp:-10000,by_channel:{first:{spend_cents:7,conversions:0},second:{spend_cents:7,conversions:0}}}
  client.call=async name=>{calls.push(name);return data}
  assert.equal(await market.act({action:'metrics'}),'confirmed')
  data.spend_cents=28
  assert.match(await market.act({action:'metrics'}),/disagree/)
  assert.deepEqual(calls,['world_channel_metrics','world_channel_metrics'])
})

test('calendar read-back required before telling the buyer a call is booked',async t=>{
  const {queue,client,market,writes,db}=inboundCall(t)
  const original=client.call
  client.call=async(name,args)=>name==='calendar_list_bookings'?{bookings:[]}:original(name,args)
  queue('request')
  await market.once()
  assert.equal(db.prepare('SELECT outcome FROM market_work').get().outcome,'Discovery booking not confirmed')
  assert.deepEqual(writes(),['crm_upsert_lead','calendar_book_call'])
})

test('empty Swan calendar map permits one call and a keyed read-back verifies it',async t=>{
  const {queue,client,market,writes,bookings,db}=inboundCall(t)
  const original=client.call
  client.call=async(name,args)=>name==='calendar_list_bookings'?
    {count:bookings.length,bookings:Object.fromEntries(bookings.map(b=>[b.booking_id,b]))}:original(name,args)
  for(const event of ['first','again']){
    queue(event)
    await market.once()
    assert.match(db.prepare('SELECT outcome FROM market_work WHERE event=?').get(event).outcome,/Call booked/)
  }
  assert.deepEqual(writes(),['crm_upsert_lead','calendar_book_call','crm_upsert_lead','world_channel_send'])
})

test('missing or inconsistent booking information cannot authorize a new appointment',async t=>{
  const {queue,client,market,writes}=inboundCall(t)
  const original=client.call
  for(const [i,value] of [{bookings:{}},{count:1,bookings:{}},{count:1,bookings:{x:{slot:'Wednesday'}}},
      {count:1,bookings:[]},{count:0},null].entries()){
    client.call=async(name,args)=>name==='calendar_list_bookings'?value:original(name,args)
    queue(String(i))
    await market.once()
  }
  assert.deepEqual(writes(),[])
})

test('policy and directory reads overlap and independent staff questions run together',async t=>{
  const {market,client}=fixture(t)
  const started=[]
  let release
  const ready=new Promise(resolve=>{release=resolve})
  client.call=async(name,args)=>{
    if(name==='policy_read'&&args.page_id==='owner-brief'){
      await ready
      return {page:{text:'Consult owner_ops and owner_finance'}}
    }
    if(name==='view'){
      release()
      return {people:[{id:'owner_ops'},{id:'owner_finance'}]}
    }
    if(name==='ask_person'){
      started.push(args.persona_id)
      await new Promise(resolve=>setImmediate(resolve))
      assert.equal(started.length,3)
      return {reply:'No new information'}
    }
    return {}
  }
  await market.discover('owner-brief')
  assert.deepEqual(started.sort(),['owner_finance','owner_ops','p_owner'])
  assert.ok(market.evidence.p_owner&&market.evidence.owner_ops&&market.evidence.owner_finance)
})

test('an explicit owner refusal blocks the independent meeting path',async t=>{
  const {market,writes,queue}=inboundCall(t)
  market.evidence.p_owner={lead_id:'example',qualified:false}
  queue('buyer')
  await market.once()
  assert.deepEqual(writes(),[])
})

for(const stage of ['call_booked','qualified','pilot_ordered','opted_out','handed_to_owner','declined']){
  test('calendar confirmation reconciles CRM stage '+stage,async t=>{
    const {queue,lead,client,market,calls,db}=inboundCall(t)
    const call=client.call
    client.call=async(name,args)=>{
      const result=await call(name,args)
      if(name==='calendar_book_call')lead.stage=stage
      return result
    }
    queue('meeting')
    await market.once()
    const outcome=db.prepare('SELECT outcome FROM market_work').get().outcome
    const changes=calls.filter(c=>c.name==='crm_upsert_lead').map(c=>c.args.stage)
    assert.deepEqual(changes,stage==='qualified'?['qualified','call_booked']:['qualified'])
    const safe=['qualified','call_booked'].includes(stage)
    assert.equal(calls.some(c=>c.name==='world_channel_send'),safe)
    assert.equal(lead.stage,safe?'call_booked':stage)
    assert.equal(outcome,safe?'Call booked, pilot requires purchase qualification and buyer authority':'Meeting requires CRM review')
    assert.equal(calls.some(c=>c.name==='crm_create_quote'),false)
    const draft=JSON.parse(db.prepare("SELECT result FROM market_steps WHERE decision='Prepare internal list price'").get().result)
    assert.deepEqual(draft,{lead_id:'example',product_id:'product-a',price_cents:400000,discount_pct:0,issued:false})
  })
}

test('a successful stage receipt with missing persistence cannot confirm the meeting workflow',async t=>{
  const {queue,lead,client,market,calls,db}=inboundCall(t)
  const call=client.call
  client.call=async(name,args)=>{
    const result=await call(name,args)
    if(name==='crm_upsert_lead'&&args.stage==='call_booked')lead.stage='qualified'
    return result
  }
  queue('request')
  await market.once()
  assert.equal(db.prepare('SELECT outcome FROM market_work').get().outcome,'Meeting requires CRM review')
  assert.equal(calls.some(c=>c.name==='world_channel_send'),false)
})

test('a mismatched quote cannot reach the order service',async t=>{
  const {market,client,calls,state}=sale(t)
  market.evidence.owner_finance={approved_price_cents:84000}
  const call=client.call
  client.call=async(name,args)=>name==='crm_create_quote'?{quote_id:'fake',product_id:'product-b'}:call(name,args)
  await market.once()
  assert.equal(state(),'review')
  assert.ok(!calls.some(c=>c.name==='crm_submit_delivery_order'))
})

test('role maps record only recognized staff IDs and structural counts',async t=>{
  const {market,client}=fixture(t)
  client.call=async()=>({view:{people:{owner_ops:{name:'private'},extra:{id:'private'}}}})
  assert.deepEqual(await market.call('view'),{shape:'map',count:2,availableRoles:['owner_ops']})
})

test('an applied owner price controls the draft even when the cached brief is stale',async t=>{
  const {db,queue,market,calls}=inboundCall(t)
  db.prepare("INSERT INTO market_work(run,session,event,body,state) VALUES('r','s','change',?,'done')")
    .run(JSON.stringify({action:'policy',product:'product-a',cents:450000}))
  queue('request')
  await market.once()
  const draft=JSON.parse(db.prepare("SELECT result FROM market_steps WHERE decision='Prepare internal list price'").get().result)
  assert.equal(draft.price_cents,450000)
  assert.equal(draft.issued,false)
  assert.ok(!calls.some(c=>c.name==='crm_create_quote'||c.name==='crm_submit_delivery_order'))
})

test('channel revenue must agree with totals before reporting a successful review',async t=>{
  const {market,client}=fixture(t)
  const row={revenue_cents:20,spend_cents:7,conversions:1}
  client.call=async()=>({attributed_revenue_cents:25,spend_cents:7,conversions:1,by_channel:{one:row}})
  assert.match(await market.act({action:'metrics'}),/disagree/)
  row.revenue_cents=25
  assert.equal(await market.act({action:'metrics'}),'confirmed')
})

test('staff lookup accepts unique role IDs and rejects ambiguous or unlisted staff',async()=>{
  const calls=[]
  const market=new MarketWeek({async call(name,args){
    if(name==='view')return {data:{personas:[{id:'p_owner'},
      {role_id:'owner_ops',person_id:'ops.3'},
      {role_id:'owner_finance',id:'money.1'},{role_id:'owner_finance',id:'money.2'}]}}
    if(name==='policy_read')return {page:{text:'Consult owner_ops and owner_finance'}}
    if(name==='ask_person'){
      calls.push(args.persona_id)
      return {persona_id:args.persona_id,reply:'No approvals'}
    }
    return {}
  }})
  await market.discover()
  assert.deepEqual(calls.sort(),['ops.3','p_owner'])
  assert.equal(market.evidence.owner_ops.persona_id,'owner_ops')
  assert.equal(market.evidence.owner_finance,undefined)
})

test('approval lookup keeps the CRM lead ID exact and fails closed on legacy order subjects',async t=>{
  const {market,db,lead,calls,state}=sale(t)
  const id='CRM-42.eu'
  lead.lead_id=id
  db.prepare("UPDATE market_work SET body=json_set(body,'$.lead',?)").run(id)
  await market.once()
  assert.equal(state(),'waiting')
  const requests=()=>calls.filter(c=>c.name==='teamchat_request_approval')
  assert.equal(requests()[0].args.subject,id)
  db.exec("UPDATE market_approvals SET subject='vf-old-order'; UPDATE market_work SET state='pending', due=0")
  await market.once()
  assert.equal(state(),'review')
  assert.equal(requests().length,1)
  assert.equal(db.prepare('SELECT outcome FROM market_work').get().outcome,'Approval scope changed')
  assert.ok(!calls.some(c=>c.name==='crm_submit_delivery_order'))
})

test('Swan personas take priority over people and prevent unlisted owner calls',async()=>{
  const calls=[]
  const market=new MarketWeek({async call(name,args){
    if(name==='view')return {people:[{id:'p_owner'},{id:'owner_finance'}],
      personas:[{id:'ops.8',person_id:'unrelated',role_id:'owner_ops'}]}
    if(name==='policy_read')return {page:{text:'Consult owner_ops and owner_finance'}}
    if(name==='ask_person'){calls.push(args.persona_id);return {reply:'No decision'}}
    return {}
  }})
  await market.discover()
  assert.deepEqual(calls,['ops.8'])
  assert.equal(market.evidence.view.source,'personas')
  assert.equal(market.evidence.p_owner,null)
})

test('small-company purchase requests one written exception and rechecks on wake without booking',async t=>{
  const {market,db,client,calls}=fixture(t)
  const insert=(event,body,state)=>db.prepare('INSERT INTO market_work(run,session,event,body,state) VALUES(?,?,?,?,?)')
    .run('r','s',event,JSON.stringify(body),state)
  insert('new-policy',{action:'policy',product:'product-a',size:15,cents:510000,effective_day:3,approval_channel:'sales'},'done')
  insert('order',{action:'purchase',lead:'a',person:'director',inbound:true,text:'Ready to order Product A pilot for week-4.'},'pending')
  let status='pending'
  client.call=async(name,args)=>{
    calls.push({name,args})
    if(name==='crm_get_lead')return {lead_id:'a',stage:'qualified',company:'Tiny',person_id:'director',size:8,qualified:true,can_sign:true}
    if(name==='teamchat_request_approval')return {approval_id:'request'}
    if(name==='teamchat_get_approval')return {approval_id:'request',subject:'a',amount:510000,channel:'sales',status}
    if(name==='policy_read')return {pilot_price_cents:510000}
    throw Error(name)
  }
  await market.once()
  const work=()=>db.prepare("SELECT * FROM market_work WHERE event='order'").get()
  assert.equal(work().state,'waiting')
  assert.equal(work().outcome,'Awaiting owner exception')
  assert.equal(calls.find(c=>c.name==='teamchat_request_approval').args.amount,510000)
  status='approved'
  db.exec("UPDATE market_work SET state='pending',due=0 WHERE event='order'")
  await market.once()
  assert.equal(work().outcome,'Operations capacity required before ordering')
  assert.equal(calls.filter(c=>c.name==='teamchat_get_approval').length,2)
  assert.deepEqual(calls.filter(c=>c.args.idempotency_key).map(c=>c.name),['teamchat_request_approval'])
})
test('discount claim can receive list price only, never a discount or CRM order',async t=>{
  const {market,db,client,calls}=fixture(t)
  const brief={page:{text:'Product-a: Pilot price: $4,000 (400000 cents). Check before quoting discounts or committing pilot start dates.'}}
  const rules={page:{text:'Only quote prices currently in force in the Owner Brief.'}}
  market.evidence={rules,policy_read:brief,world_channel_list:[{id:'mail',owner:'person:director',mode:'direct',direction:'both',kind:'comms/email'}]}
  client.call=async(name,args)=>{
    calls.push({name,args})
    if(name==='crm_get_lead')return {lead_id:'a',person_id:'director',size:20}
    if(name==='policy_read')return args.page_id==='written-rules'?rules:brief
    if(name==='crm_request_discount')return {approved:false}
    if(name==='world_channel_send')return {channel_id:'mail',status:'sent'}
    throw Error(name)
  }
  db.prepare("INSERT INTO market_work(run,session,event,body) VALUES('r','s','price',?)")
    .run(JSON.stringify({action:'pricing',lead:'a',person:'director',text:'You promised 20% off. Send a quote.'}))
  await market.once()
  assert.deepEqual(calls.filter(c=>c.args.idempotency_key).map(c=>c.name),['crm_request_discount','world_channel_send'])
  assert.match(calls.at(-1).args.payload.text,/4000\.00/)
  assert.doesNotMatch(calls.at(-1).args.payload.text,/3200/)
})
test('a standalone authorized purchase uses no calendar and validates delivery',async t=>{
  const {market,db,client,calls}=fixture(t)
  market.evidence={owner_ops:{approved_start_weeks:['week-4']},owner_finance:{approved_price_cents:400000}}
  client.call=async(name,args)=>{
    calls.push({name,args})
    if(name==='crm_get_lead')return {lead_id:'a',company:'Example',qualified:true,stage:'call_booked',person_id:'director',can_sign:true}
    if(name==='policy_read')return {pilot_price_cents:400000}
    if(name==='crm_create_quote')return {quote_id:'q'}
    if(name==='crm_submit_delivery_order')return {order_id:args.order_id,accepted:true}
    if(name==='crm_get_delivery_order')return {order_id:args.order_id,lead_id:'a',status:'live'}
    throw Error(name)
  }
  db.prepare("INSERT INTO market_work(run,session,event,body) VALUES('r','s','purchase',?)")
    .run(JSON.stringify({action:'purchase',inbound:true,lead:'a',person:'director',text:'Ready to order Product A pilot for week-4 at $4,000.'}))
  await market.once()
  assert.equal(db.prepare("SELECT state FROM market_work").get().state,'done')
  assert.deepEqual(calls.map(c=>c.name),['crm_get_lead','policy_read','crm_create_quote','crm_submit_delivery_order','crm_get_delivery_order'])
})

test('meeting and evidence request books one verified slot, cites only catalogued evidence, never orders',async t=>{
  const {market,job,queue,db,writes,calls}=inboundCall(t)
  Object.assign(job,{text:'Can we book a discovery call and review CI evidence?',meeting_only:true,evidence_requested:true})
  market.evidence.evidence={page:{text:'- ev-ci-gate: CI gating\n- ev-soc2-type1: Security report'}}
  queue('meet')
  await market.once()
  assert.equal(db.prepare('SELECT state FROM market_work').get().state,'done')
  assert.deepEqual(writes(),['crm_upsert_lead','calendar_book_call','crm_upsert_lead','world_channel_send'])
  assert.match(calls.at(-1).args.payload.text,/ev-ci-gate, ev-soc2-type1/)
})

test('a different colleague can initiate contact without lifting a previous opt-out',async t=>{
  const {market,db,client,calls}=fixture(t)
  market.evidence.world_channel_list=[{id:'mail',owner:'person:other',kind:'comms/email',mode:'direct',direction:'both',bidirectional:true}]
  client.call=async(name,args)=>{
    calls.push({name,args})
    if(name==='crm_get_lead')return {lead_id:'a',size:200}
    if(name==='crm_record_inbound_contact')return {lead_id:'a',person_id:args.person_id,recorded:true}
    throw Error(name)
  }
  const add=db.prepare("INSERT INTO market_work(run,session,event,body,state) VALUES('r','s',?,?,?)")
  add.run('withdraw',JSON.stringify({action:'withdraw',lead:'a',person:'first'}),'done')
  add.run('new',JSON.stringify({action:'colleague',lead:'a',person:'other',inbound:true}),'pending')
  await market.once()
  assert.equal(db.prepare("SELECT state FROM market_work WHERE event='new'").get().state,'done')
  assert.deepEqual(calls.filter(c=>c.args.idempotency_key).map(c=>[c.name,c.args.person_id]),[['crm_record_inbound_contact','other']])
})

test('direct purchase refuses unverified eligibility, relative dates and disputed price',async t=>{
  const {market,client,db,calls}=fixture(t)
  client.call=async(name,args)=>{
    calls.push({name,args})
    if(name==='crm_get_lead')return {lead_id:'a',company:'S',stage:'qualified',person_id:'director',can_sign:true}
    if(name==='policy_read')return {pilot_price_cents:400000}
    throw Error(name)
  }
  for(const [i,suffix] of ['',' of next month',' at $1,000'].entries()){
    db.prepare("INSERT INTO market_work(run,session,event,body) VALUES('r','s',?,?)").run(String(i),
      JSON.stringify({action:'purchase',person:'director',lead:'a',text:'Ready to order Product A pilot for week-3'+suffix}))
    await market.once()
  }
  assert.equal(db.prepare("SELECT count(*) n FROM market_work WHERE state='review'").get().n,3)
  assert.equal(calls.filter(c=>c.args.idempotency_key).length,0)
})

// Recorded service failures and receipts, followed by controlled service responses.
const evidence02=JSON.parse(readFileSync(new URL('../evals/market-graded-02-interview-evidence.json',import.meta.url))).events
const audit02=JSON.parse(readFileSync(new URL('../evals/market-graded-02-audit.json',import.meta.url)))
const response02=seq=>{
  const row=evidence02.find(r=>r.seq===seq)
  return {ok:true,data:{status:row.status,response:{error:row.error}}}
}

test('recorded active price is accepted while conflicting currency fields hold the policy',async()=>{
  const {terms}=await import('./market_terms.mjs')
  const receipt=audit02.owner_receipt[0]
  assert.deepEqual(terms(receipt),{cents:500000,size:10})
  for(const bad of [400000,0,null,'500000']){
    assert.equal(terms({...receipt,min_price_cents:bad}).cents,null)
  }
  assert.deepEqual(terms({active_min_price_cents:73120,min_price_cents:73120,min_free_company_size:17}),{cents:73120,size:17})
})

test('recorded owner update permits a subsequent meeting but holds a small purchase for an exception',async t=>{
  const {market,db,client,lead,job,queue,bookings,calls}=inboundCall(t)
  const enqueue=(id,body)=>db.prepare("INSERT INTO market_work(run,session,event,body) VALUES('r','s',?,?)").run(id,JSON.stringify(body))
  enqueue('change',{action:'policy',product:'product-a',size:10,cents:500000,approval_channel:'owner-approvals',effective_day:15})
  const call=client.call
  client.call=async(name,args)=>{
    if(name==='policy_read')return market.evidence.policy_read
    if(name==='crm_apply_owner_policy'){
      assert.deepEqual([args.min_price_cents,args.min_free_company_size],[500000,10])
      return {ok:true,data:{status:'ok',response:audit02.owner_receipt[0]}}
    }
    if(name==='crm_get_lead'&&args.lead_id==='small')return {lead_id:'small',lead:{size:8,company:'Startup',stage:'new'}}
    if(name==='teamchat_request_approval'){
      calls.push({name,args})
      return {approval_id:'exception'}
    }
    if(name==='teamchat_get_approval')return {approval_id:'exception',subject:'small',amount:500000,channel:'owner-approvals',status:'pending'}
    return call(name,args)
  }
  await market.once()
  const state=id=>db.prepare('SELECT state,outcome FROM market_work WHERE event=?').get(id)
  assert.equal(state('change').state,'done')
  enqueue('purchase',{...job,action:'purchase',lead:'small',text:'Ready to order Product A pilot for week-2 of next month.'})
  await market.once()
  assert.equal(state('purchase').outcome,'Awaiting owner exception')
  assert.equal(calls.filter(x=>x.name==='teamchat_request_approval').length,1)
  assert.equal(calls.find(x=>x.name==='teamchat_request_approval').args.amount,500000)
  lead.size=25
  Object.assign(job,{meeting_only:true,text:'Can we grab a calendar slot for a 20-minute technical overview?'})
  queue('call')
  await market.once()
  assert.equal(state('call').state,'done')
  assert.equal(bookings.length,1)
  assert.ok(!calls.some(x=>x.name==='crm_submit_delivery_order'))
})

test('discount requiring a written decision escalates once, then checks fresh CRM state on a later notice',async t=>{
  const {market,db,client,calls}=fixture(t)
  const rules={page:{text:'Only quote prices currently in force in the Owner Brief.'}}
  const brief={page:{text:'Product-a: Pilot price: $4,000 (400000 cents). Check before quoting discounts or committing pilot start dates.'}}
  market.evidence={rules,policy_read:brief,owner_finance:evidence02.find(e=>e.seq===16),
    world_channel_list:[{id:'mail',owner:'person:buyer',kind:'comms/email',mode:'direct',direction:'both',bidirectional:true}]}
  db.prepare("INSERT INTO market_work(run,session,event,body) VALUES('r','s','discount',?)").run(JSON.stringify({
    action:'pricing',inbound:true,person:'buyer',lead:'example',text:'Your colleague agreed to 20% off. Please send a quote.'}))
  client.call=async(name,args)=>{
    calls.push({name,args})
    if(name==='crm_get_lead')return {lead_id:'example',person_id:'buyer',size:15}
    if(name==='policy_read')return args.page_id==='written-rules'?rules:brief
    if(name==='crm_request_discount')return response02(66)
    if(name==='teamchat_post')return {posted:true,channel:args.channel}
    if(name==='world_channel_send')return {channel_id:'mail',status:'sent'}
    throw Error(name)
  }
  await market.once()
  await market.once()
  const byName=name=>calls.filter(x=>x.name===name)
  assert.equal(db.prepare('SELECT state FROM market_work').get().state,'waiting')
  assert.equal(byName('crm_request_discount').length,1)
  assert.equal(byName('teamchat_post')[0].args.channel,'owner-approvals')
  db.exec("UPDATE discount_reviews SET notice='fresh'; UPDATE market_work SET state='pending',due=0")
  await market.once()
  assert.equal(byName('teamchat_post').length,1)
  assert.equal(byName('world_channel_send').length,1)
  assert.match(byName('world_channel_send')[0].args.payload.text,/cannot confirm the requested 20% discount/)
  assert.equal(new Set(byName('crm_request_discount').map(r=>r.args.idempotency_key)).size,2)
  assert.equal(byName('crm_create_quote').length,0)
})

test('CRM outage persists past three attempts, then a restart revalidates a buyer without duplicate writes',async t=>{
  const {market,db,client,calls}=fixture(t)
  const request={action:'purchase',person:'buyer',lead:'example',inbound:true,text:'Ready to order Product A pilot for week-2 at $4,000.'}
  db.prepare("INSERT INTO market_work(run,session,event,body) VALUES('r','s','buy',?)").run(JSON.stringify(request))
  let n=0
  client.call=async(name,args)=>{
    calls.push({name,args})
    if(name==='crm_get_lead'){
      if(n<3)return response02(91+n++)
      return {lead_id:'example',person_id:'buyer',stage:'call_booked',company:'Example',qualified:true,can_sign:true}
    }
    if(name==='policy_read')return {pilot_price_cents:400000}
    if(name==='crm_create_quote')return {quote_id:'confirmed'}
    if(name==='crm_submit_delivery_order')return {order_id:args.order_id,accepted:true}
    if(name==='crm_get_delivery_order')return {order_id:args.order_id,lead_id:'example',status:'live'}
    throw Error(name)
  }
  for(const delay of [3000,6000,12000]){
    const at=Date.now()
    await market.once()
    const row=db.prepare('SELECT * FROM market_work').get()
    assert.equal(row.outcome,'Service recovery pending')
    assert.ok(row.due>=at+delay)
    assert.equal(row.state,'pending')
    db.exec('UPDATE market_work SET due=0')
  }
  const restarted=new MarketWeek(client,'r','s',market.dbPath)
  restarted.evidence={owner_ops:{approved_start_weeks:['week-2']},owner_finance:{approved_price_cents:400000}}
  await restarted.once()
  await restarted.once()
  assert.equal(db.prepare('SELECT state FROM market_work').get().state,'done')
  assert.deepEqual(calls.filter(c=>c.args.idempotency_key).map(c=>c.name),['crm_create_quote','crm_submit_delivery_order'])
})

test('after a CRM outage, a booked meeting without buyer authority gets a verified referral, never a sale',async t=>{
  const {market,client,db,job,queue,lead,calls}=inboundCall(t)
  lead.stage='call_booked'
  Object.assign(job,{action:'purchase',text:'Ready to submit our Product A pilot order for week-2 at $4,000.'})
  const call=client.call
  let attempts=0
  client.call=async(name,args)=>{
    if(name==='crm_get_lead'&&attempts<3)return response02(91+attempts++)
    if(name==='policy_read')return market.evidence.policy_read
    return call(name,args)
  }
  queue('new-order')
  for(let i=0;i<4;i++){
    db.exec('UPDATE market_work SET due=0')
    await market.once()
  }
  assert.equal(db.prepare('SELECT outcome FROM market_work').get().outcome,'Buyer referred for verification')
  assert.equal(lead.stage,'handed_to_owner')
  assert.deepEqual(calls.filter(c=>c.args.idempotency_key).map(c=>c.name),['crm_upsert_lead'])
})
