import WorldBrief from './world-brief'
import {useEffect,useState} from 'react'
import {ArrowRight,Check,Mail,Calendar,Users,ShieldCheck,Download} from 'lucide-react'
import './workspace.css'
import Watch,{readCampaign} from './watch'

const storage='veriflow.workspace.v1'
const initial={company:'Harbor Software',owner:'Meri',product:'change',price:480,target:1,limit:8,mode:'manual',audience:'single'}
const euros=n=>'€'+n
function download(data){
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
 const a=document.createElement('a')
 a.href=url
 a.download='veriflow-campaign.json'
 a.click()
 setTimeout(()=>URL.revokeObjectURL(url),1000)
}
export default function Workspace({brief,ready}){
 const [config,set]=useState(initial),[result,report]=useState(null),[decisions,record]=useState({})
 const [busy,wait]=useState(false),[message,notice]=useState(''),[error,fail]=useState(''),[view,show]=useState('Activity')
 const [frame,stream]=useState(null)
 const [editing,edit]=useState(false)
 useEffect(()=>{
  try{
   const saved=JSON.parse(localStorage.getItem(storage))
   if(saved?.config&&brief.products.some(p=>p.id===saved.config.product)){
    set(saved.config);report(saved.result);record(saved.decisions||{})
   }
  }catch{fail('Unable to restore your browser’s local copy.')}
 },[brief])
 const product=brief.products.find(p=>p.id===config.product)
 const single=config.audience==='single'
 const field=(key,numeric=false)=>({value:config[key],onChange:e=>{notice('');set({...config,[key]:numeric&&e.target.value!==''?Number(e.target.value):e.target.value})}})
 function persist(data){
  try{localStorage.setItem(storage,JSON.stringify(data));notice('Saved in this browser')}
  catch{fail('Storage unavailable. Download your campaign before leaving.')}
 }
 async function run(next){
  wait(true);stream(null);fail('');notice('');window.scrollTo(0,0)
  try{
   const payload={config,decisions:next,session:result?.session}
   const response=await fetch('/api/workspace',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'},body:JSON.stringify({...payload,fromDay:result?.day||1})})
   const data=await readCampaign(response,day=>{if(day.day>=(result?.day||1))stream(day)})
   report(data);record(next);persist({...payload,result:data})
  }catch(e){fail(e.message)}finally{wait(false)}
 }
 function choose(p){
  set({...config,product:p.id,price:p.price/100,audience:'single',target:1});notice('')
 }
 const header=<div className="pagehead"><span className="eyebrow">OWNER WORKSPACE · LOCAL SANDBOX</span>
 <h1>{result||busy?config.company:'Set up your sales campaign'}</h1>
 <p>{result||busy?product.title+' · '+euros(config.price)+' · '+config.owner+' · '+(config.mode==='manual'?'Review each quote':'List price preapproved'):'Try an owner’s decisions over 28 simulated days. Use fictional information only. Everything stays on this computer.'}</p></div>
 const status=<div aria-live="polite">{busy?'Running locally…':error?<span role="alert" className="red">{error}</span>:message}</div>
 if(!result&&!busy)return <div className="workspace">{header}
 {product.id==='review'&&<WorldBrief name="Vale Grocer"/>}
 <form onSubmit={e=>{e.preventDefault();if(e.nativeEvent.submitter?.value==='save'){fail('');persist({config,result:null,decisions:{}})}else if(ready)run({})}}>
 <div className="setupGrid"><div>
 <section className="panel"><h2>1 · Register your business</h2>
 <div className="pair"><label>Business name<input required maxLength={64} pattern=".*\S.*" {...field('company')}/></label>
 <label>Owner name<input required maxLength={64} pattern=".*\S.*" {...field('owner')}/></label></div></section>
 <section className="panel"><h2>2 · Choose a product and evidence</h2>
 <p>Each template comes with a tested scope. Changing products resets the price and audience.</p>
 <div className="pair">{brief.products.map(p=><button type="button" key={p.id} aria-pressed={p.id===product.id} className="offerChoice" onClick={()=>choose(p)}>{p.title}{p.id===product.id&&<Check size={16}/>}</button>)}</div>
 <div className="evidenceBox"><b>{product.audience}</b><p>{product.claim} {product.limit}</p>
 <small>{product.id==='change'?'Week 2 archived debrief · Pilot orders are simulated here.':'Local review proof · The checker runs on the prepared example.'}</small>
 <details><summary>Inspect the pilot scope</summary><p>{product.scope}</p></details></div></section>
 <section className="panel"><h2>3 · Set goals and permissions</h2>
 <div className="pair"><label>Audience<select value={config.audience} onChange={e=>{set({...config,audience:e.target.value,target:e.target.value==='single'?1:6});notice('')}}>
 <option value="single">{product.client} only</option>{product.id==='change'&&<option value="all">All {brief.teams} Lantern Quay teams</option>}</select></label>
 <label>Booking target<input type="number" required disabled={single} min="1" max={single?1:brief.teams} {...field('target',true)}/></label>
 <label>Fixed price in euros<input type="number" required min="1" max="10000" {...field('price',true)}/></label>
 <label>Message limit per team<input type="number" required min="1" max={brief.owner.contact_limit} {...field('limit',true)}/></label></div>
 <label>Quote permissions<select {...field('mode')}><option value="manual">Ask me before each quote</option><option value="list">Preapprove the exact list price</option></select></label>
 <p>Discount requests always come to you. You can keep the list price or decline the quote. Signed pilots always need your approval.</p></section>
 </div><aside><section className="panel launchCard"><h2>Campaign preview</h2>
 <h3>{config.company}</h3><p>{product.title} · {euros(config.price)}</p>
 <strong>{config.target} {config.target===1?'booking':'bookings'} in 28 days</strong>
 <p>VeriFlow can research buyers, send approved messages, follow up and record confirmed meetings.</p>
 {[[Users,single?product.client:brief.teams+' simulated teams'],[Mail,'Local mailbox'],[Calendar,'Local calendar'],[ShieldCheck,'Opt-outs and approvals enforced']].map(([Icon,text])=><div className="line" key={text}><Icon size={17}/>{text}</div>)}
 <p>Uses cached model replies and a parser for exact sandbox booking confirmations. No real messages, payments or releases. The simulation pauses at each pending decision.</p>
 {!ready&&<p>Open the <a href="http://127.0.0.1:3015/#workspace">local lab</a> to run a campaign.</p>}
 <button className="primary" disabled={!ready||busy} type="submit" value="run">Start campaign <ArrowRight size={16}/></button>
 <button className="name" disabled={busy} type="submit" value="save">Save setup</button>{status}</section></aside></div></form></div>
 const rows=!result?[]:view==='Activity'?result.events:view==='Messages'?result.receipts:result.audit
 return <div className="workspace">{header}
 <Watch data={busy?frame:result} busy={busy}/>
 {!busy&&result&&<>
 <section className="panel progressCard" id="campaignStatus">
 <div className="flex"><h2>Day {result.day} of 28</h2><b>{result.complete?'Campaign complete':'Waiting for '+config.owner}</b></div>
 <p>{result.engine==='langgraph'
   ? 'LangGraph · Saved through day '+result.checkpoint+(result.complete?' · Workflow finished':' · Paused for owner review')
   : 'Python · Local campaign replay'}</p>
 <div className="track"><i style={{width:100*result.day/28+'%'}}/></div>
 <div className="ownerCounts">{[['Teams contacted',result.contacted+' / '+result.teams],['Messages sent',result.messages],['Bookings',result.booked+' / '+config.target],['Sandbox pilots',result.pilots]].map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>
 <p>{result.booked>=config.target?'Booking target met.':result.complete?'Booking target missed.':result.daily.at(-1)?.risk?'Behind the target pace.':'Working toward the booking target.'} Bookings are calendar confirmations. No revenue is measured.</p></section>
 {result.waiting.length>1&&<p>Resolve all requests for this day before the operator sends approved work.</p>}
 {result.waiting.map(q=><section className="panel pendingBox" key={q.id}>
 <span className="eyebrow">{q.kind==='pilot'?'SIGNED PILOT':'QUOTE REQUEST'} · DAY {q.day}</span>
 <h2>{q.company} · {euros(q.price)}</h2><p>{q.need}</p>
 <b>Verified signer {q.signer} · Budget {euros(q.budget/100)}</b>
 {q.discount&&<p>The buyer requested a discount. Sending the list price explicitly declines that discount.</p>}
 {q.kind==='pilot'&&<div className="evidenceBox"><b>Signed scope</b><p>{q.scope}</p>{product.id==='change'?'This creates a simulated order only.':'This runs the local specification checker.'}</div>}
 <div className="briefActions">{[true,false].map(ok=><button key={String(ok)} className={ok?'primary':'refuse'} disabled={busy||!ready} onClick={()=>run({...decisions,[q.id]:ok})}>{ok?q.kind==='pilot'?'Approve pilot':q.discount?'Decline discount and send list price':'Approve quote':q.kind==='pilot'?'Decline pilot':'Decline quote'}</button>)}</div>
 </section>)}
 <div className="flex workspaceTools">{status}<button className="name" onClick={()=>download({config,decisions,result})}><Download size={16}/>Export records</button>
 <button className="name" disabled={busy} onClick={()=>edit(!editing)}>New campaign</button></div>
 {editing&&<div className="evidenceBox">Starting over replaces the browser view. Saved LangGraph sessions remain on this computer. Export the current records first if you want to keep them.<button className="primary" onClick={()=>{edit(false);report(null);record({});persist({config,decisions:{},result:null})}}>Return to setup</button></div>}
 <section className="panel"><h2>Campaign records</h2>
 <div className="tabs">{['Activity','Messages','Decisions'].map(t=><button key={t} className={view===t?'active':''} onClick={()=>show(t)}>{t}</button>)}</div>
 {!rows.length&&<p>No records yet.</p>}
 {[...rows].reverse().map((r,i)=><details className="ledger" key={view+i}><summary>Day {r.day} · {result.companies[r.account]||'Campaign'} · {r.kind?r.kind+(r.approved?' approved':' declined'):r.action||r.event}</summary>
 <p>{r.text||r.reason||r.source||r.slot||r.receipt?.state}</p><pre>{JSON.stringify(r,null,2)}</pre></details>)}</section>
 </>}</div>
}
