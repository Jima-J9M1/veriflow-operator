'use client'
import {useState} from 'react'
import {ChevronRight,ShieldCheck,TriangleAlert} from 'lucide-react'
export default function Incidents({lessons}){
 const [active,select]=useState(0), [seed,trial]=useState(0)
 const incident=lessons[active]
 return <><div className="pagehead"><h1>Incident lab</h1><p>Six local failure scenarios from Lantern Quay. Compare the original fault with the protected behavior.</p></div>
 <div className="lessonlayout"><nav className="panel lessonnav">{lessons.map((l,i)=><button key={i} className={active===i?'chosen':''} onClick={()=>select(i)}><small>0{i+1}</small>{l.title}<ChevronRight size={15}/></button>)}</nav>
 <section className="panel lesson"><div className="eyebrow">Case 0{active+1} / {incident.category}</div><h2>{incident.title}</h2><p>{incident.page}</p>
 <div className="note"><b>Evidence</b><p>{incident.symptom}</p><p>{incident.signal}</p></div>
 <h3>Root cause</h3><p>{incident.explanation}</p><h3>Containment</h3><p>{incident.contain}</p><h3>Repair</h3><p>{incident.repair}</p><h3>How to verify</h3><p>{incident.verify}</p>
 <div className="flex"><h3>Replay evidence</h3><select aria-label="Trial" value={seed} onChange={e=>trial(+e.target.value)}>{[0,1,2,3,4].map(i=><option value={i} key={i}>Trial {i+1}</option>)}</select></div>
 {incident.tests.filter(x=>x.seed===seed).map(t=><details key={t.variant}><summary>{t.passed?<ShieldCheck size={17}/>:<TriangleAlert size={17}/>} {t.variant==='hardened'?'Protected':'Fault injected'} · {t.passed?'Passed':'Failed'}</summary><pre>{JSON.stringify(t,null,2)}</pre></details>)}
 </section></div></>
}
