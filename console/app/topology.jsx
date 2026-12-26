'use client'
import {useEffect,useMemo,useState,useRef} from 'react'
import {ReactFlow,Background,MiniMap,Handle,Position,MarkerType,BaseEdge} from '@xyflow/react'
import {Play,Pause,StepForward,StepBack,Maximize,Minimize,X,Search,RotateCcw,ChevronRight,ZoomIn,ZoomOut,Scan,Map as MapIcon,GripVertical,Undo2,LocateFixed} from 'lucide-react'
import {W,H,arrange,shift,initial,restore,storageKey,wire} from './topology-layout.mjs'
import {domains,components,links,parseTrace,metrics} from './topology-model.mjs'
import '@xyflow/react/dist/style.css'
import recipes from '../../journey/agents.json'
import './topology.css'

const fit={padding:.10,maxZoom:1.5}
const ms=v=>v<.01?'<0.01 ms':v.toFixed(2)+' ms'
const title=s=>s.replace('lost-ack','lost confirmation').replaceAll('-',' ')
function Zone({data}){
 return <div className="tpZone" style={{'--tone':data.color}}><span className="tpZoneTitle" title="Drag this domain"><GripVertical size={15}/>{data.name}</span></div>
}
function Tile({data:d}){
 const {events,failures,median}=d.stats
 return <div className={'tpCard '+d.state} style={{'--tone':d.color}}>
   {[Position.Left,Position.Right,Position.Top,Position.Bottom].flatMap(side=>['source','target'].map(kind=>
    <Handle key={side+kind} id={side+kind} type={kind} position={side} isConnectable={false}/>))}
   <span className="tpGrip" title="Drag component"><GripVertical size={19}/></span>
   <button className="nodrag" data-card={d.id} onClick={d.pick}>
     <small><i/>{d.tech}</small><strong>{d.name}</strong>
     <span>{events?events+' event'+(events===1?'':'s'):'No trace'}{median!=null?' · '+ms(median):''}{failures>0&&<em>! {failures}</em>}</span>
     <b>Inspect <ChevronRight size={13}/></b>
   </button>
 </div>
}
const nodeTypes={tile:Tile,zone:Zone}
function Wire({sourceX:x,sourceY:y,targetX:u,targetY:v,markerEnd,id,data,style}){
 let path='M'+x+' '+y
 if(data.mode==='detour')path+=' V'+(y+17)+' H'+u
 if(data.mode==='bend')path+=' H'+(x+data.offset)+' V'+(v+data.dy)+' H'+u
 return <BaseEdge id={id} path={path+' L'+u+' '+v} markerEnd={markerEnd} style={style}/>
}
const edgeTypes={wire:Wire}
function cables(frame,focus,points){
 const list=links.slice()
 if(frame?.from&&!list.some(([a,b])=>a===frame.from&&b===frame.node))list.push([frame.from,frame.node,'query'])
 return list.map(([a,b,type='event'])=>{
   const active=frame?.from===a&&frame.node===b
   const hot=active||focus&&(a===focus||b===focus)
   const [s,t,mode]=wire(points[a],points[b])
   const stroke=active?'#79ffe0':hot?'#b9bcff':'#526078'
   return {id:a+'-'+b,type:'wire',source:a,target:b,sourceHandle:s+'source',targetHandle:t+'target',
    data:{mode,offset:s==='right'?19:-19,dy:t==='top'?-16:16},animated:active,zIndex:active?3:0,
    markerEnd:{type:MarkerType.ArrowClosed,color:stroke,width:14,height:14},
    style:{stroke,strokeWidth:active?3:hot?2:1.4,strokeDasharray:active?'7 5':type==='batch'?'8 5':type==='store'?'2 4':type==='query'?'5 2 1 2':'none'}}
 })
}
function Inspector({item,items,close,jump}){
 const [index,setIndex]=useState(0)
 const rec=items[index]
 const {events,failures,median,lookups,retries}=metrics(items)
 const related=links.filter(([a,b])=>a===item.id||b===item.id)
 return <div className="tpPanel" role="region" aria-label="Component evidence">
   <button className="tpClose" onClick={close} aria-label="Close component"><X size={18}/></button>
   <small>{item.domain}</small><h2>{item.name}</h2><p>{item.about}</p>
   <div className="tpStats"><span>{events} {events===1?'event':'events'}</span><span>{items.length} records</span>{median!=null&&<span>Median {ms(median)}</span>}{failures>0&&<span>{failures} failed {failures===1?'attempt':'attempts'}</span>}{lookups>0&&<span>{lookups} status {lookups===1?'read':'reads'}</span>}{item.id==='printer'&&items.length>0&&<span>{retries} submit {retries===1?'retry':'retries'}</span>}</div>
   <details><summary>Configuration and connections</summary>
    <p>{item.tech} · {item.file}</p>
    {recipes[item.id]&&<pre>{JSON.stringify(recipes[item.id],null,2)}</pre>}
    {related.map(([a,b,kind])=><div key={a+b}>{components[a].name} → {components[b].name} · {kind||'event'}</div>)}
   </details>
   {!rec?<p>No record in this scenario. This component belongs to the wider design or another workflow.</p>:<>
   <select aria-label="Evidence record" value={index} onChange={e=>setIndex(+e.target.value)}>
    {items.map((r,i)=><option key={i} value={i}>{r.event} · {r.label}</option>)}
   </select>
   <p>{rec.label}{rec.duration_ms!=null?' · '+ms(rec.duration_ms):''}</p>
   <button className="tpJump" onClick={()=>jump(rec)}>Jump to event <ChevronRight size={14}/></button>
   {['input','output'].map(k=><div key={k}><small>{k}</small><pre>{JSON.stringify(rec[k],null,2)}</pre></div>)}
   </>}
 </div>
}
export default function Topology(){
 const [cases,setCases]=useState([]),[id,choose]=useState('31-lost-ack'),[ready,enable]=useState(false)
 const [report,save]=useState(null),[fresh,setFresh]=useState(false),[busy,setBusy]=useState(false),[error,fail]=useState('')
 const [cursor,move]=useState(0),[playing,play]=useState(false),[speed,rate]=useState(2)
 const [map,setMap]=useState(false)
 const [layout,setLayout]=useState(()=>{
   try{return restore(localStorage.getItem(storageKey))}catch{return initial}
 })
 const [history,setHistory]=useState([]),[saved,setSaved]=useState(true)
 const [domain,setDomain]=useState(''),[follow,setFollow]=useState(false)
 const drag=useRef(null),sliding=useRef(null)
 const {points,zones}=useMemo(()=>arrange(layout),[layout])
 function remember(old){
   setHistory(h=>[...h.slice(-19),old])
 }
 function persist(value){
   setLayout(value)
   try{localStorage.setItem(storageKey,JSON.stringify(value));setSaved(true)}catch{setSaved(false)}
 }
 function focus(name,value=layout){
   setFollow(false);setDomain(name);pick(null)
   const zone=arrange(value).zones.find(z=>z.data.name===name)
   requestAnimationFrame(()=>{
     if(zone)api.current?.fitBounds({...zone.position,width:zone.style.width,height:zone.style.height},{padding:.16,duration:260})
     else api.current?.fitView({...fit,duration:260})
   })
 }
 function reposition(node,end){
   const start=drag.current
   if(!start)return
   const x=Math.round(node.position.x-start.position.x),y=Math.round(node.position.y-start.position.y)
   const next=shift(start.layout,node.id,x,y)
   if(end){
     drag.current=null
     if(x||y)remember(start.layout)
     persist(next)
   }else setLayout(next)
 }
 function resizeGap(gap){
   if(!sliding.current)sliding.current=layout
   const next={...layout,gap}
   persist(next)
 }
 function finishGap(){
   if(sliding.current&&sliding.current.gap!==layout.gap)remember(sliding.current)
   sliding.current=null
 }
 function undo(){
   const old=history.at(-1)
   if(old){setHistory(history.slice(0,-1));persist(old);focus('',old)}
 }
 function reset(){
   remember(layout);persist(initial);focus('',initial)
 }
 const [selected,pick]=useState(null),[full,expand]=useState(false),[query,search]=useState('')
 const shell=useRef(null),api=useRef(null)
 const parsed=useMemo(()=>report?parseTrace(report):null,[report])
 const frame=parsed?.frames[cursor],event=parsed?.events[frame?.index]
 function seek(n){play(false);move(n)}
 function inspect(key){play(false);pick(key)}
 async function load(key,run=false){
   setBusy(true);fail('');pick(null);play(false);search('')
   try{
     const res=await (run?fetch('/api/topology',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(key)}):fetch('/topology/'+key+'.json'))
     if(!res.ok)throw Error(res.status===409?'Another local test is running. Try again shortly.':'Could not load the scenario.')
     const result=await res.json()
     if(result.case!==key||!result.trace?.length)throw Error('Unexpected trace')
     choose(key);save(result);setFresh(run);move(0)
     play(run&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
   }catch(e){fail(e.message)}finally{setBusy(false)}
 }
 useEffect(()=>{
   fetch('/topology/catalog.json').then(r=>r.json()).then(setCases).catch(()=>fail('Recorded scenarios unavailable'))
   fetch('/api/topology').then(r=>r.json()).then(v=>enable(v.available)).catch(()=>enable(false))
   load('31-lost-ack')
   const resize=()=>{expand(!!document.fullscreenElement);setTimeout(()=>api.current?.fitView(fit),110)}
   const esc=e=>{if(e.key==='Escape')pick(null)}
   document.addEventListener('fullscreenchange',resize);window.addEventListener('keydown',esc)
   return ()=>{document.removeEventListener('fullscreenchange',resize);window.removeEventListener('keydown',esc)}
 },[])
 useEffect(()=>{
   if(!playing||!parsed)return
   if(cursor>=parsed.frames.length-1){play(false);return}
   const t=setTimeout(()=>move(cursor+1),1300/speed)
   return ()=>clearTimeout(t)
 },[playing,cursor,speed,parsed])
 useEffect(()=>{
   if(follow&&frame&&api.current){
     const point=points[frame.node]
     api.current.setCenter(point.x+W/2,point.y+H/2,{zoom:Math.max(1,api.current.getZoom()),duration:200})
   }
 },[follow,frame,points])
 const edges=useMemo(()=>cables(frame,selected,points),[frame,selected,points])
 const nodes=useMemo(()=>[...zones,...Object.values(components).map(item=>{
   const visits=parsed?.visits[item.id]||[]
   const matches=query&&[item.tech,item.name,item.domain,item.file].join(' ').toLowerCase().includes(query.toLowerCase())
   const state=[!visits.length?'muted':'',event?.active.has(item.id)?'related':'',selected===item.id?'chosen':'',
    frame?.node===item.id?'current '+frame.state:'',query?(matches?'match':'dim'):''].join(' ')
   return {id:item.id,type:'tile',position:points[item.id],dragHandle:'.tpGrip',style:{width:W,height:H},
     data:{...item,state,stats:metrics(visits),pick:()=>inspect(item.id)}}
 })],[parsed,frame,event,selected,query,points,zones])
 const last=(parsed?.frames.length||1)-1
 return <div className="tpPage">
   <div className="tpTitle"><div><small>VERIFLOW / OPERATOR LAB</small><h1>System topology</h1></div>
    <div><select aria-label="Scenario" disabled={busy} value={id} onChange={e=>load(e.target.value)}>
     {cases.map(key=><option key={key} value={key}>{title(key)}</option>)}</select>
    <button className="primary" disabled={busy||!ready} onClick={()=>load(id,true)}><Play size={15}/>{busy?'Loading…':'Run locally'}</button></div>
   </div>
   <p>{report?.story}</p>
   {error&&<p role="alert">{error}</p>}
   <section className="tpShell" ref={shell}>
    <div className="tpBar">
     <strong><i/> {fresh?'Local result':'Recorded example'}</strong>
     {report&&<span>{report.passed}/{report.total} checks · {report.ms} ms</span>}
     <label><Search size={15}/><input type="search" placeholder="Find component" aria-label="Find component" value={query} onChange={e=>search(e.target.value)} onKeyDown={e=>{
       if(e.key==='Enter'&&query){
         const match=nodes.find(n=>n.data.state?.includes('match'))
         if(match){inspect(match.id);search('')}
       }
     }}/></label>
     <button aria-label="Zoom out" title="Zoom out" onClick={()=>api.current?.zoomOut()}><ZoomOut size={17}/></button>
     <button aria-label="Zoom in" title="Zoom in" onClick={()=>api.current?.zoomIn()}><ZoomIn size={17}/></button>
     <button aria-label="Fit system" title="Fit system" onClick={()=>focus('')}><Scan size={17}/></button>
     <button aria-label="Toggle minimap" title="Minimap" aria-pressed={map} onClick={()=>setMap(!map)}><MapIcon size={17}/></button>
     <button aria-label="Toggle fullscreen"  onClick={()=>full?document.exitFullscreen():shell.current.requestFullscreen()}>{full?<Minimize size={18}/>:<Maximize size={18}/>}</button>
    </div>
    <div className="tpLayout">
     <select aria-label="Focus domain" value={domain} onChange={e=>focus(e.target.value)}>
      <option value="">All domains</option>
      {domains.map(([name])=><option key={name}>{name}</option>)}
     </select>
     <label>Spacing <input type="range" aria-label="Card spacing" min="48" max="160" step="2" value={layout.gap}
      onChange={e=>resizeGap(+e.target.value)} onPointerUp={finishGap} onKeyUp={finishGap} onBlur={finishGap}/>{layout.gap}</label>
     <button aria-label="Follow replay" aria-pressed={follow} onClick={()=>{setFollow(!follow);setDomain('');pick(null)}}><LocateFixed size={15}/>Follow replay</button>
     <button disabled={!history.length} onClick={undo}><Undo2 size={15}/>Undo</button>
     <button onClick={reset}><RotateCcw size={14}/>Reset layout</button>
     <small>{saved?'Layout saved locally':'Session only'}</small>
    </div>
    <div className="tpGraph">
     <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onInit={a=>{api.current=a}}
      fitView fitViewOptions={fit} minZoom={.15} maxZoom={2} colorMode="dark"
      nodesDraggable
      onNodeDragStart={(_,node)=>{play(false);setFollow(false);pick(null);drag.current={position:{...node.position},layout}}}
      onNodeDrag={(_,node)=>reposition(node,false)} onNodeDragStop={(_,node)=>reposition(node,true)}
      onMoveStart={e=>{if(e){setFollow(false);setDomain('')}}} nodesConnectable={false} elementsSelectable={false} onPaneClick={()=>pick(null)}>
      <Background color="#344258" gap={18} size={1}/>
      {map&&<MiniMap pannable zoomable nodeColor={n=>n.type==='zone'?'transparent':n.id===frame?.node?'white':n.data.color}
       maskColor="#070d1980" style={{width:123,height:70}}/>}
     </ReactFlow>
     {selected&&<Inspector key={selected} item={components[selected]} items={parsed?.visits[selected]||[]} close={()=>pick(null)}
      jump={r=>{seek(r.position??parsed.events[r.index].start);pick(null)}}/>}
    </div>
    <div className="tpLegend">{['Event','Query','Store','Batch'].map(t=><span key={t}><i/>{t}</span>)}<span>Dimmed · no trace</span><span>! · failed attempt</span></div>
    {frame&&<div className="tpTransport">
     <div className="tpCaption"><b>{frame.from&&components[frame.from].name+' → '}{components[frame.node].name}</b> {frame.label}<span>{cursor+1} / {last+1}</span></div>
     <input type="range" aria-label="Replay position" min="0" max={last} value={cursor} onChange={e=>seek(+e.target.value)}/>
     <div className="tpButtons">
      <button aria-label="Restart replay" onClick={()=>seek(0)}><RotateCcw size={16}/></button>
      <button aria-label="Previous step" disabled={!cursor} onClick={()=>seek(cursor-1)}><StepBack size={16}/></button>
      <button className="tpPlay" aria-label={playing?'Pause replay':'Play replay'} onClick={()=>{if(cursor===last)move(0);play(!playing)}}>{playing?<Pause size={16}/>:<Play size={16}/>}{playing?'Pause':'Replay'}</button>
      <button aria-label="Next step" disabled={cursor===last} onClick={()=>seek(cursor+1)}><StepForward size={16}/></button>
      <select aria-label="Speed" value={speed} onChange={e=>rate(+e.target.value)}>{[.5,1,2,4].map(s=><option key={s} value={s}>{s}×</option>)}</select>
      <select aria-label="Jump to event" value={frame.index} onChange={e=>seek(parsed.events[+e.target.value].start)}>{parsed.events.map(e=><option key={e.index} value={e.index}>{e.index+1} · {e.step}</option>)}</select>
     </div></div>}
   </section>
   <p>Drag the dotted grip on a card or domain to rearrange it. Replay follows recorded operations. Colored borders also show components involved in the same event. Times are local medians where measured. Specialist answers come from archived prompts.{!ready&&' Use the local lab with the simulation workspace to run fresh tests.'}</p>
 </div>
}
