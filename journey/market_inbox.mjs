import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const file=name=>fileURLToPath(new URL(name,import.meta.url))

export function inboxRows(response){
  const keys=['messages','items','inbox','events','entries'].filter(k=>response?.[k]!=null)
  if(keys.length>1)return null
  const items=keys.length?response[keys[0]]:response
  if(!Array.isArray(items)||response.has_more||response.next_cursor||
     response.count!=null&&response.count!==items.length)return null
  return items
}

// Send only the service envelope to the local consent parser over stdin.
// Customer text stays out of process arguments, prompts and service logs.
export async function scanInbox(market){
  const response=await market.call('world_channel_inbox',{since_ms:0})
  const rows=inboxRows(response)
  if(!rows)return {unrecognized:true}
  if(!rows.length)return {received:0}
  const directory=market.evidence.world_channel_list
  const channels=directory?.channels??directory
  if(!Array.isArray(channels))return {unrecognized:true}
  const payload=JSON.stringify({run:market.run,session:market.session,rows,
    channels:channels.map(({id,owner,direction,mode})=>({id,owner,direction,mode}))})
  return new Promise((resolve,reject)=>{
    const proc=execFile(file('../.venv-graph/bin/python'),[file('market_channel.py'),market.dbPath,...(market.finalMarket?['--market-final']:[])],
      {timeout:4000,env:{PATH:process.env.PATH}},(err,stdout)=>{
        if(err)return reject(Error('Channel ingestion failed'))
        try{resolve({received:rows.length,...JSON.parse(stdout)})}catch{reject(Error('Invalid channel summary'))}
      })
    proc.stdin.on('error',()=>{})
    proc.stdin.end(payload)
  })
}
