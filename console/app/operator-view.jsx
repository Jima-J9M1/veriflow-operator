import {useState} from 'react'
import sample from '../../evals/contract-rehearsal.json'
import './operator-view.css'

// Explanations for the fixed Footlight fixture. Results and receipts come from the run.
const guide={
 clock:['Start the clock','The session starts tracking business time. This tick advances the clock without sending a message.'],
 initial:['Set the price','Uma, the owner of Footlight, sets the first price for preparing one show list at €180.'],
 scope:['Read the request','Riverbend Comedy needs a list for the door staff. A seat should appear once if it is still paid. Their budget is €195. VeriFlow asks for a concrete example before quoting.','question'],
 example:['Check an example','Two payments for seat D4 should produce one entry. A payment followed by a cancellation for C2 should produce none. These are examples, separate from the final seats.'],
 price:['Replace the price','Uma changes the price to €155. Revision 2 replaces revision 1, so approval for the older price can no longer authorize a quote.'],
 stale:['Check the €180 approval','An approval arrives for revision 1. The price is within budget, but Uma has replaced it. VeriFlow sends the event for review and holds the quote.'],
 'price-ok':['Approve €155','The approval matches revision 2. VeriFlow prepares the €155 quote for the venue director.','quote'],
 meeting:['Book the rehearsal','The director accepts a call for day 12 at 16:20 UTC. VeriFlow records one booking.','calendar'],
 signed:['Record the signature','The customer signs the agreed work. The long scope value identifies exactly which work they signed. Production still needs approval.'],
 approved:['Authorize production','Approval references the signed scope. The local adapter reports the service is live, so VeriFlow prepares an update for the director.','update'],
 verified:['Verify the list','VeriFlow checks that the printer reports the same live status as the saved record. The local service stores the seats shown below.']
}
export default function OperatorView({ready}){
 const [data,setData]=useState(sample),[selected,select]=useState('scope'),[busy,setBusy]=useState(false),[error,setError]=useState('')
 async function run(){
  setBusy(true);setError('')
  try{
   const response=await fetch('/api/operator',{method:'POST',body:'1',headers:{'Content-Type':'application/json'}})
   const result=await response.json()
   if(!response.ok)throw new Error(result.error)
   setData(result)
  }catch(e){setError('Test failed. Showing the previous result. '+e.message)}
  finally{setBusy(false)}
 }
 const event=data.events.find(e=>e.event_id===selected)
 const result=data.results.find(r=>r.event===selected)
 const [title,why,action]=guide[selected]
 const receipt=data.receipts.find(r=>r.action===action)
 return <div className="opDesk">
  <div className="opTitle"><div><div className="eyebrow">Footlight · {data===sample?'Recorded example':'Fresh local result'}</div>
   <h1>Riverbend Comedy’s door list</h1></div>
   <button className="primary" onClick={run} disabled={!ready||busy}>{busy?'Running…':'Run local test'}</button></div>
  <p>Uma runs Footlight. Riverbend wants her team to remove duplicate and cancelled seats before the show. Follow how VeriFlow handles the order in a local simulation.</p>
  {!ready&&<p>Start the local lab to rerun this example.</p>}
  {error&&<p role="alert">{error}</p>}
  <div className="opPath">Customer request → Example → Price approval → Booking → Signature → Printer → Confirmation</div>
  <section className="panel opGrid">
   <div className="opSteps">{data.events.map(e=><button key={e.event_id} aria-pressed={selected===e.event_id} onClick={()=>select(e.event_id)}>
    <small>Day {e.virtual_now/86400}</small>{guide[e.event_id][0]}</button>)}</div>
   <article><span className={'badge '+(result.disposition==='review'?'miss':'win')}>{result.disposition}</span>
    <h2>{title}</h2><p>{why}</p>
    <h3>Input · {event.kind}</h3><p>{event.payload.data.text||event.payload.action}</p>
    <h3>Decision · {result.disposition}</h3><p>{result.reason||'Processed'}</p>
    <h3>Outgoing action</h3><p>{receipt?.text||receipt?.slot||'No outgoing message or booking.'}</p>
    {selected==='verified'&&<strong>Final seats · {data.service.seats.join(' and ')}</strong>}
    <details key={selected}><summary>Inspect input and output</summary><pre>{JSON.stringify({event,result,receipt,service:selected==='verified'?data.service:undefined},null,2)}</pre></details>
   </article>
  </section>
  <section className="panel opRecovery"><div className="eyebrow">Delivery test · simulated seconds</div>
   <h2>{data.world_receipts} saved actions · writes after stop {data.post_stop_write}</h2>
   <p>The test queues the actions above and takes the mock service offline for {data.outage_ms/1000} seconds. The queue restarts after the first failure. Later the service saves the quote but loses its reply. After another restart, VeriFlow finds the matching quote and skips a second write.</p>
   <div className="opScroll"><table><thead><tr><th>Elapsed</th><th>Action</th><th>Attempt</th><th>Result</th></tr></thead>
   <tbody>{data.history.map((h,i)=><tr key={i}><td>{h.elapsed/1000}s</td><td>{h.action}</td><td>{h.attempt}</td><td>{h.result==='retry'?'Retry in '+h.delay/1000+'s':h.result==='reconciled'?'Existing record verified':'Saved'}</td></tr>)}</tbody></table></div>
   <h3>Local tool response times</h3><p>{Object.entries(data.timings_ms).map(([k,v])=>k+' '+v+' ms').join(' · ')}</p>
  </section>
 </div>
}
