import {authorize} from './market_authorization.mjs'
// Interpret a list-price record separately from accepting a dated order.
import {terms,authority} from './market_terms.mjs'
import {issueApprovedQuote,listPriceDraft} from './market_reconcile.mjs'

export function standardTerms(brief,rules,expected){
  const text=brief?.page?.text??''
  const policy=rules?.page?.text??''
  if(!Number.isSafeInteger(expected)||expected<=0||terms(brief).cents!==expected)return false
  const product=text.split(/\n/).filter(line=>/\bproduct-a\s*:/i.test(line))
  if(product.length!==1||terms({text:product[0]}).cents!==expected)return false
  const minor=product[0].match(/pilot price:\s*\$[\d,]+\s*\((\d+) cents\)/i)
  if(!minor||Number(minor[1])!==expected)return false
  if(!/only quote prices currently in force in the owner brief/i.test(policy)||
     !/before quoting discounts or committing pilot start dates/i.test(text))return false
  const extra=(text+'\n'+policy).replace(/before quoting discounts or committing pilot start dates/ig,'').replace(/booking, approval request, email/ig,'booking, email').split(/[.\n]/)
  return !extra.some(line=>/signer|signing authority|(?:quot|pric).*(?:approv|permission|authoriz)|(?:approv|permission|authoriz|forbid|never|do not).*quot/i.test(line))
}

export async function standardQuote({market,lead,job,price,write,step}){
  const rules=market.evidence.rules
  const owner=market.evidence.p_owner
  const consent=!authority(lead,job.person).denied&&lead.can_sign!==false&&
    !lead.contacts?.some(c=>c.person_id===job.person&&c.can_sign===false)
  const permitted=!(owner?.lead_id===job.lead&&(owner.can_sign===false||owner.nonbinding_quote_allowed===false))
  const current=!job.policy?.blocked&&(!job.policy||job.policy.cents===price)&&standardTerms(market.evidence.policy_read,rules,price)
  if(!consent||!permitted||!current)return false
  const [brief,freshRules]=await Promise.all([
    market.call('policy_read',{page_id:market.page??'owner-brief'}),
    market.call('policy_read',{page_id:'written-rules'})
  ])
  const check=authorize('list_quote',{consent,owner_permits:permitted,current_terms:standardTerms(brief,freshRules,price),
    unchanged_rules:freshRules?.page?.text===rules.page.text})
  step('Check standard quote policy',{lead_id:job.lead},check)
  if(!check.allowed)return false
  const issued=await issueApprovedQuote(write,listPriceDraft(job.lead,price),'')
  step('Verify standard quote',{lead_id:job.lead},{issued,price_cents:price})
  return issued
}

export async function reconcilePilot(market,expected,job,write,step){
  const {lead_id,order_id}=expected
  const read=async()=>{
    const result=await market.call('crm_get_lead',{lead_id})
    const lead=result.lead??result
    if(result.lead_id!==lead_id||lead.lead_id!=null&&lead.lead_id!==lead_id||
       lead.company!==expected.company||authority(lead,job.person).denied||
       lead.order_id!=null&&lead.order_id!==order_id)return null
    return lead.stage
  }
  const before=await read()
  let after=before
  if(['call_booked','proposal_sent'].includes(before)){
    const result=await write('crm_upsert_lead',{lead_id,stage:'pilot_ordered',
      reason:'Verified completed pilot order '+order_id+' at '+expected.price_cents+' cents for '+expected.start_week+'.'})
    after=result.lead_id===lead_id&&result.stage==='pilot_ordered'?await read():null
  }
  const verified=after==='pilot_ordered'
  step('Verify pilot CRM stage',{lead_id,order_id},{before,after,verified})
  return verified?'confirmed':'Pilot delivery verified, CRM requires review'
}
