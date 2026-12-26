import {readFileSync} from 'node:fs'
const schema=readFileSync(new URL('./outbound.sql',import.meta.url),'utf8')
// Adapter for a service that guarantees keyed writes and authoritative read-back.
// A lease protects each attempt. No SQLite lock is held across a network call.
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'

export class ReceiptOutbox {
  constructor(path,run,session,now=Date.now){
    this.db=new DatabaseSync(path)
    this.run=run
    this.session=session
    this.now=now
    this.db.exec('PRAGMA busy_timeout=2000;'+schema)
  }
  close(){this.db.close()}
  active(){
    return this.db.prepare('SELECT stopped FROM sessions LEFT JOIN outbound_holds USING(run,session) WHERE run=? AND session=? AND reason IS NULL AND NOT EXISTS (SELECT 1 FROM worker_retries r WHERE r.run=sessions.run AND r.session=sessions.session)')
      .get(this.run,this.session)?.stopped===0
  }
  enqueue(id,receipt){
    if(!this.active())throw Error('Session inactive')
    const key=JSON.stringify([this.run,this.session,id])
    this.db.prepare('INSERT OR IGNORE INTO outbound(key,run,session,body) VALUES(?,?,?,?)')
      .run(key,this.run,this.session,JSON.stringify(receipt))
    const stored=this.db.prepare('SELECT body FROM outbound WHERE key=?').get(key)
    if(!isDeepStrictEqual(JSON.parse(stored.body),receipt))throw Error('Receipt conflict')
    return key
  }
  async once(client){
    if(!this.active())return null
    const lease=randomUUID(), now=this.now()
    // Keep session order, including when a prior delivery is waiting for a retry.
    const job=this.db.prepare(`UPDATE outbound SET lease=?,until_ms=?,attempts=attempts+1
      WHERE rowid=(SELECT rowid FROM outbound WHERE run=? AND session=? AND state!='done' ORDER BY rowid LIMIT 1)
      AND due<=? AND until_ms<=? AND EXISTS(SELECT 1 FROM sessions s WHERE s.run=outbound.run
          AND s.session=outbound.session AND s.stopped=0) RETURNING *`)
      .get(lease,now+30000,this.run,this.session,now,now)
    if(!job)return null
    const {key,attempts}=job,receipt=JSON.parse(job.body)
    let result='saved'
    try{
      if(attempts>1){
        const prior=await client.call('receipt_status',{key})
        if(prior?.state==='saved' && isDeepStrictEqual(prior.receipt,receipt))result='reconciled'
        else if(prior?.state!=='absent')throw Error('No authoritative absence')
      }
      if(result==='saved'){
        if(!this.active()||!this.db.prepare('SELECT 1 FROM outbound WHERE key=? AND lease=? AND until_ms>?').get(key,lease,this.now()))
          throw Error('Dispatch no longer authorized')
        const response=await client.call('store_receipt',{key,receipt})
        if(response?.saved!==true)throw Error('Unconfirmed write')
      }
    }catch{
      result='retry'
    }
    const delay=result==='retry'?Math.min(60000,1000*2**Math.min(attempts-1,6)):0
    const change=this.db.prepare('UPDATE outbound SET state=?,due=?,lease=NULL,until_ms=0 WHERE key=? AND lease=?')
      .run(result==='retry'?'uncertain':'done',this.now()+delay,key,lease)
    return {action:receipt.action,attempt:attempts,result:change.changes?result:'lease lost',delay}
  }
}
