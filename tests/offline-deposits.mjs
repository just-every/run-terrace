import assert from 'node:assert/strict'
import {installation,tenancyInput} from './api/harness.mjs'
import {syntheticPack} from './rule-packs.mjs'

export async function journey(){
 const h=await installation({now:'2026-10-26T12:00:00.000Z'})
 try{
  const portfolio=await h.command('portfolio.add',{name:'Paper rent'}),property=await h.command('property.add',{portfolioId:portfolio.id,name:'Alder House',address:'1 Alder Lane, Oakland, CA',kind:'duplex',timeZone:'America/Los_Angeles'})
  const unit=await h.command('unit.add',{propertyId:property.id,identifier:'A',bedrooms:'2',bathrooms:'1'})
  const t=await h.command('tenancy.create',{...tenancyInput,unitId:unit.id})
  const day='2026-10-01',stages=[{minDaysPastDue:0,allowPartial:true,overpayment:'reject'}]
  const rent=await h.command('rent.charge',{tenancyId:t.id,dueDate:day,amount:'1000.00',description:'October rent',reference:'october-rent'})
  await h.command('payment.policy',{tenancyId:t.id,version:0,terms:{stages,priority:[rent.id]},reference:'Reviewed lease payment policy'})
  await h.command('property.rules',{propertyId:property.id,stateCode:'CA',version:0,reference:'Reviewed property rules'})
  const pack=syntheticPack('CA');pack.fields.partialPayments.value={stages}
  const published=await h.command('rules.pack',pack);await h.command('rules.activate',{packId:published.id,consent:'REVIEWED'})
  const input={tenancyId:t.id,amount:'600.00',method:'check',payerKind:'resident',receivedDate:day,instrumentNumber:'0041',reference:'October check intake'}
  await h.command('payment.deposit',{...input,state:'settled'},{status:400})
  const check=await h.command('payment.deposit',input)
  const order=await h.command('payment.deposit',{...input,amount:'400.00',method:'money_order',instrumentNumber:'MO42',reference:'October money order intake'})
  const ledger=()=>h.state(t.id).then(d=>d.ledger)
  let d=await ledger()
  assert.deepEqual([d.balanceCents,d.payments.pendingCents,d.receipts.length],[100000,100000,0])
  assert.deepEqual(d.payments.payments.map(p=>[p.id,p.instrument_number,p.state]).sort(),[[check.id,'0041','pending'],[order.id,'MO42','pending']].sort())
  await h.command('payment.settle',{paymentId:check.id,version:1,on:day,reference:'Unverified settlement'},{status:409})
  const page=await h.request('/app?tab=ledger&tenancy='+t.id)
  assert.equal(page.status,200);assert.match(await page.text(),/Record pending deposit/)
 }finally{await h.close()}
}
