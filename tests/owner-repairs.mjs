import {selectRepairQuote} from './work-budgets.mjs'
import assert from 'node:assert/strict'
import {createHmac,randomUUID} from 'node:crypto'
import {installation,tenancyInput} from './api/harness.mjs'

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jz1sAAAAASUVORK5CYII=','base64')
const clock='2026-10-27T12:00:00.000Z'
const webhookFixture=Buffer.from('synthetic-terrace-311-owner-notice-fixture')
const repairMailWebhookKey=['wh','sec_'].join('')+webhookFixture.toString('base64')
const noticeSubject='Your Terrace repair update'

async function repairUpdates({h,p,t,vendor,original,buyerCookie,sellerCookie,otherCookie,residentCookie,member,providerId,inspectRepair}) {
 const title='Kitchen sink leak', summary='Replaced the base seal and verified the sink holds water.'
 const scope='Replace the base seal'
 const prepared=await h.command('maintenance.prepare',{tenancyId:t.id,title,scope,vendorId:vendor.id,trade:'plumbing',dueDate:'2026-09-21',estimate:'400'})
 const job=await selectRepairQuote(h,prepared,{vendorId:vendor.id,scope,day:'2026-09-21',amount:'400'})
 const approved=await h.command('maintenance.approve',{jobId:job.id,version:job.version})
 await h.command('maintenance.sent',{jobId:job.id,version:approved.version,reference:'Synthetic case: dispatched to plumber'})
 const work=(await h.state(t.id)).work.jobs.find(j=>j.id===job.id)
 const inspection=await h.command('inspection.create',{tenancyId:t.id,date:'2026-09-21',notes:'Repair evidence'})
 const upload=name=>h.formCommand('inspection.photo',{inspectionId:inspection.id,file:new File([png],name,{type:'image/png'})})
 const first=await upload('first-visit.png'),before=await upload('before-return.png'),after=await upload('after-return.png')
 const report={jobId:job.id,fieldEvidence:'yes',jobVersion:work.version,approvalId:work.approval_id,completedTasks:title,laborMinutes:'60',materials:'Base seal',accessOutcome:'granted',reference:'Synthetic technician report'}
 const read=async as=>{
  const r=await h.request('/portal/api/owner',{as});assert.equal(r.status,200,await r.clone().text());return (await r.json()).repairUpdates
 }
 const detail='/portal/owner-repair?id='+job.id, photo=id=>'/portal/owner-repair-photo?id='+job.id+'&photo='+id
 const check={jobId:job.id,outcome:'confirmed'}
 const notices='/api/owner-repair-notices?tenancyId='+t.id
 const noticeRows=async()=>{
  const response=await h.request(notices);assert.equal(response.status,200);return (await response.json()).notices
 }
 const sends=()=>h.messages.filter(m=>m.subject===noticeSubject)
 const scheduledTime=Date.parse(clock)
 const invoice={vendorId:vendor.id,invoiceNumber:'synthetic-terrace-21',date:'2026-09-22',lines:[{description:'Base seal',code:'repairs',amount:'385',tax:'0',invoiceLocation:'Page 1, line 1',workSource:'quote'}],allocations:[{propertyId:p.id,amount:'385',jobId:job.id}]}
 const bill=await h.command('bill.create',{...invoice,original:original(21)})
 await h.command('bill.approve',{billId:bill.id,version:1},{status:409})
 await h.command('completion.record',{...report,completedDate:'2026-09-21',summary:'Tightened the tap.',beforePhotoId:first.photoId,afterPhotoId:before.photoId})
 assert.deepEqual(await read(buyerCookie),[],'vendor completion alone creates no update')
 await h.command('completion.check',{jobId:job.id,outcome:'unresolved',note:'Still leaking from the base'})
 assert.deepEqual(await read(buyerCookie),[],'a reopened repair creates no update')
 assert.equal((await h.request(detail,{as:buyerCookie})).status,404)
 assert.equal((await h.request(photo(first.photoId),{as:buyerCookie})).status,404)
 await h.scheduled(scheduledTime)
 assert.deepEqual(sends(),[])
 assert.deepEqual(await noticeRows(),[])
 await h.command('completion.record',{...report,completedDate:'2026-09-22',summary,callback:'warranty',beforePhotoId:before.photoId,afterPhotoId:after.photoId})
 await h.command('completion.check',check)
 assert.deepEqual(await read(buyerCookie),[],'an unresolved invoice review keeps the confirmed repair private')
 await h.command('bill.approve',{billId:bill.id,version:1})
 const updates=await read(buyerCookie)
 assert.equal(updates.length,1)
 const [update]=updates
 assert.deepEqual([update.id,update.unit,update.title,update.summary,update.approvedCostCents],[job.id,'A',title,summary,38500])
 await h.command('completion.check',check,{status:409})
 assert.deepEqual(await read(buyerCookie),updates,'replaying confirmation cannot create a second update')
 const page=await(await h.request('/portal/owner',{as:buyerCookie})).text()
 assert.ok(page.includes(`href="${detail}"`))
 const opened=await h.request(detail,{as:buyerCookie});assert.equal(opened.status,200)
 const html=await opened.text();assert.match(html,/Unit A/);assert.ok(html.includes(summary));assert.match(html,/\$385\.00/)
 assert.deepEqual(update.photos.map(p=>p.url),[photo(before.photoId),photo(after.photoId)])
 for(const {url} of update.photos){
  assert.ok(html.includes(`src="${url.replace('&','&amp;')}"`))
  const r=await h.request(url,{as:buyerCookie});assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/png');assert.equal(r.headers.get('cache-control'),'private, no-store');assert.deepEqual(Buffer.from(await r.arrayBuffer()),png)
 }
 assert.equal((await h.request(photo(first.photoId),{as:buyerCookie})).status,404,'the failed attempt’s original is outside the update')
 const [period]=update.statements
 assert.deepEqual([period.from,period.to,period.ownerCostCents],['2026-09-01','2026-09-30',38500])
 assert.ok(html.includes(`href="${period.url.replace('&','&amp;')}"`))
 const statement=await h.request(period.url,{as:buyerCookie});assert.equal(statement.status,200)
 assert.match(await statement.text(),new RegExp(`id="${period.url.split('#')[1]}"[^<]*synthetic-terrace-21[^<]*\\$385\\.00`))
 await inspectRepair?.({h,buyerCookie,update})
 for(const as of [sellerCookie,otherCookie,residentCookie]){
  assert.equal((await h.request(detail,{as})).status,404)
  for(const {url} of update.photos)assert.equal((await h.request(url,{as})).status,404)
 }
 for(const as of [sellerCookie,otherCookie])assert.deepEqual(await read(as),[])
 assert.equal((await h.request(update.photos[0].url,{as:h.cookie})).status,401)
 const tick=scheduledTime+3600000
 await h.restart()
 await Promise.all([h.scheduled(tick),h.scheduled(tick)])
 assert.equal(sends().length,1,'concurrent scheduler replays only send one notice')
 const [mail]=sends()
 assert.deepEqual(mail.to,['buyer@example.test'])
 for(const part of ['Unit A',title,summary,'$385.00',detail,period.url,...update.photos.map(p=>p.url)])assert.ok(mail.text.includes(part))
 const [delivery]=await noticeRows()
 assert.equal(delivery.state,'accepted')
 assert.equal(delivery.next_action,null)
 const bounce=async(to,valid=true)=>{
  const id='synthetic-terrace-311-'+to.split('@')[0],timestamp=String(scheduledTime/1000)
  const body={type:'email.bounced',created_at:clock,data:{email_id:providerId,to:[to]}}
  const signature=createHmac('sha256',webhookFixture).update(id+'.'+timestamp+'.'+JSON.stringify(body)).digest('base64')
  return h.request('/api/repair-mail/events',{method:'POST',as:'',body,headers:{
   'svix-id':id,'svix-timestamp':timestamp,'svix-signature':'v1,'+(valid?signature:Buffer.alloc(32).toString('base64')),
  }})
 }
 assert.equal((await bounce('seller@example.test')).status,400)
 assert.equal((await bounce('buyer@example.test',false)).status,400)
 assert.equal((await bounce('buyer@example.test')).status,200)
 assert.equal((await bounce('buyer@example.test')).status,200)
 const [failed]=await noticeRows()
 assert.equal(failed.state,'bounced');assert.match(failed.next_action,/contact the owner/)
 const staffPage=await h.request('/app?tab=work&tenancy='+t.id)
 assert.match(await staffPage.text(),/Owner repair notices[\s\S]*Record follow-up/)
 assert.equal((await h.request(notices,{as:member})).status,403)
 await h.command('repair-notice.followup',{noticeId:delivery.id,reference:'Confirmed updated contact details'},{as:member,status:403})
 await h.command('repair-notice.followup',{noticeId:delivery.id,reference:'Confirmed updated contact details'})
 assert.equal((await bounce('buyer@example.test')).status,200,'duplicate bounce leaves the recorded follow-up intact')
 assert.equal((await noticeRows())[0].next_action,null)
 await h.command('bill.revise',{...invoice,billId:bill.id,version:1})
 assert.deepEqual(await read(buyerCookie),[],'a pending bill revision withdraws the approved cost and update')
 assert.equal((await h.request(update.photos[0].url,{as:buyerCookie})).status,404)
 await h.command('bill.approve',{billId:bill.id,version:2})
 assert.equal((await read(buyerCookie)).length,1)
 await h.command('completion.check',{jobId:job.id,outcome:'unresolved',note:'The leak returned'})
 assert.deepEqual(await read(buyerCookie),[],'a recurrence withdraws the existing update')
 assert.equal((await h.request(detail,{as:buyerCookie})).status,404)
 await h.command('completion.close',{jobId:job.id,reason:'Staff closed the work order without another visit'})
 assert.deepEqual(await read(buyerCookie),[],'administrative closure cannot publish the visit the resident reported unresolved')
 assert.equal((await h.request(detail,{as:buyerCookie})).status,404)
 assert.equal((await h.request(photo(after.photoId),{as:buyerCookie})).status,404)
 await h.command('completion.check',{jobId:job.id,outcome:'unresolved',note:'Return visit requested'})
 await h.command('completion.record',{...report,completedDate:'2026-09-23',summary,callback:'warranty',beforePhotoId:before.photoId,afterPhotoId:after.photoId})
 await h.command('completion.close',{jobId:job.id,reason:'Staff verified the return visit on site'})
 const [closed]=await read(buyerCookie);assert.equal(closed.resolution,'closed')
 await h.scheduled(tick+3600000)
 assert.equal(sends().length,1,'reapproval and a further closure do not resend the same repair')
 return {...closed,noticeId:delivery.id}
}

