import {components,domains} from './topology-model.mjs'

export const W=212,H=116
export const initial={gap:78,offsets:{}}
export const storageKey='veriflow.topology.layout.v1'
export const members=name=>Object.values(components).filter(item=>item.domain===name)
export function restore(raw){
 try{
  const {gap,offsets}=JSON.parse(raw)
  if(!Number.isInteger(gap)||gap<48||gap>160)return initial
  const valid={}
  for(const [id,{x,y}] of Object.entries(offsets)){
   if(Object.hasOwn(components,id)&&Number.isFinite(x)&&Number.isFinite(y)&&Math.max(Math.abs(x),Math.abs(y))<100000)
     valid[id]={x,y}
  }
  return {gap,offsets:valid}
 }catch{return initial}
}
export function arrange({gap,offsets}){
 const points={}
 for(const item of Object.values(components)){
  const {x,y}=offsets[item.id]||{x:0,y:0}
  points[item.id]={x:item.x*(W+gap)+x,y:item.y*(H+gap*.8)+(item.y>0?38:0)+(item.y>2?38:0)+y}
 }
 const zones=domains.map(([name,color])=>{
   const pts=members(name).map(item=>points[item.id])
   const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y)
   const x=Math.min(...xs)-18,y=Math.min(...ys)-42
   return {id:'zone-'+name,type:'zone',data:{name,color},position:{x,y},dragHandle:'.tpZoneTitle',
     style:{width:Math.max(...xs)+W+18-x,height:Math.max(...ys)+H+18-y,pointerEvents:'none'},zIndex:-2}
 })
 return {points,zones}
}
export function shift(layout,id,x,y){
 const offsets={...layout.offsets}
 const ids=id.startsWith('zone-')?members(id.slice(5)).map(item=>item.id):[id]
 for(const key of ids){
   offsets[key]={x:(offsets[key]?.x||0)+x,y:(offsets[key]?.y||0)+y}
 }
 return {...layout,offsets}
}
export function wire(u,v){
 const x=v.x-u.x,y=v.y-u.y
 if(Math.abs(y)<H*.5){
   if(Math.abs(x)>W*1.9)return ['bottom','bottom','detour']
   return x>=0?['right','left']:['left','right']
 }
 if(Math.abs(x)<W*.4&&Math.abs(y)<H*2.4)return y>0?['bottom','top']:['top','bottom']
 return [x>=0?'right':'left',y>0?'top':'bottom','bend']
}
