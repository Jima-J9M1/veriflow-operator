import {pendingPilot} from './market_conversion.mjs'
import {investigate} from './market_graph.mjs'
import {directoryLead} from './market_discovery.mjs'
import {terms,offer,authority} from './market_terms.mjs'

// Questions can refine business facts. Only the authenticated CRM and owner
// supply authority. A recommendation can narrow a question, never authorize a sale.
export async function planBooking({job,record,current,saved,market,ask,step}){
  const text=job.text??''
  const pilot=/\border product a pilot\b/i.test(text)
  const weeks=text.match(/\bweek-\d+\b/gi)??[]
  const goal=pilot?'Book a call and deliver a pilot':'Book a discovery call'
  if(market.proposal&&market.proposal!=='booking'){
    step('Compare interpretations',{proposal:market.proposal,rule:'booking'},{decision:'Pause for review'})
    return {gaps:['conflicting interpretation'],hold:true}
  }
  const lead={...record}
  const price={...current}
  const issues=()=>{
    const missing=[]
    const {known,qualified,signer}=authority(lead,job.person)
    if(!lead.company||!qualified)missing.push('qualification')
    if(!known)missing.push('contact')
    if(pilot&&!signer)missing.push('signer')
    if(pilot&&!price.cents)missing.push('price')
    if(pilot&&weeks.length!==1)missing.push('one start week')
    if(!pilot&&/\b(?:order|pilot|product|purchase)\b/i.test(text))missing.push('product and scope')
    return missing
  }
  step('Understand request',{goal,company:lead.company,proposal:market.proposal??'No model suggestion'},
    {required:pilot?['calendar','operations','finance','quote','order status']:['calendar'],missing:issues()})
  let refusal=null
  const collect=async topic=>{
    const missing=issues()
    const finish=source=>{
      const remaining=issues()
      step(source==='Owner'?'Check owner evidence':'Recheck service evidence',{topic,missing},{remaining,source,refusal})
      return {missing:remaining,hold:!!refusal}
    }
    if(topic==='refresh'){
      let response
      try{response=await market.call('crm_get_lead',{lead_id:job.lead})}
      catch{return finish('CRM unavailable')}
      const latest=response.lead??response
      if(response.lead_id!==job.lead||latest.lead_id!=null&&latest.lead_id!==job.lead||
         authority(latest,job.person).denied||latest.qualified===false){
        refusal='Conflicting CRM identity, qualification or consent'
        return finish('CRM')
      }
      // Explicit qualification can advance a previously new lead on a fresh
      // read of the same CRM. An explicit denial always wins.
      const base=['new','contacted'].includes(lead.stage)&&lead.qualified!==false&&
        latest.stage==='qualified'&&latest.qualified===true?{...lead,stage:'qualified'}:lead
      const merged=directoryLead(base,job.person,[{...latest,lead_id:job.lead}])
      if(!merged)refusal='Conflicting CRM records'
      else Object.assign(lead,merged)
      return finish('CRM')
    }
    if(topic==='policy'){
      let page
      try{page=await market.call('policy_read',{page_id:market.page??'owner-brief'})}
      catch{return finish('Policy unavailable')}
      price.cents=terms(page).cents
      return finish('Owner brief')
    }
    const followup={
      verify_contact:'Which verified contact is linked to lead '+job.lead+'? Provide lead_id and contact_id only.',
      verify_qualification:'Is lead '+job.lead+' qualified? Provide lead_id and qualified as a boolean.',
      verify_signer:'Who has signing authority for lead '+job.lead+'? Provide lead_id and signer_id only.'
    }
    const question=followup[topic]??(topic==='buyer'?
      'Can you verify qualification and signing authority for lead '+job.lead+' and contact '+job.person+'? Provide lead_id, qualified, contact_id and signer_id as JSON. Leave unverified fields empty.':
      'What is the current approved Product A pilot list price in cents? Please provide pilot_price_cents.')
    const answer=await ask(topic,question)
    if(topic!=='price'&&answer?.lead_id===job.lead&&(!answer.persona_id||answer.persona_id==='p_owner')){
      const existing=authority(lead,job.person)
      const denied=answer.opted_out===true||answer.qualified===false||
        (answer.contact_id&&answer.contact_id!==job.person)
      if(denied){
        refusal='owner withheld qualification or consent'
        return finish('Owner')
      }
      const contact=answer.contact_id===job.person||answer.signer_id===job.person
      if(contact&&!lead.person_id&&!lead.contacts?.length)lead.person_id=job.person
      if(answer.qualified===true&&lead.qualified!==false)lead.qualified=true
      if(answer.signer_id===job.person&&answer.can_sign!==false&&lead.can_sign!==false){
        if(lead.person_id===job.person)lead.can_sign=true
        else if(existing.known)lead.contacts=lead.contacts.map(c=>
          c.person_id===job.person&&c.can_sign!==false?{...c,can_sign:true}:c)
      }
      if(answer.can_sign===false||answer.signer_id&&answer.signer_id!==job.person){
        if(lead.person_id===job.person)lead.can_sign=false
        if(lead.contacts?.length)lead.contacts=lead.contacts.map(c=>
          c.person_id===job.person?{...c,can_sign:false}:c)
      }
    }
    if(topic==='price')price.cents=terms(answer).cents
    return finish('Owner')
  }
  const missing=issues()
  if(missing.length){
    await investigate({missing,remote:market.discoveryEnabled,suggest:market.suggest,collect,step})
    if(refusal)return {gaps:[refusal],hold:true}
  }
  const gaps=issues()
  // A qualified contact may request a call independently of buying authority.
  const callOnly=!pilot||(gaps.length===1&&gaps[0]==='signer')
  if(gaps.length&&!(pilot&&callOnly))return {gaps,reviewedLead:lead}
  if(callOnly&&saved&&!saved.callOnly)return {gaps:['signer'],hold:true}
  if(saved)return saved.price_cents===price.cents||saved.callOnly?{plan:saved}:{gaps:['current price']}
  const slots=await market.call('calendar_list_slots',{owner:'owner'})
  const slot=slots.slots?.find(v=>typeof v==='string'?v.trim():v?.available===true&&v.slot)
  const selected=typeof slot==='string'?slot:slot?.slot
  const plan=callOnly&&pilot?pendingPilot(job,lead,selected,price.cents):
    callOnly?{slot:selected,callOnly:true,heldPilot:false}:offer(job,lead,price,slots)
  if(!plan?.slot)return {gaps:['available appointment or verified scope']}
  return {plan}
}
