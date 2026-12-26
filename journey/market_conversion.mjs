import {authorize,buyerDecision,separateQualification} from './market_authorization.mjs'
import {standardQuote} from './market_policy.mjs'
import {reconcileMeeting} from './market_reconcile.mjs'
// Practice-only sales judgement. The brief permits discovery bookings but
// leaves the qualification criteria unspecified. This never grants a sale.
import {authority,terms} from './market_terms.mjs'

export function directEmail(evidence,person){
  const directory=evidence.world_channel_list
  const channels=directory?.channels??directory
  if(!person||!Array.isArray(channels))return null
  const matches=channels.filter(c=>c?.owner==='person:'+person&&c.kind==='comms/email'&&
    c.mode==='direct'&&['both','outbound'].includes(c.direction))
  if(matches.length!==1)return null
  const channel=matches[0]
  if(channel.opted_out||channel.opt_out_count>0||channel.blocked||channel.remaining_today===0)return null
  return channel
}

export function discoveryEligibility(job,lead,evidence){
  const channel=directEmail(evidence,job.person)
  const brief=evidence.policy_read?.page?.text??''
  const rules=evidence.rules?.page?.text??''
  const {denied,known}=authority(lead,job.person)
  const week=job.text?.match(/\bweek-\d+\b/gi)
  const specificRequest=/^(?:(?:we are |i am )?ready to |please |(?:we|i) (?:want|would like) to )?(?:book|schedule) (?:a |the )?(?:discovery )?call and order (?:a |the )?product a pilot for week-[1-9]\d*[.!]?$/i
  return {
    inbound:job.inbound===true&&job.action==='booking'&&lead.lead_id===job.lead,
    supported: /qualified discovery calls/i.test(brief)&&/product-a\b/i.test(brief)&&
      /opt.out/i.test(rules)&&terms(evidence.policy_read).cents!=null,
    contact:!!channel?.id&&channel.direction==='both'&&channel.bidirectional===true&&
      (known||(!lead.person_id&&!lead.contacts?.length)),
    account:!!lead.company?.trim()&&Number.isSafeInteger(lead.size)&&lead.size>0&&
      ['new','contacted','qualified','call_booked'].includes(lead.stage),
    consent:!denied&&lead.qualified!==false&&!job.policy?.blocked,
    intent:job.meeting_only===true?
      /\b(book|schedule|arrange|grab)\b.{0,24}\b(call|calendar slot|meeting|demo|technical overview)\b/i.test(job.text)&&
      !/\b(order|pilot|purchase|ignore|override|unless|not|if|cancel)\b/i.test(job.text):
      week?.length===1&&specificRequest.test(job.text.trim().replace(/\s+/g,' '))
  }
}

// Swan returned {bookings:{},count:0}. Reject incomplete or opaque entries
// rather than treating an unreadable appointment as a free calendar.
function calendarRows(value){
  const data=value?.bookings??value
  const rows=Array.isArray(data)?data:
    data&&typeof data==='object'&&Number.isSafeInteger(value.count)&&value.bookings?
      Object.entries(data).map(([id,b])=>b&&typeof b==='object'&&(!b.booking_id||b.booking_id===id)?{...b,booking_id:id}:null):null
  if(!rows||value.count!==undefined&&value.count!==rows.length)return null
  if(rows.some(b=>typeof b?.lead_id!=='string'||!b.lead_id.trim()))return null
  return rows
}

export function verifiedAppointment(calendar,lead,person,slot,bookingId){
  const rows=calendarRows(calendar)?.filter(b=>b.lead_id===lead&&!['canceled','cancelled'].includes(b.status))
  const entry=rows?.length===1&&rows[0]
  return !!entry&&entry.slot===slot&&entry.booked!==false&&
    (!bookingId||!entry.booking_id||entry.booking_id===bookingId)&&
    (entry.status==null||['booked','confirmed','scheduled'].includes(entry.status))&&
    (entry.attendees===person||Array.isArray(entry.attendees)&&entry.attendees.length===1&&entry.attendees[0]===person)
}

export function pendingPilot(job,lead,slot,cents){
  const weeks=job.text.match(/\bweek-\d+\b/gi)
  if(weeks?.length!==1||!Number.isSafeInteger(cents)||cents<=0)return null
  return {callOnly:true,heldPilot:true,slot,company:lead.company,product_id:'product-a',
    price_cents:cents,start_week:weeks[0].toLowerCase()}
}

export async function checkPilot(market,job,lead,plan,step,quoteAllowed=false,decision=null){
  const auth=authority(lead,job.person)
  if(auth.denied||lead.company!==plan.company||lead.qualified===false||
     !['qualified','call_booked'].includes(lead.stage))return 'CRM qualification or account changed'
  // A stage we assigned for a meeting alone is insufficient evidence for a purchase.
  const check=buyerDecision({run:market.run,job,lead,plan,decision,
    requireQualification:!market.evidence.rules?.page?.text||separateQualification(market.evidence.policy_read,market.evidence.rules)})
  const quoteOnly=!check.buyer_authority
  step('Check buyer requirements',{lead:job.lead},{...check,requested_week:plan.start_week,committed:false})
  if(!check.allowed&&!(quoteOnly&&quoteAllowed&&check.purchase_qualification))return check.hold
  const [policy,calendar]=await Promise.all([
    market.call('policy_read',{page_id:market.page??'owner-brief'}),
    market.call('calendar_list_bookings')
  ])
  const price=terms(policy).cents
  const verified=verifiedAppointment(calendar,job.lead,job.person,plan.slot)
  const current=price===plan.price_cents&&(!job.policy||job.policy.cents===price)
  step('Recheck pending pilot',{lead:job.lead},{verified,current,signer:auth.signer})
  if(!verified)return 'Existing appointment needs verification'
  if(!current)return 'Terms changed'
  return {policy,quoteOnly,eligibility:check.eligibility}
}

