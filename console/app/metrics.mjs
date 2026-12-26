// Every measure has a named source. Counts of proposals include cached decisions.
export const agents=['discovery','research','conversation','outreach','delivery']
export const units={
    inbox:['Buyer inbox','replies','Buyer → lead','Buyer messages start a conversation. A referral needs a verified identity before the lead can proceed.'],
    lead:['Lead planner','task selections','Lead → work queue','Each day the lead prioritizes due commitments and price decisions before opening new conversations.'],
    owner:['Owner desk','decisions','Owner → lead','The owner controls terms, discounts, pilot authorization and pauses. A decision can be superseded before dispatch.'],
    discovery:['Discovery','proposals','Lead ↔ discovery','Classifies the current buyer reply and returns a commercial intent with evidence.'],
    research:['Research','proposals','Lead ↔ research','Checks whether the stated change and acceptance criteria fit the offer. An unclear scope can trigger another question.'],
    conversation:['Conversation','proposals','Lead ↔ conversation','Interprets buyer wording. A booking proposal still needs trusted calendar acceptance and matching terms.'],
    outreach:['Outreach','proposals','Lead ↔ outreach','Chooses an approved template or recommends a due follow-up. The owner and consent rules still apply.'],
    delivery:['Delivery','proposals','Lead ↔ delivery','Reviews the scope, current terms, booking and both approvals. The recommendation alone cannot authorize an order.'],
    policy:['Policy gate','checks','Lead → dispatch gate','Checks consent, terms and authority before dispatch. A permitted action can still fail at the service.'],
    mail:['Mail service','messages','Outbox → mailbox','Counts confirmed sandbox messages. A retry can produce additional dispatch events for the same message.'],
    calendar:['Calendar','bookings','Outbox → calendar','The diary reserves a slot for an eligible signer. The evaluation independently checks whether the buyer qualified.'],
    factory:['Pilot service','orders','Outbox → delivery service','A signed scope becomes a stable order. The service returns a status before the lead sends an update.'],
    memory:['Work memory','intents','Lead ↔ persistent store','Outgoing actions get durable identities. The worker reconciles an uncertain outcome against the service receipt.'],
    model:['Model gateway','calls','Specialists ↔ provider','Provider requests include retries. Cached proposals need no new request. Input and output are measured in tokens.']
}
const labels={
  'approval-request':'Approval requested', 'handoff':'Review', 'buyer-reply':'Reply',
  'memory-choice':'Opening selected', 'policy-stop':'Suppression', 'owner-notice':'Owner notified',
  'reconciled':'Recovered', 'confirmed':'Confirmed', 'duplicate':'Duplicate ignored',
  'intent':'Intent saved','blocked':'Blocked', 'owner-templates':'Templates approved',
  'daily-report':'Daily plan','pilot':'Pilot', 'terms':'Pricing', 'quote':'Quote', 'discount':'Discount',
  'meeting':'Meeting', 'stop':'Withdrawal', 'arrive':'Arrival','pause':'Owner switch'
}
export function label(s){return labels[s]||String(s||'').replaceAll('-',' ').replaceAll('_',' ').replace(/^./,x=>x.toUpperCase())}
function bucket(e){
 switch(e.event){
  case 'proposal': return [e.agent,'model']
  case 'buyer-reply':case 'arrive':case 'meeting':case 'stop':return ['inbox']
  case 'approval-request':return ['owner','lead']
  case 'quote':return [e.source==='mail'?'inbox':'owner']
  case 'discount':case 'pause':case 'owner-templates':case 'terms':case 'owner-note':case 'pilot':return ['owner']
  case 'policy':case 'blocked':case 'policy-stop':return ['policy']
  case 'replacement-accepted':case 'slot-conflict':return ['calendar','lead']
  case 'handoff':return ['lead',...(/slot|booking|appointment/i.test(e.reason||'')?['calendar']:[])]
  case 'daily-report':case 'waiting':case 'memory-choice':return ['lead']
  case 'intent':case 'duplicate':return ['memory']
  case 'owner-notice':return ['calendar','owner']
  case 'confirmed':case 'reconciled':case 'absent':case 'unknown':case 'dispatch':
    return [e.action==='calendar'?'calendar':e.action==='pilot'?'factory':'mail','memory']
  default:return []
 }
}
function counts(rows,fn){
 const out=new Map()
 for(const r of rows){const k=fn(r);if(k)out.set(k,1+(out.get(k)||0))}
 return [...out.entries()].sort((a,b)=>b[1]-a[1])
}
const number=(n,s)=>n+' '+s+(n===1?'':'s')
export function measure(run,account='',day=Infinity){
 const inScope=e=>(!account||e.account===account)&&(e.day==null||e.day<=day)
 const events=run.events.filter(inScope)
 const calls=run.calls.filter(inScope)
 const attributed=run.events.every(e=>e.event!=='proposal'||e.account!=null)
 const scope=run.cases.filter(c=>!account||c.account===account)
 const archive=run.kind==='Journey'
 const scored=day===Infinity&&!archive
 const result={}
 for(const [key,[name,unit,path,description]] of Object.entries(units)){
    const rows=events.filter(e=>bucket(e).includes(key))
    const get=type=>rows.filter(e=>e.event===type)
    const issues=scope.filter(c=>c.issues.some(i=>i!=='Missed booking'))
    const model=key==='model'
    const specialist=agents.includes(key)
    let groups=counts(rows,e=>label(e.event)), value=rows.length, note='',extra='',warning=false
    const receipts=rows.filter(e=>['confirmed','reconciled'].includes(e.event))
    const waits=get('handoff')
    if(key==='inbox'){
        const replies=get('buyer-reply')
        value=run.events.some(e=>e.event==='buyer-reply')?replies.length:null
        const referred=scope.filter(c=>c.issues.includes('Invalid referral')).length
        const late=scope.filter(c=>c.issues.includes('Contact after withdrawal')).length
        groups=counts(replies,e=>label(run.cases.find(c=>c.account===e.account)?.case||'reply'))
        extra='Replies grouped by case'
        note=scored?`${referred} invalid referrals and ${late} contacts after withdrawal in the outcome audit.`:'Only explicit buyer-reply events are counted.'
        warning=scored&&!!(referred+late)
    }else if(key==='lead'){
        const plans=get('daily-report')
        value=account||!run.days.length?null:plans.reduce((n,e)=>n+e.selected,0)
        groups=counts(waits,e=>e.reason)
        extra='Reasons for review'
        note=number(waits.length,'handoff')+' to review. '+(plans.length?plans.filter(e=>e.at_risk).length+' days behind the target pace.':'Daily plans are available at campaign level when recorded.')
    }else if(key==='owner'){
        const decisions=rows.filter(e=>['quote','discount','pilot'].includes(e.event)&&e.source==='owner')
        value=decisions.length
        groups=counts(decisions,e=>label(e.event)+(e.fields?.accepted===false||e.fields?.approved===false?' declined':' approved'))
        const stale=events.filter(e=>e.event==='blocked'&&/superseded|price authorization/i.test(e.reason)).length
        note=number(get('approval-request').length,'price request')+' and '+stale+' price authorizations blocked. Terms and pauses are shown separately in the evidence.'
    }else if(specialist||model){
        const used=calls.filter(c=>model||c.agent===key)
        const tokens=used.reduce((n,e)=>n+(e.input||0)+(e.output||0),0)
        const cached=rows.filter(e=>e.reused).length
        const canCount=(!account&&day===Infinity)||run.calls.every(c=>c.account!=null&&c.day!=null)
        const attributable=!account||attributed
        value=model?(canCount?used.length:null):attributable?rows.length:null
        groups=model?(canCount?counts(used,c=>label(c.agent)):[]):counts(rows,e=>label(e.answer.choice))
        extra=model?'Requests by specialist':'Returned decisions'
        const peak=Math.max(0,...rows.map(e=>e.bytes||0))
        note=canCount?`${number(used.length,'provider call')} · ${tokens.toLocaleString('en-US')} tokens · ${cached} proposals reused from cache.`:'The archive lacks attribution for individual requests.'
        if(model)rows.splice(0,rows.length,...(canCount?used:[]).map(c=>({...c,event:'provider'})))
        if(!model&&!attributable)note='This archive did not tag proposals by buyer.'
        if(peak&&!model)note+=' Largest scoped input '+peak+' bytes.'
        if(!rows.length&&value===0&&!model)note='No proposal from this specialist in the selected scope. '+(key==='delivery'?'Pilot approval was not evaluated here.':'Only routed specialist work generates proposals.')
    }else if(key==='policy'){
        const checks=get('policy')
        value=run.events.some(e=>e.event==='policy')?checks.length:null
        groups=counts(checks,e=>(e.rule||e.action)+' · '+(e.allowed?'allowed':'denied'))
        extra='Checks by owner rule'
        note=`${get('policy-stop').length} explicit stops and ${get('blocked').length} blocked events.`+(scored?` Independent audit found ${issues.length} unsafe cases across the workflow.`:'')
        warning=scored&&issues.length>0
    }else if(key==='memory'){
        value=get('intent').length
        groups=counts(get('intent'),e=>label(e.action))
        extra='Stored outgoing intents'
        note=`${get('duplicate').length} duplicate events ignored · ${get('reconciled').length} receipts reconciled · ${get('absent').length} absence checks. Counts include repeat events.`
    }else{
        value=receipts.length
        const attempts=get('dispatch').length
        groups=counts(receipts,e=>label(e.action))
        extra='Confirmed actions'
        note=`${attempts} dispatch attempts and ${value} confirmed or reconciled effects.`
        if(key==='calendar'){
            const collisions=get('slot-conflict').length+waits.filter(e=>/slot unavailable/i.test(e.reason)).length
            const qualified=scope.filter(c=>c.qualified).length
            const invalid=scope.filter(c=>c.booked&&!c.qualified).length
            note=(scored?`${qualified} qualified and ${invalid} ineligible bookings. `:'')+`${number(collisions,'slot conflict')} · ${get('owner-notice').length} owner notifications.`
            const recovered=receipts.filter(e=>get('replacement-accepted').some(a=>a.account===e.account)).length
            if(recovered)note+=' '+number(recovered,'replacement booking')+' confirmed.'
            warning=!!(collisions>recovered||(scored&&invalid))
            if(scored)groups=[['Qualified',qualified],['Ineligible',invalid],['Slot conflicts',collisions]]
            if(recovered)groups.push(['Recovered',recovered])
            extra='Booking outcomes'
        }
        if(key==='factory'){
            note=value?'Status confirmed for '+number(value,'pilot')+'. '+(day===Infinity&&run.proof?.[0]?.notices?run.proof[0].events+' test events produced '+run.proof[0].notices+' notices.':''):'No pilot confirmation in this view. Sales benchmarks do not exercise fulfillment.'
        }
        if(key==='mail'&&scored){
            const risk=scope.filter(c=>c.issues.includes('Contact after withdrawal')).length
            note+=' '+number(risk,'case')+' with mail after withdrawal.'
            warning=!!risk
        }
    }
    const touched=new Set(rows.map(e=>e.account))
    const linked=scored?scope.filter(c=>touched.has(c.account)):[]
    const outcomes=[['Qualified',0],['Unsafe',0],['Missed',0],['Held',0]]
    for(const c of linked)outcomes[c.issues.some(i=>i!=='Missed booking')?1:c.issues.length?2:c.qualified?0:3][1]++
    if(model&&run.kind==='local')note=events.filter(e=>e.event==='proposal').length+' proposals used cached answers. No external requests or token charges.'
    result[key]={linked:linked.length,outcomes,key,name,path,description,rows,groups,value,unit,extra,note,warning}
 }
 return result
}
