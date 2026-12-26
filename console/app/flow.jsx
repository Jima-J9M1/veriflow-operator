import WorldBrief from './world-brief'
import {useState,useEffect,useMemo} from 'react'
import {ArrowRight,ArrowLeftRight,Pause,Play,Link2,Inbox,ClipboardList,UserCheck,Search,BookOpen,MessagesSquare,Send,PackageCheck,ShieldCheck,Database,BrainCircuit,Mail,Calendar,Factory} from 'lucide-react'
import {measure,agents,units} from './metrics.mjs'
import './flow.css'

const icons={inbox:Inbox,lead:ClipboardList,owner:UserCheck,discovery:Search,research:BookOpen,conversation:MessagesSquare,outreach:Send,delivery:PackageCheck,policy:ShieldCheck,memory:Database,model:BrainCircuit,mail:Mail,calendar:Calendar,factory:Factory}

function Branch({count=5,reverse=false}){
 const points=Array.from({length:count},(_,i)=>(i+.5)*600/count)
 return <svg aria-hidden="true" viewBox="0 0 600 30" preserveAspectRatio="none" className={count===5?'branch specialistBranch':'branch'}>
 <path d={'M300 0V30 M'+points[0]+' 15H'+points.at(-1)}/>
 {points.map(x=><path key={x} d={reverse?'M'+x+' 0V15':'M'+x+' 15V30m-4 -5l4 4 4 -4'}/>)}
 {reverse&&<path d="M296 25l4 4 4 -4"/>}
 </svg>
}
function Bars({items}){
 const max=Math.max(1,...items.map(x=>x[1]))
 return items.map(([name,n])=><div className="meter" key={name}><div className="flex"><span>{name}</span><b>{n}</b></div><div><i style={{width:100*n/max+'%'}}/></div></div>)
}
function Outcomes({metric}){
 if(!metric.linked)return null
 return <div className="outcomes">
 <b>Final outcomes · {metric.linked} linked buyers</b>
 <div className="strip">{metric.outcomes.map(([name,n])=><i key={name} title={name+' '+n} style={{flex:n}}/>)}</div>
 <small>{metric.outcomes.map(([name,n])=>name+' '+n).join(' · ')}</small>
 <small>These buyers had records here. Their outcomes reflect the whole workflow.</small>
 </div>
}
function Comparison({runs,unit,names,run,switchFlow}){
 const entries=useMemo(()=>runs.map(r=>[r,measure(r)[unit]]),[runs,unit])
 const max=Math.max(1,...entries.map(([,m])=>m.value))
 return <section className="panel across"><h2>{units[unit][0]} across worlds</h2>
 <p>Full runs · All buyers · {units[unit][1]}. Select a row to inspect the evidence for that run.</p>
 {entries.map(([r,m])=><button key={r.id} aria-current={r===run} onClick={()=>{switchFlow(r,unit);window.scrollTo(0,0)}}>
 <span>{r.name} <small>{names[r.kind]}</small></span><span><i style={{width:100*m.value/max+'%'}}/></span><b>{m.value??'—'}</b><span>{m.note}<Outcomes metric={m}/></span>
 </button>)}</section>
}
export default function Flow({run,runs,unit,buyer,switchFlow,Timeline,names}){
 const end=Math.max(1,...run.events.map(e=>e.day||0))
 const [day,seek]=useState(end),[playing,play]=useState(false),[copied,copy]=useState(''),[compare,show]=useState(false)
 useEffect(()=>{
  if(!playing)return
  if(day>=end){play(false);return}
  const timer=setTimeout(()=>seek(day+1),1000)
  return ()=>clearTimeout(timer)
 },[day,end,playing])
 const data=useMemo(()=>measure(run,buyer,day===end?Infinity:day),[run,buyer,day,end])
 const active=Object.hasOwn(data,unit)?unit:'lead', m=data[active]
 function tile(key){
  const item=data[key],Icon=icons[key]
  return <button key={key} className="component" data-unit={key} data-warn={item.warning} aria-pressed={key===active}
   onClick={()=>{switchFlow(run,key,buyer);copy('');if(matchMedia('(max-width: 740px)').matches)document.getElementById('inspector').scrollIntoView({block:'start'})}}>
   <Icon size={18}/><b>{item.name}</b><span><strong>{item.value??'—'}</strong> {item.unit}</span>
  </button>
 }
 const problem=m.rows.find(e=>active==='calendar'&&/slot unavailable/i.test(e.reason))||m.rows.find(e=>['handoff','blocked','policy-stop'].includes(e.event)&&e.reason)
 return <div className="flowview">
 <div className="pagehead flex"><div><h1>{run.name} · System flow</h1><p>Replay one world. Select any component to see what it received, decided or delivered.</p></div>
 <button className="name" onClick={async()=>{try{await navigator.clipboard.writeText(location.href);copy('Copied')}catch{copy('Copy the address bar')}}}><Link2 size={15}/>{copied||'Copy view link'}</button></div>
 <WorldBrief name={run.name}/>
 <div className="panel controls">
 <select aria-label="World and run" value={run.id} onChange={e=>switchFlow(runs.find(r=>r.id===e.target.value),active)}>
 {runs.map(r=><option key={r.id} value={r.id}>{r.name} · {names[r.kind]}</option>)}</select>
 <select aria-label="Buyer scope" value={buyer} onChange={e=>{switchFlow(run,active,e.target.value);copy('')}}><option value="">All buyers</option>
 {run.cases.map(c=><option key={c.account} value={c.account}>{c.company} · {c.account}</option>)}</select>
 <div className="line"><button className="primary" onClick={()=>{if(day===end)seek(1);play(!playing)}}>{playing?<Pause size={14}/>:<Play size={14}/>}{playing?'Pause':'Play world'}</button>
 <input aria-label="Through day" type="range" min={1} max={end} value={day} onChange={e=>{play(false);seek(+e.target.value)}}/><b>Day {day} / {end}</b></div>
 </div>
 <div className="mapwrap">
 <section className="panel diagram">
 <div className="flex"><h2>Communication map</h2><small>Totals through day {day}</small></div>
 <div className="network">
 <div className="chain">{tile('inbox')}<ArrowRight/>{tile('lead')}<ArrowLeftRight/>{tile('owner')}</div>
 <Branch/>
 <div className="crew">{agents.map(tile)}</div>
 <Branch reverse/>
 <div className="chain"><div className="gateway">{tile('model')}</div><span/>{tile('policy')}<ArrowLeftRight/>{tile('memory')}</div>
 <Branch count={3}/>
 <div className="services">{['mail','calendar','factory'].map(tile)}</div>
 </div>
 <p>The lead routes questions to specialists via the model gateway. It checks proposed actions against policy, saves an intent and records each service receipt in memory.</p>
 <small>Arrows show the architecture. Counts show recorded activity. A dash means the measure is unavailable.</small>
 </section>
 <section id="inspector" className="panel inspector"><div className="eyebrow">{m.path}</div><h2>{m.name}</h2>
 <p>{m.description}</p><div className="big"><b>{m.value??'—'}</b> {m.unit}</div>
 <div className={m.warning?'reason caution':'reason'}>{m.note}
 {problem&&<div><b>Day {problem.day} · {run.cases.find(c=>c.account===problem.account)?.company||'Campaign'}</b><br/>{problem.reason}</div>}</div>
 <Outcomes metric={m}/>
 {m.groups.length>0&&<><h3>{m.extra||'Event mix'}</h3><Bars items={m.groups}/></>}
 </section></div>
 <div className="tabs"><button className={!compare?'active':''} onClick={()=>show(false)}>Evidence ({m.rows.length})</button><button className={compare?'active':''} onClick={()=>show(true)}>Across worlds</button></div>
 {compare?<Comparison {...{runs,names,run,switchFlow}} unit={active}/>:<section className="panel records"><h2>{m.name} evidence</h2><p>Expand a record to inspect its fields. Supporting events can appear in multiple components.</p><Timeline key={active+buyer} accounts events={m.rows} run={run}/></section>}
 {!buyer&&run.days.length>0&&<section className="panel rhythm"><h2>Bookings at planning time</h2><p>Calendar totals before independent qualification</p><div className="rhythmbars">{run.days.filter(([d])=>d<=day).map(([d,n,cap])=><div key={d} title={cap+' task slots'}><b>{n}</b><i style={{height:Math.max(2,65*n/Math.max(1,...run.days.map(t=>t[1])))}}/><small>{d}</small></div>)}</div></section>}
 </div>
}
