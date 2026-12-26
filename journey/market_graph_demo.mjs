// Offline services, with optional free model calls on categorical labels only.
import {MarketWeek} from './market_week.mjs'
import {freeSuggestion} from './market_graph.mjs'
import assert from 'node:assert/strict'
const online=process.argv.includes('--free-model')
const cases=[]
for(const scenario of ['updated CRM','partial owner reply','no verification','refused']){
  const actions=[],decisions=[],writes=[]
  let reads=0,asks=0
  const buyer={lead_id:'lead',company:'Test Press',stage:'new'}
  const client={async call(name){
    if(name==='crm_get_lead')return scenario==='updated CRM'&&++reads>1?
      {...buyer,stage:'qualified',qualified:true,person_id:'contact',can_sign:true}:buyer
    if(name==='crm_list_leads')return {leads:[]}
    if(name==='calendar_list_slots')return {slots:['Thursday']}
    if(name==='crm_get_delivery_order')return {...writes.find(w=>w.name==='crm_submit_delivery_order').args,status:'live'}
    throw Error('Unexpected read')
  }}
  const market=new MarketWeek(client,'simulation','simulation')
  market.discoveryEnabled=true
  market.suggest=online?freeSuggestion:null
  market.evidence={policy_read:{pilot_price_cents:80000},owner_ops:{approved_start_weeks:['week-2']},owner_finance:{approved_price_cents:80000}}
  const ask=async topic=>{
    asks++
    if(scenario==='refused')return {lead_id:'lead',qualified:false}
    if(scenario==='partial owner reply')return topic==='buyer'?
      {lead_id:'lead',qualified:true,contact_id:'contact'}:{lead_id:'lead',signer_id:'contact'}
    return {reply:'No verification available'}
  }
  const write=async(name,args)=>{
    writes.push({name,args})
    if(name==='calendar_book_call')return {booking_id:'slot'}
    if(name==='crm_create_quote')return {quote_id:'quote'}
    if(name==='crm_submit_delivery_order')return {order_id:args.order_id}
    return {lead_id:args.lead_id,stage:args.stage}
  }
  const step=(name,input,output)=>{
    if(name==='Select evidence source')actions.push(output)
    if(name==='Evaluate evidence plan')decisions.push(output)
  }
  const outcome=await market.act({lead:'lead',person:'contact',action:'booking',text:'Book a call and order Product A pilot for week-2.'},write,null,x=>x,step,ask)
  const services=writes.map(w=>w.name)
  const sale=['updated CRM','partial owner reply'].includes(scenario)
  assert.equal(outcome==='confirmed',sale)
  assert.deepEqual(services,sale?['calendar_book_call','crm_create_quote','crm_submit_delivery_order']:[])
  cases.push({scenario,actions,decisions,asks,services,outcome})
}
console.log(JSON.stringify({services:'simulated',freeModelRequested:online,cases},null,2))
