import assert from 'node:assert/strict'
import {installation,tenancyInput} from './api/harness.mjs'
import {syntheticPack} from './rule-packs.mjs'

export async function journey() {
 const h = await installation({now:'2026-10-26T12:00:00.000Z'})
 try {
  const portfolio = await h.command('portfolio.add',{name:'Maple residential'})
  const otherPortfolio = await h.command('portfolio.add',{name:'Independent portfolio'})
  const create = async (portfolioId, name, email) => {
   const property = await h.command('property.add',{portfolioId,name,address:'14 Maple Street',kind:'duplex',timeZone:'America/Los_Angeles'})
   const unit = await h.command('unit.add',{propertyId:property.id,identifier:'A',bedrooms:2,bathrooms:1})
   const tenancy = await h.command('tenancy.create',{...tenancyInput,unitId:unit.id,tenantName:name,tenantEmail:email})
   return {property,tenancy}
  }
  const {property,tenancy} = await create(portfolio.id,'Maple household','maple@example.test')
  const outside = await create(otherPortfolio.id,'Outside household','outside-arrears@example.test')
  const tenancyId = tenancy.id
  const rent = await h.command('rent.charge',{tenancyId,dueDate:'2026-10-19',amount:'100',description:'Rent',reference:'MAPLE-RENT'})
  const fee = await h.command('rent.charge',{tenancyId,dueDate:'2026-10-19',amount:'20',description:'Disputed fee',reference:'MAPLE-FEE'})
  await h.command('rent.charge',{tenancyId:outside.tenancy.id,dueDate:'2026-10-19',amount:'80',description:'Outside rent',reference:'OUTSIDE-RENT'})
  await h.stepUp()
  await h.command('operator.invite',{displayName:'Maple manager',email:'maple-manager@example.test',role:'portfolio_manager',['portfolio:'+portfolio.id]:'1'})
  const manager = await h.accept('maple-manager@example.test')
  const member = await h.invite('member','arrears-member@example.test')
  const credential = await h.command('credential.mint',{label:'Maple proposal preparer',role:'member',scope:'prepare',['portfolio:'+portfolio.id]:'1'})
  const read = async (asOf, as=manager, id=tenancyId) => {
   const response = await h.request('/api/delinquency?'+new URLSearchParams({asOf,tenancyId:id}),{as})
   assert.equal(response.status,200,await response.clone().text())
   return (await response.json()).rows[0]
  }
  const page = asOf => h.request('/app?tab=delinquency&propertyId='+property.id+'&asOf='+asOf,{as:manager})
  const record = (kind,version,reference,fields={},options={}) => h.command('delinquency.record',{tenancyId,kind,version,reference,...fields},{as:manager,...options})
  const mailCount = h.messages.length
  const firstDay = '2026-10-26', promisedOn = '2026-10-27', missedOn = '2026-10-28'
  assert.equal((await read(firstDay)).followup.state,'review')
  await h.setTime('2026-10-27T05:00:00.000Z')
  const localPage = await h.request('/app?tab=delinquency',{as:manager})
  assert.equal(localPage.status,200)
  assert.match(await localPage.text(),/name="asOf" value="2026-10-26"/)
  assert.equal((await h.request('/api/delinquency?asOf='+firstDay+'&tenancyId='+outside.tenancy.id,{as:manager})).status,404)
  await record('reply',0,'Outside reply',{tenancyId:outside.tenancy.id},{status:404})
  await record('reply',0,'Member reply',{}, {as:member,status:403})
  await record('reply',false,'Malformed version',{},{status:409})
  await record('attempt',0,'Reached by phone',{channel:'phone'},{status:400})
  const logged = await h.request('/app/command',{method:'POST',as:manager,form:new URLSearchParams({
   command:'delinquency.record',tenancyId,kind:'attempt',version:'0',channel:'phone',consentReference:'Lease contact permission',
   reference:'Reached by phone',tab:'delinquency',asOf:firstDay,propertyId:property.id,
  })})
  assert.equal(logged.status,303)
  assert.equal(new URL(logged.headers.get('location'),h.origin).searchParams.get('propertyId'),property.id)
  await record('reply',0,'Duplicate submission',{}, {status:409})
  await record('reply',1,'Resident said they could pay tomorrow')
  await record('promise',2,'Promise from the phone reply',{promisedOn})
  await h.setTime(promisedOn+'T12:00:00.000Z')
  assert.equal((await read(promisedOn)).followup.state,'waiting','The promised date is inclusive')
  await h.setTime(missedOn+'T12:00:00.000Z')
  const missed = await read(missedOn)
  assert.equal(missed.balanceCents,12000)
  assert.equal(missed.followup.state,'missed')
  assert.deepEqual(missed.followup.events.map(e=>e.kind),['attempt','reply','promise'])
  assert.match(missed.followup.nextAction,/decide whether to follow up/)
  assert.match(await (await page(missedOn)).text(),/Arrears follow-up queue[\s\S]*Missed promise[\s\S]*Resident said they could pay tomorrow/)
  assert.equal((await read(promisedOn)).followup.state,'waiting')

  const args = {tenancyId,message:'Review the overdue rent with the resident.',followUpDate:missedOn}
  const draft = await h.command('arrears.prepare',args,{as:manager})
  const spec = {credentialId:credential.id,action:'arrears.prepare',arguments:args,purpose:'Review arrears',nextStep:'Manager reviews the draft',dueOn:missedOn}
  const queued = await h.command('agent.enqueue',spec)
  await record('dispute',3,'Resident disputes the fee '+fee.id)
  assert.equal((await read(missedOn)).followup.state,'disputed')
  const heldPage = await (await page(missedOn)).text()
  assert.match(heldPage,/On hold · disputed charge/)
  assert.match(heldPage,/Record dispute decision/)
  assert.doesNotMatch(heldPage,/Record contact attempt/)
  await record('dispute',4,'Already under review',{},{status:409})
  const csv = await h.request('/api/delinquency?format=csv&asOf='+missedOn,{as:manager})
  assert.equal(csv.status,200)
  const evidence = await csv.text()
  assert.match(evidence,/Arrears follow-up evidence[\s\S]*Lease contact permission[\s\S]*Resident disputes the fee/)
  assert.doesNotMatch(evidence,/Outside household/)
  assert.equal((await record('attempt',4,'Blocked follow-up',{channel:'phone',consentReference:'Lease contact permission'},{status:409})).error,'arrears_disputed')
  for(const [command,payload] of [['arrears.prepare',args],['proposal.approve',{proposalId:draft.id}],['agent.enqueue',spec]]) {
   assert.equal((await h.command(command,payload,{status:409})).error,'arrears_disputed')
  }
  const workload = (await (await h.request('/api/agent-workloads')).json()).workloads.find(w=>w.id===queued.id)
  assert.deepEqual([workload.disputeHold,workload.executionAvailable,workload.attempts],[true,false,0])
  const auth = {as:'',status:409,headers:{authorization:'Bearer '+credential.token,'idempotency-key':'arrears-held'}}
  assert.equal((await h.command('agent.execute',{workloadId:queued.id,version:queued.version},auth)).error,'arrears_disputed')
  await record('reply',4,'Resident supplied the fee evidence')
  assert.equal((await read(missedOn)).followup.state,'disputed')

  await h.command('rent.adjust',{chargeId:fee.id,amount:'20',reason:'Reviewed fee dispute: waive the incorrect fee'})
  await record('dispute_resolved',5,'Manager reviewed and removed the incorrect fee')
  assert.equal((await read(missedOn)).followup.state,'missed')
  const stages = [{minDaysPastDue:0,allowPartial:true,overpayment:'reject'}]
  await h.command('property.rules',{propertyId:property.id,stateCode:'CA',version:0,reference:'Maple property rule selection'})
  const pack = syntheticPack('CA'); pack.fields.partialPayments.value={stages}
  const published = await h.command('rules.pack',pack)
  await h.command('rules.activate',{packId:published.id,consent:'REVIEWED'})
  await h.command('payment.policy',{tenancyId,version:0,terms:{stages,priority:[rent.id]},reference:'Lease payment policy'})
  const payment = {tenancyId,amount:'100',payerKind:'resident',method:'ach',receivedDate:missedOn,state:'pending'}
  const pending = await h.command('payment.record',{...payment,reference:'Unsettled debit'})
  let row = await read(missedOn)
  assert.deepEqual([row.balanceCents,row.pendingExternalCents,row.followup.state],[10000,10000,'missed'])
  await h.command('payment.fail',{paymentId:pending.id,version:1,on:missedOn,reference:'Debit returned unpaid'})
  assert.deepEqual([(await read(missedOn)).balanceCents,(await read(missedOn)).followup.settled],[10000,null])
  const retry = await h.command('payment.record',{...payment,reference:'Replacement payment'})
  await record('dispute',6,'Resident asks the manager to review the replacement payment allocation')
  await h.setTime('2026-10-29T12:00:00.000Z')
  await h.command('payment.settle',{paymentId:retry.id,version:1,on:'2026-10-29',reference:'Bank settlement recorded'})
  await h.restart()
  row = await read('2026-10-29')
  assert.deepEqual([row.balanceCents,row.followup.state,row.followup.settled],[0,'disputed',null])
  assert.match(await (await page('2026-10-29')).text(),/On hold · disputed charge[\s\S]*Record dispute decision/)
  await record('dispute_resolved',7,'Manager confirmed the replacement payment allocation')
  row = await read('2026-10-29')
  assert.deepEqual([row.balanceCents,row.followup.state,row.followup.promiseMissed],[0,'settled',true])
  assert.equal(row.followup.settled.receipts[0].id,retry.allocations[0].receiptId)
  assert.match(await (await page('2026-10-29')).text(),/Closed · settled receipt/)
  assert.equal((await h.command('proposal.approve',{proposalId:draft.id},{status:409})).error,'arrears_inactive')
  assert.equal((await h.command('agent.execute',{workloadId:queued.id,version:queued.version},{...auth,headers:{...auth.headers,'idempotency-key':'arrears-paid'}})).error,'arrears_inactive')
  assert.equal((await (await h.request('/api/agent-workloads')).json()).workloads.find(w=>w.id===queued.id).executionAvailable,false)
  assert.equal(h.messages.length,mailCount,'Recording evidence and reviewing the queue sends no messages')
  assert.equal((await read(missedOn)).followup.state,'disputed','A later receipt and decision do not close the earlier dated view')

  await h.setTime('2026-10-30T12:00:00.000Z')
  await h.command('rent.reverse-receipt',{receiptId:retry.allocations[0].receiptId,day:'2026-10-30',reference:'Reversed receipt',reason:'Replacement payment reversed'})
  assert.equal((await read('2026-10-30')).followup.state,'missed')
  await h.command('payment.record',{...payment,amount:'40',receivedDate:'2026-10-30',reference:'Partial replacement receipt',state:'settled'})
  assert.equal((await read('2026-10-30')).balanceCents,6000)
  await record('promise',8,'New promise after the reversal',{promisedOn:'2026-11-02'})
  row = await read('2026-10-30')
  assert.equal(row.followup.state,'waiting')
  assert.deepEqual(row.followup.events.filter(event=>event.kind==='promise').map(event=>event.missed),[true,false])
  assert.match(await (await page('2026-10-30')).text(),/Missed payment promise/)
  await h.command('rent.adjust',{chargeId:rent.id,amount:'60',reason:'Reviewed write-down of remaining rent'})
  row = await read('2026-10-30')
  assert.deepEqual([row.balanceCents,row.followup.state,row.followup.settled],[0,'balance_review',null],'A reduction recorded in the same instant cannot be assumed to precede a partial receipt')
  const access = await (await h.request('/api/resident-access?tenancyId='+tenancyId)).json()
  assert.equal(access.arrearsFollowup.length,9)
  assert.ok(access.arrearsFollowup.every(event=>!Object.hasOwn(event,'recorded_by')))

  const backup = await (await h.request('/api/backup')).text()
  const fresh = await installation({now:'2026-10-30T12:00:00.000Z'})
  try {
   await fresh.formCommand('data.restore',{backup:new File([backup],'arrears.rer'),confirm:'RESTORE'})
   const archivedEvents = archive => archive.trim().split('\n').flatMap(line => JSON.parse(line).items ?? [])
    .filter(item => item.kind === 'row' && item.table === 'tt_arrears_followup_events').map(item => item.row)
   assert.equal(archivedEvents(backup).length,9)
   assert.deepEqual(archivedEvents(await (await fresh.request('/api/backup')).text()),archivedEvents(backup))
   const restored = await (await fresh.request('/api/delinquency?asOf='+missedOn+'&tenancyId='+tenancyId)).json()
   assert.deepEqual(restored.rows[0].followup,(await read(missedOn)).followup)
   assert.equal((await fresh.request('/api/delinquency?asOf='+missedOn,{as:manager})).status,401)
  } finally { await fresh.close() }
 } finally { await h.close() }
}
