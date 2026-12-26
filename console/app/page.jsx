import {readFileSync,existsSync,readdirSync} from 'node:fs'
import path from 'node:path'
import Explorer from './explorer'
const root=path.resolve(process.cwd(),'..')
const read=(p)=>JSON.parse(readFileSync(p,'utf8'))
function traceData(run,folder){
 const calls=read(path.join(folder,'calls.json')).map(({agent,account,day,input,output,model})=>({agent,account,day,input,output,model}))
 const daily=(plan,at_risk)=>({event:'daily-report',day:plan.day,selected:plan.selected.length,booked:plan.booked,capacity:plan.capacity,at_risk})
 const events=run.trace.filter(e=>e.event!=='route').map(e=>e.event==='daily-report'?daily(e.plan,e.at_risk):e)
 if(run.plans&&!events.some(e=>e.event==='daily-report')){
  events.push(...run.plans.map(plan=>daily(plan,plan.behind)))
  events.sort((a,b)=>a.day-b.day)
 }
 return {events,calls,receipts:run.receipts,proof:run.proof||[],days:events.filter(e=>e.event==='daily-report').map(e=>[e.day,e.booked,e.capacity])}
}
function record(folder,kind) {
 const summary=read(path.join(folder,'score.json')),run=read(path.join(folder,'run.json'))
 return {...summary,kind,...traceData(run,folder)}
}
function older(name,folder,description,kind='Journey'){
 const run=read(path.join(root,folder))
 const accounts=[...new Set([...run.receipts,...run.trace].map(x=>x.account).filter(a=>a&&a!=='campaign'))]
 const list=accounts.map(account=>{
  const state=run.states?.[account]||run.weeks?.at(-1)?.prospects?.[account]||{}
  const booked=run.receipts.some(r=>r.account===account&&r.action==='calendar')
  const handoff=run.trace.find(r=>r.event==='handoff'&&r.account===account)
  return {account,company:state.company||account,case:handoff?'review':state.allowed===false?'withdrawal':booked?'authorized':'discovery',issues:[],booked,qualified:booked}
 })
 return {name,description,kind,contacted:list.length,cases:list,qualified:list.filter(x=>x.booked).length,...traceData(run,path.dirname(path.join(root,folder)))}
}
export default function Page(){
 const runs=[]
 for(const kind of ['baseline','matched','revised']){
 const p=path.join(root,'evals/blind',kind)
 if(existsSync(p))for(const id of readdirSync(p).sort((a,b)=>Number(a)-Number(b))){
 const dir=path.join(p,id)
 if(existsSync(path.join(dir,'score.json')))runs.push({...record(dir,kind),id:kind+'-'+id})
 }}
 const archive=[
 older('Lantern Quay','traces/change-2/run.json','The integrated 28-day campaign, from first outreach through Factory delivery.'),
 older('Black Narrows','evals/narrows/4/report.json','Five buyers share a name and compete for a single calendar.'),
 older('Greyhaven','evals/exchange/3/report.json','Missing budgets, competing prices and a two-week shutdown test discovery.'),
 older('Vale Grocer','traces/review-1/run.json','A second product checks an offline specification for missing sections.')]
 const tests=read(path.join(root,'evals/traces.json'))
 const lessons=read(path.join(root,'evals/lessons.json')).map((l,i)=>({...l,tests:tests.filter(t=>t.case===i+1)}))
 const world=read(path.join(root,'world/world.yaml'))
 const owner=read(path.join(root,'market/owner.json'))
 const products=Object.entries(read(path.join(root,'market/products.json'))).map(([id,{title,price,client,claim,limit,scope,audience}])=>({id,title,price,client,claim,limit,scope,audience}))
 const suite=read(path.join(root,'evals/breakwater-suite.json'))
 const brief={owner,products,suite,components:world.components.length,people:world.people.length,
  teams:read(path.join(root,'market/teams.json')).length,rules:owner.rules.length,target:owner.target,
  lab:read(path.join(root,'evals/lab-summary.json'))}
 return <Explorer brief={brief} lessons={lessons} runs={[...runs,...archive.map((x,i)=>({...x,id:'archive-'+i}))]}/>
}
