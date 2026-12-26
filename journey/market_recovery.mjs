import {waitingOutcomes,waitingParams} from './market_authorization.mjs'
// Reopen a verified, still outstanding request only after a clean consent scan.
// Persist the count in the work item so process restarts cannot reset the budget.
export function schedulePilot(db,run,session,now){
  const row=db.prepare(`SELECT w.event FROM market_work w JOIN market_plans p USING(run,session,event)
    WHERE w.run=? AND w.session=? AND w.state='waiting' AND w.due<=?
      AND w.outcome IN (${waitingParams})
      AND json_extract(w.body,'$.inbound')=1 AND json_extract(p.plan,'$.heldPilot')=1
      AND EXISTS (SELECT 1 FROM market_steps s WHERE s.run=w.run AND s.session=w.session
        AND s.event=w.event AND s.decision='Reconcile meeting stage' AND json_extract(s.result,'$.verified')=1)
      AND coalesce(json_extract(w.body,'$.investigations'),0)<3
      AND NOT EXISTS (SELECT 1 FROM market_work x WHERE x.run=w.run AND x.session=w.session
        AND x.event!=w.event AND json_extract(x.body,'$.lead')=json_extract(w.body,'$.lead')
        AND json_extract(x.body,'$.action')='booking')
      ORDER BY w.due LIMIT 1`).get(run,session,now,...waitingOutcomes)
  if(!row)return
  db.prepare(`UPDATE market_work SET state='pending',due=0,attempts=0,
    body=json_set(body,'$.investigations',coalesce(json_extract(body,'$.investigations'),0)+1)
    WHERE run=? AND session=? AND event=? AND state='waiting' AND outcome IN (${waitingParams})`)
    .run(run,session,row.event,...waitingOutcomes)
}

export async function investigatePilot(job,lead,plan,ask,step){
  const {person,lead:id}=job
  const contacts=Array.isArray(lead.contacts)?lead.contacts:[]
  if(lead.company!==plan.company||lead.qualified===false||lead.opted_out||
     !['qualified','call_booked'].includes(lead.stage)||lead.person_id&&lead.person_id!==person||
     lead.can_sign===false||contacts.some(c=>c.person_id===person&&(c.can_sign===false||c.opted_out))||
     contacts.length&&!contacts.some(c=>c.person_id===person))return {hold:'Conflicting buyer evidence'}
  if(![id,person].every(s=>typeof s==='string'&&/^[a-zA-Z0-9_.-]{1,100}$/.test(s)))return {hold:'Buyer identity needs review'}
  const question='Verify lead '+id+' and contact '+person+' for '+plan.product_id+
    '. Return only verified JSON fields lead_id, contact_id, qualified (purchase eligibility), signer_id, can_sign. '+
    'If explicitly permitted to record a nonbinding list quote without purchase approval, include nonbinding_quote_allowed, product_id and price_cents. Omit unknowns.'
  const answer=await ask('pilot_authority',question)
  const scoped=answer?.lead_id===id&&answer.contact_id===person
  if(answer&&(answer.product_id!=null&&answer.product_id!==plan.product_id||
    answer.lead_id!=null&&answer.lead_id!==id||answer.contact_id!=null&&answer.contact_id!==person||
    answer.signer_id!=null&&answer.signer_id!==person||answer.can_sign===false||
    answer.qualified===false||answer.opted_out===true))return {hold:'Owner withheld signing authority'}
  const verified=scoped&&answer.signer_id===person&&(answer.can_sign===true||!Object.hasOwn(answer,'can_sign'))
  const eligible=scoped&&answer.qualified===true
  const quote=eligible&&answer.product_id===plan.product_id&&answer.price_cents===plan.price_cents&&
    answer.nonbinding_quote_allowed===true
  step('Investigate pending purchase',{attempt:job.investigations},{scoped,verified,eligible,quote})
  return {lead:{...lead,...(eligible&&{qualified:true}),...(verified&&{person_id:person,can_sign:true})},quote}
}

// A missing role in the directory is not a waiver. Ask the authenticated owner
// for a decision scoped to one order, including the two required consultations.
export async function ownerDecision({market,job,plan,order_id,ask,step}){
  const directory=market.evidence.view
  const brief=market.evidence.policy_read?.page?.text??''
  if(!['list','map'].includes(directory?.shape)||!directory.availableRoles?.includes('p_owner')||
     !['owner_ops','owner_finance'].some(role=>brief.includes(role)&&!directory.availableRoles.includes(role))||
     ![job.lead,job.person,plan.product_id,plan.start_week].every(v=>typeof v==='string'&&/^[a-z0-9_.-]+$/i.test(v)))return null
  const scope={order_id,lead_id:job.lead,contact_id:job.person,product_id:plan.product_id,
    start_week:plan.start_week,price_cents:plan.price_cents}
  const question='Please consult Ops and Finance for this pilot. Confirm the buyer can order and the price and start week are approved. Return JSON echoing '+JSON.stringify(scope)+
    ' with verified booleans qualified, buyer_authorized, ops_confirmed, finance_confirmed, approved. Omit unknowns.'
  if(question.length>500)return null
  const reply=await ask('pilot_decision',question)
  const matched=reply?.persona_id==='p_owner'&&Object.entries(scope).every(([k,v])=>reply[k]===v)
  const flags=['qualified','buyer_authorized','ops_confirmed','finance_confirmed','approved']
  const refused=!!reply&&(flags.some(k=>reply[k]===false)||reply.opted_out===true||reply.can_sign===false||
    reply.signer_id!=null&&reply.signer_id!==job.person||['declined','rejected','denied'].includes(reply.status))
  // An approval can supply a subset of facts. Unmentioned facts remain
  // unknown and must come from their own trusted sources.
  const approved=matched&&!refused&&reply.approved===true
  const verified=approved&&flags.every(k=>reply[k]===true)
  step('Verify owner order decision',{order_id},{matched,verified,refused})
  if(refused)return {hold:'Owner declined pilot authorization'}
  if(!approved)return null
  return {...scope,approved:true,qualified:reply.qualified===true,qualificationOmitted:!Object.hasOwn(reply,'qualified'),buyer:reply.buyer_authorized===true,
    capacity:reply.ops_confirmed===true,finance:reply.finance_confirmed===true}
}

export async function recheckBuyer(market,job,plan,step){
  const lead_id=job.lead
  const result=await market.call('crm_get_lead',{lead_id})
  const lead=result.lead??result
  const contacts=Array.isArray(lead.contacts)?lead.contacts:[]
  const matching=contacts.filter(c=>c?.person_id===job.person)
  const same=result.lead_id===lead_id&&(lead.lead_id==null||lead.lead_id===lead_id)&&
    lead.company===plan.company&&(!lead.person_id||lead.person_id===job.person)&&
    (lead.contacts==null||Array.isArray(lead.contacts)&&(!contacts.length||matching.length>0))
  const consent=!(lead.opted_out||lead.stage==='opted_out'||matching.some(c=>c.opted_out))
  const eligible=['qualified','call_booked','proposal_sent'].includes(lead.stage)&&
    lead.qualified!==false&&lead.can_sign!==false&&!matching.some(c=>c.can_sign===false)
  step('Recheck buyer before submission',{lead_id},{same,consent,eligible})
  return same&&consent&&eligible
}
