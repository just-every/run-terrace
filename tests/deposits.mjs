// ACCT-003: signed deposit installments, resident receipts and designated custody through HTTP.
import assert from 'node:assert/strict'
import {installation,tenancyInput} from './api/harness.mjs'
import {editArchive} from './archive-edit.mjs'
import {leaseFields} from './leases.mjs'

export async function journey(){
 const h=await installation({now:'2026-10-25T16:00:00.000Z'})
 try{
  const portfolio=await h.command('portfolio.add',{name:'North Portfolio'})
  const other=await h.command('portfolio.add',{name:'South Portfolio'})
  const property=await h.command('property.add',{portfolioId:portfolio.id,name:'Alder Court',address:'1 Alder Lane, Oakland, CA',kind:'duplex',timeZone:'America/Los_Angeles'})
  const unit=await h.command('unit.add',{propertyId:property.id,identifier:'A',bedrooms:2,bathrooms:1})
  const t=await h.command('tenancy.create',{...tenancyInput,unitId:unit.id,startDate:'2026-08-01',endDate:'2027-07-31',cadence:'monthly'})
  const owner=(name,email)=>h.command('owner.add',{kind:'individual',legalName:name,email,mailingAddress:'Owner mailing address'})
  const a=await owner('Rowan Ellis','rowan@example.test'),b=await owner('Sam Oakes','sam@example.test')
  await h.command('ownership.set',{propertyId:property.id,effectiveFrom:'2026-01-01',reason:'Original ownership',shares:[{ownerId:a.id,percent:'60'},{ownerId:b.id,percent:'40'}]})
  await h.stepUp()
  await h.command('company.save',{name:'Alder Management',timeZone:'America/Los_Angeles',officeEmail:'office@example.test',officePhone:'510-555-0100',officeAddress:'1 Alder Lane'})
  const entity=await h.command('entity.add',{legalName:'Alder Court Management',ein:'12-3456789'})
  const deposit=await h.command('trust.account.add',{entityId:entity.id,name:'Deposit trust',bankName:'Synthetic Bank',last4:'5530',purpose:'deposit'})
  const operating=await h.command('trust.account.add',{entityId:entity.id,name:'Operating',bankName:'Synthetic Bank',last4:'1020',purpose:'operating'})
  const map=(bankId,fund)=>h.command('trust.map',{propertyId:property.id,bankId,fund,primary:true,reference:'Bank authorization'})
  await map(deposit.id,'deposit')
  await map(operating.id,'operating')

  const get=async(path,opts={})=>{
   const response=await h.request(path,opts)
   assert.equal(response.status,200,await response.clone().text())
   return response.json()
  }
  const staffPath='/api/deposits?tenancyId='+t.id
  const record=(fields={},opts={})=>h.command('deposit.record',{tenancyId:t.id,bankId:deposit.id,receivedOn:'2026-09-05',amount:'600.01',reference:'Deposit installment one',...fields},opts)
  const approve=async(leaseId,month)=>{
   const preview=await h.command('lease.preview',{leaseId,month})
   await h.command('lease.approve',{leaseId,month,fingerprint:preview.fingerprint})
  }
  const signed=await h.command('lease.prepare',leaseFields(t.id,'2026-08-01'))
  assert.equal((await record({},{status:409})).error,'deposit_obligation')
  await approve(signed.leaseId,'2026-08')
  const amendment=leaseFields(t.id,'2026-10-01','1800','150','25','Signed October amendment')
  amendment.signedDate='2026-09-28'
  amendment.obligations.find(term=>term.kind==='deposit').amount='1600'
  const revised=await h.command('lease.prepare',amendment)
  await approve(revised.leaseId,'2026-10')
  await h.command('rent.charge',{tenancyId:t.id,dueDate:'2026-10-01',amount:'900.23',description:'October rent',reference:'October rent'})
  const rent=(await h.state(t.id)).ledger
  assert.equal(rent.balanceCents,90023)
  assert.equal((await record({bankId:operating.id},{status:409})).error,'deposit_bank')
  assert.equal((await get(staffPath)).liabilityCents,0)
  assert.match(await (await h.request('/app?tab=tenancy&tenancy='+t.id)).text(),/Record deposit installment/)

  const staff=async(email,scope)=>{
   await h.command('operator.invite',{role:'bookkeeper',email,displayName:'Bookkeeper',['portfolio:'+scope.id]:'1'})
   return h.accept(email)
  }
  const outside=await staff('south-books@example.test',other)
  await record({},{as:outside,status:404})
  assert.equal((await h.request(staffPath,{as:outside})).status,404)
  const bookkeeper=await staff('north-books@example.test',portfolio)
  const first=await record({},{as:bookkeeper})
  assert.equal(first.replayed,false)
  const afterFirst=await get(staffPath)
  assert.equal(afterFirst.remainingCents,99999)
  assert.equal(afterFirst.liabilityCents,60001)
  assert.equal(afterFirst.receipts[0].leaseVersionId,signed.leaseId)
  assert.equal(afterFirst.receipts[0].sourceClause,'Signed original deposit')
  assert.equal(afterFirst.receipts[0].ruleSource.on,'2026-09-05')
  const retry=await record()
  assert.equal(retry.replayed,true)
  assert.equal(retry.id,first.id)
  assert.equal((await record({amount:'600.02'},{status:409})).error,'deposit_reference_used')
  assert.equal((await record({receivedOn:'2026-10-09',reference:'Too much',amount:'1000'},{status:409})).error,'deposit_limit')

  // The native form uses the same command; the bank and tenancy are still checked server-side.
  const native=await h.request('/app/command',{method:'POST',as:bookkeeper,form:new URLSearchParams({
   command:'deposit.record',tab:'tenancy',tenancyId:t.id,bankId:deposit.id,receivedOn:'2026-10-09',amount:'475.12',reference:'Deposit installment two'
  })})
  assert.equal(native.status,303,await native.clone().text())
  const after=await get(staffPath)
  assert.deepEqual([after.obligationCents,after.remainingCents,after.liabilityCents],[160000,52487,107513])
  assert.deepEqual(after.receipts.map(r=>[r.amountCents,r.leaseVersionId,r.last4]),[[60001,signed.leaseId,'5530'],[47512,revised.leaseId,'5530']])
  assert.deepEqual((await h.state(t.id)).ledger,rent,'no charge, rent receipt or rent balance changed')
  const ledger=await get('/api/journal?tenancyId='+t.id+'&fund=deposit')
  assert.equal(ledger.trialBalance.find(a=>a.code==='deposit_liability').creditCents,107513)
  assert.equal(ledger.trialBalance.find(a=>a.code==='cash').debitCents,107513)
  assert.equal(ledger.trialBalance.find(a=>a.code==='lease_income').creditCents,0)
  assert.equal((await h.command('journal.reverse',{entryId:ledger.entries[0].id,day:'2026-10-25',reference:'Blocked direct reversal'},{status:409})).error,'source_door')
  const custody=await get('/api/trust?propertyId='+property.id)
  assert.equal(custody.balances.filter(x=>x.bank_id===deposit.id).reduce((n,x)=>n+x.balance_cents,0),107513)
  assert.equal(custody.balances.find(x=>x.bank_id===deposit.id&&x.owner_key===a.id).balance_cents,64509)
  assert.ok(!custody.balances.some(x=>x.bank_id===operating.id))
  assert.ok(custody.reconciliation.every(x=>x.complete&&x.ledgerCents===x.assignedCents))

  const invite=(email,access)=>h.command('portal.invite',{kind:'resident',tenancyId:t.id,email,displayName:email,source:'Deposit receipt access',access})
  await invite('alex@example.test')
  await invite('delegate@example.test','delegate')
  const resident=await h.portalSignIn('alex@example.test'),delegate=await h.portalSignIn('delegate@example.test')
  const portalPath='/portal/api/resident?tenancyId='+t.id
  const portal=await get(portalPath,{as:resident})
  assert.deepEqual([portal.balanceCents,portal.depositCents,portal.securityDeposit.remainingCents],[90023,107513,52487])
  assert.equal(portal.securityDeposit.receipts.length,2)
  const leasePage=await (await h.request('/portal/lease?tenancy='+t.id,{as:resident})).text()
  assert.match(leasePage,/Security deposit receipts/)
  assert.match(leasePage,/Remaining security deposit due <strong>\$524\.87/)
  assert.equal([...leasePage.matchAll(/\/portal\/deposit-receipt\?/g)].length,2)
  assert.doesNotMatch(leasePage,/\$360\.01/,'the resident sees whole installments, not ownership splits')
  assert.equal((await get(portalPath,{as:delegate})).securityDeposit,undefined)
  for(const listed of portal.securityDeposit.receipts){
   const url=listed.url
   const view=await h.request(url,{as:resident})
   assert.equal(view.status,200)
   assert.match(view.headers.get('cache-control'),/no-store/)
   assert.match(await view.text(),/Security deposit receipt/)
   const receipt=await get(url+'&format=json',{as:resident})
   assert.deepEqual([receipt.id,receipt.amountCents,receipt.date],[listed.id,listed.amountCents,listed.date])
   assert.equal((await h.request(url,{as:delegate})).status,404)
   assert.equal((await h.request(url,{as:''})).status,401)
  }

  const backup=await(await h.request('/api/backup')).text()
  const restored=await installation({bufferedTransport:true})
  try{
   const altered=await editArchive(backup,(table,row)=>{if(table==='tt_deposit_receipts')row.amount_cents-=1})
   await restored.formCommand('data.restore',{confirm:'RESTORE',backup:new File([altered],'altered.rer')},{status:400})
   assert.equal((await restored.state()).tenancies.length,0)
   await restored.formCommand('data.restore',{confirm:'RESTORE',backup:new File([backup],'deposit.rer')})
   const recovered=await(await restored.request(staffPath)).json()
   assert.deepEqual(recovered.receipts,after.receipts)
   assert.equal(recovered.liabilityCents,107513)
   assert.equal((await restored.state(t.id)).ledger.balanceCents,90023)
  }finally{await restored.close()}
 }finally{await h.close()}
}
