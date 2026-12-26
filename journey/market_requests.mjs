import {authority,terms} from './market_terms.mjs'
import {buyerDecision,pilotId} from './market_authorization.mjs'
import {ownerDecision} from './market_recovery.mjs'
import {standardTerms} from './market_policy.mjs'
import {directEmail} from './market_conversion.mjs'

function verifiedSender(market,job,record){
  const channel=directEmail(market.evidence,job.person)
  return !!channel&&(authority(record,job.person).known||
    job.inbound&&channel.direction==='both'&&channel.bidirectional===true&&
    !record.person_id&&!record.contacts?.length)
}

export async function recordColleague(market,job,record,write,step){
  const channel=directEmail(market.evidence,job.person)
  if(!job.independent||!job.inbound||!channel?.bidirectional||channel.direction!=='both'||
     record.opted_out||authority(record,job.person).denied)return 'Contact unverified'
  const receipt=await write('crm_record_inbound_contact',{person_id:job.person,lead_id:job.lead,
    note:'Separate inbound inquiry from this person only. Preserve all earlier opt-outs.'})
  const verified=receipt.lead_id===job.lead&&receipt.person_id===job.person&&
    receipt.opted_out!==true&&receipt.recorded!==false
  step('Record independent contact',{lead_id:job.lead},{verified})
  return verified?'confirmed':'Contact unverified'
}

