import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
 const page=await browser.newPage()
 page.setDefaultTimeout(15000)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto('http://127.0.0.1:3015/#operator')
 const desk=page.locator('.opDesk')
 const pick=name=>desk.getByRole('button',{name}).click()
 await pick(/€180 approval/)
 await desk.getByText('No matching pending price',{exact:true}).waitFor()
 await pick(/Approve €155/)
 await desk.locator('article').getByText('The approved price for one show list is €155.00.',{exact:true}).waitFor()
 const pending=page.waitForResponse(r=>r.url().endsWith('/api/operator'),{timeout:50000})
 await pick('Run local test')
 const response=await pending
 assert.equal(response.status(),200,await response.text())
 const data=await response.json()
 assert.deepEqual(data.writes,['question','quote','calendar','update'])
 await desk.getByText(/Fresh local result/).waitFor()
 await desk.getByText('Existing record verified').waitFor()
 await page.setViewportSize({width:390,height:844})
 await pick(/Verify the list/)
 await desk.getByText(/B9 and G7/).waitFor()
 await desk.locator('summary').click()
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 assert.deepEqual(errors,[])
 console.log('Operator desk passed in Chrome, desktop and mobile viewport. Fresh run:',data.timings_ms)
}finally{await browser.close()}
