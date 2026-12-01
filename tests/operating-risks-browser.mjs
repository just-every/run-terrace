import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {chromium} from '@playwright/test'
import {journey} from './operating-risks.mjs'
const out=resolve(process.env.OPERATING_RISK_SCREENSHOTS??'.rer/operating-risk-screens')
await mkdir(out,{recursive:true})
const browser=await chromium.launch({headless:true,...(process.env.RER_CHROMIUM_PATH?{executablePath:process.env.RER_CHROMIUM_PATH}:{}),args:['--no-sandbox','--use-mock-keychain','--password-store=basic']})
const context=await browser.newContext({viewport:{width:1440,height:1000}})
const page=await context.newPage()
try{
 await journey({assets:true,inspect:async({h,q,data,hvac,repair,shown})=>{
  await context.addCookies(h.cookie.split('; ').map(pair=>{const i=pair.indexOf('=');return{name:pair.slice(0,i),value:pair.slice(i+1),url:h.origin}}))
  await page.goto(h.origin+'/app?tab=properties')
  await page.getByRole('link',{name:'Analyze operating risks',exact:true}).click()
  await page.getByLabel('Property',{exact:true}).selectOption(q.propertyId)
  await page.getByRole('button',{name:'Choose equipment',exact:true}).click()
  await page.locator('input[name=asset][value="'+hvac.id+'"]').check()
  await page.getByLabel('From',{exact:true}).fill(q.from)
  await page.getByLabel('To',{exact:true}).fill(q.to)
  await page.getByRole('button',{name:'Analyze selected sources',exact:true}).click()
  await page.getByRole('heading',{name:'Proposed preventive maintenance',exact:true}).waitFor()
  assert.equal(await page.getByRole('button',{name:'Approve preventive plan',exact:true}).count(),0)
  await page.getByText('Optional dated scenario',{exact:true}).click()
  for(const [label,key]of [['Assumption date','assumptionDate'],['Assumption source','assumptionReference'],['Preventive cost in USD','preventiveCost'],['Cost per avoided callback in USD','callbackCost'],['Assumed avoided callbacks','avoidedCallbacks']])await page.getByLabel(label,{exact:true}).fill(q[key])
  await page.getByRole('button',{name:'Analyze selected sources',exact:true}).click()
  const section=page.locator('#operating-risks')
  await section.getByRole('heading',{name:'Repeated callbacks recorded',exact:true}).waitFor()
  const content=await section.innerText()
  for(const expected of [repair.id,shown.id,'2 callbacks (1 warranty, 1 billable)','1 of 2 · 50%','2 of 2 · 100%','$60.03 net benefit','Evidence gaps and boundaries','not settled costs','No resident answer yet'])assert.ok(content.includes(expected),'native findings show '+expected)
  assert.ok(content.includes(data.hvac[0].jobs[0].checks[0].id),'source check identifiers are inspectable')
  assert.deepEqual(await section.evaluate(root=>[...root.querySelectorAll('p,label,button,input,select,li,summary')].filter(el=>el.getClientRects().length&&parseFloat(getComputedStyle(el).fontSize)<13).map(el=>el.tagName)),[],'native report text is at least 13px')
  const people=page.getByRole('link',{name:'Manage people',exact:true});await people.focus()
  assert.equal(await people.locator('[role=tooltip]').evaluate(el=>getComputedStyle(el).visibility),'visible','shared icon control tooltip appears on focus')
  await section.getByRole('heading',{name:'Operating risks',exact:true}).click();await people.hover();await page.waitForTimeout(400)
  assert.equal(await people.locator('[role=tooltip]').evaluate(el=>getComputedStyle(el).visibility),'visible','shared icon control tooltip appears after hover')
  for(const [width,height]of [[1440,1000],[390,844]]){
   await page.setViewportSize({width,height})
   if(width===1440)assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'analysis fits desktop')
   await section.screenshot({path:join(out,'operating-risks-'+width+'.png')})
  }
 },approve:async()=>{
  await page.setViewportSize({width:1440,height:1000})
  await page.getByText('Baseline callback sources',{exact:true}).click()
  assert.equal(await page.getByRole('link',{name:/^Repair /}).count(),2)
  await page.getByRole('button',{name:'Approve preventive plan',exact:true}).click()
  await page.getByRole('heading',{name:'Approved preventive plans',exact:true}).waitFor()
  assert.match(await page.getByRole('status').innerText(),/forecast is saved/)
  assert.match(await page.locator('#preventive-plans').innerText(),/Follow-up has yet to begin/)
 },inspectApproved:async({h,propertyId,result})=>{
  await page.goto(h.origin+'/app?tab=operating-risks&propertyId='+propertyId)
  const plans=page.locator('#preventive-plans')
  assert.match(await plans.innerText(),/Recorded: 1 callback[.] Forecast: 0 callbacks[.] Actual minus forecast: 1[.]/)
  await plans.getByText('Follow-up callback sources',{exact:true}).click()
  const callback=result.actual.sources[0]
  assert.equal(await plans.getByRole('link',{name:'Repair '+callback.jobId,exact:true}).getAttribute('href'),'/app?tab=work&tenancy='+callback.tenancyId+'#work-heading-'+callback.jobId)
  for(const [width,height]of [[1440,1000],[390,844]]){
   await page.setViewportSize({width,height})
   assert.ok(await plans.evaluate(el=>el.scrollWidth<=el.clientWidth),'approved plan fits at '+width+'px')
   await plans.screenshot({path:join(out,'preventive-plan-'+width+'.png')})
  }
 }})
 console.log('PROBE AGENT-007 native findings: source selection, preventive proposal, browser approval and source-linked follow-up passed at 1440 and 390.')
}finally{await context.close();await browser.close()}
