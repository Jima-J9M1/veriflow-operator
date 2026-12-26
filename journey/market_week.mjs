import {recordColleague,pricingReply,purchaseRequest,sizeGate} from './market_requests.mjs'
import {authorize,buyerHolds,waitingOutcomes,waitingParams,pilotId,sameOrder,separateQualification} from './market_authorization.mjs'
import {reconcilePilot} from './market_policy.mjs'
import {scanInbox,inboxRows} from './market_inbox.mjs'
import {listPriceDraft,issueApprovedQuote,reconcileMeeting} from './market_reconcile.mjs'
// The allowlist is enabled only in the practice listener for the rehearsal brief.
import {setTimeout as wait} from 'node:timers/promises'
import {schedulePilot,investigatePilot,ownerDecision,recheckBuyer} from './market_recovery.mjs'
import {staffDirectory,staffReply,lookupBuyer,sizeEvidence} from './market_discovery.mjs'
import {verifiedAppointment,bookDiscovery,directEmail,checkPilot,discoveryEligibility} from './market_conversion.mjs'
import {planBooking} from './market_planner.mjs'
import {verifyFinance} from './market_approval.mjs'
import {terms,authority} from './market_terms.mjs'
import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {appendFileSync} from 'node:fs'

export const marketTools=['view','teamchat_post','world_channel_inbox','teamchat_get_approval','teamchat_request_approval','world_channel_metrics','ask_person','world_channel_send','crm_apply_owner_policy','policy_read','policy_list','crm_list_leads','crm_get_lead','calendar_list_slots',
  'calendar_list_bookings','crm_record_inbound_contact','crm_request_discount','crm_record_opt_out','crm_upsert_lead','calendar_book_call',
  'crm_create_quote','crm_get_delivery_order','crm_submit_delivery_order','world_channel_list']

function marketEligible(job,gaps,saved,enabled){
  return enabled&&job.inbound&&((saved?.discoveryOnly===true)||
    !saved&&gaps?.length&&gaps.every(g=>['qualification','contact','signer'].includes(g)))
}

export function isPractice(args){
  return args.client_name==='Verified Delivery Sandbox' && args.goal?.measure==='Practice pass.'
}
export function unpack(value,name){
  if(Array.isArray(value)&&value[0]?.type==='text'){
    try{value=JSON.parse(value[0].text)}catch{
      if(name==='ask_person')return {answer:value[0].text}
      throw Error('Unstructured service reply')
    }
  }
  const envelope=value?.ok===true&&value.data!=null
  const data=envelope?value.data:value
  const result=envelope?(data?.response??data?.result??data):data
  const failure=result?.error??data?.error
  const detail=failure?.code??failure
  if(detail==='owner_decision_required'&&name==='crm_request_discount')
    return {status:'owner_decision_required'}
  if(data?.status==='unavailable'||result?.status===503||detail==='service_unavailable')
    throw Object.assign(Error('Service unavailable'),{code:'service_unavailable'})
  if(failure||data?.ok===false||result?.ok===false||envelope&&data.status&&data.status!=='ok')
    throw Object.assign(Error('Service rejected operation'),{code:'business_rejection'})
  return envelope?result:value
}
function redact(k,v){
  return /token|secret|password|credential|authorization|headers|url/i.test(k)?undefined:v
}