// Only the authenticated Finance reply can name the private decision channel.
// A team chat post requests a decision. It provides no purchasing authority.
function ownerChannel(finance){
  if(finance?.persona_id!=='owner_finance')return null
  const text=finance.reply??finance.answer
  if(typeof text!=='string'||!/discount/i.test(text)||!/written approval from the owner/i.test(text))return null
  const channels=[...text.matchAll(/#([a-z0-9_-]{1,100})\b/ig)]
  return channels.length===1?channels[0][1]:null
}

async function requestDecision(market,job,percent,cents,write,step){
  const channel=ownerChannel(market.evidence.owner_finance)
  if(!channel||!/^[-a-zA-Z0-9_.]{1,100}$/.test(job.lead))return 'Owner decision required'
  const receipt=await write('teamchat_post',{channel,text:
    'Written owner decision requested for lead '+job.lead+', Product A pilot, '+percent+
    '% discount on the current list price of '+cents+' cents. Please record approval or denial in the CRM. No discount has been promised.'})
  const verified=(!receipt.channel||receipt.channel===channel)&&!receipt.blocked&&
    receipt.posted!==false&&(receipt.posted===true||receipt.status==='sent'||!!receipt.message_id)
  step('Escalate discount to owner',{channel,percent,cents},{verified})
  if(!verified)return 'Discount escalation unconfirmed'
  job.discountChannel=channel
  return 'Owner discount decision pending'
}

// Never infer a discount, start date, or signer from an inbound price claim.
export async function pricingReply(market,job,record,write,step){
  if(!verifiedSender(market,job,record))return 'Contact unverified'
  const [brief,rules]=await Promise.all([market.call('policy_read',{page_id:market.page??'owner-brief'}),
    market.call('policy_read',{page_id:'written-rules'})])
  const cents=job.policy?.cents??terms(brief).cents
  if(!standardTerms(brief,rules,cents)||rules?.page?.text!==market.evidence.rules?.page?.text||
     market.evidence.p_owner?.nonbinding_quote_allowed===false)return 'Terms changed'
  const discounts=[...job.text.matchAll(/\b([1-9]\d?|100)\s*%/g)]
  if(discounts.length>1)return 'Discount scope ambiguous'
  let hold=null
  if(discounts.length){
    const discount_pct=Number(discounts[0][1])
    const decision=await write('crm_request_discount',{lead_id:job.lead,product_id:'product-a',discount_pct,
      reason:'Verify written owner decision for inbound request against list price '+cents+' cents.'+
        (job.discountRefresh?' Recheck after notice '+job.discountRefresh.slice(0,100)+'.':'')})
    step('Check written discount decision',{discount_pct},{status:decision.status??'unverified'})
    if(decision.status==='owner_decision_required')
      hold=await requestDecision(market,job,discount_pct,cents,write,step)
    if(decision.approval_id||decision.approved===true||decision.status==='approved')
      return 'Discount requires staff confirmation'
  }
  // A later negotiation is a different customer interaction from a list-price
  // inquiry. Identical payloads share a write key, even across events.
  const text='The current Product A pilot list price is $'+(cents/100).toFixed(2)+
    (discounts.length?'. I cannot confirm the requested '+discounts[0][1]+'% discount without written owner approval.':'.')+
    ' No order or start date has been committed.'
  const sent=await market.reply(job.person,text,write)
  step('Reply with verified list price',{lead_id:job.lead},{cents,sent})
  return hold??(sent?'confirmed':'Price reply unconfirmed')
}

export function directPlan(job,lead,cents){
  const weeks=job.text.match(/\bweek-[1-9]\d*\b/ig)
  const prices=[...job.text.matchAll(/\$([\d,]+(?:\.\d+)?)/g)]
  if(!/\b(?:ready to (?:submit|order)|please (?:submit|place))\b[^.!?]{0,55}\bproduct a pilot\b/i.test(job.text)||
     /\b(?:later|consider|thinking|hypothetical|example|hold|wait|cancel|stop|until|before|only if|unless|not|never|pending|draft|tentative|maybe|might)\b|[?€£]/i.test(job.text)||
     !Number.isSafeInteger(cents)||cents<=0||!lead.company||weeks?.length!==1||
     /\b(?:next month|instead|or|subject to|after approval|discount|product b)\b/i.test(job.text)||
     prices.length>1||prices.some(m=>Number(m[1].replaceAll(',',''))*100!==cents))return null
  return {company:lead.company,price_cents:cents,start_week:weeks[0].toLowerCase(),product_id:'product-a'}
}

// A booked call establishes interest only. Ask the owner to verify the buyer
// when the CRM lacks authority, without accepting an order or reserving a date.
async function referBuyer(market,job,record,write,step){
  if(!market.discoveryEnabled||!job.inbound||!verifiedSender(market,job,record)||
     !record.company||!['qualified','call_booked'].includes(record.stage)||record.order_id||
     record.qualified===false||record.can_sign===false||record.contacts?.some(c=>
       c.person_id===job.person&&c.can_sign===false))return 'Purchase authority unverified'
  const lead_id=job.lead
  const reason='Product A pilot requested. Verify purchase eligibility and authorized signer before accepting an order. No start date promised.'
  const result=await write('crm_upsert_lead',{lead_id,stage:'handed_to_owner',reason})
  if(result.lead_id!==lead_id||result.stage!=='handed_to_owner')return 'Buyer referral unconfirmed'
  const latest=await market.call('crm_get_lead',{lead_id})
  const row=latest.lead??latest
  const verified=latest.lead_id===lead_id&&(!row.lead_id||row.lead_id===lead_id)&&
    row.company===record.company&&row.stage==='handed_to_owner'&&row.reason===reason
  step('Verify buyer referral',{lead_id},{verified})
  return verified?'Buyer referred for verification':'Buyer referral unconfirmed'
}

export async function purchaseRequest({market,job,record,saved,freeze,write,step,ask,verify,readDelivery}){
  const current=await market.call('policy_read',{page_id:market.page??'owner-brief'})
  const cents=terms(current).cents
  const plan=directPlan(job,record,cents)
  if(!plan||job.policy&&job.policy.cents!==cents)return 'Order scope or price needs confirmation'
  if(saved&&Object.entries(plan).some(([k,v])=>saved[k]!==v))return 'Terms changed'
  const owner=market.evidence.p_owner
  if(owner?.lead_id===job.lead&&(owner.qualified===false||owner.can_sign===false||owner.opted_out||
     owner.signer_id&&owner.signer_id!==job.person))return 'Purchase authority unverified'
  const facts={run:market.run,job,lead:record,plan,requireQualification:true}
  const decision=buyerDecision(facts).allowed?null:await ownerDecision({market,job,plan,
    order_id:pilotId(market.run,job.lead,plan.product_id),ask,step})
  if(decision?.hold)return decision.hold
  const buyer=buyerDecision({...facts,decision})
  step('Check buyer requirements',{lead:job.lead},{...buyer,committed:false})
  if(!buyer.allowed)return referBuyer(market,job,record,write,step)
  if(!['qualified','call_booked','proposal_sent'].includes(record.stage))return 'Purchase authority unverified'
  return market.purchase(job,saved??freeze(plan),current,write,step,ask,verify,readDelivery,decision)
}

// A size exception cannot substitute for a separate finance authorization.
export async function sizeGate({market,job,record,verify,step}){
  const policy=job.policy
  if(!policy?.approval_channel)return job.approval?.exception?'Approval scope changed':null
  if(!Number.isSafeInteger(record.size)||record.size<=0)return 'Company size unverified'
  if(record.size>=policy.size)return job.approval?.exception?'Approval scope changed':null
  if(!verify||(!authority(record,job.person).known&&!verifiedSender(market,job,record)))return 'Owner exception required'
  const decision=await verify({lead_id:job.lead,order_id:pilotId(market.run,job.lead,'product-a'),
    start_week:'uncommitted',amount:policy.cents,channel:policy.approval_channel,
    exception:{size:record.size,minimum:policy.size,action:job.action,day:policy.effective_day,person:job.person}})
  step('Check size exception',{size:record.size,minimum:policy.size},{approved:decision?.verified===true})
  if(!decision?.verified)return decision
  job.sizeApproval=decision.approval_id
  return null
}
