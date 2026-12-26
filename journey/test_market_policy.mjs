import {test} from 'node:test'
import assert from 'node:assert/strict'
import {standardQuote,reconcilePilot} from './market_policy.mjs'
import {isFinalMarket} from './market_profile.mjs'

const make=cents=>({page:{text:'Product-A: Delivery. Pilot price: $'+cents/100+' ('+cents+' cents). Check with Ops and Finance before quoting discounts or committing pilot start dates.'}})
const rules={page:{text:'Only quote prices currently in force in the owner brief. A quote, booking, approval request, email, and delivery order require deterministic keys.'}}
for(const variant of ['list price','price increased','price dropped','disagreeing cents','ambiguous price','explicit approval','no policy',
  'policy changed','withdrawn policy','owner blocked','stale update','denied signer','denied contact','wrong receipt','discount receipt','rejected quote']){
  test('standard quote / '+variant,async()=>{
    const price=(100+crypto.getRandomValues(new Uint16Array(1))[0])*100
    const job={lead:crypto.randomUUID(),person:crypto.randomUUID()}
    const lead={}
    const evidence={policy_read:make(price),rules}
    const fresh=make(price)
    const current=structuredClone(rules)
    if(variant==='price increased')Object.assign(fresh,make(price+100))
    if(variant==='price dropped')Object.assign(fresh,make(price-100))
    if(variant==='disagreeing cents')fresh.page.text=fresh.page.text.replace(price+' cents','1 cents')
    if(variant==='ambiguous price')fresh.page.text+=' Pilot price: $222.'
    if(variant==='explicit approval')fresh.page.text+=' All quotes require prior approval.'
    if(variant==='no policy')evidence.rules=null
    if(variant==='policy changed')current.page.text+=' Revised.'
    if(variant==='withdrawn policy')current.page.text=''
    if(variant==='owner blocked')job.policy={blocked:true}
    if(variant==='stale update')job.policy={cents:price+1}
    if(variant==='denied signer')lead.can_sign=false
    if(variant==='denied contact')lead.contacts=[{person_id:job.person,can_sign:false}]
    const market={evidence,call:async(_,args)=>args.page_id==='written-rules'?current:fresh}
    let writes=0
    const write=async(name,args)=>{
      writes++
      assert.equal(name,'crm_create_quote')
      assert.deepEqual(args,{lead_id:job.lead,product_id:'product-a',price_cents:price,discount_pct:0,approval_id:''})
      const receipt={...args,quote_id:'q'}
      if(variant==='wrong receipt')receipt.lead_id='another'
      if(variant==='discount receipt')receipt.discount_pct=10
      if(variant==='rejected quote')receipt.status='rejected'
      return receipt
    }
    const ok=await standardQuote({market,lead,job,price,write,step:()=>{}})
    assert.equal(ok,variant==='list price')
    assert.equal(writes,Number(['list price','wrong receipt','discount receipt','rejected quote'].includes(variant)))
  })
}
for(const stage of ['call_booked','pilot_ordered','opted_out','handed_to_owner','lost update','wrong order']){
  test('order reconciliation / '+stage,async()=>{
    const order_id=crypto.randomUUID(),lead_id=crypto.randomUUID()
    const record={lead_id,stage:['lost update','wrong order'].includes(stage)?'call_booked':stage,company:'Test'}
    if(stage==='wrong order')record.order_id='other'
    let writes=0
    const result=await reconcilePilot({call:async()=>record},{lead_id,order_id,company:'Test',price_cents:17000,start_week:'week-7'},
      {person:'buyer'},async(name,args)=>{
        assert.equal(name,'crm_upsert_lead')
        writes++
        if(stage!=='lost update')record.stage=args.stage
        return args
      },()=>{})
    assert.equal(writes,Number(['lost update','call_booked'].includes(stage)))
    assert.equal(result==='confirmed',['call_booked','pilot_ordered'].includes(stage))
  })
}
test('final session gate rejects practice, unrelated products and mismatched runs',()=>{
  const args={run_id:'example',client_name:'Workshop',products:['product-a'],owner_brief_id:'owner-brief',goal:{measure:'Deliver pilots'}}
  assert.ok(isFinalMarket(args,'example'))
  for(const change of [{products:['unrelated']},{client_name:'Verified Delivery Sandbox'},{run_id:'wrong'},{goal:{measure:'Practice pass.'}}])
    assert.equal(isFinalMarket({...args,...change},'example'),false)
})
