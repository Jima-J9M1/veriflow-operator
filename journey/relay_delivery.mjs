// Only cache the operator's public response. Never persist the relay envelope
// here because start_session contains credentials for the world.
import {DatabaseSync} from 'node:sqlite'
import {setTimeout as sleep} from 'node:timers/promises'

export class RelayReplies {
  constructor(path,now=Date.now,resolve){
    this.resolve=resolve
    this.now=now
    this.db=new DatabaseSync(path)
    this.db.exec(`PRAGMA busy_timeout=1500;
      CREATE TABLE IF NOT EXISTS relay_replies(
        id TEXT PRIMARY KEY, response TEXT NOT NULL, acked INTEGER DEFAULT 0,
        expires INTEGER NOT NULL, attempts INTEGER DEFAULT 0, due INTEGER DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS delivery_answers(
        scope TEXT PRIMARY KEY, response TEXT
      );
      CREATE TABLE IF NOT EXISTS awaiting_answer(
        id TEXT PRIMARY KEY REFERENCES relay_replies(id) ON DELETE CASCADE, scope TEXT, until_ms INTEGER
      );
      PRAGMA foreign_keys=ON`)
  }
  save(item,response,scope){
    const deadline=Date.parse(item.deadline)
    const expires=Number.isFinite(deadline)?deadline:this.now()+({describe:5000,status:5000,stop:15000}[item.tool]??60000)
    this.db.exec('BEGIN IMMEDIATE')
    try{
      this.db.prepare('INSERT OR IGNORE INTO relay_replies(id,response,expires) VALUES(?,?,?)')
        .run(item.message_id,JSON.stringify(response),expires)
      if(scope&&this.resolve)this.db.prepare('INSERT OR IGNORE INTO awaiting_answer(id,scope,until_ms) VALUES(?,?,?)')
        .run(item.message_id,JSON.stringify(scope),Math.min(this.now()+42000,expires-12000))
      this.db.exec('COMMIT')
    }catch(error){this.db.exec('ROLLBACK');throw error}
  }
  next(){
    return this.db.prepare('SELECT * FROM relay_replies WHERE due<=? ORDER BY expires,rowid LIMIT 1').get(this.now())
  }
  async send(link,row,log){
    const remove=()=>this.db.prepare('DELETE FROM relay_replies WHERE id=?').run(row.id)
    if(row.expires<=this.now()){
      remove()
      log({event:'reply_expired',attempts:row.attempts})
      return
    }
    if(!row.acked){
      try{
        await link.ack(row.id)
        this.db.prepare('UPDATE relay_replies SET acked=1 WHERE id=?').run(row.id)
      }catch(e){
        // An ack may have reached Swan despite a lost response. The answer is
        // already committed locally, so still attempt to return it.
        log({event:'ack_failed',code:code(e)})
      }
    }
    const waiting=this.db.prepare('SELECT scope,until_ms FROM awaiting_answer WHERE id=?').get(row.id)
    let response=JSON.parse(row.response)
    if(waiting){
      const scope=JSON.parse(waiting.scope)
      const frozen=this.db.prepare('SELECT response FROM delivery_answers WHERE scope=?').get(waiting.scope)
      if(frozen)response=JSON.parse(frozen.response)
      else{
        const deadline=this.now()>=waiting.until_ms
        let result
        try{result=this.resolve?.(scope,response,deadline)}
        catch{log({event:'answer_lookup_failed'})}
        if(!result&&!deadline&&this.resolve){
          this.db.prepare('UPDATE relay_replies SET due=? WHERE id=?').run(this.now()+300,row.id)
          return
        }
        response=result??response
        this.db.prepare('INSERT INTO delivery_answers VALUES(?,?)').run(waiting.scope,JSON.stringify(response))
      }
    }
    try{
      await link.reply(row.id,response)
      if(waiting)log({event:'delivery_replied',run:JSON.parse(waiting.scope)[0],...response.output})
      remove()
      log({event:'reply_sent',attempts:row.attempts+1})
    }catch(e){
      this.db.prepare('UPDATE relay_replies SET attempts=attempts+1,due=? WHERE id=?')
        .run(this.now()+Math.min(3000,250*2**row.attempts),row.id)
      throw e
    }
  }
  close(){this.db.close()}
}
const code=e=>String(e?.cause?.code??e?.code??e?.name??'error').slice(0,64)

// A stalled long poll must release the connection before a replacement polls.
// The normal poll waits three seconds. The timeout leaves room for network jitter.
async function poll(link,limit){
  let timer
  try{
    return await Promise.race([link.inboxNext(3),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Object.assign(Error('Relay poll stalled'),{code:'poll_timeout'})),limit)
    })])
  }finally{clearTimeout(timer)}
}

export async function listen({connect,operator,replies,signal,log,wait=sleep,now=Date.now,pollTimeout=15000}){
  let delay=500,lastPoll=now(),phase
  while(!signal.aborted){
    let link
    try{
      phase='connect'
      link=await connect()
      log({event:'connected'})
      while(!signal.aborted){
        const pending=replies.next()
        if(pending){
          phase='reply'
          try{
            await replies.send(link,pending,log)
            continue
          }catch(e){
            // Keep polling for stop and withdrawals even if a single message
            // is permanently rejected. A failed poll will reconnect the link.
            log({event:'reply_retry',code:code(e)})
          }
        }
        phase='poll'
        const item=await poll(link,pollTimeout)
        if(signal.aborted)break
        const at=now()
        log({event:'poll',gap_ms:at-lastPoll,tool:item?.tool??null})
        lastPoll=at
        delay=500
        if(!item)continue
        phase='commit'
        const response=operator.handle(item)
        replies.save(item,response,operator.deliveryScope?.(item,response))
      }
    }catch(e){
      if(!signal.aborted)log({event:'interrupted',phase,code:code(e),retry_ms:delay,since_poll_ms:now()-lastPoll})
    }finally{
      await link?.close().catch(()=>{})
    }
    if(signal.aborted)break
    try{await wait(delay,undefined,{signal})}catch(e){if(!signal.aborted)throw e}
    delay=Math.min(4000,delay*2)
  }
}
