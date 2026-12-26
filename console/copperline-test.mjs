import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome',headless:true})
try {
 const p=await browser.newPage()
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 await p.goto('http://127.0.0.1:3015/#copperline',{waitUntil:'networkidle'})
 const button=name=>p.getByRole('button',{name})
 await p.getByText('Typed refusal contradicts positive prose',{exact:true}).last().waitFor()
 assert.equal(await p.locator('.copperMenu button').count(),22)
 await button(/First run/).click()
 await p.getByText(/Failed checks/).waitFor()
 assert.equal(await p.locator('.copperMenu .bad').count(),3)
 await button(/Retest/).click()
 await p.locator('summary').filter({hasText:'Calendar decision declined or invalid'}).waitFor()
 await p.getByText('Incoming messages and typed calendar data').click()
 assert.match(await p.locator('.copperDetails details[open]').innerText(),/"accepted": false/)
 for(const [n,passes] of [[22,22],[10,10]]){
  if(n===10)await button(/New combinations/).click()
  const [response]=await Promise.all([p.waitForResponse(r=>r.url().endsWith('/api/copperline')),button('Run '+n+' cases').click()])
  assert.equal(response.status(),200)
  const run=await response.json()
  assert.equal(run.passed,passes)
  assert.equal(run.cases.length,n)
  assert.equal(run.cases.every(c=>c.trace.graph_done),true)
  await p.getByText('Local rerun',{exact:true}).last().waitFor()
 }
 await p.setViewportSize({width:390,height:844})
 await button(/One cent below/i).click()
 assert.equal(await p.evaluate(()=>document.body.scrollWidth<=innerWidth),true)
 assert.deepEqual(errors,[])
 console.log('Chrome passed: baseline failures, typed receipt, 32 fresh executions and mobile layout')
} finally {await browser.close()}
