import assert from 'node:assert/strict'
import {installation,tenancyInput} from './api/harness.mjs'
import {assignmentCustody} from './delinquency-custody.mjs'
import {editArchive} from './archive-edit.mjs'
import {syntheticPack} from './rule-packs.mjs'

/** AGENT-009: compare scoped households and save a forecast-backed draft through the native review door. */
async function arrearsOptions({h,t,second,out,p,shift,q,read,staff}) {
 const oldB = await h.command('rent.charge',{tenancyId:second.id,dueDate:shift(-40),amount:'40',description:'Prior unpaid rent B',reference:'LINDEN-B-40'})
 const reversed = await h.command('rent.receipt',{chargeId:oldB.id,amount:'5',receivedDate:shift(-37),reference:'Early receipt B',method:'cash'})
 await h.command('rent.reverse-receipt',{receiptId:reversed.id,day:shift(-15),reference:'Reversed early receipt B',reason:'Receipt returned'})
 await h.command('rent.receipt',{chargeId:oldB.id,amount:'10',receivedDate:shift(-12),reference:'Partial external rent B',method:'cash'})
 const inputs={vacantDays:'0',turnoverLagDays:'5',noticeCurePercent:'60',makeReady:'0',leasing:'0',estimateDate:q.asOf,estimateReference:'Dated Linden turnover estimate'}
 const scenario={...q,...inputs}
 const find=(report,id)=>report.rows.find(row=>row.tenancyId===id).arrearsComparison
 assert.match(find(await read(scenario),t.id).gaps.join(' '),/explicitly assigned/)
 const pack=syntheticPack('CA')
 pack.effectiveFrom=shift(-300)
 pack.fields.payOrQuit={value:{calendarDays:3},citation:'Synthetic reviewed notice source',effectiveDate:shift(-300)}
 const published=await h.command('rules.pack',pack)
 await h.command('property.rules',{propertyId:p.id,stateCode:'CA',version:0,reference:'Synthetic reviewed jurisdiction'})
 assert.match(find(await read(scenario),t.id).gaps.join(' '),/not recorded and activated/)
 await h.command('rules.activate',{packId:published.id,consent:'REVIEWED'})

 const baseline=await read(scenario,{as:staff.books}),a=find(baseline,t.id),b=find(baseline,second.id)
 const option=(comparison,id)=>comparison.options.find(o=>o.id===id)
 assert.deepEqual(baseline.rows.map(row=>row.tenancyId),[t.id,second.id])
 assert.deepEqual([a.recommendation,b.recommendation],['notice','notice'])
 assert.deepEqual(a.notices,[{code:'CA',packId:published.id,version:1,packEffectiveFrom:shift(-300),effectiveDate:shift(-300),citation:'Synthetic reviewed notice source',calendarDays:3}])
 assert.deepEqual(a.dates,{modeledCureDay:shift(3),assumedMoveOut:shift(8),assumedReadyOn:shift(8),waitUntil:shift(14)})
 assert.deepEqual(a.planPayments.map(x=>[x.on,x.proposedCents,x.expectedCents]),[[shift(7),65750,4144],[shift(21),65750,4144]])
 assert.equal(option(a,'notice').expectedCashCents,78900)
 assert.equal(option(a,'wait').expectedCashCents,0)
 assert.equal(option(b,'plan').expectedCashCents,2750,'the second household uses its own dated receipts')
 assert.equal(option(b,'wait').expectedCashCents,0,'a later reversal offsets the original early receipt')
 assert.ok(a.history.some(x=>x.receipts.some(r=>r.date===shift(-2)&&r.reference==='External bank receipt')))

 const longer={...scenario,vacantDays:'90'},changed=find(await read(longer),t.id)
 assert.equal(changed.recommendation,'plan')
 assert.equal(option(changed,'notice').expectedVacantDays,36)
 assert.equal(option(changed,'notice').expectedTurnoverCostCents,284055)
 assert.ok(option(changed,'notice').expectedLossCents>option(changed,'plan').expectedLossCents)
 assert.equal(changed.dates.assumedReadyOn,shift(98))
 assert.equal((await h.request('/api/delinquency?'+new URLSearchParams({...scenario,vacantDays:'-1'}))).status,400)
 const html=await (await h.request('/app?tab=delinquency&'+new URLSearchParams(longer),{as:staff.books})).text()
 for(const copy of ['Compare arrears options','Payment plan · Recommended','Pay-or-quit notice','Expected vacant days','Synthetic reviewed notice source','Dated Linden turnover estimate','Prepare recommended draft'])assert.ok(html.includes(copy),copy)

 const mailCount=h.messages.length,prepare={...longer,tenancyId:t.id,comparisonRevision:changed.revision}
 await h.command('arrears.prepare',{...prepare,comparisonRevision:a.revision},{as:staff.books,status:409})
 await h.command('arrears.prepare',{...prepare,tenancyId:out.id},{as:staff.books,status:404})
 const noticeDraft=await h.command('arrears.prepare',{...scenario,tenancyId:second.id,comparisonRevision:b.revision},{as:staff.books})
 assert.equal(noticeDraft.state,'pending')
 const manual={tenancyId:second.id,message:'Please contact the office to review the balance.',followUpDate:shift(2)}
 const manualDraft=await h.command('arrears.prepare',manual,{as:staff.member})
 const noticeReview=await (await h.request('/app?tab=tenancy&tenancy='+second.id)).text()
 assert.match(noticeReview,/Pay-or-quit notice forecast/)
 assert.match(noticeReview,/Pay \[reviewed amount\] by \[reviewed cure deadline\]/)
 const hold={tenancyId:second.id,state:'disputed',version:0,reference:'Resident disputed the balance in the office'}
 await h.command('delinquency.hold',hold,{as:staff.outside,status:404})
 await h.command('delinquency.hold',hold,{as:staff.books})
 await h.command('delinquency.hold',hold,{as:staff.books,status:409})
 const heldReport=await read(longer),held=find(heldReport,second.id)
 assert.equal(heldReport.rows.find(x=>x.tenancyId===second.id).nextAction,'review the arrears hold')
 assert.equal(held.state,'held')
 assert.equal(held.recommendation,null)
 assert.match(held.gaps.join(' '),/Disputed balance/)
 assert.equal((await h.command('arrears.prepare',{...scenario,tenancyId:second.id,comparisonRevision:b.revision},{as:staff.books,status:409})).error,'arrears_held')
 assert.equal((await h.command('proposal.approve',{proposalId:noticeDraft.id},{status:409})).error,'arrears_held')
 assert.equal((await h.command('arrears.prepare',manual,{as:staff.member,status:409})).error,'arrears_held')
 assert.equal((await h.command('proposal.approve',{proposalId:manualDraft.id},{status:409})).error,'arrears_held')
 assert.equal((await h.command('proposal.reject',{proposalId:manualDraft.id})).state,'rejected')
 assert.equal(find(await read({...scenario,asOf:shift(-1),estimateDate:shift(-1)}),second.id).state,'held','a historical report still respects a live hold')
 const heldForAccountant=await read(scenario,{as:staff.accountant})
 assert.equal(heldForAccountant.rows.find(x=>x.tenancyId===second.id).arrearsCase.reference,null)
 const heldPage=await (await h.request('/app?tab=delinquency&'+new URLSearchParams({...longer,tenancyId:second.id}))).text()
 assert.match(heldPage,/Arrears comparison held/)
 assert.doesNotMatch(heldPage,/Prepare recommended draft/)
 const csv=await (await h.request('/api/delinquency?'+new URLSearchParams({...longer,format:'csv'}))).text()
 assert.match(csv,/Arrears option estimates/)
 assert.match(csv,/Disputed balance/)
 const heldReview=await (await h.request('/app?tab=tenancy&tenancy='+second.id)).text()
 assert.match(heldReview,/Approval paused · Disputed balance/)
 assert.doesNotMatch(heldReview,/Approve arrears/)
 await h.command('delinquency.hold',{...hold,state:'cleared',version:1,reference:'Dispute reviewed'})
 assert.equal((await h.command('proposal.approve',{proposalId:noticeDraft.id},{status:409})).error,'arrears_comparison_changed')
 assert.equal((await h.command('arrears.prepare',{...scenario,tenancyId:second.id,comparisonRevision:b.revision},{status:409})).error,'arrears_comparison_changed')
 const reviewed=find(await read(scenario),second.id)
 const currentNotice=await h.command('arrears.prepare',{...scenario,tenancyId:second.id,comparisonRevision:reviewed.revision},{as:staff.books})
 assert.equal((await h.command('proposal.approve',{proposalId:currentNotice.id})).state,'approved')
 await h.command('delinquency.hold',{...hold,version:2},{as:staff.books})

 const form=new URLSearchParams({command:'arrears.prepare',tab:'tenancy',...prepare})
 const response=await h.request('/app/command',{method:'POST',form,as:staff.books})
 assert.equal(response.status,303,await response.clone().text())
 const review=await (await h.request(response.headers.get('location'))).text()
 assert.match(review,/Arrears draft saved for human review. Nothing was sent./)
 assert.match(review,/Proposed payment plan for \$1,315\.00 overdue/)
 assert.match(review,/Payment plan forecast/)
 assert.match(review,/Comparison used for this draft/)
 assert.match(review,/\$82\.88/)
 await h.command('arrears.prepare',prepare,{as:staff.books,status:409})
 assert.equal((await read()).rows.find(x=>x.tenancyId===t.id).overdueCents,131500,'preparing changes no receivables')
 const proposal=(await h.state(t.id)).proposals.find(x=>x.state==='pending')
 const memberState=await (await h.request('/api/state?tenancy='+t.id,{as:staff.member})).json()
 assert.equal(JSON.parse(memberState.proposals.find(x=>x.id===proposal.id).payload).comparison,undefined,'forecast source data requires report access')
 const chargeId=changed.overdueCharges[0].chargeId
 await h.command('rent.receipt',{chargeId,amount:'10',receivedDate:q.asOf,reference:'New receipt after draft',method:'cash'})
 assert.equal((await h.command('proposal.approve',{proposalId:proposal.id},{status:409})).error,'arrears_comparison_changed')
 assert.equal(h.messages.length,mailCount,'preparation and human review never reach the mail provider')
 const caseHistory=await (await h.request('/api/resident-access?tenancyId='+second.id)).json()
 assert.deepEqual(caseHistory.arrearsCaseHistory.map(x=>[x.state,x.reference]),[['disputed',hold.reference],['cleared','Dispute reviewed'],['disputed',hold.reference]])
}

