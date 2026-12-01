import assert from 'node:assert/strict'
import {installation,tenancyInput} from './api/harness.mjs'
import {syntheticPack} from './rule-packs.mjs'
import {editArchive} from './archive-edit.mjs'

const archiveRows=archive=>archive.trim().split('\n').map(JSON.parse)
 .filter(record=>record.kind==='part').flatMap(part=>part.items).filter(item=>item.kind==='row')

export async function journey(){
 const h=await installation({now:'2026-10-26T12:00:00.000Z',bufferedTransport:true})
 try{
  const portfolio=await h.command('portfolio.add',{name:'Paper rent'}),property=await h.command('property.add',{portfolioId:portfolio.id,name:'Alder House',address:'1 Alder Lane, Oakland, CA',kind:'duplex',timeZone:'America/Los_Angeles'})
  const unit=await h.command('unit.add',{propertyId:property.id,identifier:'A',bedrooms:'2',bathrooms:'1'})
  const t=await h.command('tenancy.create',{...tenancyInput,unitId:unit.id})
  const day='2026-10-01',stages=[{minDaysPastDue:0,allowPartial:true,overpayment:'reject'}]
  const rent=await h.command('rent.charge',{tenancyId:t.id,dueDate:day,amount:'500.00',description:'October rent',reference:'october-rent'})
  const second=await h.command('rent.charge',{tenancyId:t.id,dueDate:day,amount:'500.00',description:'October second charge',reference:'october-second-charge'})
  await h.command('payment.policy',{tenancyId:t.id,version:0,terms:{stages,priority:[rent.id,second.id]},reference:'Reviewed lease payment policy'})
  await h.command('property.rules',{propertyId:property.id,stateCode:'CA',version:0,reference:'Reviewed property rules'})
  const pack=syntheticPack('CA');pack.fields.partialPayments.value={stages}
  const published=await h.command('rules.pack',pack);await h.command('rules.activate',{packId:published.id,consent:'REVIEWED'})
  const input={tenancyId:t.id,amount:'600.00',method:'check',payerKind:'resident',receivedDate:day,instrumentNumber:'0041',reference:'October check intake'}
  await h.command('payment.deposit',{...input,state:'settled'},{status:400})
  const check=await h.command('payment.deposit',{...input,paymentKey:'ignored-client-id'})
  assert.notEqual(check.id,'ignored-client-id')
  const order=await h.command('payment.deposit',{...input,amount:'400.00',method:'money_order',instrumentNumber:'MO42',reference:'October money order intake'})
  const ledger=()=>h.state(t.id).then(d=>d.ledger)
  let d=await ledger()
  assert.deepEqual([d.balanceCents,d.payments.pendingCents,d.receipts.length],[100000,100000,0])
  assert.deepEqual(d.payments.payments.map(p=>[p.id,p.instrument_number,p.state]).sort(),[[check.id,'0041','pending'],[order.id,'MO42','pending']].sort())
  await h.command('payment.settle',{paymentId:check.id,version:1,on:day,reference:'Unverified settlement'},{status:409})
  const page=await h.request('/app?tab=ledger&tenancy='+t.id)
  assert.equal(page.status,200);assert.match(await page.text(),/Record pending deposit/)
  const nativeForm=(html,command,paymentId)=>{
   const form=html.match(/<form[^>]*>(?:(?!<\/form>)[\s\S])*?<\/form>/g)
    .find(form=>form.includes('value="'+command+'"')&&form.includes('value="'+paymentId+'"'))
   assert.ok(form)
   return new URLSearchParams([...form.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map(m=>[m[1],m[2]]))
  }

  await h.command('company.save',{name:'Synthetic Paper Rent',timeZone:'America/Los_Angeles',officeEmail:'paper-office@example.test',officePhone:'510-555-0101',officeAddress:'1 Alder Lane'})
  await h.stepUp()
  const entity=await h.command('entity.add',{legalName:'Synthetic Paper Rent LLC',ein:'12-3456789'})
  const bank=await h.command('trust.account.add',{entityId:entity.id,name:'Alder rent account',purpose:'rent_trust',bankName:'Synthetic Bank',last4:'1020'})
  await h.command('trust.map',{propertyId:property.id,bankId:bank.id,fund:'operating',primary:true,reference:'Rent custody map'})
  const other=await h.command('portfolio.add',{name:'Other portfolio'})
  await h.command('operator.invite',{displayName:'Other bookkeeper',email:'paper-other@example.test',role:'bookkeeper',portfolioIds:[other.id]})
  const scoped=await h.accept('paper-other@example.test')
  await h.command('payment.deposit',{...input,reference:'Out-of-scope intake'},{as:scoped,status:404})
  await h.command('operator.invite',{displayName:'Alder bookkeeper',email:'paper-alder@example.test',role:'bookkeeper',portfolioIds:[portfolio.id]})
  const bookkeeper=await h.accept('paper-alder@example.test')
  await h.command('portal.invite',{kind:'resident',tenancyId:t.id,email:tenancyInput.tenantEmail,displayName:tenancyInput.tenantName,source:'Resident requested access'})
  const resident=await h.portalSignIn(tenancyInput.tenantEmail)
  const statementPath='/portal/statement?tenancyId='+t.id+'&month=2026-10&format=json'
  const residentStatement=async()=>{
   const response=await h.request(statementPath,{as:resident})
   assert.equal(response.status,200,await response.clone().text())
   return response.json()
  }
  let household=await residentStatement()
  assert.deepEqual([household.currentBalanceCents,household.pendingCents],[100000,100000])

  const importBank=(from,to,opening,closing,lines)=>h.formCommand('reconcile.import',{
   bankId:bank.id,from,to,opening,closing,format:'csv',reviewed:'on',reference:'Reviewed rent statement',
   file:new File(['id,date,amount,description,checkNumber,traceNumber\n'+lines],'bank.csv'),
  })
  const {statementId}=await importBank(day,'2026-10-10','0','1000',
   'check-in,2026-10-04,600.00,Check deposit,0041,\norder-in,2026-10-05,400.00,Money order deposit,,MO42\n')
  const clears={statementId,bankKey:'check-in',paymentId:check.id,version:1,reference:'Exact statement check match'}
  await h.command('reconcile.deposit.clear',clears,{as:scoped,status:404})
  assert.equal((await h.request('/api/reconcile?statementId='+statementId,{as:scoped})).status,404)
  await h.command('reconcile.deposit.clear',{...clears,bankKey:'order-in'},{status:409})
  await h.command('reconcile.deposit.return',clears,{status:409})
  const bankPage=id=>h.request('/app?tab=reconcile&statementId='+id)
  const clearancePage=await (await bankPage(statementId)).text()
  assert.match(clearancePage,/Clear deposit · October check intake/)
  // Submit the actual native form, then replay the same bank line through the JSON door.
  const fields=nativeForm(clearancePage,'reconcile.deposit.clear',check.id)
  fields.set('reference',clears.reference)
  const posted=await h.request('/app/command',{method:'POST',form:fields})
  assert.equal(posted.status,303,await posted.text())
  const stale=await h.request('/app/command',{method:'POST',form:fields})
  assert.equal(stale.status,409)
  const stalePage=await stale.text()
  assert.match(stalePage,/Choose an unmatched bank line/)
  assert.match(stalePage,/Matched · Paper deposit cleared/)
  assert.match(stalePage,/Clear deposit · October money order intake/)
  await h.command('reconcile.deposit.clear',clears,{status:409})
  d=await ledger()
  assert.deepEqual([d.balanceCents,d.payments.pendingCents,d.receipts.length],[40000,40000,2])
  const original=d.receipts.slice()
  assert.equal(original.reduce((n,r)=>n+r.amount_cents,0),60000)
  assert.ok(original.every(r=>r.received_date==='2026-10-04'&&!r.reversal_of))
  await h.command('rent.reverse-receipt',{receiptId:original[0].id,day:'2026-10-04',reference:'Manual reversal attempt',reason:'Use bank evidence'},{status:409})
  await h.command('reconcile.deposit.clear',{...clears,bankKey:'order-in',paymentId:order.id,reference:'Exact statement money order match'},{as:bookkeeper})
  const reconciliation=async(id,installation=h)=>{
   const response=await installation.request('/api/reconcile?statementId='+id)
   assert.equal(response.status,200,await response.clone().text())
   return (await response.json()).selected
  }
  assert.equal((await reconciliation(statementId)).clean,true)
  household=await residentStatement()
  assert.deepEqual([household.currentBalanceCents,household.pendingCents],[0,0])
  const receiptPath='/portal/transaction?tenancyId='+t.id+'&id=receipt:'+original[0].id+'&format=json'
  const receiptBefore=await h.request(receiptPath,{as:resident})
  assert.equal(receiptBefore.status,200)
  const originalTransaction=(await receiptBefore.json()).transaction

  const returned=await importBank('2026-10-11','2026-10-20','1000','400',
   'check-back,2026-10-14,-600.00,Returned check,0041,\n')
  const returns={statementId:returned.statementId,bankKey:'check-back',paymentId:check.id,version:2,reference:'Bank returned check 0041'}
  const returnPage=await (await bankPage(returns.statementId)).text()
  assert.match(returnPage,/Record deposit return · October check intake/)
  await h.command('reconcile.deposit.return',{...returns,version:1},{status:409})
  await h.command('reconcile.deposit.return',{...returns,paymentId:order.id},{status:409})
  const returnFields=nativeForm(returnPage,'reconcile.deposit.return',check.id)
  returnFields.set('reference',returns.reference)
  const returnedFromForm=await h.request('/app/command',{method:'POST',form:returnFields,as:bookkeeper})
  assert.equal(returnedFromForm.status,303,await returnedFromForm.text())
  await h.command('reconcile.deposit.return',returns,{status:409})
  d=await ledger()
  assert.deepEqual([d.balanceCents,d.payments.pendingCents,d.receipts.length],[60000,0,5])
  assert.deepEqual(d.payments.payments.find(p=>p.id===check.id).events.map(e=>e.state),['pending','settled','returned'])
  assert.equal(d.payments.payments.find(p=>p.id===check.id).state,'returned')
  for(const r of original){
   assert.deepEqual(d.receipts.find(x=>x.id===r.id),r)
   const reversal=d.receipts.find(x=>x.reversal_of===r.id)
   assert.deepEqual([reversal.amount_cents,reversal.received_date],[-r.amount_cents,'2026-10-14'])
  }
  assert.equal((await reconciliation(returns.statementId)).clean,true)
  household=await residentStatement()
  assert.deepEqual([household.currentBalanceCents,household.pendingCents],[60000,0])
  assert.equal(household.lines.filter(x=>x.kind==='Recorded external refund or reversal').length,2)
  assert.deepEqual((await (await h.request(receiptPath,{as:resident})).json()).transaction,originalTransaction)
  const history=await (await h.request('/api/history?tenancyId='+t.id+'&action=reconcile.deposit')).json()
  assert.deepEqual(history.rows.map(row=>[row.action,row.source]).sort(),[
   ['reconcile.deposit.clear','Exact statement check match'],
   ['reconcile.deposit.clear','Exact statement money order match'],
   ['reconcile.deposit.return','Bank returned check 0041'],
  ])
  assert.equal(history.rows.find(row=>row.action==='reconcile.deposit.return').policy,'bookkeeper v1')
  for(const id of [statementId,returns.statementId])await h.command('reconcile.signoff',{statementId:id})
  const clearanceEvidence=await reconciliation(statementId),returnEvidence=await reconciliation(returns.statementId)
  const archive=await (await h.request('/api/backup')).text(),fresh=await installation({bufferedTransport:true})
  try{
   const invalid=await editArchive(archive,(table,row)=>{
    if(table==='tt_offline_deposits'&&row.payment_id===check.id)row.instrument_number='unmatched-instrument'
   })
   await fresh.formCommand('data.restore',{confirm:'RESTORE',backup:new File([invalid],'invalid-paper-rent.rer')},{status:400})
   const mislinked=await editArchive(archive,(table,row)=>{
    if(table==='tt_reconcile_sources'&&row.match_id===clearanceEvidence.lines[0].match.id){
     row.match_id=returnEvidence.lines[0].match.id
    }
   })
   await fresh.formCommand('data.restore',{confirm:'RESTORE',backup:new File([mislinked],'mislinked-paper-rent.rer')},{status:400})
   await fresh.formCommand('data.restore',{confirm:'RESTORE',backup:new File([archive],'paper-rent.rer')})
   const restored=(await fresh.state(t.id)).ledger
   assert.deepEqual(restored.payments,d.payments)
   const byId=(a,b)=>a.id.localeCompare(b.id)
   assert.deepEqual(restored.receipts.sort(byId),d.receipts.sort(byId))
   assert.deepEqual(await reconciliation(statementId,fresh),clearanceEvidence)
   assert.deepEqual(await reconciliation(returns.statementId,fresh),returnEvidence)
   const tables=new Set(['tt_offline_deposits','tt_offline_deposit_outcomes','tt_reconcile_matches',
    'tt_reconcile_sources','tt_reconcile_statements','tt_reconcile_signoffs'])
   const paperRows=backup=>archiveRows(backup).filter(item=>tables.has(item.table)).map(item=>JSON.stringify(item.row)).sort()
   assert.deepEqual(paperRows(await (await fresh.request('/api/backup')).text()),paperRows(archive))
   for(const id of [statementId,returns.statementId]){
    const path='/api/reconcile-original?statementId='+id
    const [before,after]=await Promise.all([h.request(path),fresh.request(path)])
    assert.equal(before.status,200);assert.equal(after.status,200)
    assert.deepEqual(await after.arrayBuffer(),await before.arrayBuffer())
   }
  }finally{await fresh.close()}

  await h.setTime('2035-01-02T12:00:00.000Z')
  const request=await h.command('privacy.request',{tenancyId:t.id,kind:'erase',source:'Reviewed resident request'})
  const review=await h.command('privacy.review',{tenancyId:t.id,requestId:request.id})
  assert.equal(review.review.personalRetained,false)
  await h.command('tenancy.erase',{tenancyId:t.id,requestId:request.id,fingerprint:review.review.fingerprint,confirm:tenancyInput.tenantEmail})
  const erased=await (await h.request('/api/backup')).text()
  const rows=archiveRows(erased)
  for(const reference of [clears.reference,'Exact statement money order match',returns.reference]){
   assert.ok(archive.includes(reference),'The original archive retains the reviewer reference')
   assert.deepEqual(rows.filter(item=>JSON.stringify(item.row).includes(reference)).map(item=>item.table),[],
    'Erasure masks the reviewer reference in every copy')
  }
  const erasedReturn=await reconciliation(returns.statementId)
  assert.equal(erasedReturn.lines[0].match.id,returnEvidence.lines[0].match.id)
  assert.equal(erasedReturn.bookCents,returnEvidence.bookCents)
  assert.deepEqual(erasedReturn.signoffs,returnEvidence.signoffs)
  const redactedRestore=await installation({bufferedTransport:true})
  try{
   await redactedRestore.formCommand('data.restore',{confirm:'RESTORE',backup:new File([erased],'redacted-paper-rent.rer')})
   assert.equal((await redactedRestore.request('/api/state?tenancy='+t.id)).status,404)
   assert.deepEqual(await reconciliation(returns.statementId,redactedRestore),erasedReturn)
  }finally{await redactedRestore.close()}
 }finally{await h.close()}
}
