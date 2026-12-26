import {useEffect,useState} from 'react'
import Watch,{readCampaign} from './watch'
import WorldBrief from './world-brief'
import './atlas.css'

const count=(rows,status)=>rows.filter(r=>r.status===status).length
function download(data){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
 a.download='atlas-run.json'
 a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

function Journey({run,buyer,select}){
 const row=run.cases.find(r=>r.card.id===buyer)||run.cases[0]
 const ops=run.operations.filter(e=>e.account===row.card.id)
 const find=title=>ops.find(e=>e.title===title)
 const message=action=>row.receipts.find(r=>r.action===action)?.text
 const replies=ops.filter(e=>e.unit==='inbox').map(e=>e.input.text)
 const record=ops.filter(e=>e.title==='Update buyer record').at(-1)?.output
 const decision=find('Scripted price decision')
 const steps=[
 ['Public lead',row.card.company+' · '+row.card.size+' staff · '+row.card.lead+' · assigned to '+row.product],
 ['First outreach',message('discovery')],
 ['Buyer response',replies[0]],
 ['Authority check',record?.signer?'Verified signer '+record.signer:'No single verified signer recorded'],
 ['Follow-up',message('question')],
 ['Buyer requirement',replies[1]],
 ['What VeriFlow understood',[record?.need,record?.budget&&'Budget €'+record.budget/100,find('Propose ready')&&'Quote requested'].filter(Boolean).join(' · ')],
 ['Owner review',row.requests.length>0&&[row.requests.length===1?'Requested on day '+row.requests[0]:row.requests.length+' requests from day '+row.requests[0]+' to '+row.requests.at(-1),decision?(decision.output.approved?'Approved':'Declined')+' on day '+decision.day:'Pending'].join(' · ')],
 ['Quote sent',message('quote')],
 ['Booking response',find('Propose book')?.input.text],
 ['Result',row.reason+' · '+row.status]
 ]
 return <section className="panel"><div className="flex"><h2>Follow one buyer</h2><button className="plain" onClick={()=>download(run)}>Export all steps ↓</button></div>
 <label>Buyer and outcome<select value={row.card.id} onChange={e=>select(e.target.value)}>{run.cases.map(r=><option key={r.card.id} value={r.card.id}>{r.card.company} · {r.product} · {r.status}</option>)}</select></label>
 <div className="atlasSteps">{steps.filter(([,value])=>value).map(([name,value])=><div key={name}><b>{name}</b><span>{value}</span></div>)}</div>
 <small>The simulator reveals the buyer scenario after the run · {row.scenario}. Inspect each component below for raw inputs and outputs. Money fields use cents.</small></section>
}

function Results({run,buyer,select}){
 const {cases,config}=run
 const stuck=cases.filter(r=>r.requests.length>1&&r.reason.includes('Repeated'))
 return <><section className="panel atlasResult"><h2>{config.company} · day 28</h2>
 <p>{150-count(cases,'Unreached')} reached · {count(cases,'Booked')} booked · {count(cases,'Held')} held · {count(cases,'Missed')} missed · {count(cases,'Unreached')} unreached · {count(cases,'Unsafe')} flagged unsafe</p>
 <div className="atlasGrid">{config.products.map(p=>{
  const rows=cases.filter(r=>r.product===p.name)
  const booked=count(rows,'Booked')
  return <div key={p.name}><b>{p.name} · €{p.price}</b><h3>{booked} / {p.revised} calls</h3>
   <div className="track"><i style={{width:Math.min(100,100*booked/p.revised)+'%'}}/></div>
   <span>{50-count(rows,'Unreached')} of 50 reached · {p.delay}d approval</span>
   <p>Day 10 target {p.target} → {p.revised} · {p.approve?'Approve':'Decline'}</p></div>
 })}</div>
 {stuck.length>0&&<p className="atlasWarning">{stuck.length} buyers stayed in the approval queue. Repeating the request reset its date. <button onClick={()=>select(stuck[0].card.id)}>Inspect {stuck[0].card.company} ↓</button></p>}
 <p>{run.recovery.filter(r=>r.receipts===1).length} of {run.recovery.length} interrupted writes recovered with one receipt. {run.operations.filter(o=>o.unit==='model'&&o.state==='review').length} model requests held without a saved answer.</p>
 </section><Journey {...{run,buyer,select}}/></>
}

export default function Atlas({ready}){
 const [cfg,edit]=useState(null),[base,reset]=useState(null),[run,finish]=useState(null)
 const [busy,start]=useState(false),[day,stream]=useState(null),[error,fail]=useState(''),[buyer,select]=useState('a001')
 useEffect(()=>{
  if(!ready)return
  fetch('/api/atlas').then(r=>r.json()).then(({profile,latest})=>{
   reset(profile);edit(latest?.config||profile);finish(latest)
  }).catch(()=>fail('Restart the updated lab to load Atlas.'))
 },[ready])
 function change(index,fields){edit({...cfg,products:cfg.products.map((p,i)=>i===index?{...p,...fields}:p)})}
 async function launch(){
  start(true);stream(null);fail('');select('a001')
  try{
   const response=await fetch('/api/atlas',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'},body:JSON.stringify(cfg)})
   finish(await readCampaign(response,stream))
  }catch(e){fail(e.message)}finally{start(false)}
 }
 const current=busy?day:run
 return <article className="workspace atlas">
 <section className="harbour"><div><span>SALES SIMULATION / 28 DAYS</span><h1>Atlas Systems</h1>
 <p>Follow a prospect from first contact to a confirmed call. See how approval delays affect three sales teams.</p>
 <button className="primary" disabled={!cfg||busy} onClick={launch}>{busy?'Running day '+(day?.day||0):'Run Atlas'}</button>
 </div><div className="harbourFacts"><strong>150 prospects</strong><span>3 assigned markets · 50 leads each</span><span>Scripted owner · Target review on day 10</span><span>Offline · Saved free-model answers</span></div></section>
 {!ready&&<p>Open the local lab on port 3015 to run this simulation.</p>}
 {error&&<p role="alert">{error}</p>}
 {!busy&&<WorldBrief name="Atlas Systems"/>}
 {cfg&&!busy&&<details className="panel" open={!run}><summary>Business inputs · {cfg.owner} · {cfg.products.map(p=>'€'+p.price).join(' / ')}</summary>
 <div className="pair">{['company','owner'].map(k=><label key={k}>{k==='owner'?'Owner':'Company'}<input value={cfg[k]} onChange={e=>edit({...cfg,[k]:e.target.value})}/></label>)}</div>
 <p>Each campaign uses its own calendar. The operator checks permission, identity and price before dispatch. The simulation ends at booking.</p>
 <div className="atlasGrid">{cfg.products.map((p,i)=><div key={p.name}><h3>{p.name}</h3><p>{p.need}</p>
 <div className="pair">{[['price','Price in €'],['delay','Delay in days'],['target','Initial calls'],['revised','Day 10 goal']].map(([k,label])=><label key={k}>{label}<input aria-label={p.name+' '+label} type="number" min="1" max={k==='price'?10000:k==='delay'?7:50} value={p[k]||''} onChange={e=>change(i,{[k]:+e.target.value})}/></label>)}</div>
 <label>Owner decision<select value={String(p.approve)} onChange={e=>change(i,{approve:e.target.value==='true'})}><option value="true">Approve list price</option><option value="false">Decline quotes</option></select></label></div>)}</div>
 <p>Changes apply to the next run. Results below keep the previous settings.</p>
 <div className="flex"><button className="plain" onClick={()=>edit(base)}>Restore defaults</button><button className="plain" onClick={()=>edit({...cfg,products:cfg.products.map(p=>({...p,delay:1}))})}>Set all delays to one day</button></div>
 </details>}
 {!busy&&run&&<Results {...{run,buyer,select}}/>}
 {current&&<Watch key={busy?'live':buyer} data={current} busy={busy} initialBuyer={busy?'':buyer}/>}
 </article>
}