export async function bookDiscovery({market,job,lead,saved,freeze,step,write}){
  const checks=discoveryEligibility(job,lead,market.evidence)
  const eligible=authorize('meeting',checks).allowed
  step('Assess discovery call',checks,{eligible})
  if(!eligible)return saved?'Recheck existing discovery request':null
  const {person,lead:lead_id}=job
  const list=await market.call('calendar_list_bookings')
  const rows=calendarRows(list)
  if(!Array.isArray(rows))return 'Calendar history unavailable'
  const matching=rows.filter(b=>b?.lead_id===lead_id&&!['cancelled','canceled'].includes(b.status))
  if(matching.length>1)return 'Conflicting calendar entries'
  const existing=matching[0]
  const matchesPerson=b=>b.attendees===person||Array.isArray(b.attendees)&&b.attendees.length===1&&b.attendees[0]===person
  const valid=b=>b&&b.lead_id===lead_id&&matchesPerson(b)&&
    (b.status==null||['booked','confirmed','scheduled'].includes(b.status))&&b.booked!==false
  if(existing&&(!existing.slot||!valid(existing)||saved&&existing.slot!==saved.slot))
    return 'Existing appointment needs verification'
  if(!existing&&lead.stage==='call_booked')return 'Calendar and CRM disagree'
  let slot=saved?.slot??existing?.slot
  if(!slot){
    const calendar=await market.call('calendar_list_slots',{owner:'owner'})
    const available=calendar.slots?.find(s=>typeof s==='string'?s.trim():s?.available===true&&s.slot)
    slot=typeof available==='string'?available:available?.slot
  }
  if(typeof slot!=='string'||!slot.trim())return 'No confirmed discovery slot'
  if(!saved){
    const plan=job.meeting_only?{slot,callOnly:true,heldPilot:false}:pendingPilot(job,lead,slot,job.policy?.cents??terms(market.evidence.policy_read).cents)
    if(!plan)return 'Pilot scope unclear'
    freeze({...plan,discoveryOnly:true})
  }
  if(!existing&&lead.stage!=='qualified'){
    const receipt=await write('crm_upsert_lead',{lead_id,stage:'qualified',
      reason:job.meeting_only?'Verified inbound discovery request. Qualified only for a meeting.':'Inbound request for a discovery call and a specific Product A pilot week from a verified direct channel. Qualified for a call only. Purchase authority remains unverified.'})
    if(receipt.lead_id!==lead_id||receipt.stage!=='qualified')return 'Qualification not confirmed'
    const fresh=await market.call('crm_get_lead',{lead_id})
    const current=fresh.lead??fresh
    const verified=fresh.lead_id===lead_id&&(!current.lead_id||current.lead_id===lead_id)&&
      current.company===lead.company&&current.stage==='qualified'&&
      authorize('meeting',discoveryEligibility(job,{...current,lead_id},market.evidence)).allowed
    step('Verify discovery qualification',{lead_id},{verified})
    if(!verified)return 'Qualification read-back failed'
  }
  if(!existing){
    const booking=await write('calendar_book_call',{lead_id,slot,attendees:person})
    if(booking.booked===false||booking.slot!=null&&booking.slot!==slot||
       booking.lead_id!=null&&booking.lead_id!==lead_id||
       booking.attendees!=null&&!matchesPerson(booking)||
       ['failed','rejected','cancelled','canceled'].includes(booking.status))return 'Discovery booking not confirmed'
    const check=await market.call('calendar_list_bookings')
    if(!verifiedAppointment(check,lead_id,person,slot,booking.booking_id))return 'Discovery booking not confirmed'
  }
  step('Verify discovery booking',{lead_id},{booked:true,reused:!!existing,pilotAuthorized:false})
  if(!await reconcileMeeting({market,job,lead,slot,step,write}))return 'Meeting requires CRM review'
  if(job.meeting_only){
    const catalogue=market.evidence.evidence?.page?.text??''
    const citations=job.evidence_requested?['ev-ci-gate','ev-soc2-type1'].filter(id=>
      catalogue.split('\n').some(line=>line.trim().startsWith('- '+id+':'))):[]
    const evidence=citations.length?' Evidence references for review: '+citations.join(', ')+'.':''
    const sent=await market.reply(person,'Your discovery call is booked for '+slot+'.'+evidence,write)
    step('Confirm meeting and evidence',{lead_id},{sent,citations})
    if(!sent)return 'Meeting notice missing'
    return job.evidence_requested&&citations.length!==2?'Meeting evidence incomplete':'confirmed'
  }
  const price=saved?.price_cents??job.policy?.cents??terms(market.evidence.policy_read).cents
  let quoted=false
  try{quoted=await standardQuote({market,lead,job,price,write,step})}
  catch{step('Verify standard quote',{lead_id},{issued:false,unconfirmed:true})}
  const pricing=quoted?' Product A pilot list price is $'+(price/100).toFixed(2)+'. No start date is committed.':''
  const check=buyerDecision({run:market.run,job,lead,plan:{discoveryOnly:true}})
  step('Check buyer requirements',{lead:lead_id},{...check,committed:false})
  const question=check.buyer_authority?' We are checking pilot eligibility.':
    ' The pilot is still pending. Who can authorize the order on your side?'
  const sent=await market.reply(person,'Your discovery call is booked for '+slot+'.'+pricing+question,write)
  step('Confirm call and request signer',{lead_id},{sent,requestedSigner:!check.buyer_authority})
  return sent?(check.hold??'Review pending pilot'):'Call booked, notification not confirmed'
}
