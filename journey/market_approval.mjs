// A dedicated finance channel must come from the trusted owner policy.
// An approval webhook is only a wake-up signal. Never trust its amount or verdict.
export async function verifyFinance({db,params,lead_id,order_id,start_week,amount,channel,exception,write,read,step}){
  // Market Week approval lookup uses the exact CRM lead ID. Keep the order
  // and week in the reason so distinct requests retain distinct write keys.
  if(typeof lead_id!=='string'||!lead_id.trim()||lead_id.length>200)return 'Invalid approval subject'
  const subject=lead_id
  const reason=exception?
    'Written owner exception requested for '+exception.action+' for contact '+exception.person+
    ' at a company of '+exception.size+' people below the minimum of '+exception.minimum+
    ' effective day '+exception.day+'. Product A, order reference '+order_id+'. No date commitment.':
    'Confirm the current pilot price for order '+order_id+' requested for '+start_week+'.'
  let row=db.prepare('SELECT * FROM market_approvals WHERE run=? AND session=? AND event=?').get(...params)
  if(exception&&row){
    const scope=db.prepare('SELECT reason FROM owner_exception_scope WHERE run=? AND session=? AND event=?').get(...params)
    if(scope?.reason!==reason)return 'Approval scope changed'
  }
  if(!row){
    const result=await write('teamchat_request_approval',{channel,subject,amount,reason})
    const id=result?.approval_id
    if(typeof id!=='string'||!id.trim()||id.length>200)return 'Unverified approval request'
    db.exec('SAVEPOINT approval_scope')
    try{
      db.prepare('INSERT INTO market_approvals(run,session,event,approval_id,subject,amount,channel) VALUES(?,?,?,?,?,?,?)')
        .run(...params,id,subject,amount,channel)
      if(exception)db.prepare('INSERT INTO owner_exception_scope VALUES(?,?,?,?)').run(...params,reason)
      db.exec('RELEASE approval_scope')
    }catch(error){
      db.exec('ROLLBACK TO approval_scope; RELEASE approval_scope')
      throw error
    }
    row={approval_id:id,subject,amount,channel}
  }
  if(row.subject!==subject||row.amount!==amount||row.channel!==channel)return 'Approval scope changed'
  db.prepare('UPDATE market_approvals SET notified=0 WHERE run=? AND session=? AND event=?').run(...params)
  const response=await read('teamchat_get_approval',{approval_id:row.approval_id})
  const receipt=response?.approval??response
  const matches=receipt?.approval_id===row.approval_id&&receipt.subject===subject&&
    receipt.amount===amount&&receipt.channel===channel
  step(exception?'Verify owner exception':'Verify finance decision',{subject,amount,channel},{matches,status:receipt?.status??'unknown'})
  if(!matches)return 'Approval scope mismatch'
  if(receipt.status==='approved')return {verified:true,approval_id:row.approval_id}
  if(exception)return receipt.status==='pending'?'Awaiting owner exception':'Owner exception denied or unavailable'
  if(receipt.status==='pending')return 'Awaiting finance decision'
  return 'Finance approval refused or unavailable'
}
