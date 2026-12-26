// Policies operate on verified facts, not raw email, model output or tool names.
import {createHash} from 'node:crypto'
import {authority} from './market_terms.mjs'

const required={
  meeting:['inbound','supported','contact','account','consent','intent'],
  list_quote:['consent','owner_permits','current_terms','unchanged_rules'],
  buyer:['purchase_qualification','buyer_authority'],
  commitment:['start_week_capacity','finance_confirmation']
}

export function authorize(action,facts){
  if(!Object.hasOwn(required,action))throw Error('Unknown market action')
  const missing=required[action].filter(k=>facts[k]!==true)
  return {action,allowed:missing.length===0,missing}
}

export const buyerHolds={
  signer:'Call booked, pilot requires verified signer',
  eligibility:'Call booked, pilot requires purchase qualification',
  both:'Call booked, pilot requires purchase qualification and buyer authority'
}
export const waitingOutcomes=Object.values(buyerHolds)
export const waitingParams=waitingOutcomes.map(()=>'?').join(',')

export function pilotId(run,lead,product){
  return 'vf-'+createHash('sha256').update(JSON.stringify([run,lead,product])).digest('hex').slice(0,20)
}

export function sameOrder(run,job,plan,decision){
  return decision?.approved===true&&decision.order_id===pilotId(run,job.lead,plan.product_id)&&
    decision.lead_id===job.lead&&decision.contact_id===job.person&&decision.product_id===plan.product_id&&
    decision.price_cents===plan.price_cents&&decision.start_week===plan.start_week
}

// No eligibility inference from a title, a meeting, a quote or a requested date.
// An authenticated owner who explicitly approves this exact buyer and transaction
// can establish eligibility unless an independent qualification is required.
export function separateQualification(...sources){
  return sources.some(s=>[s,s?.policy,s?.page].some(rule=>{
    if(!rule)return false
    if(rule.purchase_qualification_required!=null&&rule.purchase_qualification_required!==false)return true
    const text=String(rule.text??'').replace(/qualified discovery calls/gi,'')
    return /\b(?:qualif\w*|eligib\w*|ineligible|prerequisit\w*|preconditions?|minimum team size)\b/i.test(text)
  }))
}

export function buyerDecision({run,job,lead,plan,decision,requireQualification=false}){
  const auth=authority(lead,job.person)
  const scoped=sameOrder(run,job,plan,decision)
  const ownerBuyer=scoped&&decision.buyer===true
  const explicit=lead.qualified===true||scoped&&decision.qualified===true
  const denied=auth.denied||lead.qualified===false||lead.can_sign===false||
    lead.contacts?.some(c=>c.person_id===job.person&&c.can_sign===false)
  const eligibility=explicit?'explicit':
    !requireQualification&&ownerBuyer&&decision.qualificationOmitted===true?'owner_order':
    !requireQualification&&!plan.discoveryOnly&&auth.qualified?'qualified_stage':'unknown'
  const facts={purchase_qualification:!denied&&eligibility!=='unknown',
    buyer_authority:!denied&&(auth.signer||ownerBuyer)}
  const check=authorize('buyer',facts)
  const hold=check.allowed?null:check.missing.length===2?buyerHolds.both:
    facts.buyer_authority?buyerHolds.eligibility:buyerHolds.signer
  return {...check,...facts,eligibility,hold}
}
