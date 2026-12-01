import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {chromium} from '@playwright/test'
import {exceptionJourney,journey} from './reconcile.mjs'
const out=resolve(process.env.RECONCILE_SCREENSHOTS??'.rer/reconcile-screens');await mkdir(out,{recursive:true})
const browser=await chromium.launch({headless:true,args:['--use-mock-keychain','--password-store=basic']})
const cookies=(session,origin)=>session.split('; ').map(pair=>{const i=pair.indexOf('=');return{name:pair.slice(0,i),value:pair.slice(i+1),url:origin}})
try{await journey({assets:true,inspect:async({phase,h,statementId,fee})=>{
 const context=await browser.newContext();await context.addCookies(cookies(h.cookie,h.origin));const page=await context.newPage()
 try{
  const proof=async name=>{for(const[width,height]of [[1440,900],[390,844]]){await page.setViewportSize({width,height});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow at '+width);const people=page.getByRole('link',{name:'Manage people'});await page.keyboard.press('Tab');await people.focus();assert.equal(await people.locator('[role=tooltip]').evaluate(el=>getComputedStyle(el).visibility),'visible');await page.getByRole('heading',{name:'Bank reconciliation',exact:true}).click();await people.hover();await page.waitForTimeout(350);assert.equal(await people.locator('[role=tooltip]').evaluate(el=>getComputedStyle(el).visibility),'visible');await page.mouse.move(0,0);await page.screenshot({path:join(out,name+'-'+width+'.png'),fullPage:true})}}
  await page.goto(h.origin+'/app?tab=reconcile&statementId='+statementId);await page.getByRole('heading',{name:'Three-way reconciliation',exact:true}).waitFor()
  if(phase==='exceptions'){
   await page.getByText('Exceptions prevent sign-off',{exact:true}).waitFor();await proof('exceptions')
   const feeCard=page.getByRole('article').filter({hasText:'bank id fee'});await feeCard.getByLabel('Book source keys, one per line').fill(fee);await feeCard.getByLabel('Reviewed matching reference').fill('synthetic-terrace-23 native fee review');await feeCard.getByRole('button',{name:'Match exact sources'}).click();await page.getByText('Reviewed reconciliation evidence recorded.',{exact:true}).waitFor();await proof('remaining-missing-deposit')
   await page.getByText('Import a reviewed statement',{exact:true}).click();await proof('reviewed-import')
  }else if(phase==='balanced'){
   await page.getByText('Balanced; awaiting sign-off',{exact:true}).waitFor();await proof('balanced-review');await page.getByRole('button',{name:'Sign balanced reconciliation',exact:true}).click();await page.getByText('Balanced and signed',{exact:true}).waitFor();await proof('signed')
  }else{
   await page.getByText('Balanced and signed',{exact:true}).waitFor();await proof('restored-signed');await page.getByRole('link',{name:'Trust account custody',exact:true}).click();await page.getByRole('link',{name:'Review bank statements and reconciliation',exact:true}).waitFor()
   for(const[width,height]of [[1440,900],[390,844]]){await page.setViewportSize({width,height});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:join(out,'trust-navigation-'+width+'.png'),fullPage:true})}
  }
 }finally{await context.close()}
}})
 await exceptionJourney({assets:true,approveDuplicate:async({h,bookkeeper,statementId,entryId,reversal})=>{
  const context=await browser.newContext({viewport:{width:390,height:844}})
  try{
   await context.addCookies(cookies(bookkeeper,h.origin))
   const page=await context.newPage(),statement=h.origin+'/app?tab=reconcile&statementId='+statementId
   await page.goto(statement)
   const proposal=page.getByRole('article').filter({has:page.getByRole('heading',{name:'Suspected duplicate receipt'})})
   await proposal.getByRole('heading').first().waitFor()
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'exception evidence fits a phone')
   await proposal.getByRole('link',{name:'Matched bank line'}).click()
   assert.equal(new URL(page.url()).hash,'#bank-line-check-301')
   await proposal.getByRole('link',{name:'Open receipt reversal review for Juniper second entry for check 301'}).click()
   const entry=page.locator(`article[id="entry-${entryId}"]`)
   await entry.getByText('Reverse duplicate receipt',{exact:true}).click()
   assert.equal(await entry.getByLabel('Reversal date').inputValue(),reversal.day)
   await entry.getByLabel('Reversal source reference').fill(reversal.reference)
   await entry.getByLabel('Reason',{exact:true}).fill(reversal.reason)
   await entry.getByRole('button',{name:'Record receipt reversal'}).click()
   await page.getByText('Receipt reversed in the resident, property and owner ledgers. The original remains unchanged.',{exact:true}).waitFor()
   await page.goto(statement)
   await page.getByText('Balanced; awaiting sign-off',{exact:true}).waitFor()
   await page.getByRole('link',{name:'linked receipt entry'}).first().waitFor()
  }finally{await context.close()}
 }})
}finally{await browser.close()}