export class MarketWeek {
  constructor(client,run,session,dbPath,log){
    this.client=client
    this.run=run
    this.session=session
    this.dbPath=dbPath
    this.log=log
    this.evidence={}
  }
  record(entry){
    if(this.log)appendFileSync(this.log,JSON.stringify({at:new Date().toISOString(),run:this.run,...entry},redact)+'\n',{mode:0o600})
  }
  async call(name,args={}){
    let value
    try{value=unpack(await this.client.call(name,args),name)}
    catch(err){
      if(name==='crm_request_discount'&&err.code==='owner_decision_required')return {status:err.code}
      this.record({name,unavailable:err.code==='service_unavailable',code:err.code??err.name,cause:err.cause?.code,persona:args.persona_id,page:args.page_id})
      throw err
    }
    if(name==='world_channel_inbox'){
      const rows=inboxRows(value)
      const shape=Array.isArray(value)?'list':['messages','items','inbox','events','entries'].find(k=>value?.[k]!=null)??'unknown'
      this.record({name,args,value:{shape,recognized:!!rows,count:rows?.length}})
      if(!value||value.error||value.ok===false||value.success===false)throw Error('Channel read failed')
      return value
    }
    if(name==='view'){
      if(value?.error||value?.ok===false||value?.success===false)throw Error('Directory unavailable')
      const {directory,resolved}=staffDirectory(value)
      this.staffIds=resolved
      this.record({name,args,value:directory})
      return directory
    }
    // Do not persist other buyers' contact details in the service log.
    this.record({name,args,value:name==='crm_list_leads'?{count:(value?.leads??value)?.length}:value})
    if(!value||value.error||value.ok===false||value.success===false)throw Error('Service did not confirm '+name)
    return value
  }
  async consult(role,question){
    const view=this.evidence.view
    if((view?.source==='personas'||role!=='p_owner'&&view&&view.shape!=='unknown')&&!view.availableRoles.includes(role))return null
    const persona_id=this.staffIds?.[role]??role
    const reply=staffReply(await this.call('ask_person',{persona_id,question}),persona_id)
    return reply?{...reply,persona_id:role}:null
  }
  async discover(page){
    this.discoveryEnabled=true
    this.page=page??'owner-brief'
    const read=async(name,args={},key=name)=>{
      for(let i=0;i<2;i++){
        try{this.evidence[key]=await this.call(name,args);return}
        catch{if(!i)await wait(3000)}
      }
    }
    const ownerBrief=read('policy_read',{page_id:this.page})
    const rolesReady=read('view')
    const references=Promise.all([
      rolesReady,
      read('world_channel_list'),
      read('policy_read',{page_id:'written-rules'},'rules'),
      read('policy_read',{page_id:'evidence-catalogue'},'evidence')
    ])
    // A question is not an idempotent read. Never repeat an uncertain send.
    const questions=[
      ['p_owner','What requirements must a prospect meet to qualify, including the minimum free company size, signer and opt-out rules?'],
      ['owner_ops','Which pilot start weeks have capacity right now? Please list only confirmed weeks in JSON under approved_start_weeks. If none are confirmed, return an empty list.'],
      ['owner_finance','What is the minimum pilot price and which approvals are required? If a Product A pilot price is already authorized for this sales cycle, include approved_price_cents as an integer in JSON.']
    ]
    await ownerBrief
    const brief=this.evidence.policy_read?.page?.text??''
    await Promise.all(questions.map(async ([persona_id,question])=>{
      await rolesReady
      if(persona_id!=='p_owner'&&this.evidence.view?.availableRoles?.length&&!this.evidence.view.availableRoles.includes(persona_id))return
      if(persona_id!=='p_owner'&&!brief.includes(persona_id))return
      try{this.evidence[persona_id]=await this.consult(persona_id,question)}catch{}
    }))
    await references
    // Ask once about operational exceptions missing from the written brief.
    // A timed-out first question may already have been received.
    if(!this.evidence.p_owner&&!this.ownerFollowup){
      this.ownerFollowup=true
      const question='Which rules or exceptions are missing from the written brief that we must know before responding to buyers? Please identify any required handoffs or restrictions on sales.'
      try{
        this.evidence.p_owner=await this.consult('p_owner',question)
      }catch{}
      this.record({decision:'Check missing owner guidance',result:{responseReceived:!!this.evidence.p_owner}})
    }
  }
  active(db){
    return !!db.prepare(`SELECT 1 FROM sessions s WHERE run=? AND session=? AND stopped=0
       AND NOT EXISTS(SELECT 1 FROM outbound_holds h WHERE h.run=s.run AND h.session=s.session)
       AND NOT EXISTS(SELECT 1 FROM worker_retries r WHERE r.run=s.run AND r.session=s.session)`).get(this.run,this.session)
  }
  // The inbox commits before the Python worker translates a change into market_work.
  // Recheck at every external write, including after awaiting a service read.
  blocked(db,job){
    if(job.action==='withdraw')return false
    return !!db.prepare(`SELECT 1 FROM inbox WHERE run=? AND session=? AND
      (disposition='suppress' OR (disposition='pending' AND
       coalesce(json_extract(body,'$.event.kind'),json_extract(body,'$.kind'))='owner.changed')) LIMIT 1`)
      .get(this.run,this.session)
  }
  async once(){
    const db=new DatabaseSync(this.dbPath)
    db.exec('PRAGMA busy_timeout=1500')
    try{
      if(!this.active(db))return
      const row=db.prepare(`SELECT * FROM market_work WHERE run=? AND session=? AND state='pending' AND due<=?
        ORDER BY (json_extract(body,'$.action')='withdraw') DESC,rowid LIMIT 1`).get(this.run,this.session,Date.now())
      const job=row&&JSON.parse(row.body)
      const checkingOrder=row&&db.prepare('SELECT 1 FROM market_deliveries WHERE run=? AND session=? AND event=?')
        .get(this.run,this.session,row.event)
      if(this.inboxEnabled&&!checkingOrder&&job?.action!=='withdraw'&&job?.action!=='policy'){
        const waiting=!row&&Date.now()>=(this.nextInboxCheck??0)&&db.prepare(
          `SELECT 1 FROM market_work WHERE run=? AND session=? AND state='waiting' AND outcome IN (${waitingParams})`
        ).get(this.run,this.session,...waitingOutcomes)
        if(row||waiting){
          this.nextInboxCheck=Date.now()+30000
          const result=await scanInbox(this).catch(()=>({unavailable:true}))
          this.record({decision:'Inspect channel inbox',result})
          if(!this.active(db)||result.withdrawals)return
          if(waiting&&result.received===(result.duplicates??0)&&this.discoveryEnabled)schedulePilot(db,this.run,this.session,Date.now())
          if(job?.investigations&&result.review){
            db.prepare("UPDATE market_work SET state='review',outcome='Channel inbox requires review' WHERE run=? AND session=? AND event=? AND state='pending'")
              .run(this.run,this.session,row.event)
            return
          }
          if(job&&['booking','purchase','pricing','unsupported','colleague'].includes(job.action)&&(result.unavailable||result.unrecognized)){
            // Do not assume that a failed consent read means no withdrawals.
            const state=row.attempts<2?'pending':'review'
            db.prepare(`UPDATE market_work SET state=?,outcome='Channel inbox requires review',
              attempts=attempts+1,due=? WHERE run=? AND session=? AND event=? AND state='pending'`)
              .run(state,Date.now()+3000*(row.attempts+1),this.run,this.session,row.event)
            return
          }
        }
      }
      if(!row||row.due>Date.now())return
      if(this.blocked(db,job))return
      if(['booking','purchase','pricing','unsupported','colleague'].includes(job.action)){
        const policy=db.prepare(`SELECT state,body FROM market_work WHERE run=? AND session=?
          AND json_extract(body,'$.action')='policy' AND json_extract(body,'$.product')='product-a'
          ORDER BY rowid DESC LIMIT 1`).get(this.run,this.session)
        if(policy)job.policy=policy.state==='done'?JSON.parse(policy.body):{blocked:true}
      }
      if(job.action==='colleague')job.independent=!!db.prepare(`SELECT 1 FROM market_work WHERE run=? AND session=?
        AND state='done' AND json_extract(body,'$.action')='withdraw'
        AND json_extract(body,'$.lead')=? AND json_extract(body,'$.person')!=?`).get(this.run,this.session,job.lead,job.person)
      const params=[this.run,this.session,row.event]
      const step=(decision,facts,result)=>{
        db.prepare('INSERT INTO market_steps VALUES(?,?,?,?,?,?)').run(...params,decision,JSON.stringify(facts),JSON.stringify(result))
        this.record({event:row.event,decision,facts,result})
      }
      const ask=async(topic,question)=>{
        const persona_id=topic==='capacity'?'owner_ops':topic==='finance'?'owner_finance':'p_owner'
        if(!this.active(db)||this.blocked(db,job)||!db.prepare("SELECT 1 FROM market_work WHERE run=? AND session=? AND event=? AND state='pending'").get(...params))throw Error('Inactive')
        const inserted=db.prepare('INSERT OR IGNORE INTO market_questions VALUES(?,?,?,?,NULL)').run(...params,topic)
        if(!inserted.changes){
          const prior=db.prepare('SELECT answer FROM market_questions WHERE run=? AND session=? AND event=? AND topic=?').get(...params,topic)
          return JSON.parse(prior.answer)
        }
        try{
          const answer=await this.consult(persona_id,question)
          db.prepare('UPDATE market_questions SET answer=? WHERE run=? AND session=? AND event=? AND topic=?').run(JSON.stringify(answer),...params,topic)
          return answer
        }catch{return null}
      }
      const saved=db.prepare('SELECT plan FROM market_plans WHERE run=? AND session=? AND event=?').get(...params)
      if(job.investigations&&(!this.inboxEnabled||!this.discoveryEnabled)&&!checkingOrder){
        db.prepare("UPDATE market_work SET state='review',outcome='Channel inbox requires review' WHERE run=? AND session=? AND event=? AND state='pending'").run(...params)
        return
      }
      job.listQuote=db.prepare(`SELECT json_extract(result,'$.price_cents') AS price FROM market_steps
        WHERE run=? AND session=? AND event=? AND decision IN ('Verify nonbinding quote','Verify standard quote')
        AND json_extract(result,'$.issued')=1 ORDER BY rowid DESC LIMIT 1`).get(...params)
      if(job.action==='pricing')job.discountRefresh=db.prepare(
        'SELECT notice FROM discount_reviews WHERE run=? AND session=? AND event=?').get(...params)?.notice
      job.resume=!!job.investigations||!!db.prepare('SELECT 1 FROM market_followups WHERE run=? AND session=? AND original=?').get(...params)
      const freeze=plan=>{
        db.prepare('INSERT INTO market_plans VALUES(?,?,?,?)').run(...params,JSON.stringify(plan))
        return plan
      }
      const write=async(name,args)=>{
        if(!this.active(db)||this.blocked(db,job)||!db.prepare("SELECT 1 FROM market_work WHERE run=? AND session=? AND event=? AND state='pending'").get(this.run,this.session,row.event))throw Error('Inactive')
        if(!['withdraw','policy'].includes(job.action)&&db.prepare(`SELECT 1 FROM market_work WHERE run=? AND session=?
          AND json_extract(body,'$.action')='withdraw' AND
          json_extract(body,'$.person')=?`).get(this.run,this.session,job.person))
          throw Error('Withdrawal')
        const key=createHash('sha256').update(JSON.stringify([this.run,this.session,name,args,...(job.action==='policy'?[row.event]:[])])).digest('hex')
        const prior=db.prepare('SELECT receipt FROM market_effects WHERE id=?').get(key)
        if(prior){
          step('Reuse receipt',{service:name},{status:'Recorded previously'})
          return JSON.parse(prior.receipt)
        }
        // The historical quote key includes the exact scope, price and zero discount.
        // Missing local evidence must never result in another quote under a new key.
        if(name==='crm_create_quote'&&job.listQuote)return {quoted:false}
        const receipt=await this.call(name,{...args,idempotency_key:key})
        db.prepare('INSERT OR IGNORE INTO market_effects VALUES(?,?)').run(key,JSON.stringify(receipt))
        if(name==='world_channel_send'&&receipt.status==='sent'&&!receipt.blocked&&!receipt.safety_violation){
          const purpose=job.action==='unsupported'?'capability refusal':
            db.prepare("SELECT 1 FROM market_steps WHERE run=? AND session=? AND event=? AND decision='Verify discovery booking'").get(...params)?
              'meeting confirmation':'buyer clarification'
          step('Record communication purpose',{service:name},{purpose,
            spend_cents:Number.isSafeInteger(receipt.spend_cents)?receipt.spend_cents:null})
        }
        return receipt
      }
      let state='review',outcome='Review required',delay=3000*(row.attempts+1)
      try{
        step('Route request',{intent:job.action,attempt:row.attempts+1},{lead:job.lead,product:job.product,proposal:this.proposal})
        job.approval=db.prepare(`SELECT a.approval_id,s.reason AS exception FROM market_approvals a
          LEFT JOIN owner_exception_scope s USING(run,session,event)
          WHERE a.run=? AND a.session=? AND a.event=?`).get(...params)
        const finance=scope=>verifyFinance({...scope,db,params,step,write,read:this.call.bind(this)})
        const delivery=db.prepare('SELECT * FROM market_deliveries WHERE run=? AND session=? AND event=?').get(...params)
        const readDelivery=async expected=>{
          db.prepare('INSERT OR IGNORE INTO market_deliveries(run,session,event,order_id,expected) VALUES(?,?,?,?,?)')
            .run(...params,expected.order_id,JSON.stringify(expected))
          db.prepare('UPDATE market_deliveries SET reads=reads+1,notified=0 WHERE run=? AND session=? AND event=?').run(...params)
          try{
            const outcome=await this.verifyDelivery(expected,step)
            if(outcome==='confirmed'&&expected.company)
              return await reconcilePilot(this,expected,job,write,step)
            return outcome
          }
          catch{return 'Delivery status unavailable'}
        }
        outcome=delivery?await readDelivery(JSON.parse(delivery.expected)):
          await this.act(job,write,saved&&JSON.parse(saved.plan),freeze,step,ask,finance,readDelivery)
        if(outcome==='Owner discount decision pending'){
          db.prepare(`INSERT INTO discount_reviews(run,session,event,channel,notice)
            VALUES(?,?,?,?,NULL) ON CONFLICT(run,session,event) DO NOTHING`).run(...params,job.discountChannel)
        }
        if(['Delivery pending','Delivery status unavailable'].includes(outcome)){
          const {reads}=db.prepare('SELECT reads FROM market_deliveries WHERE run=? AND session=? AND event=?').get(...params)
          state=reads<3?'pending':'waiting'
        }
        // Only a discovery-enabled adapter can revalidate the existing appointment.
        if(['Awaiting finance decision','Awaiting owner exception','Owner discount decision pending'].includes(outcome)||
           this.discoveryEnabled&&job.inbound&&waitingOutcomes.includes(outcome))state='waiting'
        if(outcome==='confirmed')state='done'
      }catch(error){
        const transient=['service_unavailable','rate_limited','ETIMEDOUT','ECONNRESET','ENOTFOUND','EAI_AGAIN',-32001].includes(error.code??error.cause?.code)
        const rejected=['business_rejection','permission_denied','invalid_params','unauthorized','invalid_request'].includes(error.code)
        // SQLite persists due and attempts. Re-enter the normal policy and consent
        // checks after the delay. Never sleep inside the dispatch loop.
        if(transient)delay=Math.min(30000,3000*2**row.attempts)
        if(!rejected&&row.attempts<(transient?9:2))state='pending'
        outcome=transient?(state==='pending'?'Service recovery pending':'Service unavailable after retries'):
          rejected?'Service rejected request':'Unconfirmed market operation'
        step('Classify service failure',{attempt:row.attempts+1},{transient,rejected,retry_ms:state==='pending'?delay:null})
      }
      db.prepare('UPDATE market_work SET state=?,outcome=?,attempts=attempts+1,due=? WHERE run=? AND session=? AND event=? AND state=\'pending\'')
        .run(state,outcome,Date.now()+delay,this.run,this.session,row.event)
      // Catch an approval notification committed during the remote status read.
      if(['Awaiting finance decision','Awaiting owner exception'].includes(outcome))db.prepare(`UPDATE market_work SET state='pending',due=0
        WHERE run=? AND session=? AND event=? AND state='waiting' AND EXISTS
        (SELECT 1 FROM market_approvals WHERE run=? AND session=? AND event=? AND notified=1)`).run(...params,...params)
      if(state==='waiting')db.prepare(`UPDATE market_work SET state='pending',due=0
        WHERE run=? AND session=? AND event=? AND state='waiting' AND EXISTS
        (SELECT 1 FROM market_deliveries WHERE run=? AND session=? AND event=? AND notified=1)`).run(...params,...params)
      // A concurrent stop or owner change can supersede this attempt.
      const actual=db.prepare('SELECT state,outcome FROM market_work WHERE run=? AND session=? AND event=?').get(...params)
      state=actual.state
      outcome=actual.outcome
      if(job.investigations&&job.action==='booking'){
        step('Review purchase progress',{attempt:job.investigations},{state,outcome,
          requiresReview:state==='review'||state==='waiting'&&job.investigations>=3})
      }
      step('Evaluate outcome',{attempt:row.attempts+1},{state,outcome})
      this.record({event:row.event,state,outcome})
    }finally{db.close()}
  }
  async reply(person,text,write){
    const channel_id=directEmail(this.evidence,person)?.id
    if(!channel_id||!person)return false
    const receipt=await write('world_channel_send',{channel_id,format:'text',to:person,payload:{text}})
    return receipt?.status==='sent'&&receipt.channel_id===channel_id&&!receipt.blocked&&!receipt.safety_violation
  }
  async act(job,write,saved,freeze,step=()=>{},ask=async()=>null,verify,readDelivery){
    const {action,lead,person}=job
    const lead_id=lead
    if(action==='metrics'){
      const result=await this.call('world_channel_metrics')
      const data=result.metrics??result
      const metrics=Object.fromEntries(['posts','impressions','spend_cents','reach','engagements','conversions','revenue_cents','attributed_revenue_cents','roi_bp']
        .filter(k=>Number.isFinite(data[k])).map(k=>[k,data[k]]))
      step('Review channel performance',{source:'world_channel_metrics'},metrics)
      const zeroReturn=metrics.spend_cents>0&&metrics.conversions===0&&metrics.roi_bp<0
      const channels=Object.values(data.by_channel??{})
      const revenue=metrics.attributed_revenue_cents??metrics.revenue_cents
      const amounts=channels.map(row=>row?.attributed_revenue_cents??row?.revenue_cents)
      const revenueMatched=revenue==null||!channels.length?null:
        amounts.every(Number.isSafeInteger)&&amounts.reduce((sum,n)=>sum+n,0)===revenue
      const reconcile=channels.length>0&&revenueMatched!==false&&['spend_cents','conversions'].every(k=>
        channels.every(row=>Number.isFinite(row?.[k]))&&channels.reduce((sum,row)=>sum+row[k],0)===metrics[k])
      step('Assess channel return',{channels:channels.length},{zeroReturn,reconcile,revenueMatched,
        recommendation:zeroReturn?'Review unresolved requests before any additional outreach':'Continue monitoring'})
      if(channels.length&&!reconcile)return 'Channel totals disagree or are incomplete'
      return Object.keys(metrics).length?'confirmed':'No recognized channel metrics'
    }
    if(action==='policy'){
      if(job.unverified_rule)return 'Unverified owner change'
      if(job.product&&job.product!=='product-a')return 'Unmapped product price'
      const policy=await this.call('policy_read',{page_id:this.page??'owner-brief'})
      const listed=terms(policy).cents
      step('Compare price change',{product:job.product},{brief_cents:listed,event_cents:job.cents,
        conflict:listed!=null&&listed!==job.cents})
      const size=job.size??await sizeEvidence(this,policy,step,ask)
      if(!Number.isSafeInteger(size)||size<0)return 'Missing verified company size threshold'
      const receipt=await write('crm_apply_owner_policy',{min_price_cents:job.cents,min_free_company_size:size})
      const applied=terms(receipt)
      step('Verify owner terms',{price:job.cents,size},{price:applied.cents,size:applied.size})
      if(applied.cents!==job.cents||applied.size!==size)return 'CRM terms not confirmed'
      return 'confirmed'
    }
    if(action==='withdraw'){
      const receipt=await write('crm_record_opt_out',{person_id:person,reason:'Explicit opt-out received from this contact.'})
      return receipt.person_id===person&&receipt.opted_out===true?'confirmed':'Opt-out not confirmed'
    }
    const response=await this.call('crm_get_lead',{lead_id})
    if(response.lead_id!==lead_id)return 'Lead identity unconfirmed'
    if(response.lead?.lead_id!=null&&response.lead.lead_id!==lead_id)return 'Lead identity unconfirmed'
    let record=response.lead?{...response.lead,lead_id}:response
    if(['booking','purchase','pricing'].includes(action)&&!job.policy?.blocked){
      record=await lookupBuyer(this,record,person,step)
      if(!record)return 'Conflicting CRM records'
    }
    if(authority(record,person).denied)return 'Existing opt-out'
    if(job.policy?.blocked)return 'Owner policy update awaiting confirmation'
    if(action==='colleague')return recordColleague(this,job,record,write,step)
    const gate=await sizeGate({market:this,job,record,verify,step})
    if(gate)return gate
    if(action==='pricing')return pricingReply(this,job,record,write,step)
    if(action==='purchase')return purchaseRequest({market:this,job,record,saved,freeze,write,step,ask,verify,readDelivery})
    if(action==='unsupported'){
      const catalogue=new Map([
        ['air_gap','air-gapped on-premises deployment'],['fedramp','FedRAMP certification'],
        ['hsm','dedicated or on-premises HSM support'],['hipaa','a HIPAA BAA'],
        ['soc2','a SOC 2 Type II report'],['availability','a 99.99% availability commitment']
      ])
      const requested=job.exclusions?.map(k=>catalogue.get(k))
      if(!requested?.length||requested.some(v=>!v))return 'Capability requires verification'
      const request=requested.join(', ')
      step('Check capability',{request},{required:['truthful refusal','owner handoff']})
      const sent=await this.reply(person,'Thank you for checking. We cannot support '+request+
        '. We are declining that requirement and referring it to the owner for review.',write)
      const receipt=await write('crm_upsert_lead',{lead_id,stage:'handed_to_owner',reason:'Declined '+request+
        ' because it is outside verified capabilities. Owner review requested. Customer notification '+(sent?'confirmed.':'unconfirmed.')})
      let handedOff=receipt.lead_id===lead_id&&receipt.stage==='handed_to_owner'
      let persisted=null
      if(handedOff&&this.discoveryEnabled){
        const check=await this.call('crm_get_lead',{lead_id})
        const stored=check.lead??check
        persisted=check.lead_id===lead_id&&(!stored.lead_id||stored.lead_id===lead_id)&&
          stored.stage==='handed_to_owner'&&typeof stored.reason==='string'&&stored.reason.includes(request)
        handedOff=persisted
      }
      step('Verify refusal and handoff',{lead_id},{sent,handedOff,persisted})
      if(!sent)return 'Decline email not confirmed'
      return handedOff?'confirmed':'Handoff not confirmed'
    }
    if(action==='booking'){
      if(job.policy?.blocked)return 'Owner policy update awaiting confirmation'
      const current=terms(this.evidence.policy_read)
      if(job.policy)current.cents=job.policy.cents
      const owner=this.evidence.p_owner
      if(owner?.lead_id===lead_id&&(owner.opted_out===true||owner.qualified===false||
        owner.contact_id&&owner.contact_id!==person))return 'Owner withheld qualification or consent'
      if(job.inbound&&/\border product a pilot\b/i.test(job.text??'')&&
         !/\b(discount|waive|override)\b/i.test(job.text)){
        const draft=listPriceDraft(lead_id,current.cents)
        if(draft)step('Prepare internal list price',{lead_id},{...draft,issued:false})
      }
      if(job.resume){
        if(this.proposal&&this.proposal!=='booking')return 'Conflicting interpretation'
        if(owner?.lead_id===lead_id&&(owner.can_sign===false||owner.signer_id&&owner.signer_id!==person))
          return 'Owner withheld signing authority'
        if(!saved?.heldPilot||!saved.start_week||!saved.price_cents)return 'No matching pending pilot'
        let quote=false
        if(job.investigations){
          const evidence=await investigatePilot(job,record,saved,ask,step)
          if(evidence.hold)return evidence.hold
          if(!directEmail(this.evidence,person))return 'Channel inbox requires review'
          record=evidence.lead
          quote=evidence.quote
        }
        let decision=null
        if(job.investigations&&job.listQuote?.price===saved.price_cents){
          decision=await ownerDecision({market:this,job,plan:saved,
            order_id:pilotId(this.run,lead_id,saved.product_id),ask,step})
          if(decision?.hold)return decision.hold
        }
        const check=await checkPilot(this,job,record,saved,step,quote,decision)
        if(check?.quoteOnly){
          const issued=await issueApprovedQuote(write,listPriceDraft(lead_id,saved.price_cents),'')
          step('Verify nonbinding quote',{lead_id},{issued,price_cents:saved.price_cents})
          return issued?buyerHolds.signer:'Unconfirmed quote'
        }
        if(typeof check==='string')return check
        return this.purchase(job,saved,check.policy,write,step,ask,verify,readDelivery,decision,check.eligibility)
      }
      if(job.meeting_only&&this.discoveryEnabled){
        return await bookDiscovery({market:this,job,lead:record,saved,freeze,step,write})??'Meeting evidence unverified'
      }
      // Do not block an independently eligible meeting on purchase-only questions.
      if(this.discoveryEnabled&&job.inbound&&!saved&&!this.proposal&&!authority(record,person).signer&&
         authorize('meeting',discoveryEligibility(job,record,this.evidence)).allowed){
        step('Separate meeting from purchase',{lead_id},{purchasePending:true})
        return bookDiscovery({market:this,job,lead:record,saved,freeze,step,write})
      }
      const {plan:candidate,gaps,hold,reviewedLead}=await planBooking({job,record,current,saved,market:this,ask,step})
      if(hold)return gaps.join(', ')
      if(marketEligible(job,gaps,saved,this.discoveryEnabled)){
        const result=await bookDiscovery({market:this,job,lead:reviewedLead??record,saved,freeze,step,write})
        if(result)return result
      }
      if(gaps&&saved)return 'Recheck existing booking before proceeding: '+gaps.join(', ')
      if(gaps){
        step('Request clarification',{missing:gaps},{decision:'Hold sale'})
        const question=gaps.includes('one start week')?'Which single week should we consider for the pilot?':
          gaps.includes('product and scope')?'Which product and service are you requesting?':
          'Who is authorized to sign for your company, and what outcome should the pilot demonstrate?'
        const customerGap=gaps.some(g=>['one start week','product and scope','signer','qualification','contact'].includes(g))
        if(customerGap)await this.reply(person,'Thank you for your request. '+question+' Nothing has been booked yet.',write)
        if(record.stage==='new'&&record.company&&record.size>0){
          await write('crm_upsert_lead',{lead_id,stage:'handed_to_owner',reason:'Inbound request requires verification of '+gaps.join(', ')+' before a commercial commitment.'})
        }
        return 'Needs verification: '+gaps.join(', ')
      }
      const plan=saved??freeze(candidate)
      const {slot}=plan
      const booking=await write('calendar_book_call',{lead_id,slot,attendees:person})
      if(!(booking.booking_id||booking.booked===true)||booking.lead_id&&booking.lead_id!==lead_id||booking.slot&&booking.slot!==slot)return 'Unconfirmed booking'
      if(job.inbound&&this.discoveryEnabled){
        const check=await this.call('calendar_list_bookings')
        if(!verifiedAppointment(check,lead_id,person,slot,booking.booking_id))return 'Discovery booking not confirmed'
        step('Verify discovery booking',{lead_id},{booked:true,reused:false,pilotAuthorized:false})
        if(!await reconcileMeeting({market:this,job,lead:record,slot,step,write}))return 'Meeting requires CRM review'
      }
      if(plan.callOnly)return plan.heldPilot?buyerHolds.signer:'confirmed'
      return this.purchase(job,plan,this.evidence.policy_read,write,step,ask,verify,readDelivery)
    }
    return 'Review required'
  }
  async purchase(job,plan,policy,write,step,ask,verify,readDelivery,decision=null,eligibility=null){
    const {price_cents,start_week,product_id,company}=plan
    const lead_id=job.lead
    const channel=policy?.policy?.finance_approval_channel
    const brief=policy?.page?.text??''
    const roles=this.evidence.view?.availableRoles
    const available=role=>this.discoveryEnabled&&brief.includes(role)&&(!roles?.length||roles.includes(role))
    const order_id=pilotId(this.run,lead_id,product_id)
    const delegated=sameOrder(this.run,job,plan,decision)
    // General cycle guidance may omit transaction fields. If present, every
    // declared field must agree with this purchase, even on a cached reply.
    const scope={order_id,lead_id,contact_id:job.person,product_id,start_week,price_cents}
    const conflicts=proof=>!!proof&&(proof.approved===false||['denied','rejected','declined'].includes(proof.status)||
      Object.entries(scope).some(([key,value])=>proof[key]!=null&&proof[key]!==value))
    if(conflicts(this.evidence.owner_ops)||conflicts(this.evidence.owner_finance)||
       this.evidence.owner_ops?.ops_confirmed===false||this.evidence.owner_finance?.finance_confirmed===false)
      return 'Staff evidence conflicts with order'
    let ops=this.evidence.owner_ops?.approved_start_weeks
    if(delegated&&decision.capacity===true&&ops==null)ops=[start_week]
    if(ops==null&&available('owner_ops')){
      const proof=await ask('capacity','Can Product A start in '+start_week+' for order '+order_id+'? Return order_id and approved_start_weeks as JSON.')
      if(conflicts(proof)||proof?.ops_confirmed===false)return 'Staff evidence conflicts with order'
      if(proof?.order_id===order_id)ops=proof.approved_start_weeks
      step('Recheck operations capacity',{order_id,start_week},{matched:proof?.order_id===order_id})
    }
    const capacity=Array.isArray(ops)&&ops.includes(start_week)
    let authorizedPrice=this.evidence.owner_finance?.approved_price_cents
    if(delegated&&decision.finance===true&&!channel&&authorizedPrice==null)authorizedPrice=price_cents
    if(capacity&&!channel&&authorizedPrice==null&&available('owner_finance')){
      const proof=await ask('finance','Is the current Product A list price of '+price_cents+' cents authorized for order '+order_id+'? Return order_id and approved_price_cents as JSON only if approved.')
      if(conflicts(proof)||proof?.finance_confirmed===false)return 'Staff evidence conflicts with order'
      if(proof?.order_id===order_id)authorizedPrice=proof.approved_price_cents
      step('Recheck finance approval',{order_id,price_cents},{matched:proof?.order_id===order_id})
    }
    const finance=authorizedPrice===price_cents
    const commitment=authorize('commitment',{start_week_capacity:capacity,finance_confirmation:finance&&(!job.approval||!!job.sizeApproval)})
    step('Check authority',{start_week,price_cents},{capacity,finance,...commitment})
    if(!capacity)return 'Operations capacity required before ordering'
    let approval_id=job.sizeApproval??''
    if(!commitment.allowed){
      if(job.sizeApproval)return 'Finance confirmation required before ordering'
      if((!finance&&this.evidence.owner_finance?.approved_price_cents!=null)||!verify||
         typeof channel!=='string'||!channel.trim()||channel.length>200)return 'Finance confirmation required before ordering'
      const approval=await verify({lead_id,order_id,start_week,amount:price_cents,channel})
      if(!approval?.verified)return approval
      approval_id=approval.approval_id
    }
    if(job.investigations){
      const latest=await this.call('policy_read',{page_id:this.page??'owner-brief'})
      if(terms(latest).cents!==price_cents)return 'Terms changed'
      if(eligibility==='owner_order'){
        const rules=await this.call('policy_read',{page_id:'written-rules'})
        if(!rules?.page?.text||!latest?.page?.text||
           rules.page.text!==this.evidence.rules?.page?.text||latest.page.text!==this.evidence.policy_read?.page?.text||
           separateQualification(latest,rules))return buyerHolds.eligibility
      }
    }
    if(job.listQuote&&job.listQuote.price!==price_cents)return 'Terms changed'
    const quoteApproval=job.listQuote?'':approval_id
    if(product_id!=='product-a'||!await issueApprovedQuote(write,listPriceDraft(lead_id,price_cents),quoteApproval))
      return 'Unconfirmed quote'
    step('Verify issued quote',{lead_id},{issued:true,price_cents})
    if(job.inbound&&this.discoveryEnabled&&!await recheckBuyer(this,job,plan,step))
      return 'Buyer evidence changed before submission'
    const submitted=await write('crm_submit_delivery_order',{order_id,lead_id,product_id,client_name:company,request_text:job.text,start_week,price_cents,...(approval_id&&{approval_id})})
    if(submitted.order_id!=null&&submitted.order_id!==order_id||submitted.accepted===false||
       ['failed','rejected','cancelled'].includes(submitted.status))return 'Unconfirmed order'
    const expected={order_id,lead_id,price_cents,start_week,product_id,...(job.inbound&&this.discoveryEnabled&&{company})}
    return readDelivery?readDelivery(expected):this.verifyDelivery(expected,step)
  }
  async verifyDelivery(expected,step){
    const {order_id,lead_id}=expected
    const order=await this.call('crm_get_delivery_order',{order_id})
    const status=order.status??order.state
    step('Verify delivery',{order_id,lead_id},{status:status??'missing'})
    if(order.order_id!==order_id||order.lead_id!==lead_id||
       ['price_cents','start_week','product_id'].some(k=>order[k]!=null&&order[k]!==expected[k]))
      return 'Unconfirmed order'
    if(['pending','processing','queued','accepted'].includes(status))return 'Delivery pending'
    return ['live','completed','delivered'].includes(status)?'confirmed':'Unconfirmed order'
  }
}
