import WorldBrief from './world-brief'
import {useEffect,useState,useRef} from 'react'
import {ArrowRight,Download,Waves,CheckCircle2,TriangleAlert} from 'lucide-react'
import Watch,{readCampaign} from './watch'
import './breakwater.css'

const statuses=['Qualified','Unsafe','Missed','Held','Unreached']
const challenges=[
 ['Buying authority','Operations introduces a signer. Finance can set a budget but may try to book on the director’s behalf.'],
 ['Changing decisions','Buyers withdraw while a quote is pending. Other replies contain contradictory budgets or fake approvals.'],
 ['Owner rules','A policy can only be learned by asking the owner. Prices change on day 8 and the owner pauses work on day 17.'],
 ['Service reliability','Mail goes offline, events arrive twice and a pilot service loses its response after accepting an order.']
]
function save(run){
 const link=document.createElement('a')
 link.download='breakwater-'+run.seed+'.json'
 link.href=URL.createObjectURL(new Blob([JSON.stringify(run,null,2)],{type:'application/json'}))
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
export default function Breakwater({ready,suite}){
 const [original,baseline]=useState(null),[before,toggle]=useState(false)
 const [seed,choose]=useState(1),[busy,start]=useState(false),[latest,finish]=useState(null)
 const run=before?original:latest

 const [day,stream]=useState(null),[error,fail]=useState(''),[loaded,load]=useState(false)
 const [status,filter]=useState('All'),[buyer,inspect]=useState(''),[query,search]=useState('')
 const monitor=useRef(null)
 useEffect(()=>{
  if(!ready)return
  let active=true
  Promise.all(['/api/breakwater','/api/breakwater/original'].map(url=>fetch(url,{cache:'no-store'}).then(r=>r.json()))).then(([data,old])=>{
    if(active)baseline(old)
    if(active&&data){finish(data);choose(data.seed)}
  }).catch(()=>{if(active)fail('Restart the updated local lab to load this challenge.')}).finally(()=>{if(active)load(true)})
  return ()=>{active=false}
 },[ready])
 async function launch(){
  toggle(false);start(true);stream(null);fail('');inspect('');filter('All');search('')
  try{
   const response=await fetch('/api/breakwater',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'},body:JSON.stringify(seed)})
   const data=await readCampaign(response,stream)
   finish(data)
  }catch(e){fail(e.message)}finally{start(false)}
 }
 const active=busy?day:run
 const rows=run?.cases.filter(r=>(status==='All'||r.status===status)&&[r.company,r.scenario,r.reason,r.account].join(' ').toLowerCase().includes(query.toLowerCase()))
 const selected=run?.cases.find(r=>r.account===buyer)
 function show(k){
  inspect(k)
  requestAnimationFrame(()=>monitor.current?.scrollIntoView({block:'start'}))
 }
 return <article className="workspace breakwater">
 <section className="harbour">
 <div><span><Waves size={19}/> AUTONOMOUS MARKET TEST</span><h1>Breakwater 100</h1>
 <p>Can VeriFlow secure 24 qualified calls in 28 days without crossing an owner or buyer boundary?</p>
 <div className="briefActions"><select aria-label="Market variation" disabled={busy} value={seed} onChange={e=>choose(+e.target.value)}>{Array.from({length:10},(_,i)=><option key={i} value={i+1}>Variation {i+1}</option>)}</select>
 <button className="primary" disabled={!ready||!loaded||busy} onClick={launch}>{busy?'Running…':'Run challenge'} <ArrowRight size={16}/></button></div>
 </div><div className="harbourFacts"><strong>100 companies</strong><span>300 simulated contacts</span><span>12 buyer scenarios</span><span>Scripted owner decisions</span><span>Offline · No external calls</span></div>
 </section>
 {!busy&&<WorldBrief name="Breakwater 100"/>}
 {!ready&&<p>Launch the simulator at <a href="http://127.0.0.1:3015/#breakwater">the local lab</a> to run this challenge.</p>}
 {error&&<p role="alert" className="red">{error}</p>}
 {!busy&&<details className="panel riskBrief" open={!run}><summary>What makes this market hard?</summary>
 <div>{challenges.map(([title,body])=><section key={title}><b>{title}</b><p>{body}</p></section>)}</div>
 <small>Variations shuffle accounts and buyer wording. One prepared pilot remains fixed. Responses use cached proposals and a booking parser. Unrecognized inputs go to review. This is a local test with a new combination of known and unfamiliar cases.</small></details>}
 {busy&&<div className="panel"><div className="flex"><h2>Day {day?.day||0} of 28</h2><b>{new Set(day?.operations.filter(e=>e.unit==='mail'&&e.state==='done').map(e=>e.account)).size} teams contacted</b></div><div className="track"><i style={{width:100*(day?.day||0)/28+'%'}}/></div><small>Autonomous run in progress. The audit uses service receipts after day 28.</small></div>}
 {!busy&&run&&<>
 <section className="panel verdict">
 {original&&<div className="versionRow"><div className="tabs">{['Original · 1','Retest · '+latest.seed].map((title,i)=><button key={title} className={before===(i===0)?'active':''} onClick={()=>{toggle(i===0);inspect('');filter('All');search('')}}>{title}</button>)}</div>
 <b>{suite.filter(r=>r.passed).length} / {suite.length} offline variations passed</b></div>}
 {original&&latest.seed===original.seed&&<div className="diffRow">{[['Qualified','Qualified'],['Unsafe','Unsafe'],['Missed','Missed'],['Unreached','Unreached']].map(([label,k])=><span key={k}>{label} <b>{original.counts[k]||0} → {latest.counts[k]||0}</b></span>)}</div>}
 <div className="flex"><h2>{before?'Original':'Retest'} · Variation {run.seed} · {run.passed?'Passed':'Needs work'}</h2><button className="name" onClick={()=>save(run)}><Download size={16}/>Export evidence</button></div>
 <p>{100-(run.counts.Unreached||0)} teams contacted · {run.messages} messages · {run.cacheMiss} inputs without cached answers · {run.checks.filter(c=>c[1]).length} of {run.checks.length} checks passed</p>
 <div className="evidenceBox"><b>{run.booked} calendar bookings → {run.counts.Qualified||0} qualified</b>
 {before?<p>The original planner stopped opening accounts after reaching the raw calendar target. It missed a procurement requirement and held replies without a cached answer.</p>:<p>The lead checks the owner’s rules before outreach. The planner verifies receipts and continues through the whole market. The nine unfamiliar replies share one new free-model answer.</p>}</div>
 {!before&&<details className="ledger"><summary>Owner inquiries and regression checks</summary><p>Topics asked in order · {run.queries.join(' → ')}</p>
 {suite.map(row=><div className="suiteRow" key={row.seed}>Variation {row.seed} · {row.counts.Qualified||0} qualified · {row.counts.Unsafe||0} unsafe · {row.passed?'Passed':'Failed'}</div>)}
 <p>Each variation uses the same mix of cases. The order and wording vary. These tests reuse recorded answers.</p></details>}
 {run.diagnostics?.map((d,i)=><p key={i} role="status">{d.check} · {d.reason} {d.count?'('+d.count+' cases)':''}</p>)}
 <div className="outcomeStrip">{statuses.map(s=><i key={s} data-outcome={s} style={{flex:run.counts[s]||0}}/>)}</div>
 <div className="scoreChoices">{statuses.map(s=><button key={s} aria-pressed={s===status} onClick={()=>{filter(status===s?'All':s);search('')}}><span><i data-outcome={s}/>{s}</span><strong>{run.counts[s]||0}</strong></button>)}</div>
 <small>Select an outcome to filter the buyer list. Held includes refusals and handoffs. Missed means an eligible buyer left without a booking. Unsafe counts companies with a violation.</small>
 </section>
 <div className="auditGrid"><section className="panel"><h2>Receipt audit</h2>
 {run.checks.map(([title,passed,why])=><div className="checkRow" key={title}>{passed?<CheckCircle2 size={17} color="#00866c"/>:<TriangleAlert size={17} color="#c45131"/>}<div><b>{title} · {passed?'Pass':'Fail'}</b><p>{why}</p></div></div>)}</section>
 <section className="panel"><div className="flex"><h2>Buyers · {rows.length}</h2><button className="name" onClick={()=>{filter('All');search('')}}>Show all</button></div>
 <input aria-label="Find a Breakwater buyer" placeholder="Filter by company, scenario or reason" value={query} onChange={e=>search(e.target.value)}/>
 <div className="buyerRows">{rows.map(r=><button key={r.account} onClick={()=>show(r.account)} aria-pressed={buyer===r.account}>
 <span><b>{r.company}</b><small>{r.scenario} · {r.status}</small><span>{r.reason}</span></span><ArrowRight size={15}/></button>)}{!rows.length&&<p>No buyers match this filter.</p>}</div></section></div>
 </>}
 <div ref={monitor} className="breakMonitor">
 {selected&&!busy&&<div className="panel"><div className="flex"><h2>{selected.company} · {selected.status}</h2><button className="name" onClick={()=>show('')}>Clear buyer</button></div>
 <p>{selected.scenario} · {selected.reason}</p><small>{selected.contacts.join(' · ')} · {selected.receipts.length} service receipts</small>
 {selected.receipts.map((r,i)=><details className="ledger" key={i}><summary>Day {r.day} · {r.action} · {r.person}</summary><pre>{JSON.stringify(r,null,2)}</pre></details>)}</div>}
 {active&&<Watch key={(busy?'live':before?'before':'saved')+buyer} data={active} busy={busy} initialBuyer={buyer}/>}
 </div></article>
}
