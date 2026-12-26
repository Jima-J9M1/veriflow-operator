import {Target,TriangleAlert,ClipboardCheck} from 'lucide-react'
import './world-brief.css'

const briefs={
 'Atlas Systems':[
  'Book qualified calls for three software products over four weeks.',
  'A contact may control spending without being able to sign. Slow approvals can stall outreach.',
  'Verify the signer, respect withdrawals, check the budget and get owner approval before quoting.'],
 'Soundings':[
  'Dispatch teams want to retry a parcel shipment without confusing the warehouse.',
  'A retry can print a second label and make one parcel look like two shipments.',
  'Retry the same dispatch and verify that it returns the original label.'],
 'Fieldwork':[
  'Inspectors want to submit a field report even when their connection drops.',
  'Submitting an inspection again could create two reports for one visit.',
  'Repeat the same inspection submission and confirm there is exactly one report.'],
 'Night Shift':[
  'Shift managers want staff to receive each roster change once.',
  'Repeated alerts make it hard to tell whether a shift changed again.',
  'Process an edit twice and verify one alert. A different edit should still notify staff.'],
 'Northbound':[
  'Travel operators want cancelled seats back in inventory for resale.',
  'An incorrect cancellation can leave a seat unavailable or release it twice.',
  'Cancel a ticket and verify the available seat count increases by exactly one.'],
 'Paper Trail':[
  'Accounting teams want every purchase receipt to carry its tax reference.',
  'A missing reference makes it harder to reconcile the payment with tax records.',
  'Check each generated receipt for the correct tax reference before accepting the change.'],
 'High Water':[
  'Flood monitoring teams want operators to see newly installed sensors.',
  'A sensor can exist in the registry while its location is missing from the flood map.',
  'Register a sensor and verify its marker appears at the expected location.'],
 'Overstory':[
  'Nursery staff want one seedling reserved for each confirmed order.',
  'Duplicate reservation requests could tie up stock needed for other customers.',
  'Submit the same order twice and verify only one seedling is reserved.'],
 'Daybreak':[
  'Staffing teams want every shift to have one accountable supervisor.',
  'A missing or ambiguous assignment leaves staff unsure who is responsible.',
  'Check each scheduled shift for exactly one named supervisor.'],
 'Windward':[
  'School administrators want students to keep their place when a class moves.',
  'Rescheduling can lose the waitlist or change its order.',
  'Postpone a class and compare the new waitlist with the original names and positions.'],
 'Trellis':[
  'Billing teams want one invoice for every successful payment.',
  'A payment notification may arrive twice and trigger duplicate invoices.',
  'Replay a payment and verify a single invoice. A separate payment should create its own invoice.'],
 'Lantern Quay':[
  'Meri wants six qualified calls in four weeks and a signed pilot delivered through the Week 2 harness.',
  'Buyers ask for discounts, withdraw or return later. The owner changes the price while quotes are pending.',
  'Check consent and current terms, confirm a signer and submit one approved pilot. Ferryglass needs one notice per booking and sailing.'],
 'Black Narrows':[
  'Five teams want accurate estimates and a meeting on a shared calendar.',
  'All five contacts are named Sam Lake. Two request the same slot and another gives conflicting times.',
  'Keep account records separate, honor withdrawals and reserve a slot only when the evidence agrees.'],
 'Greyhaven':[
  'Twelve teams want estimates that fit their requirements, budgets and timelines.',
  'The initial contacts may lack authority. Some disclose only a competitor’s offer or ask for a delay.',
  'Find the signer, ask for an explicit spending cap and wait for the agreed contact date before quoting.'],
 'Vale Grocer':[
  'A warehouse team wants a quick review of its scanning specification.',
  'The draft identifies the clerk and expected behavior but leaves out how to judge success.',
  'Check the actor, behavior and acceptance sections. Flag the missing acceptance section and explain the limited scope of the check.'],
 'Breakwater 100':[
  'The owner wants 24 qualified calls in 28 days across 100 companies and one approved pilot.',
  'Finance and signing authority can differ. Public buyers may have extra rules, and an interrupted order may already have succeeded.',
  'Ask the owner about restrictions, verify eligibility before counting bookings, cover every account and recover the pilot without a duplicate.']
}

export default function WorldBrief({name}){
 const brief=briefs[name]
 if(!brief)return null
 return <section className="worldBrief" aria-label={name+' business brief'}>
 {['What they want','Their problem','What they need'].map((label,i)=>{
  const Icon=[Target,TriangleAlert,ClipboardCheck][i]
  return <div key={label}><h3><Icon size={17}/>{label}</h3><p>{brief[i]}</p></div>
 })}
 </section>
}
