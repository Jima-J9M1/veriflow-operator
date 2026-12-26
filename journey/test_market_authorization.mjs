import test from 'node:test'
import assert from 'node:assert/strict'
import {authorize,buyerDecision,buyerHolds,pilotId,separateQualification} from './market_authorization.mjs'

const run='trial',job={lead:'org',person:'buyer'}
const plan={product_id:'product-a',price_cents:123000,start_week:'week-7',discoveryOnly:true}
const decision={...plan,order_id:pilotId(run,job.lead,plan.product_id),lead_id:job.lead,contact_id:job.person,
  approved:true,buyer:true,qualificationOmitted:true}
const check=(lead={},override={},requireQualification=false)=>buyerDecision({
  run,job,plan,lead,decision:{...decision,...override},requireQualification
})

test('meeting and quote approval cannot grant buyer or start-date permission',()=>{
  const facts={inbound:true,supported:true,contact:true,account:true,consent:true,intent:true,
    owner_permits:true,current_terms:true,unchanged_rules:true}
  assert.equal(authorize('meeting',facts).allowed,true)
  assert.equal(authorize('list_quote',facts).allowed,true)
  assert.equal(authorize('buyer',facts).allowed,false)
  assert.equal(authorize('commitment',facts).allowed,false)
  assert.equal(authorize('commitment',{start_week_capacity:true,finance_confirmation:'true'}).allowed,false)
  assert.throws(()=>authorize('unrecognized',facts))
})
test('only an approved exact order can supply missing eligibility',()=>{
  assert.equal(check().eligibility,'owner_order')
  for(const override of [{approved:false},{order_id:'other'},{lead_id:'other'},{contact_id:'other'},
    {product_id:'other'},{start_week:'week-2'},{price_cents:123001},{buyer:false},{qualificationOmitted:false}])
    assert.equal(check({},override).allowed,false)
  for(const lead of [{opted_out:true},{can_sign:false},{qualified:false},{contacts:[{person_id:'buyer',can_sign:false}]}])
    assert.equal(check(lead).allowed,false)
  assert.equal(check({}, {},true).hold,buyerHolds.eligibility)
})
test('separate purchase rules remain binding across nested policy representations',()=>{
  assert.equal(separateQualification({page:{text:'Grow qualified discovery calls.'}}),false)
  for(const rule of [{policy:{purchase_qualification_required:true}},
    {policy:{},page:{text:'Only eligible buyers can purchase.'}},
    {page:{text:'Buyers must qualify before pilot start.'}}])assert.equal(separateQualification(rule),true)
})
test('buyer diagnostics distinguish each missing requirement',()=>{
  assert.equal(check({},{approved:false}).hold,buyerHolds.both)
  assert.equal(check({qualified:true},{approved:false}).hold,buyerHolds.signer)
  assert.equal(check({person_id:'buyer',can_sign:true},{approved:false}).hold,buyerHolds.eligibility)
})
