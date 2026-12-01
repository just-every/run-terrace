import assert from 'node:assert/strict'
import {installation,tenancyInput} from './api/harness.mjs'
import {syntheticPack} from './rule-packs.mjs'

export async function journey(){
 const h=await installation({now:'2026-10-26T12:00:00.000Z',bufferedTransport:true})
 try{
  const f=await h.command('portfolio.add',{name:'Distribution portfolio'})
  const p=await h.command('property.add',{portfolioId:f.id,name:'Joint Owner House',address:'1 Alder Lane',kind:'duplex',timeZone:'America/Los_Angeles'})
  const u=await h.command('unit.add',{propertyId:p.id,identifier:'A',bedrooms:'2',bathrooms:'1'})
  const t=await h.command('tenancy.create',{...tenancyInput,unitId:u.id})
  const owner=name=>h.command('owner.add',{kind:'individual',legalName:name,email:name.toLowerCase().replaceAll(' ','-')+'@example.test',mailingAddress:'1 Alder Lane'})
  const alice=await owner('Alice'),bob=await owner('Bob'),otherOwner=await owner('Other Beneficiary')
  const samePortfolio=await h.command('property.add',{portfolioId:f.id,name:'Another property',address:'2 Alder Lane',kind:'duplex',timeZone:'America/Los_Angeles'})
  await h.command('ownership.set',{propertyId:samePortfolio.id,effectiveFrom:'2025-01-01',reason:'Separate beneficiary',shares:[{ownerId:otherOwner.id,percent:'100'}]})
  await h.command('ownership.set',{propertyId:p.id,effectiveFrom:'2025-01-01',reason:'Recorded joint ownership',shares:[{ownerId:alice.id,percent:'60'},{ownerId:bob.id,percent:'40'}]})
  await h.command('agreement.set',{propertyId:p.id,starts:'2025-01-01',feePercent:'2',reserve:'100.01',reference:'Joint-owner management agreement'})
  await h.command('company.save',{name:'Synthetic Terrace',timeZone:'America/Los_Angeles',officeEmail:'office@example.test',officePhone:'510-555-0101',officeAddress:'1 Alder Lane'})
  await h.stepUp()
  const entity=await h.command('entity.add',{legalName:'Synthetic Terrace LLC',ein:'12-3456789'})
  const bank=async(name,purpose,last4,fund)=>{
   const account=await h.command('trust.account.add',{entityId:entity.id,name,purpose,bankName:'Synthetic Bank',last4})
   await h.command('trust.map',{propertyId:p.id,bankId:account.id,fund,primary:true,reference:'Reviewed bank designation'})
   return account
  }
  const trust=await bank('Alder rent trust','rent_trust','1020','operating')
  await bank('Alder deposits','deposit','1021','deposit')
  await h.command('journal.post',{propertyId:p.id,ownerId:alice.id,tenancyId:t.id,kind:'deposit',fund:'deposit',day:'2026-10-02',reference:'Protected security deposit',
   lines:[{account:'cash',debit:50000,credit:0},{account:'deposit_liability',debit:0,credit:50000}]})
  const rent=await h.command('rent.charge',{tenancyId:t.id,dueDate:'2026-10-01',amount:'1500.03',description:'October rent',reference:'October lease charge'})
  const receipt=(amount,receivedDate,reference)=>h.command('rent.receipt',{chargeId:rent.id,amount,receivedDate,reference})
  const cleared=await receipt('1000.03','2026-10-05','Reconciled October rent')
  const held=await receipt('200.00','2026-10-10','Deposit in transit')
  const stages=[{minDaysPastDue:0,allowPartial:true,overpayment:'reject'}]
  await h.command('payment.policy',{tenancyId:t.id,version:0,terms:{stages,priority:[rent.id]},reference:'Reviewed resident terms'})
  await h.command('property.rules',{propertyId:p.id,stateCode:'CA',version:0,reference:'Reviewed property jurisdiction'})
  const pack=syntheticPack('CA');pack.fields.partialPayments.value={stages}
  const published=await h.command('rules.pack',pack)
  await h.command('rules.activate',{packId:published.id,consent:'REVIEWED'})
  const pending=await h.command('payment.record',{tenancyId:t.id,amount:'300.00',state:'pending',payerKind:'resident',method:'ach',receivedDate:'2026-10-22',reference:'Pending ACH rent'})

  const vendor=await h.command('vendor.add',{name:'Alder Repairs',email:'repair@example.test',phone:'510-555-0100',specialties:'plumbing',serviceAreas:'Oakland',w9:'received',insuranceExpires:'2036-12-31',licenseNumber:'synthetic-terrace-8',licenseExpires:'2036-12-31',availability:'Weekdays',rate:'100',standing:'approved'})
  const bill=await h.command('bill.create',{vendorId:vendor.id,invoiceNumber:'Alder Repair 1',date:'2026-10-12',lines:[{description:'Repair',code:'repairs',amount:'125.01',tax:'0'}],allocations:[{propertyId:p.id,amount:'125.01'}],
   original:{name:'invoice.pdf',type:'application/pdf',base64:Buffer.from('%PDF-1.4\nsynthetic-terrace-invoice\n%%EOF').toString('base64')}})
  await h.command('bill.approve',{billId:bill.id,version:1})
  await h.command('fees.run',{propertyId:p.id,month:'2026-10'})

  const endpoint='/api/distributions?propertyId='+p.id,view='/app?tab=distributions&propertyId='+p.id
  const read=async(batchId,as=h.cookie)=>{
   const r=await h.request(endpoint+(batchId?'&batchId='+batchId:''),{as})
   assert.equal(r.status,200,await r.clone().text())
   return r.json()
  }
  const before=(await read()).preview
  assert.match(before.blockers.join(' '),/Sign the latest bank reconciliation/)
  assert.equal((await h.command('distribution.prepare',{propertyId:p.id,fingerprint:before.fingerprint},{status:409})).error,'distribution_held')

  const statement=await h.formCommand('reconcile.import',{bankId:trust.id,from:'2026-10-01',to:'2026-10-20',opening:'0',closing:'1000.03',format:'csv',reviewed:'on',reference:'Reviewed rent-trust statement',
   file:new File(['id,date,amount,description\nrent,2026-10-05,1000.03,Cleared joint-owner rent\n'],'bank.csv')})
  const statementId=statement.statementId
  const {selected:reconciliation}=await(await h.request('/api/reconcile?statementId='+statementId)).json()
  const sources=reference=>reconciliation.sources.filter(s=>s.reference===reference).map(s=>s.key)
  assert.equal(sources('Reconciled October rent').length,2)
  assert.equal(sources('Deposit in transit').length,2)
  await h.command('reconcile.match',{statementId,bankKey:'rent',sources:sources('Reconciled October rent'),reference:'Matched both portions'})
  for(const sourceKey of sources('Deposit in transit'))await h.command('reconcile.outstanding',{statementId,sourceKey,kind:'deposit',reference:'Awaiting clearing'})
  await h.command('reconcile.signoff',{statementId})

  const preview=(await read()).preview
  assert.deepEqual(preview.blockers,[])
  assert.equal(preview.bank.id,trust.id)
  assert.equal(preview.owners.length,2,'only the selected property’s beneficiaries appear')
  assert.equal(preview.ownershipEffectiveFrom,'2025-01-01')
  assert.deepEqual(Object.fromEntries(preview.owners.map(o=>[o.ownerId,o.shareBasisPoints])),{[alice.id]:6000,[bob.id]:4000})
  assert.deepEqual(preview.pending,[{paymentId:pending.id,day:'2026-10-22',method:'ach',currency:'USD',amountCents:30000}])
  const breakdown=o=>[o.clearedCents,o.reserveCents,o.obligations.find(l=>l.billId===bill.id)?.amountCents,
   o.obligations.filter(l=>l.account==='fee_payable').reduce((sum,l)=>sum+l.amountCents,0),o.heldReceipts[0].amountCents,o.amountCents]
  assert.deepEqual(breakdown(preview.owners.find(o=>o.ownerId===alice.id)),[60002,6001,7501,1440,12000,45060])
  assert.deepEqual(breakdown(preview.owners.find(o=>o.ownerId===bob.id)),[40001,4000,5000,960,8000,30041])
  assert.ok(preview.owners.every(o=>o.heldReceipts[0].sourceId.includes(held.id)&&!o.heldReceipts[0].sourceId.includes(cleared.id)))
  assert.equal(preview.totalCents,75101)
  const page=await h.request(view)
  assert.equal(page.status,200)
  const reviewHtml=await page.text()
  assert.match(reviewHtml,/Pending rent excluded from this batch[\s\S]*Prepare distribution batch/)
  assert.match(reviewHtml,/Current ownership share<\/dt><dd>60%/)
  assert.match(await(await h.request('/app?tab=properties')).text(),/tab=distributions/)

  const form=(command,p,as=h.cookie)=>h.request('/app/command',{method:'POST',as,form:new URLSearchParams({command,tab:'distributions',...p})})
  const preparation={propertyId:p.id,fingerprint:preview.fingerprint}
  const [prepared,replay]=await Promise.all([form('distribution.prepare',preparation),h.command('distribution.prepare',preparation)])
  assert.equal(prepared.status,303,await prepared.text())
  const location=prepared.headers.get('location')
  const oldId=new URL(location,h.origin).searchParams.get('batchId')
  assert.ok(oldId)
  assert.equal(replay.batchId,oldId)
  assert.equal((await read()).batches.length,1,'simultaneous preparations save one batch')
  assert.equal((await h.command('distribution.prepare',{propertyId:p.id,fingerprint:preview.fingerprint})).batchId,oldId)
  const oldApproval={batchId:oldId,fingerprint:preview.fingerprint}
  assert.equal((await h.command('distribution.approve',oldApproval,{status:403})).error,'preparer_cannot_approve')
  assert.doesNotMatch(await(await h.request(location)).text(),/Approve exact amounts/)

  const other=await h.command('portfolio.add',{name:'Other portfolio'})
  const invite=async(role,email,portfolioId)=>{
   await h.command('operator.invite',{displayName:role,email,role,portfolioIds:[portfolioId]})
   return h.accept(email)
  }
  const managerEmail='distribution-manager@example.test',manager=await invite('portfolio_manager',managerEmail,f.id)
  const books=await invite('bookkeeper','distribution-books@example.test',f.id)
  const outside=await invite('bookkeeper','distribution-outside@example.test',other.id)
  const leasing=await invite('leasing','distribution-leasing@example.test',f.id)
  assert.equal((await h.request(location,{as:manager})).status,200)
  assert.match(await(await h.request(location,{as:manager})).text(),/Approve exact amounts/)
  await h.db.prepare('UPDATE oa_sessions SET created_at=? WHERE operator_id IN (SELECT id FROM oa_operators WHERE email=?)').bind(Date.now()-20*60000,managerEmail).run()
  assert.equal((await h.command('distribution.approve',oldApproval,{as:manager,status:403})).error,'step_up_required')
  const confirm=await h.request('/auth/step-up',{method:'POST',as:manager,form:new URLSearchParams({action:'credentials:mint',returnTo:location})})
  assert.equal(confirm.status,303,await confirm.text())
  await h.accept(managerEmail,manager)
  assert.equal((await h.request(endpoint,{as:''})).status,401)
  assert.equal((await h.request(endpoint,{as:leasing})).status,403)
  assert.equal((await h.request(endpoint,{as:outside})).status,404)
  assert.equal((await h.request('/api/distributions?batchId='+oldId,{as:outside})).status,404)
  await h.command('distribution.prepare',{propertyId:p.id,fingerprint:preview.fingerprint},{as:outside,status:404})
  await h.command('distribution.prepare',{propertyId:p.id,fingerprint:preview.fingerprint},{as:leasing,status:403})
  await h.command('distribution.approve',oldApproval,{as:books,status:403})

  const debit=await h.command('journal.post',{propertyId:p.id,ownerId:alice.id,day:'2026-10-23',reference:'Recorded post-statement cash debit',
   lines:[{account:'cash',debit:0,credit:1525},{account:'expense',debit:1525,credit:0}]})
  assert.equal((await h.command('distribution.approve',oldApproval,{as:manager,status:409})).error,'distribution_changed')
  const changed=await read(oldId,books)
  assert.equal(changed.selected.status,'stale')
  assert.equal(changed.selected.snapshot.totalCents,75101)
  assert.equal(changed.preview.totalCents,73576)
  assert.match(await(await h.request(location,{as:manager})).text(),/Balances or source records changed/)
  const {batchId}=await h.command('distribution.prepare',{propertyId:p.id,fingerprint:changed.preview.fingerprint},{as:books})
  const approval={propertyId:p.id,batchId,fingerprint:changed.preview.fingerprint}
  const wrong=await h.command('distribution.approve',{...approval,fingerprint:preview.fingerprint},{as:manager,status:409})
  assert.equal(wrong.error,'distribution_changed')
  const approved=await form('distribution.approve',approval,manager)
  assert.equal(approved.status,303,await approved.text())
  const result=await read(batchId,manager)
  assert.equal(result.selected.status,'approved')
  assert.notEqual(result.selected.preparedBy,result.selected.approvedBy)
  assert.deepEqual(Object.fromEntries(result.selected.snapshot.owners.map(o=>[o.ownerId,o.amountCents])),{[alice.id]:43535,[bob.id]:30041})
  assert.equal(result.preview.totalCents,0,'an approved amount cannot be prepared twice')
  assert.equal((await h.command('distribution.approve',approval,{as:manager,status:409})).error,'distribution_approved')
  assert.equal((await h.command('distribution.prepare',{propertyId:p.id,fingerprint:result.preview.fingerprint},{as:books,status:409})).error,'distribution_held')
  assert.equal((await h.state(t.id)).ledger.payments.pendingCents,30000)
  assert.equal((await(await h.request('/api/reconcile?statementId='+statementId)).json()).selected.currentSignoff.id,preview.signoff.id)
  const approvedPage=await(await h.request(approved.headers.get('location'),{as:manager})).text()
  assert.match(approvedPage,/Funds remain in the bank/)
  assert.match(approvedPage,/\$435\.35/)
  assert.match(approvedPage,/\$300\.41/)

  const next=await h.formCommand('reconcile.import',{bankId:trust.id,from:'2026-10-21',to:'2026-10-24',opening:'1000.03',closing:'984.78',format:'csv',reviewed:'on',reference:'Later signed statement',
   file:new File(['id,date,amount,description\ndebit,2026-10-23,-15.25,Cleared October debit\n'],'bank.csv')})
  await h.command('reconcile.match',{statementId:next.statementId,bankKey:'debit',sources:['journal:'+debit.id],reference:'Cleared debit'})
  for(const sourceKey of sources('Deposit in transit'))await h.command('reconcile.outstanding',{statementId:next.statementId,sourceKey,kind:'deposit',reference:'Still awaiting clearing'})
  await h.command('reconcile.signoff',{statementId:next.statementId})
  const rollover=(await read(batchId)).preview
  assert.equal(rollover.signoff.statementId,next.statementId)
  assert.equal(rollover.owners.find(o=>o.ownerId===alice.id).clearedCents,58477,'carry forward earlier cleared cash and subtract the now-cleared debit once')
  assert.equal(rollover.totalCents,0,'another bank sign-off does not release amounts already approved')

  const outsideProperty=await h.command('property.add',{portfolioId:other.id,name:'Outside property',address:'3 Alder Lane',kind:'duplex',timeZone:'America/Los_Angeles'})
  await h.stepUp()
  await h.command('trust.map',{propertyId:outsideProperty.id,bankId:trust.id,fund:'operating',primary:true,reference:'Shared rent-trust bank'})
  const scoped=(await read(undefined,books))
  assert.equal(scoped.preview.bank,null)
  assert.deepEqual(scoped.batches,[])
  assert.equal((await h.request(endpoint+'&batchId='+batchId,{as:books})).status,404)
  assert.equal((await h.request(approved.headers.get('location'),{as:manager})).status,404)
  await h.command('distribution.approve',approval,{as:manager,status:404})
  await h.restart()
  assert.deepEqual((await read(batchId)).selected,result.selected)
  const zip=Buffer.from(await(await h.request('/api/readable-export')).arrayBuffer())
  assert.ok(zip.includes(Buffer.from('tables/tt_distribution_batches.csv')))
  assert.ok(zip.includes(Buffer.from('tables/tt_distribution_approvals.csv')))
  const backup=await(await h.request('/api/backup')).text()
  const restored=await installation({now:'2026-10-26T12:00:00.000Z',bufferedTransport:true})
  try{
   assert.equal((await restored.request('/api/distributions?batchId='+batchId)).status,404)
   await restored.formCommand('data.restore',{confirm:'RESTORE',backup:new File([backup],'distribution.rer')})
   const r=await restored.request(endpoint+'&batchId='+batchId)
   assert.equal(r.status,200,await r.clone().text())
   const restoredReview=await r.json()
   assert.deepEqual(restoredReview.selected,result.selected)
   assert.deepEqual(restoredReview.batches,(await read(batchId)).batches)
   assert.equal(restoredReview.preview.totalCents,0)
  }finally{await restored.close()}
 }finally{await h.close()}
}
