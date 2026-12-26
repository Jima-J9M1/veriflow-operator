// Restrict evidence by source. A directory entry identifies a person, and
// only an explicit permission on the matching account grants authority.
import {terms,authority} from './market_terms.mjs'

export function staffReply(response,expected){
  if(!response||typeof response!=='object'||Array.isArray(response))return null
  if(response.persona_id!=null&&response.persona_id!==expected)return null
  const raw=response.reply??response.answer
  let value=raw
  if(typeof raw==='string'){
    try{value=JSON.parse(raw)}catch{return raw.trim().startsWith('{')?null:response}
  }
  if(!value||typeof value!=='object'||Array.isArray(value))return response
  if(value.persona_id!=null&&value.persona_id!==expected)return null
  for(const k of Object.keys(value)){
    if(Object.hasOwn(response,k)&&JSON.stringify(response[k])!==JSON.stringify(value[k]))return null
  }
  return {...response,...value,persona_id:expected}
}

export function directoryLead(record,person,directory){
  const rows=directory?.leads??directory
  if(!Array.isArray(rows))return record
  const matches=rows.filter(r=>r?.lead_id===record.lead_id)
  if(!matches.length)return record
  if(matches.length!==1)return null
  const extra=matches[0]
  for(const key of ['company','stage','qualified','size','person_id','can_sign']){
    if(extra[key]!=null&&record[key]!=null&&extra[key]!==record[key])return null
  }
  const merged={...record}
  for(const key of ['company','stage','qualified','size','person_id']){
    if(merged[key]==null&&extra[key]!=null)merged[key]=extra[key]
  }
  if(extra.person_id===person)merged.can_sign=extra.can_sign??(record.person_id===person?record.can_sign:undefined)
  if(extra.opted_out)merged.opted_out=true
  merged.contacts=[record,extra].flatMap(r=>Array.isArray(r.contacts)?r.contacts.filter(Boolean):[])
  return merged
}

export async function lookupBuyer(market,record,person,step){
  const initial=authority(record,person)
  if(initial.denied||!market.discoveryEnabled||initial.qualified&&initial.signer)return record
  let directory
  try{directory=await market.call('crm_list_leads')}catch{
    step('Check CRM directory',{lead_id:record.lead_id},{status:'unavailable'})
    return record
  }
  const lead=directoryLead(record,person,directory)
  step('Check CRM directory',{lead_id:record.lead_id},lead?authority(lead,person):{status:'conflict'})
  return lead
}

export async function sizeEvidence(market,policy,step,ask){
  const sources=[['owner brief',policy],['written rules',market.evidence.rules],['owner',market.evidence.p_owner]]
  if(market.discoveryEnabled){
    const index=await market.call('policy_list').catch(()=>null)
    const pages=index?.pages??index
    const ids=new Set()
    for(const page of Array.isArray(pages)?pages:[]){
      const id=page?.page_id??page?.id
      if(typeof id!=='string'||!id||id.length>200||[market.page,'owner-brief','written-rules','evidence-catalogue'].includes(id))continue
      if(page.active===false||page.archived||/draft|archive|obsolete|superseded|historical/i.test(id+' '+page.title))continue
      if(/pric|qualif|company.size|free.tier|sales|eligib|commercial|pilot/i.test(id+' '+page.title))ids.add(id)
      if(ids.size===4)break
    }
    step('Find policy sources',{source:'policy_list'},{available:Array.isArray(pages),pages:[...ids]})
    for(const id of ids){
      const result=await market.call('policy_read',{page_id:id}).catch(()=>null)
      const page=result?.page??result
      if(!page||page.active===false||page.archived||page.page_id&&page.page_id!==id)continue
      // Public policy pages can be stale. An unconfirmed page is only a lead.
      if(page.active===true||page.status==='current')sources.push([id,result])
      else step('Check policy currency',{page:id},{status:'unverified'})
    }
  }
  const evidence=sources.map(([source,value])=>({source,size:terms(value).size})).filter(e=>e.size!=null)
  const values=new Set(evidence.map(e=>e.size))
  step('Compare company size rules',{evidence},{distinct:values.size})
  if(values.size===1)return evidence[0].size
  const reply=await ask('size','The CRM needs both fields to apply the new price. What exact minimum free company size currently applies? Please include min_free_company_size and its integer value.')
  const size=terms(staffReply(reply,'p_owner')).size
  step('Verify current size with owner',{priorConflict:values.size>1},{size})
  return size
}

// Resolve only explicit roles in the authenticated directory. Never guess a
// person's permissions from a display name or from customer correspondence.
export function staffDirectory(value){
  const roles=['p_owner','owner_ops','owner_finance']
  const sources=[value,value?.view,value?.data,value?.world,value?.view?.world,value?.state]
  const source=sources.find(s=>s&&Object.hasOwn(s,'personas'))
  const people=source?source.personas:sources.flatMap(s=>[s?.people,s?.staff]).find(v=>v&&typeof v==='object')
  const shape=Array.isArray(people)?'list':people?'map':'unknown'
  const entries=shape==='list'?people.map(p=>[null,p]):Object.entries(people??{})
  const candidates=new Map()
  for(const [key,p] of entries){
    const id=source?(p?.id??p?.persona_id??p?.person_id??key??p):(p?.persona_id??p?.person_id??p?.id??key??p)
    const role=p?.role_id??(roles.includes(p?.role)?p.role:roles.includes(key)?key:id)
    if(!roles.includes(role)||typeof id!=='string'||!/^[a-z0-9][a-z0-9._-]{0,99}$/.test(id)||
       roles.includes(id)&&id!==role||p?.active===false)continue
    if(!candidates.has(role))candidates.set(role,new Set())
    candidates.get(role).add(id)
  }
  const resolved={}
  for(const [role,ids] of candidates){
    const [id]=ids
    if(ids.size===1&&[...candidates.values()].filter(set=>set.has(id)).length===1)resolved[role]=id
  }
  return {directory:{shape,count:entries.length,availableRoles:Object.keys(resolved),...(source&&{source:'personas'})},resolved}
}
