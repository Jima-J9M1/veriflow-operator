// Meeting confirmation does not grant purchasing authority. The CRM may
// already have advanced automatically while the calendar was being read.
import {authority} from './market_terms.mjs'

export async function reconcileMeeting({market,job,lead,slot,write,step}){
  const lead_id=job.lead
  const hadSigner=authority(lead,job.person).signer
  const read=async()=>{
    const value=await market.call('crm_get_lead',{lead_id})
    const row=value.lead??value
    const fresh=authority(row,job.person)
    if(value.lead_id!==lead_id||row.lead_id!=null&&row.lead_id!==lead_id||
       !lead.company||row.company!==lead.company||row.qualified===false||
       fresh.denied||hadSigner&&!fresh.signer||
       row.person_id&&row.person_id!==job.person||
       row.contacts?.length&&!fresh.known)return null
    return row.stage
  }
  const before=await read()
  let after=before
  if(before==='qualified'){
    const receipt=await write('crm_upsert_lead',{lead_id,stage:'call_booked',
      reason:'Calendar verified a discovery meeting for '+slot+'. This confirms the meeting only.'})
    after=receipt.lead_id===lead_id&&receipt.stage==='call_booked'?await read():null
  }
  const verified=after==='call_booked'
  step('Reconcile meeting stage',{lead_id},{before,after,verified,updated:before==='qualified'&&verified})
  return verified
}

// Only an internal draft, with no service call, discount or start commitment.
export function listPriceDraft(lead_id,cents){
  if(!lead_id||!Number.isSafeInteger(cents)||cents<=0)return null
  return {lead_id,product_id:'product-a',price_cents:cents,discount_pct:0}
}

export async function issueApprovedQuote(write,draft,approval_id){
  if(!draft)return false
  const receipt=await write('crm_create_quote',{...draft,approval_id})
  return !!(receipt.quote_id||receipt.quoted===true)&&receipt.quoted!==false&&
    !['declined','rejected','failed','cancelled'].includes(receipt.status)&&
    Object.entries({...draft,approval_id}).every(([key,value])=>receipt[key]==null||receipt[key]===value)
}
