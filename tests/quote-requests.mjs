import assert from 'node:assert/strict'
import {readArchive} from '../src/modules/portability/index.mjs'
import {installation,tenancyInput} from './api/harness.mjs'

async function quoteBackup(r) {
 const response=await r.request('/api/backup')
 assert.equal(response.status,200)
 const archive=await response.blob(), rows=[]
 for await(const record of readArchive(archive.stream())) {
  if(record.kind==='manifest') assert.ok(!record.tables.some(t=>t.name.startsWith('tt_portal_')))
  if(record.kind==='part') rows.push(...record.items.filter(item=>item.kind==='row'&&['tt_job_quote_requests','tt_job_quotes'].includes(item.table)))
 }
 return {archive,rows}
}

export async function journey(){
 const r=await installation()
 try {
  const member=await r.invite('member','quote-preparer@example.test')
  const manager=await r.invite('admin','quote-manager@example.test')
  const t=await r.command('tenancy.create',tenancyInput)
  const common={phone:'510-555-0140',specialties:'plumbing',serviceAreas:'Oakland',w9:'received',insuranceExpires:'2027-05-01',standing:'approved'}
  const vendors=await Promise.all(['River','Delta'].map(name=>r.command('vendor.add',{...common,name:name+' Plumbing',email:name.toLowerCase()+'-quotes@example.test'})))
  await r.stepUp()
  const grants=[]
  for(const [index,vendor] of vendors.entries()){
   const email=['river-quotes@example.test','delta-quotes@example.test'][index]
   grants.push(await r.command('portal.invite',{kind:'vendor',vendorId:vendor.id,email,displayName:email,source:'Vendor confirmed directory mailbox'}))
  }
  const otherPortfolio=await r.command('portfolio.add',{name:'Other portfolio'})
  await r.command('operator.invite',{displayName:'Other manager',email:'other-quote-manager@example.test',role:'portfolio_manager',['portfolio:'+otherPortfolio.id]:'1'})
  const outsider=await r.accept('other-quote-manager@example.test')
  await r.command('work.limits',{tenancyId:t.id,limit:'500.00',quotesNeeded:'2',quotesAbove:'500.00'})
  const job=await r.command('maintenance.prepare',{tenancyId:t.id,title:'Replace water heater',scope:'Internal repair note',vendorId:vendors[0].id,trade:'plumbing',dueDate:'2026-12-18',estimate:'800.00'},{as:member})
  const board=async()=>{
   const response=await r.request('/app?tab=work&tenancy='+t.id,{as:manager})
   assert.equal(response.status,200)
   return response.text()
  }
  assert.match(await board(),/Request a vendor quote[\s\S]*name="command" value="quote.request"/)
  const params={jobId:job.id,version:job.version,vendorId:vendors[0].id,requestScope:'Quote for heater removal and replacement'}
  await r.command('quote.request',params,{as:member,status:403})
  await r.command('quote.request',params,{as:outsider,status:404})
  const river=await r.command('quote.request',params,{as:manager})
  await r.command('quote.request',params,{as:manager,status:409})
  const delta=await r.command('quote.request',{...params,vendorId:vendors[1].id,requestScope:'Quote for replacement and disposal'},{as:manager})
  assert.match(await board(),/River Plumbing · Awaiting quote/)
  assert.match(await board(),/Delta Plumbing · Awaiting quote/)
  let a=await r.portalSignIn('river-quotes@example.test')
  const b=await r.portalSignIn('delta-quotes@example.test')
  const inbox=async as=>{
   const response=await r.request('/portal/api/vendor',{as})
   assert.equal(response.status,200)
   return response.json()
  }
  const vendorPage=async as=>(await r.request('/portal/work',{as})).text()
  for(const [as,own,foreign] of [[a,river,delta],[b,delta,river]]){
   const data=await inbox(as), html=await vendorPage(as)
   assert.deepEqual(data.jobs,[],'pending requests are separate from assigned work')
   assert.deepEqual(data.quoteRequests.map(q=>q.id),[own.id])
   assert.ok(html.includes(`name="requestId" value="${own.id}"`))
   for(const privateValue of [foreign.id,t.id,job.id,tenancyInput.tenantEmail,tenancyInput.address,'Internal repair note']){
    assert.ok(!JSON.stringify(data).includes(privateValue))
    assert.ok(!html.includes(privateValue))
   }
  }
  const post=(as,request,terms,options={})=>r.request(options.path??'/portal/api/quote',{method:'POST',as,
   form:new URLSearchParams({requestId:request.id,consent:'yes',...terms}),...options})
  const riverTerms={scope:'Haul away old heater and fit tank',availableDate:'2026-12-10',amount:'675.00',tax:'75.00'}
  const deltaTerms={scope:'Fit tank and dispose of old unit',availableDate:'2026-12-12',amount:'700.00',tax:'20.00'}
  assert.equal((await post(a,delta,riverTerms)).status,404)
  assert.equal((await post(b,river,deltaTerms)).status,404)
  assert.equal((await post('',river,riverTerms)).status,401)
  assert.equal((await post(a,river,riverTerms,{originHeader:'https://elsewhere.test'})).status,403)
  assert.equal((await post(a,river,{...riverTerms,consent:''})).status,400)
  const first=await post(a,river,riverTerms,{path:'/portal/quote'})
  assert.equal(first.status,303)
  assert.equal(first.headers.get('location'),'/portal/work#quote-requests')
  assert.match(await vendorPage(a),/Quote submitted for staff review\.[\s\S]*\$750\.00 total/)
  const riverQuote=(await inbox(a)).quoteRequests[0].quote
  assert.deepEqual(await (await post(a,river,riverTerms)).json(),riverQuote)
  assert.equal((await post(a,river,{...riverTerms,amount:'600.00'})).status,409)
  assert.ok(!(await vendorPage(b)).includes(riverTerms.scope))
  const competing=await Promise.all([post(b,delta,deltaTerms),post(b,delta,deltaTerms)])
  const replies=await Promise.all(competing.map(async response=>{assert.equal(response.status,200);return response.json()}))
  assert.deepEqual(replies[0],replies[1],'concurrent submission retains one quote')
  const [deltaQuote]=replies
  assert.ok(!(await vendorPage(a)).includes(deltaTerms.scope))
  const work=(await r.state(t.id)).work
  assert.deepEqual(work.jobs.map(j=>[j.state,j.version,j.estimate_cents,j.quote_id]),[['pending',job.version,80000,null]])
  assert.deepEqual(work.quotes.map(q=>[q.id,q.scope,q.available_date,q.amount_cents,q.tax_cents]),[
   [deltaQuote.id,deltaTerms.scope,deltaTerms.availableDate,70000,2000],
   [riverQuote.id,riverTerms.scope,riverTerms.availableDate,67500,7500],
  ])
  const compared=await board()
  assert.match(compared,/Delta Plumbing <span class="pill paid">lowest<\/span>[\s\S]*\$700\.00[\s\S]*\$20\.00[\s\S]*\$720\.00/)
  assert.match(compared,/Delta Plumbing · Submitted/)
  assert.match(compared,/River Plumbing · Submitted/)
  assert.match(compared,new RegExp(`name="quoteId" value="${deltaQuote.id}"`))
  await r.command('portal.revoke',{grantId:grants[1].grantId,reason:'Replace the vendor grant'})
  await r.command('portal.invite',{kind:'vendor',vendorId:vendors[1].id,email:'delta-quotes@example.test',displayName:'Delta Plumbing',source:'Renewed portal access'})
  const newDelta=await r.portalSignIn('delta-quotes@example.test')
  assert.deepEqual((await inbox(newDelta)).quoteRequests,[],'a replacement grant does not inherit the original request')
  await r.command('quote.request',{...params,vendorId:vendors[1].id},{as:manager,status:409})
  const selected=await r.command('quote.select',{jobId:job.id,version:job.version,quoteId:deltaQuote.id},{as:manager})
  assert.equal((await r.request('/api/maintenance/'+job.id+'/packet')).status,409)
  assert.equal((await r.command('maintenance.approve',{jobId:job.id,version:selected.version},{as:manager,status:403})).error,'preparer_cannot_approve')
  assert.equal((await r.command('maintenance.approve',{jobId:job.id,version:selected.version},{status:409})).error,'owner_approval_required')
  const decision={jobId:job.id,version:selected.version,decision:'approved',source:'email',reference:'Owner approved Delta’s $720.00 total'}
  await r.command('maintenance.owner',decision)
  await r.command('maintenance.approve',{jobId:job.id,version:selected.version})
  const approved=JSON.parse((await r.state(t.id)).work.jobs[0].approval_snapshot)
  assert.deepEqual([approved.quoteId,approved.vendorId,approved.scope,approved.estimateCents,approved.ownerDecision.reference],
   [deltaQuote.id,vendors[1].id,deltaTerms.scope,72000,decision.reference])
  assert.equal((await post(a,river,riverTerms)).status,401,'vendor reassignment ends the old session')
  assert.equal((await r.request('/portal/signin',{method:'POST',as:'',form:new URLSearchParams({email:'river-quotes@example.test'})})).status,202)
  a=await r.portalSignIn('river-quotes@example.test')
  assert.deepEqual((await inbox(a)).quoteRequests,[],'selection closes the previous revision’s requests')
  assert.equal((await post(a,river,riverTerms)).status,404)
  const next=await r.command('maintenance.prepare',{tenancyId:t.id,title:'Valve work',vendorId:vendors[1].id,trade:'plumbing',dueDate:'2026-12-18',estimate:'180.00'},{as:member})
  const waiting=await r.command('quote.request',{...params,jobId:next.id,version:next.version},{as:manager})
  assert.deepEqual((await inbox(a)).quoteRequests.map(q=>q.id),[waiting.id])

  const {archive,rows}=await quoteBackup(r)
  assert.equal(rows.filter(item=>item.table==='tt_job_quote_requests').length,3)
  assert.equal(rows.filter(item=>item.table==='tt_job_quotes').length,2)
  const restored=await installation()
  try {
   await restored.formCommand('data.restore',{confirm:'RESTORE',backup:new File([archive],'backup.rer')})
   assert.deepEqual((await quoteBackup(restored)).rows,rows,'restore preserves every quote and request field')
   assert.equal((await restored.request('/portal/api/vendor',{as:a})).status,401)
   const restoredWork=(await restored.state(t.id)).work
   assert.equal(restoredWork.quoteRequests.find(q=>q.id===waiting.id).status,'Closed')
  } finally {await restored.close()}

  await r.command('portal.revoke',{grantId:grants[0].grantId,reason:'Vendor portal access ended'})
  assert.equal((await post(a,waiting,riverTerms)).status,401)
  assert.match(await board(),/River Plumbing · Closed/)
  await r.command('portal.invite',{kind:'vendor',vendorId:vendors[0].id,email:'river-quotes@example.test',displayName:'River Plumbing',source:'Renewed portal access'})
  a=await r.portalSignIn('river-quotes@example.test')
  assert.equal((await post(a,waiting,riverTerms)).status,404)
  const replacement=await r.command('quote.request',{...params,jobId:next.id,version:next.version},{as:manager})
  assert.deepEqual((await inbox(a)).quoteRequests.map(q=>q.id),[replacement.id],'an unanswered request can be reissued to a replacement grant')
 } finally {await r.close()}
}
