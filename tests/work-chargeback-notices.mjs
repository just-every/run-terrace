import assert from 'node:assert/strict'
import {installation,tenancyInput} from './api/harness.mjs'
import {editArchive} from './archive-edit.mjs'

const noticeRows=archive=>archive.trim().split('\n').map(line=>JSON.parse(line))
 .flatMap(record=>record.items??[]).filter(item=>item.kind==='row'&&
  ['tt_chargeback_notices','tt_chargeback_notice_events'].includes(item.table))

export async function journey(){
 const h=await installation({now:'2026-10-25T12:00:00Z',asyncDatabase:true})
 try {
  const portfolio=await h.command('portfolio.add',{name:'Repair portfolio'})
  const otherPortfolio=await h.command('portfolio.add',{name:'Other repair portfolio'})
  const property=await h.command('property.add',{portfolioId:portfolio.id,name:'Repair property',address:tenancyInput.address,kind:'duplex',timeZone:'America/Los_Angeles'})
  const unit=await h.command('unit.add',{propertyId:property.id,identifier:'A',bedrooms:2,bathrooms:1})
  const t=await h.command('tenancy.create',{...tenancyInput,unitId:unit.id})
  const otherUnit=await h.command('unit.add',{propertyId:property.id,identifier:'B',bedrooms:2,bathrooms:1})
  const otherEmail='other-resident@example.test',coEmail='co-resident@example.test',delegateEmail='chargeback-delegate@example.test'
  const other=await h.command('tenancy.create',{...tenancyInput,unitId:otherUnit.id,tenantName:'Other Resident',tenantEmail:otherEmail})
  const co=await h.command('household.add',{tenancyId:t.id,role:'co_tenant',name:'Co-tenant',email:coEmail,joined:'2025-01-01'})

  const managerEmail='chargeback-manager@example.test',outsideEmail='outside-manager@example.test',bookkeeperEmail='chargeback-books@example.test'
  const manager=await h.invite('admin',managerEmail),outside=await h.invite('admin',outsideEmail),bookkeeper=await h.invite('member',bookkeeperEmail)
  const people=await (await h.request('/auth/operators')).json()
  await h.stepUp()
  for(const [email,role,scope] of [[managerEmail,'portfolio_manager',portfolio],[outsideEmail,'portfolio_manager',otherPortfolio],[bookkeeperEmail,'bookkeeper',portfolio]]){
   await h.command('operator.role',{operatorId:people.find(p=>p.email===email).id,role,['portfolio:'+scope.id]:'1'})
  }
  const invite=async(tenancyId,email,access='resident')=>{
   const grant=await h.command('portal.invite',{tenancyId,kind:'resident',access,email,displayName:email,source:'Reviewed portal invitation'})
   return {grant,as:await h.portalSignIn(email)}
  }
  const resident=await invite(t.id,tenancyInput.tenantEmail)
  const stranger=await invite(other.id,otherEmail)
  const delegate=await invite(t.id,delegateEmail,'delegate')

  const owner=await h.command('owner.add',{kind:'individual',legalName:'Repair Owner',email:'repair-owner@example.test',mailingAddress:'Repair property'})
  await h.command('ownership.set',{propertyId:property.id,effectiveFrom:'2025-01-01',reason:'Management agreement',shares:[{ownerId:owner.id,percent:'100'}]})
  await h.command('agreement.set',{propertyId:property.id,starts:'2025-01-01',feePercent:'0',reserve:'0',reference:'Repair management agreement'})
  const vendor=await h.command('vendor.add',{name:'Repair Plumbing',email:'repair-plumbing@example.test',phone:'510-555-0101',specialties:'plumbing',serviceAreas:'Oakland',w9:'received',insuranceExpires:'2036-12-31',rate:'100',standing:'approved'})
  const job=await h.command('maintenance.prepare',{tenancyId:t.id,title:'Sink repair',vendorId:vendor.id,trade:'plumbing',dueDate:'2026-06-01',estimate:'50'})
  await h.command('maintenance.approve',{jobId:job.id,version:1},{as:manager})
  const bill=await h.command('bill.create',{vendorId:vendor.id,invoiceNumber:'repair-chargeback-1',date:'2026-06-02',lines:[{description:'Sink repair',code:'repairs',amount:'50',tax:'0'}],allocations:[{propertyId:property.id,amount:'50',jobId:job.id}],original:{name:'invoice.pdf',type:'application/pdf',base64:Buffer.from('%PDF-1.4\nrepair chargeback\n%%EOF').toString('base64')}})
  await h.command('bill.approve',{billId:bill.id,version:1},{as:manager})
  const cost=(await h.state(t.id)).work.chargebacks.costs.find(p=>p.bill_id===bill.id)
  const prepare=async(recipientId,amount)=>{
   const {id}=await h.command('chargeback.prepare',{tenancyId:t.id,sourceId:cost.id,ownerId:owner.id,kind:'resident',recipientId,amount,day:'2026-06-03',authority:'Private allocation authority',consent:'yes'})
   return (await h.state(t.id)).work.chargebacks.proposals.find(p=>p.id===id)
  }
  const primary=await prepare('resident:'+t.id,'25')
  const approval={chargebackId:primary.id,sha256:primary.sha256}
  const publish={...approval,consent:'yes',items:[{description:'Repair labor',amount:'20'},{description:'Replacement washer',amount:'5'}]}
  const portal='/portal/chargebacks',api='/portal/api/chargebacks',detail='?id='+primary.id,work='/app?tab=work&tenancy='+t.id
  const notice=async(as,query=detail)=> (await (await h.request(api+query,{as})).json()).notices
  const post=(path,as,chargebackId,reason,originHeader)=>h.request(path,{as,method:'POST',form:new URLSearchParams({chargebackId,reason}),...(originHeader?{originHeader}:{})})
  const journal=async()=>await (await h.request('/api/journal?propertyId='+property.id)).json()

  await h.command('chargeback.publish',publish,{status:409})
  await h.command('chargeback.approve',approval,{as:manager})
  const originalJournal=(await journal()).entries
  const posting=originalJournal.find(e=>e.source_kind==='chargeback'&&e.source_id===primary.id)
  assert.deepEqual(posting.lines,[{account:'receivable',debit:2500,credit:0},{account:'expense',debit:0,credit:2500}])
  assert.deepEqual(await notice(resident.as,''),[])
  assert.equal((await h.request(api+detail,{as:resident.as})).status,404)
  assert.match(await (await h.request('/portal',{as:resident.as})).text(),/href="\/portal\/chargebacks">Repair chargebacks/)
  assert.match(await (await h.request(work,{as:manager})).text(),/Publish itemized chargeback to portal/)
  await h.command('chargeback.publish',publish,{as:outside,status:404})
  await h.command('chargeback.publish',{...publish,sha256:'stale'},{status:409})
  await h.command('chargeback.publish',{...publish,items:[{description:'Incorrect total',amount:'24.99'}]},{status:400})

  const mailCount=h.messages.length
  const posted=await h.request('/app/command',{as:bookkeeper,method:'POST',form:new URLSearchParams({
   command:'chargeback.publish',tab:'work',tenancyId:t.id,...approval,consent:'yes',items:'Repair labor | 20\nReplacement washer | 5'
  })})
  assert.equal(posted.status,303,await posted.text())
  await h.command('chargeback.publish',publish,{status:409})
  assert.equal(h.messages.length,mailCount)
  const [shared]=await notice(resident.as)
  assert.equal(shared.recipient,tenancyInput.tenantName)
  assert.equal(shared.amountCents,2500)
  assert.deepEqual(shared.items,[{description:'Repair labor',amountCents:2000},{description:'Replacement washer',amountCents:500}])
  assert.equal(shared.status,'published')
  assert.equal((await h.request(api+'?id=',{as:resident.as})).status,404)
  const page=await (await h.request(portal+detail,{as:resident.as})).text()
  assert.match(page,/Repair labor.*\$20\.00.*Replacement washer.*\$5\.00/s)
  assert.match(page,/Submit dispute/)
  assert.doesNotMatch(page,/Private allocation authority/)
  assert.deepEqual(await notice(stranger.as,''),[])
  assert.equal((await h.request(portal+detail,{as:stranger.as})).status,404)
  assert.equal((await h.request(api+detail,{as:delegate.as})).status,404)
  assert.equal((await h.request(api+detail,{as:''})).status,401)
  assert.equal((await post(api,stranger.as,primary.id,'Other household')).status,404)
  assert.equal((await post(api,delegate.as,primary.id,'Delegated account')).status,404)
  assert.equal((await post(api,resident.as,primary.id,'Foreign origin','https://example.test')).status,403)

  await h.stepUp()
  const sharedGrant=await invite(other.id,tenancyInput.tenantEmail,'delegate')
  assert.equal(sharedGrant.grant.identityId,resident.grant.identityId,'shared mailbox resolves to one portal identity')
  assert.deepEqual(await notice(sharedGrant.as,''),[])
  assert.equal((await h.request(api+detail,{as:resident.as})).status,404)
  assert.equal((await post(api,sharedGrant.as,primary.id,'Another household sharing the mailbox')).status,404)
  const blocked=await h.command('chargeback.publish',publish,{status:409})
  assert.equal(blocked.error,'recipient_unavailable')
  await h.command('portal.revoke',{grantId:sharedGrant.grant.grantId,reason:'Keep the mailbox restricted to the named household'})
  assert.equal((await h.request(api+detail,{as:sharedGrant.as})).status,401)
  assert.equal((await h.request('/portal/signin',{as:'',method:'POST',form:new URLSearchParams({email:tenancyInput.tenantEmail})})).status,202)
  resident.as=await h.portalSignIn(tenancyInput.tenantEmail)
  assert.equal((await notice(resident.as))[0].status,'published')
  const workflowMailCount=h.messages.length

  const decision={chargebackId:primary.id,outcome:'upheld',reason:'We verified the repair labor and washer.'}
  const followup={chargebackId:primary.id,note:'Internal repair follow-up'}
  await h.command('chargeback.decide',decision,{as:manager,status:409})
  await h.command('chargeback.followup',followup,{as:bookkeeper})
  const dispute=await post(portal,resident.as,primary.id,'I paid for the washer separately.')
  assert.equal(dispute.status,303,await dispute.text())
  assert.equal(dispute.headers.get('location'),portal+detail)
  assert.equal((await post(api,resident.as,primary.id,'Duplicate dispute')).status,409)
  assert.equal((await notice(resident.as))[0].status,'held')
  assert.deepEqual((await journal()).entries,originalJournal)
  await h.restart()
  const held=(await h.state(t.id)).work.chargebacks.notices[primary.id]
  assert.equal(held.status,'held')
  assert.equal(held.disputeReason,'I paid for the washer separately.')
  assert.equal(held.followups.length,1)
  assert.match(await (await h.request(work,{as:manager})).text(),/Follow-up on hold · dispute awaiting decision/)
  await h.command('chargeback.followup',followup,{as:bookkeeper,status:409})
  await h.command('chargeback.decide',decision,{as:bookkeeper,status:403})
  await h.command('chargeback.decide',decision,{as:outside,status:404})
  const decisions=await h.atOnce([1,2].map(()=>['/api/commands',{as:manager,method:'POST',body:{command:'chargeback.decide',...decision}}]))
  assert.deepEqual(decisions.map(r=>r.status).sort(),[200,409])
  const [decided]=await notice(resident.as)
  assert.equal(decided.status,'upheld')
  assert.equal(decided.decisionReason,decision.reason)
  assert.ok(decided.decidedAt)
  assert.doesNotMatch(JSON.stringify(decided),/Internal repair follow-up|decidedBy/)
  await h.command('chargeback.followup',followup,{as:bookkeeper})
  assert.equal((await h.state(t.id)).work.chargebacks.notices[primary.id].followups.length,2)
  assert.deepEqual((await journal()).entries,originalJournal,'publication, dispute and decision leave the entire property journal unchanged')
  assert.equal(h.messages.length,workflowMailCount)
  const history=(await (await h.request('/api/history?tenancyId='+t.id)).json()).rows
  assert.ok(history.some(row=>row.action==='read:chargeback-notices'&&row.subject===t.id&&row.outcome==='read'))
  const portalReads=history.filter(row=>row.action==='portal.read:chargebacks')
  assert.ok(portalReads.some(row=>row.subject===primary.id&&row.outcome==='read'))
  assert.ok(portalReads.every(row=>row.actor==='portal:'+resident.grant.identityId&&row.source===null))

  const memberNotice=await prepare(co.id,'5')
  const memberApproval={chargebackId:memberNotice.id,sha256:memberNotice.sha256}
  await h.command('chargeback.approve',memberApproval,{as:manager})
  const memberPublish={...memberApproval,consent:'yes',items:[{description:'Second washer',amount:'5'}]}
  await h.command('chargeback.publish',memberPublish,{status:409})
  await h.stepUp()
  const coTenant=await invite(t.id,coEmail)
  const sharedMailbox=await h.command('household.add',{tenancyId:t.id,role:'authorized_contact',name:'Shared mailbox contact',email:coEmail,joined:'2025-01-01'})
  await h.command('chargeback.publish',memberPublish,{status:409})
  await h.command('household.leave',{memberId:sharedMailbox.id,left:'2026-10-24'})
  await h.command('chargeback.publish',memberPublish)
  const memberDetail='?id='+memberNotice.id
  assert.equal((await h.request(api+memberDetail,{as:resident.as})).status,404,'another resident on the same lease cannot see this notice')
  assert.equal((await post(api,resident.as,memberNotice.id,'Another member')).status,404)
  assert.equal((await notice(coTenant.as,memberDetail))[0].recipient,'Co-tenant')
  const memberDispute=await post(api,coTenant.as,memberNotice.id,'Please close this follow-up.')
  assert.equal(memberDispute.status,200,await memberDispute.text())
  await h.command('chargeback.decide',{chargebackId:memberNotice.id,outcome:'closed',reason:'We closed follow-up after repair review.'},{as:manager})
  assert.equal((await notice(coTenant.as,memberDetail))[0].status,'closed')
  await h.command('chargeback.followup',{chargebackId:memberNotice.id,note:'Still actionable?'},{status:409})
  const subject=(await (await h.request('/api/resident-access?tenancyId='+t.id)).json()).chargebackNotices
  assert.deepEqual(subject.map(n=>n.id),[primary.id])
  await h.command('household.leave',{memberId:co.id,left:'2026-10-24'})
  assert.equal((await h.request(api+memberDetail,{as:coTenant.as})).status,404)
  const archive=await (await h.request('/api/backup')).text()
  const restored=await installation({now:'2026-10-25T12:00:00Z',asyncDatabase:true})
  try {
   const invalidItems=await editArchive(archive,(table,row)=>{
    if(table==='tt_chargeback_notices'&&row.chargeback_id===primary.id)
     row.items=JSON.stringify([{description:'Repair labor',amountCents:2499}])
   })
   const missingDispute=await editArchive(archive,(table,row)=>{
    if(table==='tt_chargeback_notice_events'&&row.chargeback_id===primary.id&&row.kind==='dispute')row.kind='followup'
   })
   for(const invalid of [invalidItems,missingDispute]){
    await restored.formCommand('data.restore',{confirm:'RESTORE',backup:new File([invalid],'invalid-chargebacks.rer')},{status:400})
    assert.equal((await restored.state()).tenancies.length,0,'invalid notice evidence leaves the restore destination empty')
   }
   await restored.formCommand('data.restore',{confirm:'RESTORE',backup:new File([archive],'chargebacks.rer')})
   const restoredNotices=(await restored.state(t.id)).work.chargebacks.notices
   assert.deepEqual(restoredNotices,(await h.state(t.id)).work.chargebacks.notices)
   assert.equal(noticeRows(archive).length,8)
   assert.deepEqual(noticeRows(await (await restored.request('/api/backup')).text()),noticeRows(archive))
   assert.equal((await restored.request(api+detail,{as:resident.as})).status,401)
   await restored.stepUp()
   await restored.command('portal.invite',{tenancyId:t.id,kind:'resident',email:tenancyInput.tenantEmail,displayName:tenancyInput.tenantName,source:'New installation grant'})
   const freshSession=await restored.portalSignIn(tenancyInput.tenantEmail)
   assert.equal((await restored.request(api+detail,{as:freshSession})).status,404,'a restored notice conveys no portal authority')
  }finally{await restored.close()}

  await h.setTime('2034-01-01T12:00:00Z')
  const request=await h.command('privacy.request',{tenancyId:t.id,kind:'erase',source:'Resident erasure request'})
  const review=async()=> (await h.command('privacy.review',{tenancyId:t.id,requestId:request.id})).review
  const erase=(review,opts)=>h.command('tenancy.erase',{tenancyId:t.id,requestId:request.id,fingerprint:review.fingerprint,confirm:tenancyInput.tenantEmail},opts)
  const stale=await review()
  assert.equal(stale.eligible,true)
  await h.command('chargeback.followup',{chargebackId:primary.id,note:'Recent private follow-up'})
  assert.equal((await erase(stale,{status:409})).error,'review_changed')
  const retained=await review()
  assert.equal(retained.classes.find(r=>r.class==='communications').through,'2037-01-01')
  assert.equal(retained.eligible,false)
  await h.setTime('2037-01-02T12:00:00Z')
  await erase(await review())
  assert.deepEqual(noticeRows(await (await h.request('/api/backup')).text()),[])
  assert.deepEqual((await journal()).entries.find(entry=>entry.id===posting.id).lines,posting.lines)
 }finally{await h.close()}
}
