import {spawn,execFile} from 'node:child_process'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

const path=name=>fileURLToPath(new URL(name,import.meta.url))
const labels=['qualification','contact','signer','price','one start week','product and scope']
const actions=['buyer','price','refresh','policy','verify_contact','verify_signer','verify_qualification']

// No message text, IDs, tool output, pricing values or credentials enter the prompt.
export function planningPrompt(missing,allowed){
  if(!missing.every(v=>labels.includes(v))||!allowed.every(v=>actions.includes(v)))throw Error('Unexpected planner label')
  return [
    {role:'system',content:'Choose the next evidence source for a sales request. Prefer an authoritative policy read for price and a current CRM read for contact data before questioning staff. buyer asks the owner about identity and authority, refresh rereads CRM, policy rereads the brief, price asks the owner about price. Return JSON with only action, a single exact allowed label. Never authorize any transaction.'},
    {role:'user',content:JSON.stringify({missing,allowed})}
  ]
}
export async function freeSuggestion(missing,allowed){
  const messages=planningPrompt(missing,allowed)
  return new Promise(resolve=>{
    const child=execFile(process.execPath,[path('free.mjs'),path('../../2026-12-14-trp2-week-2-the-verified-delivery-harness/harness/'),'nvidia','builder'],
      {timeout:7000,maxBuffer:16384,env:{PATH:process.env.PATH}},(err,stdout)=>{
        try{
          const response=JSON.parse(stdout)
          const value=JSON.parse(response.answer)
          resolve(!err&&Object.keys(value).length===1&&allowed.includes(value.action)?value.action:null)
        }catch{resolve(null)}
      })
    child.stdin.on('error',()=>{})
    child.stdin.end(JSON.stringify(messages))
  })
}

export async function investigate({missing,remote,suggest,collect,step}){
  const child=spawn(path('../.venv-graph/bin/python'),[path('market_graph.py')],
    {env:{PATH:process.env.PATH},stdio:['pipe','pipe','ignore'],timeout:180000})
  const lines=createInterface({input:child.stdout})
  const closed=new Promise(resolve=>{
    child.once('error',()=>resolve(false))
    child.once('close',code=>resolve(code===0))
  })
  child.stdin.on('error',()=>{})
  const send=v=>child.stdin.write(JSON.stringify(v)+'\n')
  try{
    send({missing,remote:!!remote,model:!!suggest})
    const attempted=new Set()
    let advised=false
    for await(const line of lines){
      const msg=JSON.parse(line)
      if(msg.kind==='done'){
        if(!await closed)throw Error('Evidence graph interrupted')
        step('Evaluate evidence plan',{attempted:msg.attempted},{remaining:msg.missing,hold:msg.hold})
        return
      }
      if(msg.kind==='suggest'&&!advised&&suggest){
        advised=true
        let action=null
        try{action=await suggest(msg.missing,msg.allowed)}catch{}
        send({action:msg.allowed.includes(action)?action:null})
        continue
      }
      if(msg.kind!=='collect'||!actions.includes(msg.action)||attempted.has(msg.action)||attempted.size>=4)
        throw Error('Unexpected discovery action')
      attempted.add(msg.action)
      step('Select evidence source',{missing:msg.missing,allowed:msg.allowed},{action:msg.action,source:msg.source})
      send(await collect(msg.action))
    }
    throw Error('Missing plan result')
  }finally{lines.close();child.stdin.end();child.kill()}
}
