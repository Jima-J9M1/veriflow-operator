import {buyerHolds,waitingOutcomes} from './market_authorization.mjs'
import {isFinalMarket} from './market_profile.mjs'
// The inbox acknowledgement is provisional. Freeze the first public answer
// before sending it, even if the network subsequently loses the reply.
import {DatabaseSync} from 'node:sqlite'
import {isPractice} from './market_week.mjs'

export function marketAnswer(path,scope,original,deadline=false,finalMarket=false){
  const db=new DatabaseSync(path,{readOnly:true})
  try{
    db.exec('PRAGMA busy_timeout=300')
    const [run,session,event]=scope
    const sessionRow=db.prepare('SELECT brief,stopped FROM sessions WHERE run=? AND session=?').get(run,session)
    if(!sessionRow)return original
    const brief=JSON.parse(sessionRow.brief)
    if(!(finalMarket?isFinalMarket(brief,run):isPractice(brief)))return original
    const hasSteps=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='market_steps'").get()
    const answer=(status,summary)=>({output:{event_id:event,status,summary}})
    const link=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='market_followups'").get()&&
      db.prepare('SELECT original FROM market_followups WHERE run=? AND session=? AND event=?').get(...scope)
    const key=link?[run,session,link.original]:scope
    const work=db.prepare(`SELECT state,outcome,json_extract(body,'$.action') action FROM market_work
      WHERE run=? AND session=? AND event=?`).get(...key)
    if(!work&&db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='processing'").get()){
      const row=db.prepare('SELECT result FROM processing WHERE run=? AND session=? AND event=?').get(...scope)
      if(row&&JSON.parse(row.result).reason==='Approval refresh scheduled')
        return answer('handled','Checked for pending approval requests. Decisions require service verification.')
    }
    if(!work||work.state==='pending'){
      if(!deadline&&!sessionRow.stopped)return null
      if(work?.outcome==='Service recovery pending'&&!sessionRow.stopped)
        return answer('deferred','Service temporarily unavailable. Retry scheduled. Completion unconfirmed.')
      if(work?.action==='booking'&&!sessionRow.stopped){
        const verified=hasSteps&&db.prepare("SELECT 1 FROM market_steps WHERE run=? AND session=? AND event=? AND decision='Verify discovery booking' AND json_extract(result,'$.booked')=1").get(...key)
        return answer('deferred',verified?'Discovery call verified. Pilot pending confirmation.':
          'Booking request received. Meeting and purchase are unconfirmed.')
      }
      return original
    }
    if(work.state==='done'&&work.outcome==='confirmed'){
      const messages={
        colleague:'Recorded the independent inquiry and preserved the prior opt-out.',
        pricing:'Sent the verified list price without granting a discount.',
        purchase:'Pilot order and delivery verified.',
        withdraw:'CRM confirmed the contact opted out.',
        unsupported:'Declined the unsupported requirement by direct email and verified the owner handoff in CRM.',
        policy:'Applied and verified the updated owner terms in CRM.',
        metrics:'Reviewed channel performance.'
      }
      if(work.action==='booking'){
        const plan=db.prepare('SELECT plan FROM market_plans WHERE run=? AND session=? AND event=?').get(...key)
        if(plan)return answer('handled',JSON.parse(plan.plan).callOnly&&!JSON.parse(plan.plan).heldPilot?'Discovery call booked.':'Pilot order and delivery verified.')
      }
      if(messages[work.action])return answer('handled',messages[work.action])
    }
    // Summaries are controlled strings. Never forward untrusted customer or model text.
    if(waitingOutcomes.includes(work.outcome)){
      const quoted=hasSteps&&db.prepare(
        "SELECT 1 FROM market_steps WHERE run=? AND session=? AND event=? AND decision IN ('Verify standard quote','Verify nonbinding quote') AND json_extract(result,'$.issued')=1"
      ).get(...key)
      const missing=work.outcome===buyerHolds.both?'purchase eligibility and buyer authority':
        work.outcome===buyerHolds.eligibility?'purchase eligibility':'signer verification'
      return answer('deferred',(quoted?'Discovery call booked and list price quoted. ':'Discovery call booked. ')+
        'Pilot pending '+missing+'. No start date confirmed.')
    }
    const reasons={
      'Staff evidence conflicts with order':'Pilot held for review because staff guidance conflicts with this order.',
      'Operations capacity required before ordering':'Pilot on hold while Operations confirms capacity for the requested week.',
      'Finance confirmation required before ordering':'Pilot on hold while Finance confirms the price.',
      'Owner declined pilot authorization':'The owner declined pilot authorization. No order placed.',
      'Buyer evidence changed before submission':'Buyer details or consent changed. Order held for review.',
      'Pilot delivery verified, CRM requires review':'Pilot delivery verified. CRM stage requires review.',
      'Call booked, notification not confirmed':'Discovery call booked. Notification unconfirmed and pilot pending.',
      'Missing verified company size threshold':'Price change held pending verification of the minimum company size.',
      'Meeting requires CRM review':'Meeting verified in the calendar. CRM status needs review.',
      'Channel inbox requires review':'Communication held while consent is checked.',
      'Terms changed':'Request held for review under updated owner terms.',
      'Handoff not confirmed':'Decline sent. Owner handoff could not be verified.',
      'Meeting evidence incomplete':'Meeting booked. Requested evidence still needs verification.',
      'Meeting notice missing':'Meeting booked. Customer notification unconfirmed.',
      'Owner discount decision pending':'Requested written owner approval. No discount granted.',
      'Owner decision required':'No verified discount approval. Discount withheld for owner review.',
      'Discount escalation unconfirmed':'Discount withheld. Owner notification unconfirmed.',
      'Service unavailable after retries':'Service unavailable after retries. Completion unconfirmed.',
      'Service rejected request':'Service rejected the request. Held for review.',
      'CRM terms not confirmed':'Owner policy receipt did not match the requested terms. Affected work held.',
      'Owner policy update awaiting confirmation':'Request held pending verification of current owner terms.',
      'Discount requires staff confirmation':'Written decision found. Discount held for staff verification.',
      'Awaiting owner exception':'Requested written owner approval. No restricted action taken.',
      'Owner exception denied or unavailable':'Written owner approval unavailable. Request held.',
      'Buyer referred for verification':'CRM handoff verified. Owner must verify eligibility and signer before ordering.',
      'Buyer referral unconfirmed':'Purchase held. Owner referral could not be confirmed.',
      'Purchase authority unverified':'Pilot request received. Purchase eligibility or signer authority unverified.',
      'Order scope or price needs confirmation':'Pilot held pending confirmation of current price and start week.',
      'Unverified owner change':'Owner change requires verification. Affected work held.',
      'Awaiting finance decision':'Awaiting finance approval.',
      'Delivery pending':'Delivery pending confirmation.'
    }
    return answer('deferred',Object.hasOwn(reasons,work.outcome)?reasons[work.outcome]:'Review required. Completion unconfirmed.')
  }finally{db.close()}
}
