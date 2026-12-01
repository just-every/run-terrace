import assert from 'node:assert/strict'
import {installation,tenancyInput} from './api/harness.mjs'
import {editArchive} from './archive-edit.mjs'
import {syntheticPack} from './rule-packs.mjs'

export async function journey(){
 const now='2026-10-16T05:00:00.000Z' // Still October 15 at the property.
 const h=await installation({now})
 try{
  const portfolio=await h.command('portfolio.add',{name:'ACH return portfolio'})
  const outside=await h.command('portfolio.add',{name:'Outside portfolio'})
  const property=await h.command('property.add',{portfolioId:portfolio.id,name:'ACH return property',address:'10 Terrace Road, Oakland, CA',kind:'duplex',timeZone:'America/Los_Angeles'})
  const unit=await h.command('unit.add',{propertyId:property.id,identifier:'A',bedrooms:2,bathrooms:1})
  const t=await h.command('tenancy.create',{...tenancyInput,unitId:unit.id})
  await h.command('tenancy.timezone',{tenancyId:t.id,timeZone:'America/New_York'})
  const september=await h.command('rent.charge',{tenancyId:t.id,dueDate:'2026-09-01',amount:'700',description:'September rent',reference:'ACH-RENT-SEP'})
  const october=await h.command('rent.charge',{tenancyId:t.id,dueDate:'2026-10-01',amount:'300',description:'October rent',reference:'ACH-RENT-OCT'})
  const stages=[{minDaysPastDue:0,allowPartial:true,overpayment:'credit'}]
  await h.command('payment.policy',{tenancyId:t.id,version:0,terms:{stages,priority:[september.id,october.id]},reference:'Approved lease allocation'})
  await h.command('property.rules',{propertyId:property.id,stateCode:'CA',version:0,reference:'Property jurisdiction'})
  const pack=syntheticPack('CA');pack.fields.partialPayments.value={stages}
  const rule=await h.command('rules.pack',pack);await h.command('rules.activate',{packId:rule.id,consent:'REVIEWED'})

  await h.stepUp()
  const invite=async(label,role,scope)=>{
   const email=label+'@example.test'
   await h.command('operator.invite',{displayName:label,email,role,['portfolio:'+scope.id]:'1'})
   return {as:await h.accept(email)}
  }
  const books=await invite('return-bookkeeper','bookkeeper',portfolio)
  const otherBooks=await invite('outside-bookkeeper','bookkeeper',outside)
  const accountant=await invite('return-accountant','accountant',portfolio)
  const payment=await h.command('payment.record',{tenancyId:t.id,amount:'1025',state:'pending',payerKind:'resident',method:'ach',receivedDate:'2026-10-02',reference:'ACH-ORIGINAL'},books)
  const returnedOn='2026-10-10',bankReference='BANK-RETURN-42'
  const input={paymentId:payment.id,version:2,on:returnedOn,reference:bankReference}
  const attempt=(fields,actor=books,status=409)=>h.command('payment.return',{...input,...fields},{...actor,status})
  assert.equal((await attempt({version:1})).error,'payment_state')
  await h.command('payment.settle',{paymentId:payment.id,version:1,on:'2026-10-05',reference:'ACH-SETTLEMENT'},books)
  const before=(await h.state(t.id)).ledger
  assert.deepEqual([before.balanceCents,before.payments.creditCents,before.receipts.length],[0,2500,2])

  assert.equal((await attempt({},otherBooks,404)).error,'not_found')
  assert.equal((await attempt({},accountant,403)).error,'forbidden')
  assert.equal((await attempt({version:1})).error,'payment_state')
  assert.equal((await attempt({on:'2026-10-04'},books,400)).error,'invalid_date')
  assert.equal((await attempt({on:'2026-10-16'},books,400)).error,'invalid_date')
  const ledgerPage='/app?tab=ledger&tenancy='+t.id
  const html=await(await h.request(ledgerPage,books)).text()
  assert.match(html,/Record bank-confirmed ACH return/)
  assert.match(html,/name="command" value="payment.return"/)
  assert.doesNotMatch(await(await h.request(ledgerPage,accountant)).text(),/name="command" value="payment.return"/)

  const report=asOf=>'/api/delinquency?'+new URLSearchParams({tenancyId:t.id,asOf})
  const request=['/api/commands',{...books,method:'POST',body:{command:'payment.return',...input}}]
  const [firstReplay,secondReplay,racingReport]=await h.atOnce([request,request,[report(returnedOn),books]])
  assert.equal(racingReport.status,200)
  const racingRow=(await racingReport.json()).rows[0]
  assert.equal(racingRow.balanceCents,racingRow.returnedAchPayments.length?100000:0,'bank return and receipt reversals appear together')
  const replays=[]
  for(const response of [firstReplay,secondReplay]){
   const body=await response.json()
   assert.equal(response.status,200,JSON.stringify(body))
   assert.equal(body.result.state,'returned')
   replays.push(body.result.replay)
  }
  assert.deepEqual(replays.sort(),[false,true])
  const nativeReplay=await h.request('/app/command',{...books,method:'POST',form:new URLSearchParams({
   command:'payment.return',tenancyId:t.id,tab:'ledger',...input,
  })})
  assert.equal(nativeReplay.status,303)
  assert.match(nativeReplay.headers.get('location'),/^\/app\?tab=ledger&tenancy=/)
  await h.restart()
  assert.equal((await h.command('payment.return',input,books)).replay,true)
  assert.equal((await attempt({reference:'DIFFERENT-BANK-REFERENCE'})).error,'already_returned')

  const after=(await h.state(t.id)).ledger
  assert.deepEqual([after.balanceCents,after.payments.creditCents],[100000,0])
  assert.deepEqual(after.receipts.filter(r=>!r.reversal_of),before.receipts)
  assert.deepEqual(after.receipts.filter(r=>r.reversal_of).map(r=>[r.reversal_of,r.amount_cents,r.received_date,r.reference]).sort(),
   before.receipts.map(r=>[r.id,-r.amount_cents,returnedOn,bankReference]).sort())
  assert.deepEqual(after.payments.payments[0].events.filter(e=>e.state==='returned').map(e=>[e.on_day,e.reference]),[[returnedOn,bankReference]])
  assert.doesNotMatch(await(await h.request(ledgerPage,books)).text(),/name="command" value="payment.return"/)
  const access=await h.request('/api/resident-access?tenancyId='+t.id)
  assert.equal(access.status,200)
  assert.equal((await access.json()).receipts.filter(r=>r.reference===bankReference).length,2)
  const history=(await(await h.request('/api/history',accountant)).json()).rows.filter(row=>row.action==='payment.return')
  assert.deepEqual(history.map(r=>[r.subject,r.source,r.policy,r.tenancyId]),[[payment.id,bankReference,'bookkeeper v1',t.id]])
  const journal=(await(await h.request('/api/journal',accountant)).json()).entries
  const reversals=journal.filter(j=>j.source_kind==='receipt_reversal')
  assert.equal(reversals.length,2)
  for(const original of before.receipts){
   const posting=journal.find(j=>j.source_kind==='receipt'&&j.source_id===original.id)
   const reversal=reversals.find(j=>j.reversal_of===posting.id)
   assert.deepEqual([reversal.day,reversal.reference,reversal.lines],[returnedOn,bankReference,posting.lines.map(l=>({...l,debit:l.credit,credit:l.debit}))])
  }

  assert.equal((await h.request(report(returnedOn),otherBooks)).status,404)
  const outsideReport=await h.request('/api/delinquency?asOf='+returnedOn,otherBooks)
  assert.equal(outsideReport.status,200)
  assert.deepEqual((await outsideReport.json()).rows,[])
  const read=async(installation,day,actor)=>{
   const response=await installation.request(report(day),actor)
   assert.equal(response.status,200)
   return (await response.json()).rows[0]
  }
  const prior=await read(h,'2026-10-09',books)
  assert.deepEqual([prior.balanceCents,prior.returnedAchPayments,prior.charges.map(q=>q.outstandingCents)],[0,[],[0,0]])
  for(const day of [returnedOn,'2026-10-15']){
   const row=await read(h,day,books)
   assert.deepEqual([row.balanceCents,row.buckets.days31to60,row.buckets.days1to30],[100000,70000,30000])
   assert.deepEqual(row.returnedAchPayments.map(({id,...r})=>r),[{paymentId:payment.id,bankReference,returnedOn,returnedCents:102500,reversedReceivableCents:100000}])
   assert.deepEqual(row.charges.map(q=>q.outstandingCents),[70000,30000])
   assert.ok(row.charges.every(q=>q.receipts.some(r=>r.reference===bankReference&&r.reversalOf)))
  }
  const page=await(await h.request('/app?tab=delinquency&tenancyId='+t.id+'&asOf='+returnedOn,books)).text()
  assert.match(page,/Bank reference BANK-RETURN-42/)
  assert.match(page,/\$1,000\.00 recorded balance/)
  const csv=await(await h.request(report(returnedOn)+'&format=csv',books)).text()
  assert.match(csv,/Recorded ACH return sources/)
  assert.match(csv,/BANK-RETURN-42.*1025\.00.*1000\.00/)

  const archive=await(await h.request('/api/backup')).text(),fresh=await installation({now,bufferedTransport:true})
  try{
   assert.equal((await fresh.request(report(returnedOn))).status,404)
   for(const [tableName,match,change] of [
    ['tt_payment_events',row=>row.state==='returned',{on_day:'2026-10-11'}],
    ['tt_receipt_reversals',row=>row.reference===bankReference,{reference:'ANOTHER-BANK-REFERENCE'}],
    ['tt_journal',row=>row.source_kind==='receipt_reversal',{source_kind:'reversal'}],
   ]){
    const invalid=await editArchive(archive,(table,row)=>{if(table===tableName&&match(row))Object.assign(row,change)})
    await fresh.formCommand('data.restore',{confirm:'RESTORE',backup:new File([invalid],'invalid-return.rer')},{status:400})
   }
   await fresh.formCommand('data.restore',{confirm:'RESTORE',backup:new File([archive],'ach-return.rer')})
   assert.deepEqual((await read(fresh,returnedOn)).returnedAchPayments,(await read(h,returnedOn,books)).returnedAchPayments)
   const restored=(await fresh.state(t.id)).ledger
   assert.equal(restored.balanceCents,100000)
   const byId=(a,b)=>a.id.localeCompare(b.id)
   assert.deepEqual(restored.receipts.toSorted(byId),after.receipts.toSorted(byId))
   assert.deepEqual(restored.payments.payments,after.payments.payments)
   const restoredJournal=(await(await fresh.request('/api/journal')).json()).entries.filter(j=>j.source_kind==='receipt_reversal')
   assert.deepEqual(restoredJournal.toSorted(byId),reversals.toSorted(byId))
   assert.equal((await fresh.command('payment.return',input)).replay,true)
  }finally{await fresh.close()}
 }finally{await h.close()}
}
