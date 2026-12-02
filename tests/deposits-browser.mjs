// ACCT-003 / ACCT-001: staff reverse a duplicate deposit receipt in the browser; the resident sees the correction.
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {chromium} from '@playwright/test'
import {journey} from './deposits.mjs'
process.env.TERRACE_ASYNC_SQL='1'
const out=resolve(process.env.DEPOSIT_SCREENSHOTS??'.rer/deposit-screens');await mkdir(out,{recursive:true})
const browser=await chromium.launch({headless:true,args:['--use-mock-keychain','--password-store=basic']})
const session=async(h,cookie)=>{const context=await browser.newContext();await context.addCookies(cookie.split('; ').map(pair=>{const i=pair.indexOf('=');return{name:pair.slice(0,i),value:pair.slice(i+1),url:h.origin}}));return context}
const proof=async(page,name)=>{for(const[width,height]of [[1440,900],[390,844]]){await page.setViewportSize({width,height});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+': no horizontal overflow at '+width);await page.screenshot({path:join(out,name+'-'+width+'.png'),fullPage:true})}}
try{await journey({
 browserReversal:async({h,t,bookkeeper,reversal})=>{
  const context=await session(h,bookkeeper),page=await context.newPage()
  await page.goto(h.origin+'/app?tab=tenancy&tenancy='+t.id);await page.getByRole('heading',{name:'Security deposit',exact:true}).waitFor()
  const receipt=page.getByRole('listitem').filter({hasText:'Check #1001'})
  await receipt.getByText('Reverse this receipt',{exact:true}).click()
  await receipt.getByLabel('Reversal reference',{exact:true}).fill(reversal.reference)
  await receipt.getByLabel('Reason',{exact:true}).fill(reversal.reason)
  assert.equal(await receipt.getByLabel('Reversal date',{exact:true}).inputValue(),reversal.day)
  await proof(page,'reverse-receipt')
  await receipt.getByRole('button',{name:'Reverse deposit receipt',exact:true}).click()
  await page.getByText('Deposit receipt reversed for each owner, the deposit account and the resident. The original receipt remains unchanged.',{exact:true}).waitFor()
  await page.getByRole('listitem').filter({hasText:'Check #1001'}).getByText('Reversed',{exact:false}).first().waitFor()
  assert.equal(await page.getByRole('listitem').filter({hasText:'Check #1001'}).getByRole('button',{name:'Reverse deposit receipt'}).count(),0,'a reversed receipt offers no second reversal')
  await proof(page,'receipt-reversed')
  await context.close()
 },
 browserResident:async({h,t,resident})=>{
  const context=await session(h,resident),page=await context.newPage()
  await page.goto(h.origin+'/portal/lease?tenancy='+t.id);await page.getByRole('heading',{name:'Security deposit receipts',exact:true}).waitFor()
  await page.getByText(/Reversed Oct 25, 2026, not counted/).waitFor()
  await proof(page,'resident-correction')
  await context.close()
 }
})}finally{await browser.close()}
console.log('deposit reversal browser journey passed; screenshots in '+out)
