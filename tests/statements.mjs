import assert from 'node:assert/strict'
import {installation,tenancyInput} from './api/harness.mjs'

const publicationRows=archive=>archive.trim().split('\n').map(line=>JSON.parse(line))
 .filter(record=>record.kind==='part').flatMap(part=>part.items)
 .filter(item=>item.kind==='row'&&item.table==='tt_owner_statement_publications').map(item=>item.row)

export async function journey({assets=false,inspect,publishFirst}={}){
 const h=await installation({assets,now:'2026-10-27T12:00:00.000Z'})
 try{
  const f=await h.command('portfolio.add',{name:'Statement portfolio'}),p=await h.command('property.add',{portfolioId:f.id,name:'Statement House',address:'1 Alder Lane',kind:'duplex',timeZone:'America/Los_Angeles'}),u=await h.command('unit.add',{propertyId:p.id,identifier:'A',bedrooms:'2',bathrooms:'1'}),t=await h.command('tenancy.create',{...tenancyInput,unitId:u.id})
  const owner=async name=>h.command('owner.add',{kind:'individual',legalName:name,email:name.toLowerCase()+'@example.test',mailingAddress:'1 Alder Lane'}),seller=await owner('Seller'),buyer=await owner('Buyer')
  await h.command('ownership.set',{propertyId:p.id,effectiveFrom:'2025-01-01',reason:'synthetic-terrace-1',shares:[{ownerId:seller.id,percent:'100'}]})
  await h.command('ownership.set',{propertyId:p.id,effectiveFrom:'2026-09-16',reason:'synthetic-terrace-2 transfer',shares:[{ownerId:buyer.id,percent:'100'}]})
  await h.command('agreement.set',{propertyId:p.id,starts:'2025-01-01',feePercent:'10',reserve:'100',reference:'synthetic-terrace-3'})
  const post=(who,day,amount,account='contribution',fund='operating')=>h.command('journal.post',{propertyId:p.id,ownerId:who.id,tenancyId:t.id,kind:'journal',fund,day,reference:'synthetic-terrace-4 '+day+' '+account,lines:[{account:'cash',debit:Math.max(0,amount),credit:Math.max(0,-amount)},{account,debit:Math.max(0,-amount),credit:Math.max(0,amount)}]})
  const opening=await post(seller,'2026-08-31',100000,'opening_equity'),rent=await post(seller,'2026-09-10',60000,'lease_income'),fee=await post(seller,'2026-09-11',-5000,'fee_expense'),expense=await post(seller,'2026-09-12',-10000,'expense'),security=await post(seller,'2026-09-13',20000,'deposit_liability','deposit')
  const buyerRent=await post(buyer,'2026-09-16',60000,'lease_income'),buyerExpense=await post(buyer,'2026-09-17',-3000,'expense')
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
  const bill=async(n,date,allocations=[{propertyId:p.id,amount:'25'}],lines=[{description:'Repair',code:'repairs',amount:'25',tax:'0'}])=>{
   const b=await h.command('bill.create',{vendorId:vendor.id,invoiceNumber:'synthetic-terrace-'+n,date,lines,allocations,original:original(n)})
   await h.command('bill.approve',{billId:b.id,version:1});return b
  }
  const oldBill=await bill(10,'2026-09-15'),newBill=await bill(11,'2026-09-16',undefined,[
   {description:'Repair',code:'repairs',amount:'15',tax:'0'},{description:'Supplies',code:'supplies',amount:'10',tax:'0'},
  ])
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

  const monthly='/portal/owner-statement?month=2026-09',reviewPath=o=>'/api/owner-statement?month=2026-09&ownerId='+o.id
  const readPublication=async(as,version)=>{const r=await h.request(monthly+'&format=json'+(version?'&version='+version:''),{as});assert.equal(r.status,200,await r.clone().text());return r.json()}
  const review=async o=>{const r=await h.request(reviewPath(o));assert.equal(r.status,200,await r.clone().text());return r.json()}
  const terms=d=>({ownerId:d.statement.owner.id,month:d.statement.month,priorVersion:d.priorVersion,fingerprint:d.fingerprint})
  const publish=(d,extra={},opts={})=>h.command('owner-statement.publish',{...terms(d),...extra},opts)
  assert.equal((await h.request(monthly,{as:sellerCookie})).status,404,'drafts never appear in the owner portal')
  assert.equal((await h.request(reviewPath(seller),{as:scoped})).status,403)
  const unmapped=await review(seller);assert.ok(unmapped.holds.some(x=>/sign-off/.test(x)))
  await publish(unmapped,{}, {status:409})
  await publish(unmapped,{}, {as:scoped,status:403})
  await publish(unmapped,{}, {as:sellerCookie,status:401})
  await h.command('company.save',{name:'Synthetic statement company',timeZone:'America/New_York',officeEmail:'office@example.test',officePhone:'510-555-0101',officeAddress:'1 Alder Lane'})
  const entity=await h.command('entity.add',{legalName:'Synthetic statement LLC',ein:'12-3456789'})
  const bank=async(fund,purpose)=>{
   const a=await h.command('trust.account.add',{entityId:entity.id,name:fund+' statement account',purpose,bankName:'Synthetic bank',last4:'1020'})
   await h.command('trust.map',{propertyId:p.id,bankId:a.id,fund,primary:true,reference:'synthetic monthly statement mapping'})
   return a
  }
  const bankOperating=await bank('operating','rent_trust'),bankDeposit=await bank('deposit','deposit')
  for(const entry of [opening,rent,fee,expense,buyerRent,buyerExpense])await h.command('trust.assign',{entryId:entry.id,bankId:bankOperating.id})
  await h.command('trust.assign',{entryId:security.id,bankId:bankDeposit.id})
  const charge=await h.command('rent.charge',{tenancyId:t.id,dueDate:'2026-09-10',amount:'100',description:'Rent',reference:'synthetic statement charge'})
  await h.command('rent.receipt',{chargeId:charge.id,amount:'100',receivedDate:'2026-09-10',reference:'synthetic statement receipt'})
  await h.command('fees.run',{propertyId:p.id,month:'2026-09'})
  const journal=(await read(seller.id)).cashDraft.rows.find(r=>r.fund==='operating')
  const receipt=journal.lines.find(l=>l.sourceKind==='receipt')
  assert.equal(receipt.cashCents,10000)
  const paid=await post(seller,'2026-09-15',-2500,'payable')
  const importBank=async(account,from,to,opening,closing,rows)=>{
   const body='id,date,amount,description\n'+rows.map(([key,day,sum])=>[key,day,sum,'Synthetic recorded movement'].join(',')).join('\n')+'\n'
   const {statementId}=await h.formCommand('reconcile.import',{bankId:account.id,from,to,opening,closing,format:'csv',reviewed:'on',reference:'Monthly statement test',file:new File([body],'bank.csv')})
   for(const [bankKey,,,id] of rows)await h.command('reconcile.match',{statementId,bankKey,sources:['journal:'+id],reference:'Reviewed source'})
   return statementId
  }
  await importBank(bankOperating,'2026-08-01','2026-08-31','0','1000',[['opening','2026-08-31','1000',opening.id]])
  const statementId=await importBank(bankOperating,'2026-09-01','2026-09-30','1000','2095',[
   ['rent','2026-09-10','600',rent.id],['receipt','2026-09-10','100',receipt.id],['fee','2026-09-11','-50',fee.id],['expense','2026-09-12','-100',expense.id],['paid','2026-09-15','-25',paid.id],
   ['buyerRent','2026-09-16','600',buyerRent.id],['buyerExpense','2026-09-17','-30',buyerExpense.id],
  ])
  const depositId=await importBank(bankDeposit,'2026-09-01','2026-09-30','0','200',[['deposit','2026-09-13','200',security.id]])
  await publish(await review(seller),{}, {status:409})
  for(const id of [statementId,depositId])await h.command('reconcile.signoff',{statementId:id})
  await h.setTime('2026-10-01T05:00:00.000Z')
  const early=await review(seller)
  assert.deepEqual(early.holds,['Statement House: the month has not ended in the property time zone.'])
  await publish(early,{}, {status:409})
  await h.setTime('2026-10-27T12:00:00.000Z')
  const sellerDraft=await review(seller),buyerDraft=await review(buyer)
  for(const draft of [sellerDraft,buyerDraft])assert.deepEqual(draft.holds,[])
  for(const [draft,expected] of [[sellerDraft,152500],[buyerDraft,57000]]){
   const operating=draft.statement.rows.find(r=>r.fund==='operating')
   assert.equal(operating.openingCents+operating.inflowCents-operating.outflowCents,expected)
   assert.equal(operating.closingCents,expected)
   assert.equal(operating.bankClosingCents,expected)
  }
  const bankEvidence=(await(await h.request('/api/reconcile?statementId='+statementId)).json()).selected
  assert.equal(bankEvidence.bankCents,209500);assert.equal(bankEvidence.differenceCents,0)
  if(publishFirst)await publishFirst({h,seller})
  else assert.equal((await publish(sellerDraft)).version,1)
  assert.equal((await h.request(monthly,{as:buyerCookie})).status,404)
  await publish(sellerDraft,{}, {status:409})
  assert.equal((await publish(buyerDraft)).version,1)
  const firstSeller=await readPublication(sellerCookie),firstBuyer=await readPublication(buyerCookie)
  assert.equal(firstSeller.version,1)
  assert.deepEqual(firstSeller.fees.map(f=>[f.kind,f.amountCents]),[['management',1000]])
  assert.deepEqual(firstSeller.expenses.map(x=>[x.category,x.amountCents]),[['Repair',2500]])
  assert.deepEqual(firstBuyer.expenses.map(x=>[x.category,x.amountCents]),[['Mixed property expense',2500]])
  assert.deepEqual(firstSeller.reserves.map(x=>[x.from,x.to,x.ownerReserveCents]),[['2026-09-01','2026-09-15',10000]])
  assert.equal(firstSeller.rows.find(r=>r.fund==='deposit').closingCents,20000)
  assert.equal(firstSeller.rows.find(r=>r.fund==='deposit').availableBeforeDistributionCents,0)
  assert.deepEqual(firstSeller.invoices.map(i=>i.billId),[oldBill.id])
  assert.deepEqual(firstBuyer.invoices.map(i=>i.billId),[newBill.id])
  assert.equal((await h.request(firstBuyer.invoices[0].files[0].url,{as:sellerCookie})).status,404)
  assert.equal((await h.request(monthly,{as:residentCookie})).status,404)
  const originalCsv=await(await h.request(monthly+'&format=csv&version=1',{as:sellerCookie})).text()
  assert.match(originalCsv,/1525\.00/);assert.match(originalCsv,/"Repair","25\.00"/)

  const late=await post(seller,'2026-09-15',1500,'contribution')
  await publish(await review(seller),{reason:'Record late deposit'}, {status:409})
  assert.equal((await readPublication(sellerCookie)).version,1,'a held correction leaves the published version current')
  await h.command('reconcile.outstanding',{statementId,sourceKey:'journal:'+late.id,kind:'deposit',reference:'September deposit in transit'})
  await h.command('reconcile.signoff',{statementId})
  const correction=await review(seller)
  await publish(sellerDraft,{reason:'Stale review'}, {status:409})
  await publish(correction,{}, {status:400})
  const attempts=await h.atOnce([1,2].map(()=>['/api/commands',{method:'POST',body:{command:'owner-statement.publish',...terms(correction),reason:'Record September deposit in transit'}}]))
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409])
  const corrected=await readPublication(sellerCookie),previous=await readPublication(sellerCookie,1)
  assert.equal(corrected.version,2);assert.equal(previous.latestVersion,2)
  assert.equal(corrected.rows.find(r=>r.fund==='operating').closingCents,154000)
  const {history:oldHistory,latestVersion:oldLatest,...originalStatement}=firstSeller
  const {history:newHistory,latestVersion:newLatest,...retained}=previous
  assert.deepEqual(retained,originalStatement)
  assert.equal(await(await h.request(monthly+'&format=csv&version=1',{as:sellerCookie})).text(),originalCsv)
  assert.equal((await readPublication(buyerCookie)).version,1,'correcting the seller does not affect the buyer')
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
  const revised={billId:newBill.id,version:1,vendorId:vendor.id,invoiceNumber:'synthetic-terrace-11-corrected',date:'2026-09-17',lines:[{description:'Corrected repair',code:'repairs',amount:'25',tax:'0'}],allocations:[{propertyId:p.id,amount:'25'}]}
  await h.command('bill.revise',revised)
  assert.equal((await h.request(newFile.url,{as:freshBuyer})).status,404,'pending revisions immediately withdraw originals')
  assert.deepEqual((await readPublication(freshBuyer,1)).invoices,[])
  assert.deepEqual((await readPublication(freshBuyer,1)).expenses,firstBuyer.expenses)
  await h.command('bill.approve',{billId:newBill.id,version:2})
  assert.equal((await h.request(newFile.url,{as:freshBuyer})).status,200)
  assert.equal((await portalRead(freshBuyer)).invoices.find(i=>i.billId===newBill.id).day,'2026-09-17')
  assert.deepEqual(await readPublication(freshBuyer,1),firstBuyer,'a reapproved invoice cannot rewrite publication labels or dates')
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
  assert.deepEqual(await readPublication(freshSeller),corrected)
  if(inspect)await inspect({h,seller,buyer,query,sellerCookie:freshSeller,portalQuery,monthly,oldFile})
  const grants=await(await h.request('/portal/api/me',{as:freshSeller})).json()
  await h.command('portal.revoke',{grantId:grants.grants[0].id,reason:'synthetic-terrace-15 access ended'})
  assert.equal((await h.request(oldFile.url,{as:freshSeller})).status,401)
  assert.equal((await h.request(monthly,{as:freshSeller})).status,401)
  const history=await(await h.request('/api/history?action=portal.read:owner-invoice')).json();assert.ok(history.rows.some(x=>x.subject===oldFile.id),'source reads remain in attributable history')
  const archive=await(await h.request('/api/backup')).text(),restored=await installation({now:'2026-10-27T12:00:00.000Z'})
  try{
   const archived=publicationRows(archive)
   assert.equal(archived.length,3,'backup contains both seller versions and the buyer publication')
   assert.equal((await restored.request(reviewPath(seller))).status,404,'another installation cannot look up the owner by id')
   assert.equal((await restored.request(monthly,{as:freshBuyer})).status,401,'portal sessions belong to their originating installation')
   await restored.formCommand('data.restore',{confirm:'RESTORE',backup:new File([archive],'statement.rer')})
   assert.deepEqual(publicationRows(await(await restored.request('/api/backup')).text()),archived,'every stored publication field survives native restore')
   assert.equal((await restored.request(oldFile.url,{as:freshSeller})).status,401,'restoring accounting originals never restores portal credentials')
   await restored.stepUp();await restored.command('portal.invite',{kind:'owner',ownerId:seller.id,email:'seller@example.test',displayName:'Seller',source:'synthetic-terrace-20 fresh destination authorization'})
   const cookie=await restored.portalSignIn('seller@example.test'),file=await restored.request(oldFile.url,{as:cookie})
   assert.equal(file.status,200);assert.equal(await file.text(),Buffer.from(original(10).base64,'base64').toString())
   assert.equal((await restored.request(newFile.url,{as:cookie})).status,404)
   assert.deepEqual(await(await restored.request(monthly+'&format=json',{as:cookie})).json(),corrected)
   assert.deepEqual(await(await restored.request(monthly+'&format=json&version=1',{as:cookie})).json(),previous)
  }finally{await restored.close()}
 }finally{await h.close()}
}
