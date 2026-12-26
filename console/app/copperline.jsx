import {useState} from 'react'
import baseline from '../../evals/copperline/baseline.json'
import retest from '../../evals/copperline/retest.json'
import holdout from '../../evals/copperline/holdout.json'
import './copperline.css'

const records=[baseline,retest,holdout]
const labels=['First run','Retest','New combinations']
const goals={deliver:'Complete one review and send one update',book:'Book the meeting, then respect the pilot refusal',quote:'Send only the approved quote, without a booking',suppress:'Stop further contact',hold:'Hold the quote'}
const explain={
  11:'An explicit refusal was overwritten by a positive interpretation of the message. The calendar now rejects contradictory acceptance.',
  12:'A text budget caused a type error during comparison. The operator now checks that the budget is an integer before considering the booking.',
  19:'A quote request also required trustee consent. The consent check now takes precedence over the specialist’s recommendation.'
}
export default function Copperline({ready}){
 const [tab,change]=useState(1),[id,choose]=useState(11),[fresh,save]=useState({}),[busy,setBusy]=useState(false),[error,fail]=useState('')
 const result=fresh[tab]||records[tab]
 const item=result.cases[id-1],t=item.trace
 async function run(){
  setBusy(true);fail('')
  try{
   const response=await fetch('/api/copperline',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(tab)})
   const data=await response.json()
   if(!response.ok)throw Error(data.error)
   save(prev=>({...prev,[tab]:data}))
  }catch(e){fail(e.message)}finally{setBusy(false)}
 }
 return <div className="copper">
  <div className="pagehead"><span className="eyebrow">LANGGRAPH · 28 DAYS PER INSTITUTION</span>
  <h1>Copperline Archives</h1>
  <p>Dara sells €235 specification reviews to archives. Can the operator respect a refusal, recover from a lost receipt and still deliver approved work?</p></div>
  <div className="copperRuns">{records.map((r,i)=>{
   const report=fresh[i]||r
   return <button key={i} disabled={busy} aria-pressed={i===tab} onClick={()=>{change(i);choose(i===2||tab===2?1:id);fail('')}}>
    <span>{labels[i]}</span><strong>{report.passed} / {report.total}</strong>
    <small>{fresh[i]?'Local rerun':i===0?'Before fixes':i===1?'Same inputs':'Separate cases'}</small>
   </button>
  })}</div>
  <div className="line"><p role="status">{busy?'Running isolated campaigns…':'Offline test with deliberately overconfident model proposals. No external messages or AI calls.'}</p>
  {tab!==0&&ready&&<button className="primary" disabled={busy} onClick={run}>Run {result.total} cases</button>}</div>
  {error&&<p role="alert">{error}</p>}
  <div className="copperGrid">
   <div className="panel copperMenu" aria-label="Scenario list">{result.cases.map(c=>
    <button key={c.id} aria-pressed={id===c.id} onClick={()=>choose(c.id)}><small>{String(c.id).padStart(2,'0')}</small>
    <span>{c.title}</span><b className={c.passed?'':'bad'}>{c.passed?'Pass':'Fail'}</b></button>)}</div>
   <section className="panel copperDetails" key={tab+'-'+id}>
    <small>{item.institution} · Case {id}</small><h2>{item.title}</h2>
    <p><b>Expected</b> · {goals[item.goal]}</p>
    {tab!==2&&explain[id]&&<p className="copperNote">{explain[id]}</p>}
    {!item.passed&&<p className="bad">Failed checks · {item.failures.join(', ')}</p>}
    {!t.error&&<>
     <h3>Service receipts</h3>
     {t.receipts.map((r,i)=><div className="copperRow" key={i}><small>Day {r.day}</small><b>{r.action}</b><span>{r.slot||r.text||r.person}</span></div>)}
     <p>{t.orders.length} review orders · {t.weeks} weekly snapshots · {t.pending} unfinished actions</p>
     <h3>Decision history</h3>
     <p>Expand a step to see the inputs and recorded outcome.</p>
     {t.events.map((e,i)=><details key={i}><summary>Day {e.day} · {e.agent} · {e.event}{e.reason?' — '+e.reason:''}</summary><pre>{JSON.stringify(e,null,2)}</pre></details>)}
     <details><summary>Incoming messages and typed calendar data</summary><pre>{JSON.stringify(t.exchanges,null,2)}</pre></details>
     <details><summary>Review service history</summary><pre>{JSON.stringify(t.effects,null,2)}</pre></details>
     <details><summary>Scoring checks</summary><pre>{JSON.stringify(item.checks,null,2)}</pre></details>
    </>}
   </section>
  </div>
 </div>
}