export async function journey({assets=false,inspect,inspectRepair}={}){
 const providerId=randomUUID()
 const h=await installation({assets,now:clock,repairMailWebhookKey,mailResponse:m=>Response.json({id:m.subject===noticeSubject?providerId:randomUUID()})})
 try{
  const f=await h.command('portfolio.add',{name:'Statement portfolio'}),p=await h.command('property.add',{portfolioId:f.id,name:'Statement House',address:'1 Alder Lane, Oakland, CA',kind:'duplex',timeZone:'America/Los_Angeles'}),u=await h.command('unit.add',{propertyId:p.id,identifier:'A',bedrooms:'2',bathrooms:'1'}),t=await h.command('tenancy.create',{...tenancyInput,unitId:u.id})
  const owner=async name=>h.command('owner.add',{kind:'individual',legalName:name,email:name.toLowerCase()+'@example.test',mailingAddress:'1 Alder Lane'}),seller=await owner('Seller'),buyer=await owner('Buyer')
  await h.command('ownership.set',{propertyId:p.id,effectiveFrom:'2025-01-01',reason:'synthetic-terrace-1',shares:[{ownerId:seller.id,percent:'100'}]})
  await h.command('ownership.set',{propertyId:p.id,effectiveFrom:'2026-09-16',reason:'synthetic-terrace-2 transfer',shares:[{ownerId:buyer.id,percent:'100'}]})
  await h.command('agreement.set',{propertyId:p.id,starts:'2025-01-01',feePercent:'0',reserve:'100',reference:'synthetic-terrace-3'})
  const post=(who,day,amount,account='contribution',fund='operating')=>h.command('journal.post',{propertyId:p.id,ownerId:who.id,tenancyId:t.id,kind:'journal',fund,day,reference:'synthetic-terrace-4 '+day+' '+account,lines:[{account:'cash',debit:Math.max(0,amount),credit:Math.max(0,-amount)},{account,debit:Math.max(0,-amount),credit:Math.max(0,amount)}]})
  await post(seller,'2026-08-31',100000,'opening_equity');await post(seller,'2026-09-10',60000,'lease_income');await post(seller,'2026-09-11',-5000,'fee_expense');await post(seller,'2026-09-12',-10000,'expense');await post(seller,'2026-09-13',20000,'deposit_liability','deposit')
  await post(buyer,'2026-09-16',60000,'lease_income');await post(buyer,'2026-09-17',-3000,'expense')
  const query=id=>'/api/owner-statement?ownerId='+id+'&from=2026-09-01&to=2026-09-30',read=async id=>{const r=await h.request(query(id));assert.equal(r.status,200,await r.clone().text());return r.json()}
  const s=await read(seller.id),b=await read(buyer.id),operating=s.cashDraft.rows.find(r=>r.fund==='operating'),deposit=s.cashDraft.rows.find(r=>r.fund==='deposit'),newCash=b.cashDraft.rows.find(r=>r.fund==='operating')
  assert.equal(s.cashDraft.status,'draft');assert.equal(s.cashDraft.published,false);assert.equal(operating.openingCents,100000);assert.equal(operating.inflowCents,60000);assert.equal(operating.outflowCents,15000);assert.equal(operating.closingCents,145000);assert.equal(operating.reserveCents,0);assert.equal(deposit.closingCents,20000);assert.equal(deposit.liabilitiesCents,20000);assert.equal(deposit.availableBeforeDistributionCents,0)
  assert.equal(newCash.openingCents,0);assert.equal(newCash.closingCents,57000);assert.equal(newCash.reserveCents,10000);assert.equal(newCash.availableBeforeDistributionCents,47000)
  assert.ok(operating.lines.every(l=>l.day<'2026-09-16'));assert.ok(newCash.lines.every(l=>l.day>='2026-09-16'))
  const csv=await(await h.request(query(seller.id)+'&format=csv')).text();assert.match(csv,/1450.00/);assert.match(csv,/200.00/);assert.ok(csv.includes(operating.lines[0].sourceId))
  const member=await h.invite('member','member@example.test');assert.equal((await h.request(query(seller.id),{as:member})).status,403)
  const other=await h.command('portfolio.add',{name:'Other'});await h.stepUp();await h.command('operator.invite',{displayName:'Scoped books',email:'scoped@example.test',role:'bookkeeper',portfolioIds:[other.id]});const scoped=await h.accept('scoped@example.test');assert.equal((await h.request(query(seller.id),{as:scoped})).status,404)
  await h.restart();assert.deepEqual((await read(seller.id)).cashDraft,s.cashDraft)
  const vendor=await h.command('vendor.add',{name:'Statement repairs',email:'repair@example.test',phone:'510-555-0100',specialties:'plumbing',serviceAreas:'Oakland',w9:'received',insuranceExpires:'2036-12-31',licenseNumber:'synthetic-terrace-8',licenseExpires:'2036-12-31',availability:'Weekdays',rate:'100',standing:'approved'})
  const original=n=>({name:'invoice-'+n+'.pdf',type:'application/pdf',base64:Buffer.from('%PDF-1.4\nsynthetic-terrace-'+n+'\n%%EOF').toString('base64')})
  const bill=async(n,date,allocations=[{propertyId:p.id,amount:'25'}])=>{
   const b=await h.command('bill.create',{vendorId:vendor.id,invoiceNumber:'synthetic-terrace-'+n,date,lines:[{description:'Repair',code:'repairs',amount:'25',tax:'0'}],allocations,original:original(n)})
   await h.command('bill.approve',{billId:b.id,version:1});return b
  }
  const oldBill=await bill(10,'2026-09-15'),newBill=await bill(11,'2026-09-16')
  const invite=async(o)=>{await h.command('portal.invite',{kind:'owner',ownerId:o.id,email:o.name.toLowerCase()+'@example.test',displayName:o.name,source:'synthetic-terrace-9 owner request'});return h.portalSignIn(o.name.toLowerCase()+'@example.test')}
  seller.name='Seller';buyer.name='Buyer';const sellerCookie=await invite(seller),buyerCookie=await invite(buyer)
  const portalQuery='/portal/owner-statement?from=2026-09-01&to=2026-09-30',portalRead=async as=>{const r=await h.request(portalQuery+'&format=json',{as});assert.equal(r.status,200,await r.clone().text());const statement=await r.json(),files=await h.request('/portal/api/owner-invoices?from=2026-09-01&to=2026-09-30',{as});assert.equal(files.status,200);return {...statement,...await files.json()}}
  const ps=await portalRead(sellerCookie),pb=await portalRead(buyerCookie)
  assert.deepEqual(ps.invoices.map(x=>x.billId),[oldBill.id]);assert.deepEqual(pb.invoices.map(x=>x.billId),[newBill.id]);assert.deepEqual(ps.expenses.map(x=>[x.day,x.amount_cents]),[['2026-09-15',2500]]);assert.deepEqual(pb.expenses.map(x=>[x.day,x.amount_cents]),[['2026-09-16',2500]])
  const oldFile=ps.invoices[0].files[0],newFile=pb.invoices[0].files[0]
  assert.ok(oldFile&&newFile,'both owners have an actual source original')
  for(const [as,f,n]of [[sellerCookie,oldFile,10],[buyerCookie,newFile,11]]){const r=await h.request(f.url,{as});assert.equal(r.status,200);assert.equal(await r.text(),Buffer.from(original(n).base64,'base64').toString());assert.equal(r.headers.get('cache-control'),'private, no-store');assert.match(r.headers.get('content-security-policy'),/sandbox/)}
  for(const [as,f]of [[sellerCookie,newFile],[buyerCookie,oldFile]])assert.equal((await h.request(f.url,{as})).status,404)
  assert.equal((await h.request(oldFile.url,{as:h.cookie})).status,401)
  assert.equal((await h.request(oldFile.url,{as:''})).status,401)
  assert.equal((await h.request('/portal/owner-invoice?id=unknown',{as:sellerCookie})).status,404)
  await h.command('portal.invite',{kind:'resident',tenancyId:t.id,email:'alex@example.test',displayName:'Alex',source:'synthetic-terrace-16 resident request'})
  const residentCookie=await h.portalSignIn('alex@example.test');assert.equal((await h.request(oldFile.url,{as:residentCookie})).status,404)
  assert.equal((await(await h.request('/portal/owner-statement?ownerId='+buyer.id+'&from=2026-09-01&to=2026-09-30&format=json',{as:sellerCookie})).json()).owner.id,seller.id,'an owner-id parameter cannot replace the live grant')
  assert.equal((await h.request('/api/owner-statement?ownerId='+buyer.id+'&from=2026-09-01&to=2026-09-30',{as:sellerCookie})).status,401)
  const portalCsv=await(await h.request(portalQuery+'&format=csv',{as:sellerCookie})).text();assert.match(portalCsv,/synthetic-terrace-10/);assert.ok(!portalCsv.includes('synthetic-terrace-11'))
  const unrelated=await owner('Unrelated');unrelated.name='Unrelated'
  const unrelatedProperty=await h.command('property.add',{portfolioId:other.id,name:'Unrelated property',address:'4 Alder Lane',kind:'duplex',timeZone:'America/Los_Angeles'})
  await h.command('ownership.set',{propertyId:unrelatedProperty.id,effectiveFrom:'2025-01-01',reason:'Synthetic other ownership',shares:[{ownerId:unrelated.id,percent:'100'}]})
  const repair=await repairUpdates({h,p,t,vendor,original,buyerCookie,sellerCookie,otherCookie:await invite(unrelated),residentCookie,member,providerId,inspectRepair})
  const screen=await h.formCommand('document.upload',{tenancyId:t.id,kind:'screening',title:'synthetic-terrace-12 screening',source:'Staff',file:new File(['private background'],'screen.txt',{type:'text/plain'})})
  assert.equal((await h.request('/portal/owner-invoice?id='+screen.id,{as:sellerCookie})).status,404)
  // A shared original is held even though the owner's own expense remains visible.
  await h.command('ownership.set',{propertyId:p.id,effectiveFrom:'2026-10-01',reason:'synthetic-terrace-13 joint ownership',shares:[{ownerId:seller.id,percent:'50'},{ownerId:buyer.id,percent:'50'}]})
  assert.equal((await h.request(oldFile.url,{as:sellerCookie})).status,401)
  const again=async(o)=>{const email=o.name.toLowerCase()+'@example.test';assert.equal((await h.request('/portal/signin',{method:'POST',as:'',form:new URLSearchParams({email})})).status,202);return h.portalSignIn(email)}
  const shared=await bill(14,'2026-10-02'),freshSeller=await again(seller),freshBuyer=await again(buyer)
  for(const as of [freshSeller,freshBuyer]){const r=await h.request('/portal/owner-statement?from=2026-10-01&to=2026-10-31&format=json',{as});assert.equal(r.status,200);const d=await r.json();const files=await h.request('/portal/api/owner-invoices?from=2026-10-01&to=2026-10-31',{as});assert.equal(files.status,200);assert.deepEqual((await files.json()).invoices,[]);assert.equal(d.expenses[0].amount_cents,1250)}
  const allBills=await(await h.request('/api/bills')).json(),sharedFile=allBills.bills.find(x=>x.id===shared.id).attachments[0]
  assert.equal((await h.request('/portal/owner-invoice?id='+sharedFile.id,{as:freshSeller})).status,404)
  const revised={billId:newBill.id,version:1,vendorId:vendor.id,invoiceNumber:'synthetic-terrace-11',date:'2026-09-16',lines:[{description:'Corrected repair',code:'repairs',amount:'25',tax:'0'}],allocations:[{propertyId:p.id,amount:'25'}]}
  await h.command('bill.revise',revised)
  assert.equal((await h.request(newFile.url,{as:freshBuyer})).status,404,'pending revisions immediately withdraw originals')
  await h.command('bill.approve',{billId:newBill.id,version:2})
  assert.equal((await h.request(newFile.url,{as:freshBuyer})).status,200)
  const otherProperty=await h.command('property.add',{portfolioId:f.id,name:'Other beneficiary property',address:'Private buyer property',kind:'duplex',timeZone:'America/Los_Angeles'})
  await h.command('ownership.set',{propertyId:otherProperty.id,effectiveFrom:'2025-01-01',reason:'synthetic-terrace-17',shares:[{ownerId:buyer.id,percent:'100'}]})
  await h.command('agreement.set',{propertyId:otherProperty.id,starts:'2025-01-01',feePercent:'0',reserve:'0',reference:'synthetic-terrace-18'})
  const mixed=await bill(19,'2026-09-10',[{propertyId:p.id,amount:'12.50'},{propertyId:otherProperty.id,amount:'12.50'}])
  const mixedFile=(await(await h.request('/api/bills')).json()).bills.find(x=>x.id===mixed.id).attachments[0]
  const mixedUrl='/portal/owner-invoice?id='+mixedFile.id
  assert.equal((await h.request(mixedUrl,{as:freshSeller})).status,404)
  await h.command('bill.revise',{...revised,billId:mixed.id,version:1,invoiceNumber:'synthetic-terrace-19',date:'2026-09-10'})
  await h.command('bill.approve',{billId:mixed.id,version:2})
  assert.equal((await h.request(mixedUrl,{as:freshSeller})).status,404,'a current allocation cannot disclose an original with another beneficiary in its history')
  await h.restart();assert.equal((await h.request(oldFile.url,{as:freshSeller})).status,200)
  if(inspect)await inspect({h,seller,buyer,query,sellerCookie:freshSeller,portalQuery,oldFile})
  const grants=await(await h.request('/portal/api/me',{as:freshSeller})).json()
  await h.command('portal.revoke',{grantId:grants.grants[0].id,reason:'synthetic-terrace-15 access ended'})
  assert.equal((await h.request(oldFile.url,{as:freshSeller})).status,401)
  const history=await(await h.request('/api/history?action=portal.read:owner-invoice')).json();assert.ok(history.rows.some(x=>x.subject===oldFile.id),'source reads remain in attributable history')
  await h.command('operator.invite',{displayName:'Other portfolio manager',email:'other-manager@example.test',role:'portfolio_manager',portfolioIds:[other.id]})
  const scopedManager=await h.accept('other-manager@example.test')
  assert.equal((await h.request('/api/owner-repair-notices?tenancyId='+t.id,{as:scopedManager})).status,404)
  await h.command('repair-notice.followup',{noticeId:repair.noticeId,reference:'Confirmed updated contact details'},{as:scopedManager,status:404})
  const archive=await(await h.request('/api/backup')).text(),restored=await installation({now:clock,repairMailWebhookKey})
  try{
   await restored.formCommand('data.restore',{confirm:'RESTORE',backup:new File([archive],'statement.rer')})
   assert.equal((await restored.request(oldFile.url,{as:freshSeller})).status,401,'restoring accounting originals never restores portal credentials')
   await restored.stepUp();await restored.command('portal.invite',{kind:'owner',ownerId:seller.id,email:'seller@example.test',displayName:'Seller',source:'synthetic-terrace-20 fresh destination authorization'})
   const cookie=await restored.portalSignIn('seller@example.test'),file=await restored.request(oldFile.url,{as:cookie})
   assert.equal(file.status,200);assert.equal(await file.text(),Buffer.from(original(10).base64,'base64').toString())
   assert.equal((await restored.request(newFile.url,{as:cookie})).status,404)
   await restored.command('portal.invite',{kind:'owner',ownerId:buyer.id,email:'buyer@example.test',displayName:'Buyer',source:'Fresh destination authorization'})
   const restoreBuyer=await restored.portalSignIn('buyer@example.test')
   const repairPage=await restored.request(repair.url,{as:restoreBuyer})
   assert.equal(repairPage.status,200);assert.match(await repairPage.text(),/Closed by staff/)
   for(const {url} of repair.photos)assert.deepEqual(Buffer.from(await (await restored.request(url,{as:restoreBuyer})).arrayBuffer()),png)
   const noticeQuery='SELECT * FROM tt_owner_repair_notices WHERE job_id=?'
   assert.deepEqual(await restored.db.prepare(noticeQuery).bind(repair.id).first(),await h.db.prepare(noticeQuery).bind(repair.id).first())
   await restored.scheduled(Date.parse(clock))
   assert.equal(restored.messages.filter(m=>m.subject===noticeSubject).length,0,'restored delivery evidence cannot send')
  }finally{await restored.close()}
 }finally{await h.close()}
}
