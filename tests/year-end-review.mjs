import assert from 'node:assert/strict'
import {installation,tenancyInput} from './api/harness.mjs'

export async function journey({assets=false,inspect}={}) {
 const h = await installation({assets,now:'2027-01-05T18:00:00.000Z'})
 try {
  const portfolio = await h.command('portfolio.add',{name:'Alder rentals'})
  const property = await h.command('property.add',{portfolioId:portfolio.id,name:'Alder House',address:'1 Alder Lane',kind:'duplex',timeZone:'America/Los_Angeles'})
  const unit = await h.command('unit.add',{propertyId:property.id,identifier:'A',bedrooms:2,bathrooms:1})
  const owner = await h.command('owner.add',{kind:'individual',legalName:'Alder Owner',email:'alder-owner@example.test',mailingAddress:'1 Alder Lane'})
  await h.command('ownership.set',{propertyId:property.id,effectiveFrom:'2025-01-01',reason:'Alder closing',shares:[{ownerId:owner.id,percent:'100'}]})
  await h.command('agreement.set',{propertyId:property.id,starts:'2025-01-01',feePercent:'0',reserve:'0',reference:'Alder management agreement'})
  await h.command('owner.w9',{ownerId:owner.id,status:'received',date:'2026-12-01',location:'Private tax folder'})
  const rental = await h.command('tenancy.create',{...tenancyInput,unitId:unit.id})
  const vendor = (name,email,w9) => h.command('vendor.add',{
   name,email,w9,phone:'510-555-0101',specialties:'plumbing',serviceAreas:'Oakland',insuranceExpires:'2036-12-31',standing:'approved',
  })
  const paid = await vendor('Alder Plumbing','alder-plumbing@example.test','missing')
  const unpaid = await vendor('Bay Plumbing','bay-plumbing@example.test','received')
  const bill = await h.command('bill.create',{
   vendorId:unpaid.id,invoiceNumber:'BAY-401',date:'2026-12-19',
   lines:[{description:'Pipe replacement',code:'repairs',amount:'900.00',tax:'0'}],
   allocations:[{propertyId:property.id,amount:'900.00'}],
   original:{name:'invoice.pdf',type:'application/pdf',base64:Buffer.from('%PDF-1.4\nSynthetic Bay invoice\n%%EOF').toString('base64')},
  })
  await h.command('bill.approve',{billId:bill.id,version:1})
  await h.stepUp()
  await h.command('company.save',{name:'Alder Management',timeZone:'America/Los_Angeles',officeEmail:'office@example.test',officePhone:'510-555-0101',officeAddress:'1 Alder Lane'})
  const entity = await h.command('entity.add',{legalName:'Alder Management',ein:'12-3456789'})
  const bank = await h.command('trust.account.add',{entityId:entity.id,name:'Alder rent trust',purpose:'rent_trust',bankName:'Fixture Bank',last4:'1020'})
  await h.command('trust.map',{propertyId:property.id,bankId:bank.id,fund:'operating',primary:true,reference:'Alder bank authority'})
  const charge = await h.command('rent.charge',{tenancyId:rental.id,dueDate:'2026-12-01',amount:'1250.00',description:'December rent',reference:'Rent December 2026'})
  const receipt = await h.command('rent.receipt',{chargeId:charge.id,receivedDate:'2026-12-05',amount:'1250.00',reference:'December rent receipt'})
  const receiptJournal = (await (await h.request('/api/journal')).json()).entries.find(row=>row.source_id===receipt.id)
  const payment = (day,amount,reference,kind='vendor_expense',split=false) => h.command('journal.post',{
   propertyId:property.id,ownerId:owner.id,vendorId:paid.id,kind,day,reference,
   lines:split
    ? [{account:'payable',debit:amount/2,credit:0},{account:'payable',debit:amount/2,credit:0},{account:'cash',debit:0,credit:amount}]
    : [{account:kind==='journal'?'payable':'expense',debit:amount,credit:0},{account:'cash',debit:0,credit:amount}],
  })
  await h.command('journal.post',{
   propertyId:property.id,ownerId:owner.id,kind:'contribution',day:'2026-11-30',reference:'Owner reserve contribution',
   lines:[{account:'cash',debit:150000,credit:0},{account:'contribution',debit:0,credit:150000}],
  })
  const posted = await payment('2026-12-20',72500,'Vendor payment ACH-773')
  const duplicate = await payment('2026-12-20',72500,'Vendor payment ACH-773','journal')
  const otherPayment = await payment('2026-12-20',72500,'Vendor payment ACH-773','journal',true)
  const outstanding = await payment('2026-12-30',13000,'Vendor payment Check-219')
  const clearedInJanuary = await payment('2026-12-31',2500,'Vendor payment Check-220')
  const january = await payment('2027-01-04',4000,'Vendor payment ACH-775')
  // The bank confirms two payments with identical journal metadata. The third posting has no bank evidence.
  const csv = 'id,date,amount,description\nrent,2026-12-05,1250.00,December rent\nrepair,2026-12-20,-725.00,First vendor payment\nrepair-2,2026-12-20,-725.00,Second vendor payment\n'
  const input = {bankId:bank.id,from:'2026-12-01',to:'2026-12-31',opening:'1500.00',closing:'1300.00',format:'csv',reviewed:'on',reference:'December reviewed bank statement',file:new File([csv],'december.csv')}
  const {statementId} = await h.formCommand('reconcile.import',input)
  assert.equal((await h.formCommand('reconcile.import',input)).statementId,statementId)
  const januaryCsv = 'id,date,amount,description\ncheck-220,2027-01-02,-25.00,December check cleared\n'
  const {statementId:januaryStatementId} = await h.formCommand('reconcile.import',{
   ...input,from:'2027-01-01',to:'2027-01-03',opening:'1300.00',closing:'1275.00',file:new File([januaryCsv],'january.csv'),
  })
  for (const [statement,bankKey,entryId] of [
   [statementId,'rent',receiptJournal.id],[statementId,'repair',posted.id],[statementId,'repair-2',otherPayment.id],
   [januaryStatementId,'check-220',clearedInJanuary.id],
  ]) {
   const reconciliation = await (await h.request('/api/reconcile?statementId='+statement)).json()
   if (!reconciliation.selected.sources.some(source=>source.key==='journal:'+entryId)) await h.command('trust.assign',{entryId,bankId:bank.id})
   await h.command('reconcile.match',{statementId:statement,bankKey,sources:['journal:'+entryId],method:'amount',reference:'Verified against bank statement'})
  }

  await h.command('operator.invite',{displayName:'Company bookkeeper',email:'company-books@example.test',role:'bookkeeper',allPortfolios:true})
  const bookkeeper = await h.accept('company-books@example.test')
  const get = async () => {
   const response = await h.request('/api/1099-review',{as:bookkeeper})
   assert.equal(response.status,200,await response.clone().text())
   assert.equal(response.headers.get('cache-control'),'no-store')
   return response.json()
  }
  const review = await get()
  assert.deepEqual([review.year,review.from,review.through],[2026,'2026-01-01','2026-12-31'])
  assert.deepEqual(review.rows.map(row=>[row.id,row.reportableCents,row.reviewCents]),[
   [owner.id,125000,0],[paid.id,145000,15500],[unpaid.id,0,0],
  ])
  assert.equal(review.rows[0].sources[0].id,receiptJournal.id)
  assert.equal(review.rows[0].sources[0].statementId,statementId)
  const vendorRow = review.rows[1]
  assert.deepEqual(vendorRow.issues,['W-9 not received','Missing bank reconciliation','Bank activity in a different year','Duplicate journal evidence counted once'])
  const vendorSources = new Map(vendorRow.sources.map(source=>[source.id,source]))
  assert.deepEqual(new Set(vendorSources.keys()),new Set([posted.id,otherPayment.id,outstanding.id,clearedInJanuary.id]))
  assert.deepEqual(vendorRow.sources.flatMap(source=>source.duplicateJournalIds),[duplicate.id])
  assert.notEqual(vendorSources.get(posted.id).matchId,vendorSources.get(otherPayment.id).matchId)
  assert.equal(vendorSources.get(clearedInJanuary.id).bankDay,'2027-01-02')
  assert.equal(vendorSources.get(clearedInJanuary.id).statementId,januaryStatementId)
  assert.deepEqual(review.rows[2].sources,[],'An approved invoice without a payment contributes no evidence or amount')
  assert.ok(!JSON.stringify(review).includes(january.id))
  assert.ok(!JSON.stringify(review).includes('Private tax folder'))

  const properties = await h.request('/app?tab=properties',{as:bookkeeper})
  assert.match(await properties.text(),/Open year-end 1099 review/)
  const page = await h.request('/app?tab=1099-review',{as:bookkeeper})
  assert.equal(page.status,200)
  const html = await page.text()
  assert.match(html,/2026 payee review/)
  assert.match(html,/W-9 not received/)
  assert.match(html,/Missing bank reconciliation/)
  assert.match(html,/Bank activity in a different year/)
  assert.match(html,/Bank date 2027-01-02/)
  assert.match(html,/Download 2026 review \(CSV\)/)
  const earlierYear = await h.request('/app?tab=1099-review&year=2025',{as:bookkeeper})
  assert.equal(earlierYear.status,200)
  assert.match(await earlierYear.text(),/2025 payee review/)

  const download = await h.request('/api/1099-review?year=2026&format=csv',{as:bookkeeper})
  assert.equal(download.status,200)
  assert.equal(download.headers.get('content-disposition'),'attachment; filename="terrace-1099-review-2026.csv"')
  assert.equal(download.headers.get('cache-control'),'private, no-store')
  const lines = (await download.text()).trimEnd().split('\r\n')
  assert.equal(lines.length,4)
  assert.ok(lines.some(line=>line.includes('"Alder Owner","received","125000","0"')&&line.includes(statementId)))
  assert.ok(lines.some(line=>line.includes('"Alder Plumbing","missing","145000","15500"')&&line.includes(duplicate.id)&&line.includes(januaryStatementId)))
  assert.ok(lines.some(line=>line.includes('"Bay Plumbing","received","0","0","","[]"')))
  assert.equal((await h.request('/api/1099-review?year=2027',{as:bookkeeper})).status,400)
  assert.equal((await h.request('/api/1099-review',{as:''})).status,401)

  await h.command('operator.invite',{displayName:'Scoped bookkeeper',email:'scoped-books@example.test',role:'bookkeeper',portfolioIds:[portfolio.id]})
  const scoped = await h.accept('scoped-books@example.test')
  const member = await h.invite('member','year-end-member@example.test')
  for (const as of [scoped,member]) {
   for (const path of ['/app?tab=1099-review','/api/1099-review','/api/1099-review?format=csv']) {
    assert.equal((await h.request(path,{as})).status,403)
   }
  }
  await h.stepUp()
  const credential = await h.command('credential.mint',{label:'Synthetic accounting reader',role:'accountant',scope:'read',allPortfolios:true})
  assert.equal((await h.request('/api/1099-review?format=csv',{as:'',headers:{authorization:'Bearer '+credential.token}})).status,403)
  if (inspect) await inspect({h,bookkeeper})
  await h.command('journal.reverse',{entryId:duplicate.id,day:'2026-12-29',reference:'Reverse duplicate recording'})
  assert.deepEqual((await get()).rows.map(row=>[row.reportableCents,row.reviewCents]),[[125000,0],[145000,15500],[0,0]])
  const correction = await h.command('journal.reverse',{entryId:otherPayment.id,day:'2026-12-31',reference:'Reverse second vendor payment'})
  const corrected = (await get()).rows[1]
  assert.equal(corrected.reportableCents,145000,'A book reversal does not remove the original payment from the bank evidence')
  assert.equal(corrected.reviewCents,-57000)
  assert.equal(corrected.sources.find(source=>source.id===correction.id).cents,-72500)
 } finally {
  await h.close()
 }
}
