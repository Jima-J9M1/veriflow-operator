import {useState,useEffect,useRef} from 'react'
import {ArrowRight,ChevronLeft,ChevronRight,Play,Pause,Radio} from 'lucide-react'
import {units} from './metrics.mjs'
import './watch.css'

export async function readCampaign(response,onDay){
 if(!response.ok||!response.headers.get('content-type')?.includes('application/x-ndjson')){
  const data=await response.json()
  if(!response.ok||!data.operations)throw Error(data.error||'Restart the updated local lab to watch campaigns.')
  return data
 }
 const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
 let buffer='',operations=[],companies={}
 while(true){
  const {done,value}=await reader.read()
  if(done)throw Error('Stream interrupted. Your last saved result is unchanged.')
  buffer+=value
  const frames=buffer.split('\n')
  buffer=frames.pop()
  for(const line of frames){
   if(!line.trim())continue
   const frame=JSON.parse(line)
   if(frame.error)throw Error(frame.error)
   if(frame.result)return {...frame.result,operations}
   if(frame.companies)companies=frame.companies
   operations=operations.concat(frame.operations)
   onDay({day:frame.day,companies,operations})
  }
 }
}

const format=value=>typeof value==='string'?value:JSON.stringify(value,null,2)
function Fields({title,values}){
 return <section><h4>{title}</h4><dl>{Object.entries(values).map(([key,value])=><div key={key}><dt>{key.replaceAll('_',' ')}</dt><dd>{format(value)}</dd></div>)}</dl></section>
}
export default function Watch({data,busy,initialBuyer=''}){
 const [unit,select]=useState(''),[buyer,filter]=useState(initialBuyer),[position,set]=useState(null),[playing,play]=useState(false)
 const list=useRef(null)
 const [visible,advance]=useState(0)
 // Reveal operations in sequence within a streamed day. The final record stays authoritative.
 useEffect(()=>{
  if(!busy||!data?.operations?.length){advance(0);return}
  const ops=data.operations
  const first=ops.findIndex(e=>e.day===data.day)
  if(first<0)return
  advance(first+1)
  const began=performance.now()
  const duration=ops.length-first>3?340:30
  const timer=setInterval(()=>{
   const fraction=Math.min(1,(performance.now()-began)/duration)
   advance(first+Math.ceil((ops.length-first)*fraction))
   if(fraction===1)clearInterval(timer)
  },32)
  return ()=>clearInterval(timer)
 },[busy,data])
 const all=data?.operations||[]
 const events=busy?all.slice(0,Math.max(visible,all.findIndex(e=>e.day===data?.day)+1)):all
 const scoped=buyer?events.filter(e=>e.account===buyer):events
 const rows=unit?scoped.filter(e=>e.unit===unit):scoped
 const index=position===null?rows.length-1:Math.min(position,rows.length-1)
 const current=rows[index]
 const latest=events.at(-1)
 const follow=()=>{play(false);select('');filter('');set(null)}
 function seek(i){play(false);set(i)}
 useEffect(()=>{
  if(!playing)return
  if(index>=rows.length-1){play(false);return}
  const timer=setTimeout(()=>set(index+1),1100)
  return ()=>clearTimeout(timer)
 },[index,playing,rows.length])
 useEffect(()=>{
  const el=list.current?.querySelector('[aria-current=true]')
  if(el){
   const parent=list.current
   if(el.offsetTop<parent.scrollTop||el.offsetTop+el.offsetHeight>parent.scrollTop+parent.clientHeight)
    parent.scrollTop=el.offsetTop-parent.clientHeight/2
  }
 },[current?.seq])
 if(!latest)return busy?<section className="panel">Connecting to the local operator…</section>:null
 return <section className="panel watch">
 <div className="flex"><h2>Component activity</h2>
 {!busy&&!data.complete&&<button className="primary" onClick={()=>document.getElementById('campaignStatus')?.scrollIntoView({block:'start'})}>Review requests <ArrowRight size={15}/></button>}<span className={'streamStatus '+(busy?'live':'')}><Radio size={15}/>{busy?'Live · Day '+data.day:data.complete?'Run complete':'Awaiting approval'} · {events.length} steps</span></div>
 <p>{busy?'Green marks components active today. Updates arrive once per simulated day. Select a component to inspect it while the campaign continues.':'Select a component or replay its steps. Counts show operations, including checks and saved records.'}</p>
 <div className="watchFilters"><button onClick={follow} aria-pressed={!unit&&!buyer&&position===null}>{busy?'Follow live':'All steps'}</button>
 <select aria-label="Activity buyer" value={buyer} onChange={e=>{filter(e.target.value);seek(null)}}><option value="">All buyers and campaign</option>
 {Object.entries(data.companies).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select>
 <small>{busy?'Latest':'Last step'} · {units[latest.unit][0]} → {latest.title}</small></div>
 <div className="watchUnits">{Object.entries(units).map(([key,[name]])=>{
 const n=scoped.filter(e=>e.unit===key).length
 return <button key={key} data-component={key} aria-pressed={unit===key} data-recent={busy&&events.some(e=>e.day===data.day&&e.unit===key)}
 onClick={()=>{select(unit===key?'':key);seek(null)}}><span>{name}</span><b>{n}</b></button>})}</div>
 {unit&&<p>{unit==='model'?'Uses cached model responses or the exact sandbox booking parser. No external model is called.':units[unit][3]}</p>}
 {!current?<p>No recorded activity for this selection.</p>:<>
 <div className="player"><button aria-label="Previous operation" disabled={!index} onClick={()=>seek(index-1)}><ChevronLeft/></button>
 <button className="primary" disabled={rows.length<2} onClick={()=>{if(!playing)set(index===rows.length-1?0:index);play(!playing)}}>{playing?<Pause size={15}/>:<Play size={15}/>}{playing?'Pause replay':'Replay'}</button>
 <button aria-label="Next operation" disabled={index===rows.length-1} onClick={()=>seek(index+1)}><ChevronRight/></button>
 <input aria-label="Operation position" type="range" min="0" max={rows.length-1} value={index} onChange={e=>seek(+e.target.value)}/><b>{index+1} / {rows.length}</b></div>
 <div className="watchBody">
 <div ref={list} className="watchList">{rows.map((e,i)=><button key={e.seq} aria-current={i===index} onClick={()=>seek(i)}>
 <span>Day {e.day} · {units[e.unit][0]}</span><b>{e.title}</b><small>{data.companies[e.account]||'Campaign'}</small></button>)}</div>
 <div className="watchDetail">
 <div className="flex"><b>#{current.seq} · Day {current.day} · {data.companies[current.account]||'Campaign'}</b><span data-state={current.state}>{current.state}</span></div>
 <h3>{units[current.unit][0]} <ArrowRight size={16}/> {current.title}</h3>
 <div className="io" key={current.seq}><Fields title="Input" values={current.input}/><Fields title="Output" values={current.output}/></div>
 </div></div></>}
 <small>Inputs and outputs show selected operational fields. Cached proposals and parser results are labeled in Model gateway. Approval resumes rebuild the sandbox from saved decisions.</small>
 </section>
}