/** REPORT-002: effective-date household balances, dated-owner filters and named operational follow-up. */
export async function journey({inspect,assets=false}={}) {
 const h=await installation({assets})
 try {
  const f=await h.command('portfolio.add',{name:'East Bay residential'}),outside=await h.command('portfolio.add',{name:'Outside management'})
  const property=async(portfolioId,name)=>h.command('property.add',{portfolioId,name,address:name+', Oakland, CA',kind:'duplex',timeZone:'America/Los_Angeles'})
  const p=await property(f.id,'Linden Duplex'),other=await property(outside.id,'Outside House')
  const today=(await h.state()).portfolios.find(x=>x.id===f.id).properties[0].today,shift=n=>new Date(Date.parse(today+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)
  const make=async(prop,label,email)=>{const u=await h.command('unit.add',{propertyId:prop.id,identifier:label,bedrooms:2,bathrooms:1});return h.command('tenancy.create',{...tenancyInput,unitId:u.id,tenantEmail:email,startDate:shift(-400),endDate:shift(365),rent:'2400',cadence:'monthly'})}
  const t=await make(p,'A','dana@example.test'),second=await make(p,'B','lee@example.test'),out=await make(other,'X','outside@example.test')
  await h.command('household.add',{tenancyId:t.id,role:'co_tenant',name:'Lee Ortiz',email:'lee-ortiz@example.test',joined:shift(-30)})
  const owners=[]
  for(const [name,email] of [['Ana Ruiz','ana@example.test'],['Ben Ito','ben@example.test']])owners.push(await h.command('owner.add',{kind:'individual',legalName:name,email,mailingAddress:'10 Owner Street, Oakland, CA'}))
  await h.command('ownership.set',{propertyId:p.id,effectiveFrom:shift(-400),reason:'Original recorded ownership',shares:[{ownerId:owners[0].id,percent:'100'}]})
  await h.command('ownership.set',{propertyId:p.id,effectiveFrom:shift(-10),reason:'Dated transfer to Ben',shares:[{ownerId:owners[1].id,percent:'100'}]})
  const charges=[]
  for(const [age,amount] of [[0,'100'],[12,'200'],[45,'300'],[75,'400'],[120,'500']])charges.push(await h.command('rent.charge',{tenancyId:t.id,dueDate:shift(-age),amount,description:`Recorded rent ${age} days`,reference:`LINDEN-A-${age}`}))
  await h.command('rent.charge',{tenancyId:t.id,dueDate:shift(5),amount:'900',description:'Future rent',reference:'FUTURE'})
  await h.command('rent.receipt',{chargeId:charges[2].id,amount:'50',receivedDate:shift(-2),reference:'External bank receipt',method:'ach'})
  await h.command('rent.receipt',{chargeId:charges[2].id,amount:'25',receivedDate:today,reference:'Today external cash',method:'cash'})
  await h.command('rent.adjust',{chargeId:charges[3].id,amount:'10',reason:'Reviewed correction recorded today'})
  await h.command('rent.charge',{tenancyId:second.id,dueDate:shift(-8),amount:'80',description:'Recorded unpaid rent B',reference:'LINDEN-B-8'})
  const q={asOf:today,propertyId:p.id},url=x=>'/api/delinquency?'+new URLSearchParams(x)
  const read=async(x=q,opts={})=>{const r=await h.request(url(x),opts);assert.equal(r.status,200,await r.clone().text());assert.equal(r.headers.get('cache-control'),'no-store');return r.json()}
  const before=await read(),row=before.rows.find(x=>x.tenancyId===t.id)
  assert.deepEqual(row.buckets,{current:10000,days1to30:20000,days31to60:22500,days61to90:39000,over90:50000})
  assert.equal(row.balanceCents,141500);assert.equal(row.overdueCents,131500);assert.equal(row.charges.length,5,'future-due charges are not current receivables')
  assert.equal(row.household.filter(x=>x.name==='Lee Ortiz').length,1);assert.equal(row.balanceCents,row.charges.reduce((n,x)=>n+x.outstandingCents,0),'co-tenants share one balance')
  assert.equal(row.assignment,null);assert.match(row.nextAction,/assign/i)
  const current=await read({...q,ownerId:owners[1].id}),former=await read({...q,ownerId:owners[0].id})
  assert.ok(current.rows.some(x=>x.tenancyId===t.id));assert.equal(former.rows.length,0)
  const past=await read({...q,asOf:shift(-20),ownerId:owners[0].id}),old=past.rows.find(x=>x.tenancyId===t.id)
  assert.equal(old.balanceCents,120000,'later receipts and corrections do not rewrite historical effective-date balances');assert.equal(old.ownership[0].ownerId,owners[0].id)
  const yesterday=await read({...q,asOf:shift(-1)}),prior=yesterday.rows.find(x=>x.tenancyId===t.id)
  assert.deepEqual([prior.receivedCents,prior.reductionsCents,prior.balanceCents],[5000,0,135000])
  for(const field of ['pendingFunds','returnedAch','paymentPlan','subsidyShare'])assert.ok(typeof row[field]==='string'&&row[field].includes('not recorded'),'absent workflow is unknown, never settled or zero')
  await h.stepUp()
  const staff={}
  for(const [key,role,portfolio] of [['books','bookkeeper',f],['member','member',f],['outside','bookkeeper',outside],['accountant','accountant',f]]){
   const email=key+'-aging@example.test';await h.command('operator.invite',{displayName:key,email,role,['portfolio:'+portfolio.id]:'1'});staff[key]=await h.accept(email)
  }
  const people=await(await h.request('/auth/operators')).json(),who=key=>people.find(x=>x.email===key+'-aging@example.test').id
  const draft=await h.command('arrears.prepare',{tenancyId:t.id,message:'Please review the outstanding rent with Dana.',followUpDate:shift(2)},{as:staff.member});await h.command('proposal.approve',{proposalId:draft.id})
  await h.command('delinquency.assign',{tenancyId:t.id,assignedTo:who('books'),version:0,reference:'Morning collection meeting'},{as:staff.member,status:403})
  await h.command('delinquency.assign',{tenancyId:t.id,assignedTo:who('outside'),version:0,reference:'Wrong portfolio'},{as:staff.books,status:409})
  await h.command('delinquency.assign',{tenancyId:out.id,assignedTo:who('books'),version:0,reference:'Wrong household'},{as:staff.books,status:404})
  await h.command('delinquency.assign',{tenancyId:t.id,assignedTo:who('books'),version:0,reference:'Morning collection meeting'},{as:staff.books})
  await h.command('delinquency.assign',{tenancyId:t.id,assignedTo:who('books'),version:0,reference:'Stale reassignment'},{as:staff.books,status:409})
  const assigned=(await read()).rows.find(x=>x.tenancyId===t.id)
  assert.equal(assigned.assignment.assignedTo,who('books'));assert.equal(assigned.approvedDraft.proposalId,draft.id);assert.equal(assigned.approvedDraft.followUpDate,shift(2));assert.match(assigned.nextAction,/review and send externally/)
  assert.equal((await h.request(url(q),{as:staff.member})).status,403);assert.equal((await h.request(url(q),{as:''})).status,401)
  assert.equal((await h.request(url({...q,propertyId:other.id}),{as:staff.accountant})).status,404)
  assert.equal((await h.request(url({...q,tenancyId:out.id}),{as:staff.accountant})).status,404)
  const scoped=await read(q,{as:staff.accountant});assert.ok(scoped.rows.every(x=>x.propertyId===p.id))
  const csv=await h.request(url({...q,ownerId:owners[1].id,format:'csv'}),{as:staff.accountant});assert.equal(csv.status,200);assert.equal(csv.headers.get('cache-control'),'no-store');const text=await csv.text();assert.ok(text.includes('External bank receipt'));assert.ok(text.includes('Morning collection meeting'));assert.ok(!text.includes('Outside House'))
  assert.equal((await h.request(url({...q,asOf:shift(1)}))).status,400)
  const access=await(await h.request('/api/resident-access?tenancyId='+t.id)).json()
  assert.equal(access.followupAssignments[0].reference,'Morning collection meeting');assert.ok(!Object.keys(access.followupAssignments[0]).some(k=>/assigned_to|assigned_by|email/i.test(k)),'subject access includes references without staff identity')
  await arrearsOptions({h,t,second,out,p,shift,q,read,staff})
  const backup=await(await h.request('/api/backup')).text(),fresh=await installation()
  try {
   const absent=await fresh.request(url({asOf:today,tenancyId:t.id}))
   assert.equal(absent.status,404,await absent.text())
   await fresh.formCommand('data.restore',{backup:new File([backup],'backup.rer',{type:'application/json'}),confirm:'RESTORE'})
   const restored=await(await fresh.request(url(q))).json(),restoredRow=restored.rows.find(x=>x.tenancyId===t.id)
   assert.equal(restoredRow.balanceCents,140500)
   assert.equal(restoredRow.assignment.assignedTo,null,'source staff identity never becomes destination authority')
   assert.ok(restoredRow.assignment.reference.includes('Morning collection meeting'))
   const restoredCase=restored.rows.find(x=>x.tenancyId===second.id),sourceCase=(await read()).rows.find(x=>x.tenancyId===second.id)
   assert.equal(restoredCase.arrearsCaseVersion,3)
   assert.deepEqual(restoredCase.arrearsCase,sourceCase.arrearsCase)
   const drafts=async instance=>(await instance.state(t.id)).proposals.map(x=>[x.id,x.payload]).sort()
   assert.deepEqual(await drafts(fresh),await drafts(h),'every draft field survives readable export and restore')
   const holds=async instance=>(await (await instance.request('/api/resident-access?tenancyId='+second.id)).json()).arrearsCaseHistory
   assert.deepEqual(await holds(fresh),await holds(h),'the full case history survives readable export and restore')
  }finally{await fresh.close()}
  const csvImport=['ref,address,owner_name,owner_email,tenant_name,tenant_email,start_date,end_date,rent,cadence,created_at',`FOLLOWUP-1,10 Source Street,Owner,source-owner@example.test,Source Resident,source-resident@example.test,2024-01-01,${shift(365)},1000.00,monthly,2024-01-01T00:00:00.000Z`].join('\n')
  const previewImport=await h.command('import.preview',{csv:csvImport,namespace:'aging-undo'}),appliedImport=await h.command('import.apply',{csv:csvImport,namespace:'aging-undo',fingerprint:previewImport.fingerprint}),importId=previewImport.rows[0].targetId
  await h.command('delinquency.assign',{tenancyId:importId,assignedTo:people.find(x=>x.email==='owner@example.test').id,version:0,reference:'Later native collection work'})
  await h.command('import.undo',{jobId:appliedImport.job.id},{status:409});assert.ok((await h.state()).tenancies.some(x=>x.id===importId),'import undo preserves assigned native follow-up')
  if(inspect)await inspect({h,p,q,t,staff})
  await h.command('operator.status',{operatorId:who('books'),status:'inactive'})
  const revoked=(await read()).rows.find(x=>x.tenancyId===t.id);assert.ok(!revoked.assignment||revoked.assignment.assignedTo===null);assert.match(revoked.nextAction,/assign/i,'inactive assignee cannot remain the accountable follow-up person')
 }finally{await h.close()}
 await assignmentCustody()
}

/** PAY-011: follow the staff page and effective-date reporting through a missed deadline and catch-up. */
export async function paymentPlanJourney() {
 const h=await installation({now:'2026-10-14T17:00:00.000Z'})
 try {
  const f=await h.command('portfolio.add',{name:'Plan portfolio'}),other=await h.command('portfolio.add',{name:'Other plan portfolio'})
  const make=async(portfolioId,name,email)=>{
   const property=await h.command('property.add',{portfolioId,name,address:name+', Oakland, CA',kind:'duplex',timeZone:'America/Los_Angeles'})
   const unit=await h.command('unit.add',{propertyId:property.id,identifier:'1',bedrooms:2,bathrooms:1})
   return h.command('tenancy.create',{...tenancyInput,unitId:unit.id,tenantEmail:email,startDate:'2026-01-01',endDate:'2027-01-01'})
  }
  const t=await make(f.id,'Plan house','plan-resident@example.test'),outside=await make(other.id,'Outside plan house','outside-plan@example.test')
  const charge=(tenancy,amount,reference)=>h.command('rent.charge',{tenancyId:tenancy.id,amount,dueDate:'2026-10-01',description:reference,reference})
  const first=await charge(t,'300','October rent'),second=await charge(t,'100','Earlier rent balance'),uncovered=await charge(t,'75','Uncovered rent'),foreign=await charge(outside,'350','Other portfolio rent')
  const receipt=(q,amount,receivedDate,reference)=>h.command('rent.receipt',{chargeId:q.id,amount,receivedDate,reference,method:'check'})
  await receipt(first,'50','2026-10-14','Receipt already reflected at approval')
  await h.stepUp()
  const invite=async(role,portfolio,email)=>{
   await h.command('operator.invite',{displayName:role,email,role,['portfolio:'+portfolio.id]:'1'})
   return h.accept(email)
  }
  const books=await invite('bookkeeper',f,'plans-books@example.test')
  const readonly=await invite('accountant',f,'plans-readonly@example.test')
  const query=asOf=>new URLSearchParams({tenancyId:t.id,asOf})
  const read=async(asOf,as=books)=>{
   const r=await h.request('/api/delinquency?'+query(asOf),{as})
   assert.equal(r.status,200,await r.clone().text())
   return (await r.json()).rows[0]
  }
  const page=async(asOf,as=books)=>{
   const r=await h.request('/app?tab=delinquency&'+query(asOf),{as})
   assert.equal(r.status,200,await r.clone().text())
   return r.text()
  }
  const post=async(command,fields,asOf)=>{
   const form=new URLSearchParams({command,tab:'delinquency',tenancyId:t.id,reportTenancyId:t.id,asOf,...fields})
   const r=await h.request('/app/command',{method:'POST',form,as:books})
   assert.equal(r.status,303,await r.clone().text())
   assert.equal(new URL(r.headers.get('location'),h.origin).searchParams.get('tenancyId'),t.id)
  }
  const approve={tenancyId:t.id,chargeIds:[first.id,second.id],installments:[{dueDate:'2026-10-17',amount:'100'},{dueDate:'2026-10-21',amount:'250'}],reference:'Reviewed October schedule'}
  // The office and the selected household are on different calendar days.
  await h.setTime('2026-10-15T04:30:00.000Z')
  const defaultPage=await h.request('/app?tab=delinquency',{as:books})
  assert.equal(defaultPage.status,200,await defaultPage.clone().text())
  assert.match(await defaultPage.text(),/name="asOf" value="2026-10-14"/)
  assert.match(await page('2026-10-14'),/Approve payment plan/)
  assert.doesNotMatch(await page('2026-10-14',readonly),/Approve payment plan/)
  assert.deepEqual((await read('2026-10-14')).paymentPlans,[])
  await h.command('delinquency.plan.approve',approve,{as:readonly,status:403})
  await h.command('delinquency.plan.approve',{...approve,tenancyId:outside.id,chargeIds:[foreign.id]},{as:books,status:404})
  await h.command('delinquency.plan.approve',{...approve,chargeIds:[foreign.id]},{as:books,status:409})
  await h.command('delinquency.plan.approve',{...approve,chargeIds:[first.id]},{as:books,status:400})
  await post('delinquency.plan.approve',{['cover:'+first.id]:'1',['cover:'+second.id]:'1',installments:'2026-10-17 | 100\n2026-10-21 | 250',reference:approve.reference},'2026-10-14')
  const [approved]=(await read('2026-10-14')).paymentPlans
  assert.equal(approved.status,'awaiting_agreement')
  assert.equal(approved.agreement,null)
  assert.equal(approved.balanceCents,35000,'a same-day receipt included at approval is not counted again')
  assert.match(await page('2026-10-14'),/Record resident agreement/)
  assert.deepEqual((await read('2026-10-13')).paymentPlans,[])
  await h.command('delinquency.plan.approve',approve,{as:books,status:409})

  await h.setTime('2026-10-15T17:00:00.000Z')
  await h.command('delinquency.plan.agree',{tenancyId:t.id,planId:approved.id,agreedOn:'2026-10-13',reference:'Earlier date'},{as:books,status:400})
  const agreement={planId:approved.id,agreedOn:'2026-10-15',reference:'Resident accepted schedule by phone'}
  await h.command('delinquency.plan.agree',{...agreement,tenancyId:outside.id},{as:books,status:404})
  await h.command('delinquency.plan.agree',{...agreement,tenancyId:t.id},{as:readonly,status:403})
  await post('delinquency.plan.agree',agreement,'2026-10-15')
  await h.command('delinquency.plan.agree',{...agreement,tenancyId:t.id},{as:books,status:409})
  assert.equal((await read('2026-10-14')).paymentPlans[0].agreement,null)
  assert.match(await page('2026-10-14'),/asOf=2026-10-15">View payment plans on the household’s current date/)
  assert.equal((await read('2026-10-15')).paymentPlans[0].status,'active')

  await h.setTime('2026-10-17T17:00:00.000Z')
  await receipt(first,'40','2026-10-17','Partial installment receipt')
  await receipt(uncovered,'50','2026-10-17','Uncovered charge receipt')
  const due=(await read('2026-10-17')).paymentPlans[0]
  assert.deepEqual(due.installments[0],{dueDate:'2026-10-17',amountCents:10000,paidCents:4000,balanceCents:6000,missedDeadline:false,status:'open'})
  assert.equal(due.balanceCents,31000)

  await h.setTime('2026-10-18T17:00:00.000Z')
  const missed=(await read('2026-10-18')).paymentPlans[0]
  assert.equal(missed.status,'overdue')
  assert.deepEqual(missed.installments[0],{...due.installments[0],missedDeadline:true,status:'overdue'})
  assert.match(await page('2026-10-18'),/Overdue · Missed deadline/)

  await h.setTime('2026-10-20T17:00:00.000Z')
  await receipt(second,'60','2026-10-20','Late catch-up receipt')
  const caughtUp=(await read('2026-10-20')).paymentPlans[0]
  assert.equal(caughtUp.status,'active')
  assert.equal(caughtUp.balanceCents,25000)
  assert.deepEqual(caughtUp.installments[0],{...missed.installments[0],paidCents:10000,balanceCents:0,status:'paid'})
  assert.equal(caughtUp.installments[1].status,'open')
  assert.equal(caughtUp.installments[1].paidCents,0)
  assert.deepEqual((await read('2026-10-18')).paymentPlans[0],missed)
  const html=await page('2026-10-20')
  assert.match(html,/Paid · Missed deadline/)
  assert.match(html,/Resident accepted schedule by phone/)
  assert.match(html,/Late catch-up receipt/)
  const csv=await h.request('/api/delinquency?'+query('2026-10-20')+'&format=csv',{as:readonly})
  assert.equal(csv.status,200)
  const exported=await csv.text()
  assert.match(exported,/"2026-10-17","100\.00","100\.00","0\.00","paid","Yes"/)
  assert.match(exported,/2026-10-20 60\.00 Late catch-up receipt/)
  assert.doesNotMatch(JSON.stringify(caughtUp),/Uncovered charge receipt/)
  const access=await(await h.request('/api/resident-access?tenancyId='+t.id)).json()
  assert.equal(access.paymentPlans[0].agreement_reference,agreement.reference)
  assert.deepEqual(access.paymentPlans[0].installments,approve.installments.map(i=>({dueDate:i.dueDate,amountCents:Number(i.amount)*100})))
  assert.ok(!Object.keys(access.paymentPlans[0]).some(key=>/by|email/i.test(key)),'subject access omits staff identity')
  const backup=await(await h.request('/api/backup')).text(),fresh=await installation({now:'2026-10-20T17:00:00.000Z'})
  try {
   const invalid=await editArchive(backup,(table,row)=>{
    if(table==='tt_rent_plan_charges' && row.charge_id===second.id)row.charge_id=foreign.id
   })
   await fresh.formCommand('data.restore',{backup:new File([invalid],'wrong-household.rer'),confirm:'RESTORE'},{status:400})
   const brokenSchedule=await editArchive(backup,(table,row)=>{
    if(table==='tt_rent_plans')row.installments=JSON.stringify([{dueDate:'2026-10-17',amountCents:10000},{dueDate:'2026-10-17',amountCents:25000}])
   })
   await fresh.formCommand('data.restore',{backup:new File([brokenSchedule],'broken-schedule.rer'),confirm:'RESTORE'},{status:400})
   assert.equal((await fresh.state()).tenancies.length,0)
   await fresh.formCommand('data.restore',{backup:new File([backup],'backup.rer',{type:'application/json'}),confirm:'RESTORE'})
   const restored=await fresh.request('/api/delinquency?'+query('2026-10-20'))
   assert.equal(restored.status,200,await restored.clone().text())
   assert.deepEqual((await restored.json()).rows[0].paymentPlans[0],caughtUp)
   const planRows=text=>text.trim().split('\n').map(line=>JSON.parse(line))
    .flatMap(part=>part.items??[]).filter(item=>item.kind==='row'&&['tt_rent_plans','tt_rent_plan_charges'].includes(item.table))
   const roundTrip=await(await fresh.request('/api/backup')).text()
   assert.deepEqual(planRows(roundTrip),planRows(backup),'native restore preserves every payment-plan column')
  } finally { await fresh.close() }

  await h.setTime('2026-10-21T17:00:00.000Z')
  await receipt(first,'210','2026-10-21','First charge paid')
  await receipt(second,'40','2026-10-21','Second charge paid')
  await h.setTime('2026-10-22T17:00:00.000Z')
  const beforeFinal=await read('2026-10-22'),[final]=beforeFinal.paymentPlans
  assert.deepEqual([final.status,final.balanceCents],['paid',0])
  assert.deepEqual(final.installments.map(i=>[i.status,i.missedDeadline]),[['paid',true],['paid',false]])
  assert.equal(beforeFinal.balanceCents,2500,'a paid plan does not clear uncovered arrears')
  await receipt(uncovered,'25','2026-10-22','Uncovered arrears paid')
  assert.equal((await read('2026-10-22')).nextAction,'payment plan paid; resident balance is clear')
 } finally { await h.close() }
}
