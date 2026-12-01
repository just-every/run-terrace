import {journey as operatingRiskJourney,name as operatingRiskName} from './operating-risks.mjs'
import {journey as integrationHealthJourney} from './integration-health.mjs'
import {journey as applicationJourney} from './applications.mjs'
import {journey as messageJourney} from './messages.mjs'
import {journey as cardJourney} from './card-payments.mjs'
import {journey as actionRequestJourney} from './action-requests.mjs'
import {journey as statementJourney} from './statements.mjs'
import {journey as reconcileJourney} from './reconcile.mjs'
import {journey as agentWorkloadJourney} from './agent-workloads.mjs'
import {journey as reportScheduleJourney} from './report-schedules.mjs'
import {journey as financialReportJourney} from './financial-reports.mjs'
import {journey as trustJourney} from './trust.mjs'
import {journey as rulePackJourney} from './rule-packs.mjs'
import {journey as journalJourney} from './journal.mjs'
import {journey as householdJourney} from './households.mjs'
import {journey as moveChecklistJourney} from './move-checklists.mjs'
import {journey as roommateJourney} from './roommates.mjs'
import {journey as documentJourney,securityJourney as documentSecurityJourney} from './documents.mjs'
import {journey as portalJourney} from './portal.mjs'
import {journey as fieldEvidenceJourney} from './field-evidence.mjs'
import {journey as moveOutJourney} from './move-out.mjs'
import {journey as dispatchJourney,failedDispatchJourney} from './dispatch.mjs'
import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash,createHmac} from 'node:crypto'
import {journey as scenarioJourney} from './scenarios.mjs'
import {journey as leasingReportJourney} from './leasing-report.mjs'
import {journey as delinquencyJourney} from './delinquency.mjs'
import {leaseFields,journey as leaseJourney} from './leases.mjs'
import {journey as billsJourney} from './bills.mjs'
import {journey as appointmentJourney} from './appointments.mjs'
import {journey as emergencyJourney} from './emergencies.mjs'
import {journey as prospectJourney} from './prospects.mjs'
import {retentionJourney} from './retention.mjs'
import {journey as renewalJourney} from './renewals.mjs'
import {journey as siblingJourney} from './siblings.mjs'
import {journey as credentialJourney} from './credentials.mjs'
import {journey as customReportJourney} from './custom-reports.mjs'
import {journey as workflowJourney,scheduledJourney} from './workflows.mjs'
import {installation,tenancyInput} from './api/harness.mjs'
import {journey as migrationJourney} from './migration.mjs'
let h,member,admin,t,inspection,job,imported,compensated,archiveBefore,journalAfter
/** RFC 6238 code for a base32 key at now plus offset steps, as an authenticator app shows it. */
const totp=(key,offset=0)=>{let bits=0,v=0;const bytes=[];for(const ch of key){v=(v<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch);bits+=5;if(bits>=8){bytes.push((v>>>(bits-8))&255);bits-=8}}const msg=Buffer.alloc(8);msg.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)+offset));const h=createHmac('sha1',Buffer.from(bytes)).update(msg).digest(),o=h[19]&15;return String((h.readUInt32BE(o)&0x7fffffff)%1000000).padStart(6,'0')}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jz1sAAAAASUVORK5CYII=','base64')
before(async()=>{h=await installation();member=await h.invite('member','preparer@example.test');admin=await h.invite('admin','manager@example.test')})
after(async()=>{await h?.close()})
test(operatingRiskName,operatingRiskJourney)
test('OPS-004: owner-only metadata, redacted provider diagnostics, durable counts and inert restore',integrationHealthJourney)
test('PORTAL-005: approved repair communication, signed replies, arrival confirmation and opt-out survive restore',messageJourney)
test('PAY-003 and SAFE-006: hosted consent, provider receipts and durable interrupted-payment recovery',cardJourney)
test('PORT-006: sourced handover checklist revisions and linked make-ready tasks preserve separate leases',async()=>{await moveOutJourney();await moveChecklistJourney();await roommateJourney()})
test('WORK-006: approved email dispatch, technician progress, parts hold, missed visit and reassignment; WORK-007 staff-recorded field evidence bound to approved scope',async()=>{await dispatchJourney({inspect:async c=>{if(c.phase==='replacement-complete')await fieldEvidenceJourney(c)}});await failedDispatchJourney()})
test('OPS-003: persistent workflow templates run across restarts, escalate to a person and complete only on evidence',async()=>{await workflowJourney();await scheduledJourney()})
test('REPORT-005: typed custom fields, governed reports, frozen merges and hidden-field refusal',customReportJourney)
test('OPS-001: inherited resource names follow the unknown-name public response for a signed-in member',async()=>{
 // V1 reads use GET. POST to that read-only door keeps its existing method refusal;
 // inherited command names sent to the mutation door remain unknown commands.
 const unknown=await h.request('/api/v1/unknown-resource',{as:member}),expected=await unknown.text()
 assert.equal(unknown.status,404)
 assert.ok(expected===JSON.stringify({ok:false,error:'not_found',message:'Unknown resource.'}),'the unknown resource response contains only the public error')
 for(const name of ['constructor','__proto__']){
  const response=await h.request('/api/v1/'+name,{as:member}),body=await response.text()
  assert.equal(response.status,404,name+' is an unknown resource')
  assert.ok(body===(name==='constructor'?expected:'Not found'),'only the standard unknown-name response is returned')
  const post=await h.request('/api/v1/'+name,{method:'POST',as:member,body:{}})
  assert.equal(post.status,name==='constructor'?405:404,'the resource door retains its method/path refusal')
  const command=await h.request('/api/commands',{method:'POST',as:member,body:{command:name}}),answer=await command.text()
  assert.equal(command.status,404,'an inherited command name is unknown')
  assert.ok(answer===JSON.stringify({ok:false,error:'unknown_command',message:'Unknown Terrace command.'}),'the error contains only the public unknown-command response')
 }
 const registered=await h.request('/api/v1/leases',{as:member})
 assert.equal(registered.status,200,'a registered resource still works')
 let data;try{data=await registered.json()}catch{assert.fail('the registered resource returns JSON')}
 assert.ok(Array.isArray(data.data),'the registered resource returns its collection')
})
test('ROLE-001: ordinary sign-in, staff roles by responsibility across assigned portfolios, CSRF and revocation',async()=>{
 assert.equal((await h.request('/api/state',{as:''})).status,401)
 assert.equal((await h.request('/api/commands',{method:'POST',body:{command:'tenancy.create',...tenancyInput},originHeader:'https://elsewhere.test'})).status,403)
 for(const command of ['tenancy.create','rent.charge','rent.receipt','rent.adjust','proposal.approve','proposal.reject','inspection.create','inspection.photo','inspection.complete','maintenance.approve','maintenance.sent','import.preview','import.apply','import.undo','import.journal','import.compensation.preview','import.compensate','tenancy.erase','data.restore','company.save','entity.add','account.add','tenancy.timezone','asset.add','asset.replace','vendor.add','vendor.update','maintenance.reassign','maintenance.exception','schedule.add','schedule.defer','schedule.run','term.add','term.amend','charges.preview','charges.post','portfolio.add','property.add','unit.add','unit.update','tenancy.end','tenancy.transfer','turnover.open','turnover.task.update','turnover.task.check','turnover.publish','household.add','household.leave','household.move'])await h.command(command,{}, {as:member,status:403})
 assert.equal((await h.request('/api/backup',{as:member})).status,403)
 t=await h.command('tenancy.create',tenancyInput,{as:admin})
 const listing=await h.request('/app'),listHtml=await listing.text()
 assert.equal(listing.status,200)
 const tenancyHref=listHtml.match(new RegExp('href="(/app\\?tab=tenancy&amp;tenancy='+t.id+')"'))?.[1]
 assert.ok(tenancyHref,'the tenancy row opens its detail route')
 const detail=await h.request(tenancyHref.replaceAll('&amp;','&')),detailHtml=await detail.text()
 assert.equal(detail.status,200)
 assert.ok(detailHtml.includes('name="tenancyId" value="'+t.id+'"'),'detail actions keep the selected tenancy')
 assert.ok(detailHtml.includes('name="command" value="renewal.prepare"'),'the existing renewal flow is reachable from the list')
 const people=await(await h.request('/auth/operators')).json(),m=people.find(x=>x.email==='manager@example.test')
 assert.ok(m)
 assert.equal((await h.request('/auth/operator/status',{method:'POST',body:{operatorId:m.id,status:'inactive'}})).status,200)
 assert.equal((await h.request('/api/state',{as:admin})).status,401)
 // ROLE-001: staff rights by responsibility. Three portfolios; every staff role is assigned North and South only.
 const r=await installation()
 try {
  const place=async(name,unit)=>{const f=await r.command('portfolio.add',{name}),p=await r.command('property.add',{portfolioId:f.id,name:name+' House',address:`${unit} ${name} Road, Oakland, CA 94607`,kind:'duplex',timeZone:'America/Los_Angeles'}),u=await r.command('unit.add',{propertyId:p.id,identifier:'A',bedrooms:'2',bathrooms:'1'});return {f,p,u,t:await r.command('tenancy.create',{...tenancyInput,unitId:u.id,tenantEmail:name.toLowerCase()+'@example.test'})}}
  const north=await place('North','1'),south=await place('South','2'),west=await place('West','3'),loose=await r.command('tenancy.create',{...tenancyInput,tenantEmail:'no-unit@example.test'})
  const charge=await r.command('rent.charge',{tenancyId:west.t.id,dueDate:'2026-09-01',amount:'620.00',description:'September rent',reference:'WEST-SEP'})
  // SAFE-001: access and bank changes need a fresh email-link proof first, and never cross-site.
  await r.command('operator.invite',{displayName:'x',email:'early@example.test',role:'member'},{status:403})
  await r.command('entity.add',{legalName:'North LLC',ein:'123456789'},{status:403})
  assert.equal((await r.request('/api/commands',{method:'POST',body:{command:'entity.add',legalName:'North LLC',ein:'123456789'},headers:{'sec-fetch-site':'cross-site'}})).status,403)
  await r.stepUp();await r.command('company.save',{name:'Bay Homes',timeZone:'America/Los_Angeles',officeEmail:'office@example.test',officePhone:'510-555-0100',officeAddress:'1 Main Street, Oakland, CA'});await r.command('entity.add',{legalName:'North LLC',ein:'123456789'})
  const staff={}
  for(const role of ['portfolio_manager','leasing','bookkeeper','accountant','maintenance_coordinator','member']){
   const email=role.replace('_','-')+'@example.test'
   await r.command('operator.invite',{displayName:role,email,role,['portfolio:'+north.f.id]:'1',['portfolio:'+south.f.id]:'1'})
   staff[role]=await r.accept(email)
   for(const command of ['import.compensation.preview','import.compensate'])await r.command(command,{}, {as:staff[role],status:403})
  }
  const as=role=>({as:staff[role]}),get=(role,path)=>r.request(path,as(role))
  // Out of scope answers 404 on every door: the West tenancy, its page, state, statement, rent roll and the unit-less tenancy.
  for(const role of Object.keys(staff)){
   const s=await(await get(role,'/api/state')).json(),ids=s.tenancies.map(x=>x.id).sort()
   assert.deepEqual(ids,[north.t.id,south.t.id].sort(),role+' lists only its two portfolios')
   assert.deepEqual(s.portfolios.map(f=>f.name).sort(),['North','South'])
   assert.equal((await get(role,'/api/state?tenancy='+west.t.id)).status,404)
   assert.equal((await get(role,'/api/state?tenancy='+loose.id)).status,404)
   assert.equal((await get(role,'/app?tab=tenancy&tenancy='+west.t.id)).status,404)
   assert.ok(!(await(await get(role,'/app?tab=properties')).text()).includes('West House'))
  }
  for(const role of ['portfolio_manager','bookkeeper','accountant']){
   assert.equal((await get(role,`/api/statement?tenancyId=${west.t.id}&from=2026-09-01&to=2026-09-30`)).status,404,role+' cannot download another property statement')
   const roll=await(await get(role,'/api/rent-roll?asOf=2026-09-15&format=csv')).text();assert.ok(roll.includes('North')&&roll.includes('South')&&!roll.includes('West')&&!roll.includes('no-unit'),role+' rent roll covers its portfolios')
   assert.ok(!JSON.stringify(await(await get(role,'/api/collections?month=2026-09')).json()).includes('WEST-SEP'))
  }
  await r.command('rent.receipt',{chargeId:charge.id,amount:'1.00',receivedDate:'2026-09-02',reference:'WEST-1'},{...as('bookkeeper'),status:404})
  await r.command('maintenance.prepare',{tenancyId:west.t.id,title:'Gutter',tradeName:'Any Trade',tradeEmail:'trade@example.test',dueDate:'2026-10-22',estimate:'100.00'},{...as('maintenance_coordinator'),status:404})
  await r.command('household.add',{tenancyId:west.t.id,role:'occupant',name:'Lee'},{...as('leasing'),status:404})
  const gutters=await r.command('vendor.add',{name:'West Gutters',email:'gutters@example.test',phone:'510-555-0150',specialties:'general',serviceAreas:'Oakland',w9:'received',insuranceExpires:'2036-12-31',availability:'Weekdays',rate:'80.00',standing:'approved'})
  const westSchedule=await r.command('schedule.add',{tenancyId:west.t.id,title:'Gutter clean',trade:'general',vendorId:gutters.id,intervalMonths:'12',firstDue:'2026-11-01',budget:'60.00'})
  for(const role of ['portfolio_manager','maintenance_coordinator'])await r.command('schedule.defer',{scheduleId:westSchedule.id,dueDate:'2026-11-01',deferTo:'2027-02-01',reason:'Resident away'},{...as(role),status:404})
  // In role: each role works in both assigned portfolios.
  const pm=await r.command('tenancy.create',{...tenancyInput,unitId:south.u.id,tenantEmail:'pm-made@example.test',startDate:'2037-01-01',endDate:'2037-12-31'},as('portfolio_manager'))
  await r.command('tenancy.create',{...tenancyInput,tenantEmail:'pm-loose@example.test'},{...as('portfolio_manager'),status:403})
  await r.command('household.add',{tenancyId:north.t.id,role:'occupant',name:'Jo Park'},as('leasing'))
  await r.command('household.add',{tenancyId:pm.id,role:'occupant',name:'Kai Park'},as('leasing'))
  const sc=await r.command('rent.charge',{tenancyId:south.t.id,dueDate:'2026-09-01',amount:'620.00',description:'September rent',reference:'SOUTH-SEP'},as('bookkeeper'))
  await r.command('rent.receipt',{chargeId:sc.id,amount:'620.00',receivedDate:'2026-09-02',reference:'SOUTH-1'},as('bookkeeper'))
  assert.equal((await get('accountant',`/api/statement?tenancyId=${south.t.id}&from=2026-09-01&to=2026-09-30`)).status,200)
  assert.equal((await get('accountant','/api/rent-roll?asOf=2026-09-15&format=xlsx')).status,200)
  const fix=await r.command('maintenance.prepare',{tenancyId:north.t.id,title:'Porch light',tradeName:'Bright Electric',tradeEmail:'bright@example.test',dueDate:'2026-10-22',estimate:'90.00'},as('maintenance_coordinator'))
  await r.command('inspection.create',{tenancyId:south.t.id,date:'2026-09-20',notes:'Move-in condition'},as('maintenance_coordinator'))
  await r.command('renewal.prepare',{tenancyId:south.t.id,endDate:'2027-12-31',rent:'650.00',source:'Lease page 2'},as('member'))
  // Out of role answers 403: leasing posts no money and reads no ledger; bookkeepers change no access; coordinators approve no spend; accountants post nothing.
  await r.command('rent.receipt',{chargeId:sc.id,amount:'1.00',receivedDate:'2026-09-03',reference:'SOUTH-2'},{...as('leasing'),status:403})
  await r.command('charges.post',{month:'2026-10'},{...as('leasing'),status:403})
  assert.equal((await get('leasing',`/api/statement?tenancyId=${south.t.id}&from=2026-09-01&to=2026-09-30`)).status,403)
  assert.equal((await get('leasing','/app?tab=ledger&tenancy='+south.t.id)).status,403)
  const seen=await(await get('leasing','/api/state?tenancy='+south.t.id)).json();assert.equal(seen.ledger,undefined);assert.equal(seen.household.balanceCents,null);assert.deepEqual(seen.accounts,[])
  for(const [command,body] of [['operator.invite',{displayName:'x',email:'x@example.test',role:'member'}],['operator.role',{operatorId:'x',role:'member'}],['operator.status',{operatorId:'x',status:'inactive'}]])await r.command(command,body,{...as('bookkeeper'),status:403})
  assert.equal((await r.request('/auth/invite',{method:'POST',body:{email:'y@example.test',displayName:'y',role:'member'},...as('portfolio_manager')})).status,403,'Base invitation door is owner-only')
  await r.command('maintenance.approve',{tenancyId:north.t.id,jobId:fix.id,version:1},{...as('maintenance_coordinator'),status:403})
  await r.command('rent.charge',{tenancyId:north.t.id,dueDate:'2026-09-01',amount:'1.00',description:'x',reference:'AC-1'},{...as('accountant'),status:403})
  await r.command('company.save',{name:'Co',timeZone:'America/New_York',officeEmail:'o@example.test',officePhone:'1',officeAddress:'1 Main'},{...as('portfolio_manager'),status:403})
  await r.command('proposal.approve',{proposalId:'none'},{...as('member'),status:403})
  // The owner's role change applies at once and is recorded; an admin invited through Base becomes a portfolio manager over every portfolio.
  const people=await(await r.request('/auth/operators')).json(),id=email=>people.find(x=>x.email===email).id
  await r.command('operator.role',{operatorId:id('bookkeeper@example.test'),role:'leasing',['portfolio:'+north.f.id]:'1'})
  await r.command('rent.charge',{tenancyId:north.t.id,dueDate:'2026-09-01',amount:'1.00',description:'x',reference:'BK-1'},{...as('bookkeeper'),status:403})
  assert.equal((await get('bookkeeper','/api/state?tenancy='+south.t.id)).status,404)
  assert.ok((await(await r.request('/app?tab=settings')).text()).includes('to Leasing'))
  await r.command('operator.role',{operatorId:id('portfolio-manager@example.test'),role:'member',allPortfolios:'1'})
  assert.equal((await get('portfolio_manager','/api/state')).status,401,'a change of sign-in tier ends the session')
  const admin=await r.invite('admin','old-admin@example.test'),wide=await(await r.request('/api/state',{as:admin})).json()
  assert.equal(wide.actor.staffRole,'portfolio_manager');assert.equal(wide.tenancies.length,5)
  // SAFE-002: a lease change, approved work and a correction leave attributable history (role and role version at the time, source, outcome) with sensitive reads in it; the accountant reads and exports it within their portfolios; nobody edits or deletes it.
  const renewal=(await(await r.request('/api/state?tenancy='+south.t.id)).json()).proposals.find(x=>x.kind==='renewal'&&x.state==='pending')
  await r.command('proposal.approve',{proposalId:renewal.id})
  await r.command('maintenance.exception',{jobId:fix.id,reason:'Owner-chosen electrician, licence checked by phone'})
  await r.command('maintenance.approve',{jobId:fix.id,version:(await(await r.request('/api/state?tenancy='+north.t.id)).json()).work.jobs.find(j=>j.id===fix.id).version})
  const fee=await r.command('rent.charge',{tenancyId:north.t.id,dueDate:'2026-09-05',amount:'100.00',description:'Key replacement',reference:'NORTH-KEY'})
  await r.command('rent.adjust',{chargeId:fee.id,amount:'20.00',reason:'Agreed discount for the second key'})
  const trail=(await(await get('accountant','/api/history')).json()).rows,find=(action,subject)=>trail.find(x=>x.action===action&&(!subject||x.subject===subject))
  assert.deepEqual(['actorName','policy','tenancyId','source','outcome'].map(k=>find('renewal.prepare')[k]),['member','member v1',south.t.id,'Lease page 2','recorded'])
  assert.deepEqual(['policy','tenancyId','outcome'].map(k=>find('proposal.approve',renewal.id)[k]),['owner',south.t.id,'recorded'])
  assert.deepEqual(['policy','source'].map(k=>find('rent.receipt')[k]),['bookkeeper v1','SOUTH-1'],'the role and version the bookkeeper acted under before the owner changed it')
  assert.deepEqual(['tenancyId','source'].map(k=>find('maintenance.exception')[k]),[north.t.id,'Owner-chosen electrician, licence checked by phone']);assert.ok(find('maintenance.approve',fix.id))
  assert.equal(find('rent.adjust').source,'Agreed discount for the second key')
  assert.deepEqual(['actorName','outcome','tenancyId'].map(k=>find('read:statement')[k]),['accountant','read',south.t.id],'a statement download is recorded')
  assert.ok(!trail.some(x=>x.tenancyId===west.t.id||x.tenancyId===loose.id),'history about other portfolios stays out')
  const exported=await(await get('accountant','/api/history?format=csv')).text();assert.ok(exported.includes('Lease page 2')&&exported.includes('bookkeeper v1'))
  const exportRow=(await(await r.request('/api/history')).json()).rows.find(x=>x.action==='export:history');assert.deepEqual([exportRow.actorName,exportRow.outcome],['accountant','exported'],'an export is itself recorded')
  for(const role of ['member','leasing','maintenance_coordinator'])assert.equal((await get(role,'/api/history')).status,403,role)
  const db=await r.mf.getD1Database('DB')
  await assert.rejects(db.prepare("UPDATE tt_receipts SET amount_cents=1 WHERE reference='SOUTH-1'").run(),/never edited/);await assert.rejects(db.prepare("DELETE FROM tt_receipts WHERE reference='SOUTH-1'").run(),/never deleted/)
  await assert.rejects(db.prepare("UPDATE tt_charges SET amount_cents=1 WHERE reference='NORTH-KEY'").run(),/never edited/);await assert.rejects(db.prepare("DELETE FROM tt_adjustments").run(),/never deleted/)
  await assert.rejects(db.prepare("UPDATE tt_audit SET actor='someone'").run(),/never edited/);await assert.rejects(db.prepare('DELETE FROM tt_audit').run(),/never deleted/)
  // SAFE-001: signed out, every private door refuses.
  for(const path of ['/api/state','/api/commands','/api/backup','/api/rent-roll?asOf=2026-09-15','/api/collections?month=2026-09',`/api/statement?tenancyId=${north.t.id}&from=2026-09-01&to=2026-09-30`,'/api/owner-statement?ownerId=x&from=2026-09-01&to=2026-09-30','/api/inspections/photos/x','/api/maintenance/x/packet'])assert.equal((await r.request(path,{as:''})).status,401,path)
  assert.equal((await r.request('/api/commands',{method:'POST',as:'',body:{command:'rent.charge'}})).status,401)
  for(const tab of ['tenancy','ledger','work','properties','settings','security','import'])assert.equal((await r.request('/app?tab='+tab,{as:''})).status,303,tab)
  // A confirmed authenticator gates each new sign-in until a code passes; codes never replay; recovery codes work once.
  const key=(await r.command('factor.start',{},as('accountant'))).secret,first=totp(key)
  const {codes}=await r.command('factor.confirm',{code:first},as('accountant'));assert.equal(codes.length,10)
  assert.equal((await get('accountant','/api/state')).status,200,'the sign-in that confirmed has passed')
  const again=await r.signIn('accountant@example.test')
  assert.equal((await r.request('/api/state',{as:again})).status,403)
  assert.equal((await r.request('/api/rent-roll?asOf=2026-09-15&format=csv',{as:again})).status,403)
  assert.ok((await(await r.request('/app?tab=ledger',{as:again})).text()).includes('Enter the 6-digit code'),'every page shows the second-factor step')
  await r.command('factor.verify',{code:first},{as:again,status:400})
  await r.command('factor.verify',{code:codes[0]},{as:again});assert.equal((await r.request('/api/state',{as:again})).status,200)
  await r.command('factor.verify',{code:codes[0]},{as:await r.signIn('accountant@example.test'),status:400})
  // The owner requires a second factor for everyone (after passing their own); the member must enrol before anything else.
  await r.command('factor.require',{required:'on'},{status:409})
  const ownerKey=(await r.command('factor.start',{})).secret;await r.command('factor.confirm',{code:totp(ownerKey)});await r.command('factor.require',{required:'on'})
  assert.equal((await get('member','/api/state')).status,403);await r.command('renewal.prepare',{tenancyId:south.t.id,endDate:'2027-12-31',rent:'650.00',source:'Lease page 2'},{...as('member'),status:403})
  const memberKey=(await r.command('factor.start',{},as('member'))).secret;await r.command('factor.confirm',{code:totp(memberKey)},as('member'))
  assert.equal((await get('member','/api/state')).status,200)
  const ownerAgain=await r.signIn('owner@example.test')
  for(const path of ['/auth/operators','/api/state'])assert.equal((await r.request(path,{as:ownerAgain})).status,403,path+' waits for the owner\u2019s second factor too')
  assert.equal((await r.request('/auth/invite',{method:'POST',as:ownerAgain,body:{email:'z@example.test',displayName:'z',role:'member'}})).status,403)
  const relink=()=>r.request('/auth/dependencies/relink',{method:'POST',as:ownerAgain,body:{issuer:'https://idp.example.test'}})
  assert.equal((await relink()).status,403,'changing the identity provider waits for the owner’s second factor too')
  await r.command('factor.verify',{code:totp(ownerKey,1)},{as:ownerAgain});assert.equal((await r.request('/auth/operators',{as:ownerAgain})).status,200)
  assert.equal((await relink()).status,200,'once passed, the owner can change the identity provider')
  await r.command('factor.reset',{operatorId:id('accountant@example.test')});assert.equal((await r.request('/api/state',{as:again})).status,403,'a reset authenticator must be set up again')
 } finally { await r.close() }
})
test('rent charges, external receipts and corrections preserve balances under races and duplicates; ACCT-001 balanced ledger; ACCT-011 month close',async()=>{
 await journalJourney()
 await h.command('rent.charge',{tenancyId:t.id,dueDate:'2026-09-01',amount:'1.234',description:'Rent',reference:'invalid'},{status:400})
 const charge=await h.command('rent.charge',{tenancyId:t.id,dueDate:'2026-09-01',amount:'620.00',description:'September rent',reference:'RENT-SEP-01'})
 await h.command('rent.receipt',{chargeId:charge.id,amount:'200.00',receivedDate:'2026-09-02',reference:'BANK-001'})
 await h.command('rent.receipt',{chargeId:charge.id,amount:'200.00',receivedDate:'2026-09-02',reference:'BANK-001'},{status:409})
 const results=await Promise.all(['BANK-002','BANK-003'].map(reference=>h.request('/api/commands',{method:'POST',body:{command:'rent.receipt',chargeId:charge.id,amount:'300.00',receivedDate:'2026-09-03',reference}})))
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
 await h.command('rent.adjust',{chargeId:charge.id,amount:'20.00',reason:'Agreed charge correction'})
 const state=await h.state(t.id);assert.equal(state.ledger.balanceCents,10000);assert.equal(state.ledger.arrearsCents,10000)
 const csv=await(await h.request(`/api/statement?tenancyId=${t.id}&from=2026-09-01&to=2026-09-30`)).text()
 assert.ok(csv.includes('620.00'));assert.ok(csv.includes('120.00'));assert.ok(csv.includes('BANK-001'))
 assert.equal((await h.request(`/api/statement?tenancyId=${t.id}&from=2026-09-01&to=2026-09-30`,{as:member})).status,403)
 // ACCT-011: close September on its checklist and exception queue, refuse backdated postings, keep an accountant's correction a proposal until a second person approves it, reopen with a reason and close a new version beside the superseded one.
 await h.stepUp()
 const staff={}
 for(const role of ['bookkeeper','accountant']){await h.command('operator.invite',{displayName:role,email:role+'@example.test',role,allPortfolios:'1'});staff[role]=await h.accept(role+'@example.test')}
 const bk={as:staff.bookkeeper},ac={as:staff.accountant},sep=async()=>(await h.request('/api/period-close?month=2026-09',ac)).json()
 let month=await sep();assert.equal(month.state,'open')
 assert.deepEqual(month.exceptions.openReceivables.map(r=>[r.reference,r.balance_cents]),[['RENT-SEP-01',10000]],'the unpaid charge is in the exception queue')
 await h.command('period.signoff',{month:'2099-01',item:'receipts'},{...bk,status:409})
 await h.command('period.signoff',{month:'2026-09',item:'receipts'},{...ac,status:403})
 await h.command('period.close',{month:'2026-09'},{...bk,status:409})
 for(const item of ['receipts','deposits','exceptions'])await h.command('period.signoff',{month:'2026-09',item,note:'Checked'},bk)
 const early=await h.command('correction.prepare',{tenancyId:t.id,kind:'charge',dueDate:'2026-09-30',amount:'15.00',description:'Water recovery',reference:'SEP-WATER',reason:'Water bill missed at month end'},ac)
 assert.equal((await h.command('period.close',{month:'2026-09'},{...bk,status:409})).error,'pending_corrections')
 await h.command('correction.reject',{correctionId:early.id,reason:'Bill not received yet'},bk)
 assert.equal((await h.command('period.close',{month:'2026-09'},bk)).version,1)
 assert.equal((await h.command('rent.charge',{tenancyId:t.id,dueDate:'2026-09-15',amount:'10.00',description:'Late',reference:'SEP-LATE'},{status:409})).error,'period_closed')
 assert.equal((await h.command('rent.receipt',{chargeId:charge.id,amount:'50.00',receivedDate:'2026-09-29',reference:'BANK-LATE'},{status:409})).error,'period_closed')
 const db=await h.mf.getD1Database('DB')
 await assert.rejects(db.prepare("INSERT INTO tt_receipts(id,charge_id,amount_cents,received_date,reference,created_at,currency) VALUES('direct',?,1,'2026-09-30','DIRECT','2026-10-01T00:00:00Z','USD')").bind(charge.id).run(),/period_closed/)
 await assert.rejects(db.prepare("UPDATE tt_period_closes SET statement='[]'").run(),/never edited/)
 const fix=await h.command('correction.prepare',{tenancyId:t.id,kind:'receipt',chargeId:charge.id,amount:'50.00',receivedDate:'2026-09-29',reference:'BANK-LATE',method:'ach',reason:'September deposit on the bank statement, not recorded'},ac)
 await h.command('correction.approve',{correctionId:fix.id},{...ac,status:403})
 assert.equal((await h.command('correction.approve',{correctionId:fix.id},{...bk,status:409})).error,'period_closed','nothing posts into a closed month')
 for(const as of [ac,{as:member}])await h.command('period.reopen',{month:'2026-09',reason:'Try'},{...as,status:403})
 await h.command('period.reopen',{month:'2026-09',reason:'Unrecorded September deposit BANK-LATE'},bk)
 const own=await h.command('correction.prepare',{tenancyId:t.id,kind:'charge',dueDate:'2026-09-30',amount:'5.00',description:'Key copy',reference:'SEP-KEY',reason:'Key copy fee'},bk)
 await h.command('correction.approve',{correctionId:own.id},{...bk,status:403});await h.command('correction.reject',{correctionId:own.id,reason:'Billed in October'})
 await h.command('correction.approve',{correctionId:fix.id},bk)
 for(const item of ['receipts','deposits','exceptions'])await h.command('period.signoff',{month:'2026-09',item},bk)
 assert.equal((await h.command('period.close',{month:'2026-09'},bk)).version,2)
 month=await sep();const [first,second]=month.versions
 assert.deepEqual([first.superseded,first.reopenReason,second.superseded,month.state],[true,'Unrecorded September deposit BANK-LATE',false,'closed'])
 assert.deepEqual([first.totals[0].receiptsCents,second.totals[0].receiptsCents],[50000,55000])
 assert.deepEqual(second.added.map(l=>[l.kind,l.reference,l.amountCents]),[['receipt','BANK-LATE',5000]]);assert.deepEqual(second.removed,[])
 assert.ok(first.lines.every(l=>second.lines.some(x=>JSON.stringify(x)===JSON.stringify(l))),'the original entries are unchanged in the new version')
 const old=await(await h.request('/api/period-close?month=2026-09&version=1&format=csv',ac)).text();assert.ok(old.includes('Superseded')&&old.includes('Unrecorded September deposit BANK-LATE'))
 const html=await(await h.request('/app?tab=close&month=2026-09',bk)).text();assert.ok(html.includes('Version 1 · superseded')&&html.includes('Version 2 · current close')&&html.includes('Reopen month'))
 // SAFE-002: each sign-off, close, reopening and correction is a history row with who acted under which role, and the reason given.
 const trail=(await(await h.request('/api/history',ac)).json()).rows,row=action=>trail.find(x=>x.action===action)
 assert.deepEqual(['actorName','policy','source','subject'].map(k=>row('period.reopen')[k]),['bookkeeper','bookkeeper v1','Unrecorded September deposit BANK-LATE','2026-09 v1'])
 assert.deepEqual(['actorName','subject'].map(k=>row('period.close')[k]),['bookkeeper','2026-09 v2']);assert.equal(trail.filter(x=>x.action==='period.signoff').length,6)
 assert.deepEqual([trail.find(x=>x.action==='correction.prepare'&&x.subject===fix.id).actorName,trail.find(x=>x.action==='correction.approve'&&x.subject===fix.id).actorName],['accountant','bookkeeper'])
})
test('PORT-005: signed lease versions and reviewed effective amendments, PAY-001 concessions across rent segments; member prepares renewal and arrears; human approval records actor and refuses stale terms; LEASE-005 prospects through duplicate review and stages; LEASE-012 renewal campaigns through signed activation',async()=>{
 const renewal=await h.command('renewal.prepare',{tenancyId:t.id,endDate:'2027-12-31',rent:'650.00',source:'Signed lease schedule page 2'},{as:member})
 const stale=await h.command('renewal.prepare',{tenancyId:t.id,endDate:'2027-06-30',rent:'630.00',source:'Earlier proposal'},{as:member})
 await h.command('proposal.approve',{proposalId:renewal.id},{as:member,status:403})
 await h.command('proposal.approve',{proposalId:renewal.id});await h.command('proposal.approve',{proposalId:stale.id},{status:409})
 const arrears=await h.command('arrears.prepare',{tenancyId:t.id,message:'Please confirm the remaining September rent.',followUpDate:'2026-10-20'},{as:member});await h.command('proposal.approve',{proposalId:arrears.id})
 const s=await h.state(t.id);assert.equal(s.tenancies.find(x=>x.id===t.id).rent_cents,65000);assert.ok(s.proposals.find(x=>x.id===renewal.id).approved_by)
 await leaseJourney()
 await prospectJourney()
 await renewalJourney()
})
test('photographed inspection, WORK-004 qualified vendor handoff, WORK-003 quotes and owner approval, WORK-008 resident completion checks, WORK-005 appointments, WORK-001 and BOUND-003 safety triage with on-call acknowledgement, the WORK-002 asset history and WORK-010 recurring work retain exact evidence',async()=>{
 const riverFields={name:'River Plumbing',email:'trade@example.test',phone:'(510) 555-0111',specialties:'plumbing',serviceAreas:'Oakland, 94610',w9:'received',insuranceExpires:'2036-12-31',licenseNumber:'CSLB-1001',licenseExpires:'2036-12-31',availability:'Weekdays',rate:'95.00',standing:'preferred'}
 const river=await h.command('vendor.add',riverFields),bay=await h.command('vendor.add',{...riverFields,name:'Bay HVAC',email:'hvac@example.test',specialties:'hvac, appliance',licenseNumber:'',standing:'approved'})
 inspection=await h.command('inspection.create',{tenancyId:t.id,date:'2026-10-01',notes:'Kitchen tap drips.'})
 await h.command('inspection.complete',{inspectionId:inspection.id,notes:'Kitchen tap drips.'},{status:409})
 await h.formCommand('inspection.photo',{inspectionId:inspection.id,file:new File(['not an image'],'tap.png')},{status:400})
 const photo=await h.formCommand('inspection.photo',{inspectionId:inspection.id,file:new File([png],'tap.png',{type:'image/png'})})
 assert.equal(photo.sha256,createHash('sha256').update(png).digest('hex'))
 const image=await h.request('/api/inspections/photos/'+photo.photoId);assert.deepEqual(Buffer.from(await image.arrayBuffer()),png)
 await h.command('inspection.complete',{inspectionId:inspection.id,notes:'Kitchen tap drips; other inspected areas satisfactory.'})
 job=await h.command('maintenance.prepare',{tenancyId:t.id,title:'Repair kitchen tap',vendorId:river.id,trade:'plumbing',dueDate:'2026-10-22',estimate:'180.00'},{as:member});assert.deepEqual(job.issues,[])
 assert.equal((await h.request('/api/maintenance/'+job.id+'/packet')).status,409)
 await h.command('maintenance.approve',{jobId:job.id,version:1});await h.command('maintenance.approve',{jobId:job.id,version:1},{status:409})
 const packet=await(await h.request('/api/maintenance/'+job.id+'/packet')).text();assert.ok(packet.includes('To: trade@example.test'))
 await h.command('maintenance.sent',{jobId:job.id,version:2,reference:'Message in external Sent folder / trade handoff 401'})
 const s=await h.state(t.id);assert.equal(s.work.inspections[0].state,'completed');assert.equal(s.work.jobs[0].state,'sent');assert.ok(s.work.jobs[0].approval_sha256)
 // WORK-004: choose a plumber by area and insurance; expired coverage on reassignment is held until a manager documents an exception.
 const north=await h.command('vendor.add',{...riverFields,name:'North Bay Plumbing',email:'north@example.test',serviceAreas:'Petaluma, 94952',licenseNumber:'',standing:'approved'})
 const qualified=(await h.state(t.id)).work.vendors.filter(v=>v.specialties.includes('plumbing')&&!v.issues.length).map(v=>v.id)
 assert.deepEqual(qualified,[river.id],'only the insured plumber serving Oakland qualifies')
 const leak=await h.command('maintenance.prepare',{tenancyId:t.id,title:'Bathroom leak',vendorId:river.id,trade:'plumbing',dueDate:'2026-12-01',estimate:'150.00'},{as:member});assert.deepEqual(leak.issues,[])
 await h.command('vendor.update',{...riverFields,vendorId:river.id,insuranceExpires:'2026-11-30'})
 assert.deepEqual((await h.command('maintenance.reassign',{jobId:leak.id,vendorId:north.id})).issues,['Does not serve this property'])
 assert.deepEqual((await h.command('maintenance.reassign',{jobId:leak.id,vendorId:river.id})).issues,['Insurance expires 2026-11-30, before the due date'])
 const held=await h.command('maintenance.approve',{jobId:leak.id,version:3},{status:409});assert.match(held.message,/^Held: Insurance expires 2026-11-30, before the due date/)
 await h.command('maintenance.exception',{jobId:leak.id,reason:'Renewed certificate seen by phone'},{as:member,status:403})
 await h.command('maintenance.exception',{jobId:leak.id,reason:'Renewed certificate seen by phone; owner agreed to proceed'})
 await h.command('maintenance.approve',{jobId:leak.id,version:3})
 const approved=JSON.parse((await h.state(t.id)).work.jobs.find(j=>j.id===leak.id).approval_snapshot)
 assert.deepEqual([approved.vendorId,approved.qualificationIssues,approved.qualificationException.reason],[river.id,['Insurance expires 2026-11-30, before the due date'],'Renewed certificate seen by phone; owner agreed to proceed'])
 const unlisted=await h.command('maintenance.prepare',{tenancyId:t.id,title:'Gutter clean',tradeName:'Any Gutters',tradeEmail:'gutters@example.test',dueDate:'2026-12-02',estimate:'80.00'},{as:member})
 assert.deepEqual(unlisted.issues,['Not in the vendor directory']);await h.command('maintenance.approve',{jobId:unlisted.id,version:1},{status:409})
 const board=await(await h.request('/app?tab=work&tenancy='+t.id)).text()
 for(const text of ['Held: Not in the vendor directory','Proceeding under a documented exception: Insurance expires 2026-11-30, before the due date','Renewed certificate seen by phone; owner agreed to proceed','For this property today: Does not serve this property'])assert.ok(board.includes(text),text)
 // WORK-003: two comparable quotes, an owner decision above the spending limit, then a changed scope reopens approval and blocks handoff.
 const manager=await h.invite('admin','work-manager@example.test')
 await h.command('work.limits',{tenancyId:t.id,limit:'500.00',budget:'5000.00'},{as:member,status:403})
 await h.command('work.limits',{tenancyId:t.id,limit:'500.00',budget:'5000.00'})
 const delta=await h.command('vendor.add',{...riverFields,name:'Delta Plumbing',email:'delta@example.test',licenseNumber:'',standing:'approved'})
 const heater=await h.command('maintenance.prepare',{tenancyId:t.id,title:'Replace water heater',vendorId:river.id,trade:'plumbing',dueDate:'2026-10-28',estimate:'900.00'},{as:member})
 const quoteA=await h.command('quote.add',{jobId:heater.id,vendorId:river.id,scope:'50-gallon gas heater, haul away old',availableDate:'2026-10-24',amount:'1100.00',tax:'99.00'},{as:member})
 const quoteB=await h.command('quote.add',{jobId:heater.id,vendorId:delta.id,scope:'50-gallon gas heater, haul away old',availableDate:'2026-10-27',amount:'950.00',tax:'85.50'},{as:member})
 assert.deepEqual([quoteA.totalCents,quoteB.totalCents],[119900,103550])
 const compared=(await h.state(t.id)).work.quotes.filter(q=>q.job_id===heater.id).map(q=>[q.vendor_name,q.available_date,q.amount_cents,q.tax_cents])
 assert.deepEqual(compared,[['Delta Plumbing','2026-10-27',95000,8550],['River Plumbing','2026-10-24',110000,9900]],'quotes compare by total with scope, availability and tax')
 assert.deepEqual((await h.command('quote.select',{jobId:heater.id,version:1,quoteId:quoteB.id},{as:member})).issues,[])
 const overLimit=await h.command('maintenance.approve',{jobId:heater.id,version:2},{status:409})
 assert.match(overLimit.message,/^Needs the owner’s decision: above the owner’s \$500\.00 per-job limit/)
 const ownerDecision={jobId:heater.id,version:2,decision:'approved',source:'email',reference:'Owner email 19 Oct: approve Delta $1,035.50'}
 await h.command('maintenance.owner',ownerDecision,{as:member,status:403})
 assert.match((await h.command('maintenance.owner',ownerDecision,{as:manager})).notice,/^Owner’s decision \(approved\) recorded by staff for the owner, from email\. Terrace did not contact the owner\./)
 await h.command('maintenance.approve',{jobId:heater.id,version:2},{as:manager})
 const ownerApproved=JSON.parse((await h.state(t.id)).work.jobs.find(j=>j.id===heater.id).approval_snapshot)
 assert.deepEqual([ownerApproved.vendorId,ownerApproved.estimateCents,ownerApproved.quoteId,ownerApproved.ownerDecision.label,ownerApproved.ownerDecision.reference],[delta.id,103550,quoteB.id,'recorded by staff for the owner',ownerDecision.reference])
 assert.ok((await(await h.request('/api/maintenance/'+heater.id+'/packet')).text()).includes('To: delta@example.test'))
 assert.match((await h.command('maintenance.revise',{jobId:heater.id,version:3,scope:'50-gallon gas heater plus a new expansion tank'},{as:member})).notice,/^Changed after approval: authorization reopened/)
 const reopenedJob=(await h.state(t.id)).work.jobs.find(j=>j.id===heater.id);assert.deepEqual([reopenedJob.state,reopenedJob.version,reopenedJob.approval_snapshot],['pending',4,null])
 await h.command('maintenance.sent',{jobId:heater.id,version:4,reference:'Emailed Delta'},{status:409})
 assert.equal((await h.request('/api/maintenance/'+heater.id+'/packet')).status,409,'no packet for unapproved terms')
 assert.match((await h.command('maintenance.approve',{jobId:heater.id,version:4},{status:409})).message,/^Needs the owner’s decision/,'the owner approved the earlier terms, not these')
 const heaterBoard=await(await h.request('/app?tab=work&tenancy='+t.id)).text()
 for(const text of ['Delta Plumbing <span class="pill paid">lowest</span> <span class="pill">selected</span>','Needs the owner’s decision: above the owner’s $500.00 per-job limit','Earlier approval of version 2 no longer applies: the terms changed.','Owner’s per-job limit $500.00 · yearly maintenance budget $5,000.00'])assert.ok(heaterBoard.includes(text),text)
 await h.command('maintenance.owner',{...ownerDecision,version:4,source:'call',reference:'Call with owner 19 Oct 14:10: tank approved'})
 await h.command('maintenance.approve',{jobId:heater.id,version:4});await h.command('maintenance.sent',{jobId:heater.id,version:5,reference:'Emailed Delta revised scope'})
 // Within the limit, the yearly budget decides: 2026 approved spend $1,365.50, so $200.00 exceeds a $1,500.00 budget and $100.00 does not.
 await h.command('work.limits',{tenancyId:t.id,limit:'2000.00',budget:'1500.00'})
 const overBudget=await h.command('maintenance.prepare',{tenancyId:t.id,title:'Shower valve',vendorId:delta.id,trade:'plumbing',dueDate:'2026-11-02',estimate:'200.00'},{as:member})
 assert.match((await h.command('maintenance.approve',{jobId:overBudget.id,version:1},{status:409})).message,/over the owner’s 2026 maintenance budget of \$1,500\.00 \(\$1,365\.50 already approved\)/)
 const withinBudget=await h.command('maintenance.prepare',{tenancyId:t.id,title:'Toilet flapper',vendorId:delta.id,trade:'plumbing',dueDate:'2026-11-02',estimate:'100.00'},{as:member})
 await h.command('maintenance.owner',{...ownerDecision,jobId:withinBudget.id,version:1},{status:409})
 await h.command('maintenance.approve',{jobId:withinBudget.id,version:1})
 await h.command('work.limits',{tenancyId:t.id,limit:'10000.00'})
 // WORK-008: the vendor reports the tap fixed, the resident says it still leaks and the job reopens; after a return visit the resident confirms. Both attempts and the resolution are kept.
 await h.command('completion.record',{jobId:withinBudget.id,completedDate:'2026-11-02',summary:'Done',reference:'x'},{as:member,status:409})
 await h.command('completion.check',{jobId:job.id,outcome:'confirmed'},{as:member,status:409})
 assert.match((await h.command('completion.record',{jobId:job.id,completedDate:'2026-10-22',summary:'Replaced the tap cartridge',reference:'River Plumbing email 22 Oct with two photos'},{as:member})).notice,/Terrace has not contacted them\.$/)
 await h.command('completion.record',{jobId:job.id,completedDate:'2026-10-23',summary:'Again',reference:'x'},{as:member,status:409})
 assert.equal((await h.command('completion.check',{jobId:job.id,outcome:'no_response',note:'Left a voicemail 23 Oct'},{as:member})).resolution,'awaiting_check','no response is not a confirmation')
 assert.equal((await h.command('completion.check',{jobId:job.id,outcome:'unresolved',note:'Tap still leaks at the base'},{as:member})).resolution,'reopened')
 await h.command('completion.check',{jobId:job.id,outcome:'confirmed'},{as:member,status:409})
 await h.command('completion.record',{jobId:job.id,completedDate:'2026-10-27',summary:'Replaced the base seal',reference:'River Plumbing email 27 Oct'},{as:member,status:400})
 await h.command('completion.record',{jobId:job.id,completedDate:'2026-10-27',summary:'Replaced the base seal',reference:'River Plumbing email 27 Oct',callback:'warranty'},{as:member})
 assert.equal((await h.command('completion.check',{jobId:job.id,outcome:'confirmed',note:'All dry.',satisfaction:'5'},{as:member})).resolution,'resolved')
 const checked=(await h.state(t.id)).work
 assert.deepEqual(checked.attempts.filter(a=>a.job_id===job.id).map(a=>[a.attempt,a.summary,a.callback]),[[1,'Replaced the tap cartridge',null],[2,'Replaced the base seal','warranty']])
 assert.deepEqual(checked.checks.filter(r=>r.job_id===job.id).map(r=>[r.outcome,r.note,r.label]),[['no_response','Left a voicemail 23 Oct','no response, recorded by staff, resident not contacted by Terrace'],['unresolved','Tap still leaks at the base','not resolved, recorded by staff, resident not contacted by Terrace'],['confirmed','All dry.','confirmed by staff, resident not contacted by Terrace']])
 assert.deepEqual([checked.jobs.find(j=>j.id===job.id).resolution,checked.callbacks.filter(x=>x.jobId===job.id).map(x=>x.kind)],['resolved',['warranty']])
 // A recurring issue reopens resolved work; only an owner or admin closes without the resident's confirmation, with a reason, and a safety concern stays listed.
 assert.equal((await h.command('completion.check',{jobId:job.id,outcome:'unresolved',note:'Drip is back a week later'},{as:member})).resolution,'reopened')
 await h.command('completion.record',{jobId:heater.id,completedDate:'2026-10-28',summary:'Heater and tank installed',reference:'Delta invoice email 28 Oct'},{as:member})
 await h.command('completion.check',{jobId:heater.id,outcome:'no_response',note:'No answer to two calls',safetyConcern:'Resident earlier reported a gas smell'},{as:member})
 await h.command('completion.close',{jobId:heater.id,reason:'Vendor inspected'},{as:member,status:403})
 await h.command('completion.close',{jobId:heater.id},{status:400})
 await h.command('completion.close',{jobId:heater.id,reason:'Gas company safety check passed 29 Oct; resident unreachable'})
 await h.command('completion.close',{jobId:heater.id,reason:'again'},{status:409})
 const checkBoard=await(await h.request('/app?tab=work&tenancy='+t.id)).text()
 for(const text of ['Reopened · return visit needed','Return visit · warranty callback','Resident reported not resolved: Tap still leaks at the base','Resident confirmed resolved: All dry. · satisfaction 5 of 5 <span class="muted">(confirmed by staff, resident not contacted by Terrace','Closed without the resident’s confirmation','Gas company safety check passed 29 Oct; resident unreachable','Unresolved safety concern: Resident earlier reported a gas smell'])assert.ok(checkBoard.includes(text),text)
 // WORK-002: an HVAC asset with its warranty, manual and replacement plan; a repair under warranty; a replacement that keeps the old asset; an owner-paid repair on the new one.
 const hvac=await h.command('asset.add',{tenancyId:t.id,kind:'HVAC furnace',location:'Hall closet',make:'Carrier',model:'59SC5',serial:'CR-2291',installedDate:'2024-05-01',warrantyProvider:'Carrier Warranty Services',warrantyEnds:'2036-04-30',manual:'https://example.test/manuals/59sc5.pdf',replaceBy:'2039-05-01',replacementCost:'6200.00'})
 await h.command('asset.add',{tenancyId:t.id,kind:'Water heater',location:'Garage',make:'Rheem',model:'XE50',serial:'RH-1',installedDate:'2025-01-01',warrantyProvider:'Rheem'},{status:400})
 const repair=await h.command('maintenance.prepare',{tenancyId:t.id,title:'Furnace igniter repair',vendorId:bay.id,trade:'hvac',dueDate:'2026-11-03',estimate:'240.00',assetId:hvac.id},{as:member})
 await h.command('maintenance.approve',{jobId:repair.id,version:1})
 const swap={assetId:hvac.id,kind:'HVAC furnace',location:'Hall closet',make:'Lennox',model:'ML180',serial:'LX-0042',installedDate:'2026-11-10',manual:'Binder in the owner office'}
 const replacement=await h.command('asset.replace',swap);await h.command('asset.replace',swap,{status:409})
 await h.command('maintenance.prepare',{tenancyId:t.id,title:'Old furnace',vendorId:bay.id,trade:'hvac',dueDate:'2026-11-12',estimate:'50.00',assetId:hvac.id},{as:member,status:409})
 const service=await h.command('maintenance.prepare',{tenancyId:t.id,title:'Thermostat wiring',vendorId:bay.id,trade:'hvac',dueDate:'2026-11-20',estimate:'95.50',assetId:replacement.id},{as:member})
 await h.command('maintenance.approve',{jobId:service.id,version:1})
 const assets=(await h.state(t.id)).work.assets,old=assets.find(a=>a.id===hvac.id),fresh=assets.find(a=>a.id===replacement.id)
 assert.deepEqual([old.state,old.replaced_by,old.replaced_date,fresh.state,fresh.replaces],['replaced',fresh.id,'2026-11-10','in_service',old.id])
 assert.deepEqual(old.history.map(j=>[j.id,j.attribution,j.payer]),[[repair.id,'warranty','Carrier Warranty Services']]);assert.deepEqual([old.warrantyCostCents,old.ownerCostCents],[24000,0])
 assert.deepEqual(fresh.history.map(j=>[j.id,j.attribution,j.payer]),[[service.id,'owner',tenancyInput.ownerName]]);assert.deepEqual([fresh.warrantyCostCents,fresh.ownerCostCents],[0,9550])
 const page=await(await h.request('/app?tab=work&tenancy='+t.id)).text()
 for(const text of ['Replaced Nov 10, 2026','Carrier Warranty Services · active until Apr 30, 2036','https://example.test/manuals/59sc5.pdf','May 1, 2039 · $6,200.00','Furnace igniter repair · Bay HVAC · $240.00 approved estimate · under warranty: claim with Carrier Warranty Services','Thermostat wiring · Bay HVAC · $95.50 approved estimate · owner cost: '+tenancyInput.ownerName,'Owner $95.50 · under warranty $0.00'])assert.ok(page.includes(text),text)
 // WORK-010: annual HVAC service on the asset and quarterly safety work; defer one occurrence, replay the run, replace the asset.
 const today=(await h.state(t.id)).ledger.today,shift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*864e5).toISOString().slice(0,10)
 const safe=await h.command('vendor.add',{...riverFields,name:'Safe Homes Co',email:'safe@example.test',specialties:'general, electrical',licenseNumber:'',standing:'approved'})
 const annual=await h.command('schedule.add',{tenancyId:t.id,title:'Annual HVAC service',trade:'hvac',vendorId:bay.id,assetId:fresh.id,intervalMonths:'12',firstDue:shift(today,-380),budget:'180.00',leadDays:'30'})
 const quarterly=await h.command('schedule.add',{tenancyId:t.id,title:'Quarterly smoke alarm test',trade:'general',vendorId:safe.id,intervalMonths:'3',firstDue:shift(today,-100),budget:'60.00'})
 const schedule=async id=>(await h.state(t.id)).work.schedules.find(x=>x.id===id)
 const second=(await schedule(quarterly.id)).occurrences[1].dueDate;assert.ok(second<today)
 await h.command('schedule.defer',{scheduleId:quarterly.id,dueDate:shift(second,1),deferTo:shift(today,10),reason:'x'},{status:400})
 await h.command('schedule.defer',{scheduleId:quarterly.id,dueDate:second,deferTo:shift(today,10),reason:'Resident away; access from next week'})
 assert.deepEqual(await h.command('schedule.run',{}),{created:4,existing:0,notice:'Scheduler run: 4 new orders, 0 already ordered.'})
 assert.deepEqual((await h.command('schedule.run',{})).created,0,'a replayed run creates no order')
 const ordered=(await h.state(t.id)).work.jobs.filter(j=>j.occurrence_id)
 assert.equal(ordered.length,4);assert.equal(new Set(ordered.map(j=>j.occurrence_id)).size,4,'exactly one order per due occurrence')
 const [q,y]=[await schedule(quarterly.id),await schedule(annual.id)]
 assert.deepEqual(q.occurrences.slice(0,2).map(o=>[o.effectiveDate,!!o.jobId,o.overdue]),[[q.occurrences[0].dueDate,true,true],[shift(today,10),true,false]])
 assert.deepEqual(y.occurrences.slice(0,2).map(o=>[!!o.jobId,o.overdue]),[[true,true],[true,true]])
 assert.equal(ordered.find(j=>j.occurrence_id&&j.due_date===shift(today,10)).estimate_cents,6000)
 const first=ordered.find(j=>j.title==='Annual HVAC service'&&j.due_date===y.occurrences[0].dueDate)
 // ROLE-003: the owner ran the scheduler, so prepared this order; another manager approves it.
 await h.command('maintenance.approve',{jobId:first.id,version:1},{status:403});await h.command('maintenance.approve',{jobId:first.id,version:1},{as:manager});await h.command('maintenance.sent',{jobId:first.id,version:2,reference:'Emailed Bay HVAC'})
 assert.deepEqual((await schedule(annual.id)).overdue.map(o=>o.dueDate),[y.occurrences[1].dueDate],'a handed-off order clears its overdue exception')
 const newest=await h.command('asset.replace',{...swap,assetId:fresh.id,serial:'LX-0099',installedDate:'2027-01-15'})
 assert.equal((await schedule(annual.id)).asset_id,newest.id,'the schedule follows the replacement')
 assert.equal((await h.command('schedule.run',{})).created,0)
 const plan=await(await h.request('/app?tab=work&tenancy='+t.id)).text()
 assert.match(plan,/<strong>Overdue occurrences<\/strong><ul><li>Annual HVAC service · due [^<]+ · order pending, not yet handed off<\/li><li>Quarterly smoke alarm test · due [^<]+ · order pending, not yet handed off<\/li><\/ul>/)
 assert.ok(plan.includes('deferred to '+new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'}).format(new Date(shift(today,10)+'T00:00:00Z'))+': Resident away; access from next week'))
 // REPORT-004: the service report keeps the reopened tap and the heater closed without confirmation out of resolution time, traces durations and owner cost to records, and exports the unresolved queue.
 await h.command('work.limits',{tenancyId:t.id,limit:'10000.00',budget:'3000.00'})
 await h.command('maintenance.sent',{jobId:withinBudget.id,version:2,reference:'Emailed Delta flapper'});await h.command('completion.record',{jobId:withinBudget.id,completedDate:'2026-11-02',summary:'Flapper replaced',reference:'Delta email 2 Nov'},{as:member})
 const report=await(await h.request('/api/maintenance-report')).json(),reported=id=>report.rows.find(r=>r.jobId===id),tap=reported(job.id),boiler=reported(heater.id)
 assert.deepEqual([tap.status,tap.attempts,tap.callbacks,tap.resolutionHours,tap.confirmedAt,tap.vendor],['reopened',2,['warranty'],null,null,'River Plumbing'],'a reopened repair is not resolved')
 assert.deepEqual([boiler.status,boiler.label,boiler.resolutionHours,boiler.attempts],['closed','closed without the resident’s confirmation',null,1],'a closure without confirmation is not a resolution')
 const flapper=reported(withinBudget.id);assert.deepEqual([flapper.status,flapper.label,flapper.resolutionHours,flapper.firstCompletion],['awaiting_check','completion reported, resident not confirmed',null,'2026-11-02'],'a vendor completion report alone is not a resolution')
 for(const r of [tap,boiler]){assert.ok(r.firstApprovedAt&&r.handedOffAt);assert.equal(r.responseHours,Math.round((Date.parse(r.firstApprovedAt)-Date.parse(r.preparedAt))/360000)/10);assert.equal(r.handoffHours,Math.round((Date.parse(r.handedOffAt)-Date.parse(r.preparedAt))/360000)/10);assert.ok(r.missing.includes('booking not recorded (WORK-005)'))}
 assert.equal(boiler.estimateCents,(await h.state(t.id)).work.jobs.find(j=>j.id===heater.id).estimate_cents);assert.equal(boiler.costBasis,'approved estimate, not invoiced')
 assert.equal(report.summary.resolved,report.rows.filter(r=>r.status==='resolved').length);assert.ok(report.summary.reopened>=1&&report.summary.closedWithoutConfirmation>=1&&report.summary.repeatRepairs>=1)
 assert.equal(report.summary.openEmergencies,0)
 const riverService=report.vendors.find(v=>v.vendor==='River Plumbing');assert.ok(riverService.reopened>=1&&riverService.callbacks>=1)
 const approvedOn=async id=>{const jobs=(await h.state(t.id)).work.jobs.filter(j=>j.asset_id===id&&['approved','sent'].includes(j.state));return [jobs.length,jobs.reduce((n,j)=>n+j.estimate_cents,0)]}
 for(const a of [hvac,replacement])assert.deepEqual(report.assetCost.filter(x=>x.assetId===a.id).map(x=>[x.jobs,x.approvedEstimateCents]),[await approvedOn(a.id)])
 assert.deepEqual(report.assetCost.find(x=>x.assetId===hvac.id).approvedEstimateCents,24000,'the warranty repair on the first furnace')
 const committedCents=(await h.state(t.id)).work.jobs.filter(j=>['approved','sent'].includes(j.state)&&j.due_date.startsWith('2026')).reduce((n,j)=>n+j.estimate_cents,0),yearBudget=report.budgets.find(b=>b.year==='2026')
 assert.deepEqual([yearBudget.budgetCents,yearBudget.committedCents,yearBudget.varianceCents],[300000,committedCents,300000-committedCents])
 const queue=await(await h.request('/api/maintenance-report?status=unresolved&format=csv')).text()
 assert.ok(queue.includes(job.id)&&queue.includes('reopened')&&queue.includes(withinBudget.id)&&!queue.includes(heater.id),'the unresolved queue keeps the reopened tap and the unconfirmed flapper and leaves out the closed heater')
 assert.equal((await h.request('/api/maintenance-report',{as:member})).status,403)
 // ROLE-003: the owner's quote requirement, escalation over the limit, a payee change after approval, and approval only by someone who did not prepare the exact terms.
 await h.command('work.limits',{tenancyId:t.id,limit:'500.00',budget:'100000.00',quotesNeeded:'2',quotesAbove:'400.00'})
 const repipe=await h.command('maintenance.prepare',{tenancyId:t.id,title:'Repipe laundry line',vendorId:river.id,trade:'plumbing',dueDate:'2026-11-20',estimate:'900.00'},{as:manager})
 assert.match((await h.command('maintenance.approve',{jobId:repipe.id,version:1},{status:409})).message,/^The owner requires 2 quotes above \$400\.00; this job has 0\./)
 const riverQuote=await h.command('quote.add',{jobId:repipe.id,vendorId:river.id,scope:'PEX repipe of the laundry line',availableDate:'2026-11-10',amount:'880.00',tax:'0.00'},{as:member})
 const deltaQuote=await h.command('quote.add',{jobId:repipe.id,vendorId:delta.id,scope:'PEX repipe of the laundry line',availableDate:'2026-11-12',amount:'840.00',tax:'0.00'},{as:member})
 await h.command('quote.select',{jobId:repipe.id,version:1,quoteId:riverQuote.id},{as:manager})
 assert.equal((await h.command('maintenance.approve',{jobId:repipe.id,version:2},{as:manager,status:403})).error,'preparer_cannot_approve','the manager prepared these terms')
 assert.match((await h.command('maintenance.approve',{jobId:repipe.id,version:2},{status:409})).message,/^Needs the owner’s decision: above the owner’s \$500\.00 per-job limit/)
 await h.command('maintenance.owner',{jobId:repipe.id,version:2,decision:'approved',source:'email',reference:'Owner email: approve River $880.00'})
 await h.command('maintenance.approve',{jobId:repipe.id,version:2})
 await h.command('quote.select',{jobId:repipe.id,version:3,quoteId:deltaQuote.id},{as:manager})
 await h.command('maintenance.sent',{jobId:repipe.id,version:4,reference:'Emailed Delta'},{status:409})
 assert.equal((await h.command('maintenance.approve',{jobId:repipe.id,version:4},{as:manager,status:403})).error,'preparer_cannot_approve','changing the payee makes the manager a preparer of the new terms')
 assert.match((await h.command('maintenance.approve',{jobId:repipe.id,version:4},{status:409})).message,/^Needs the owner’s decision/,'the owner approved River, not Delta')
 await h.command('maintenance.owner',{jobId:repipe.id,version:4,decision:'approved',source:'call',reference:'Call: approve Delta $840.00'});await h.command('maintenance.approve',{jobId:repipe.id,version:4})
 await h.command('maintenance.sent',{jobId:repipe.id,version:5,reference:'Emailed Delta'})
 const repiped=(await h.state(t.id)).work.jobs.find(j=>j.id===repipe.id),approval=JSON.parse(repiped.approval_snapshot)
 assert.deepEqual([approval.tradeName,approval.estimateCents,approval.revisedBy!==approval.approvedBy,approval.approvalLabel],['Delta Plumbing',84000,true,null])
 // A sole operator's own approval is kept and labelled; once another approver exists it is refused.
 const solo=await installation()
 try {
  const lease=await solo.command('tenancy.create',tenancyInput),own=await solo.command('renewal.prepare',{tenancyId:lease.id,endDate:'2027-12-31',rent:'650.00',source:'Lease page 2'})
  await solo.command('proposal.approve',{proposalId:own.id})
  assert.equal((await solo.state(lease.id)).proposals.find(x=>x.id===own.id).approval_label,'self-approved: no second person')
  await solo.stepUp();await solo.command('operator.invite',{displayName:'Second manager',email:'second@example.test',role:'portfolio_manager',allPortfolios:'1'});await solo.accept('second@example.test')
  const next=await solo.command('renewal.prepare',{tenancyId:lease.id,endDate:'2028-12-31',rent:'680.00',source:'Lease page 3'})
  assert.equal((await solo.command('proposal.approve',{proposalId:next.id},{status:403})).error,'preparer_cannot_approve')
 } finally { await solo.close() }
 await appointmentJourney()
 await emergencyJourney()
})
test('concurrent maintenance approvals never commit more than the owner’s yearly budget without the owner’s decision',async()=>{
 const r=await installation()
 try {
  const preparer=await r.invite('member','budget-preparer@example.test'),place=await r.command('tenancy.create',tenancyInput)
  const plumber=await r.command('vendor.add',{name:'Clear Plumbing',email:'clear@example.test',phone:'510-555-0101',specialties:'plumbing',serviceAreas:'Oakland',w9:'received',insuranceExpires:'2036-12-31',rate:'100.00',standing:'approved'})
  await r.command('work.limits',{tenancyId:place.id,limit:'500.00',budget:'200.00'})
  const jobs=[]
  for(const title of ['Kitchen tap','Bath tap'])jobs.push(await r.command('maintenance.prepare',{tenancyId:place.id,title,vendorId:plumber.id,trade:'plumbing',dueDate:'2026-11-02',estimate:'150.00'},{as:preparer}))
  const answers=await r.atOnce(jobs.map(j=>['/api/commands',{method:'POST',body:{command:'maintenance.approve',jobId:j.id,version:1}}]))
  assert.deepEqual(answers.map(a=>a.status).sort(),[200,409],'each fits the budget alone, together they do not')
  const held=jobs[answers.findIndex(a=>a.status===409)]
  assert.equal((await r.command('maintenance.approve',{jobId:held.id,version:1},{status:409})).error,'owner_approval_required')
  await r.command('maintenance.owner',{jobId:held.id,version:1,decision:'approved',source:'email',reference:'Owner email: approve the second tap'})
  await r.command('maintenance.approve',{jobId:held.id,version:1})
 } finally { await r.close() }
})
test('MOVE-009: reviewed move-in, refuse-before-reverse undo, owner compensation preserves later work and recovery',async()=>{
 await migrationJourney()
 const csv=await readFile('fixtures/terrace-tenancies.csv','utf8'),preview=await h.command('import.preview',{csv,namespace:'archive-a'})
 assert.equal((await h.state()).tenancies.length,1)
 await h.command('import.apply',{csv,namespace:'archive-a',fingerprint:'0'.repeat(64)},{status:409})
 const applied=await h.command('import.apply',{csv,namespace:'archive-a',fingerprint:preview.fingerprint});imported=applied.job
 assert.equal(imported.state,'completed');assert.equal((await h.state()).tenancies.length,3)
 const journal=await h.command('import.journal',{jobId:imported.id});assert.ok(journal.journal.length);assert.ok(journal.originals.length)
 const other=await h.command('import.preview',{csv,namespace:'archive-b'}),second=await h.command('import.apply',{csv,namespace:'archive-b',fingerprint:other.fingerprint})
 await h.command('import.undo',{jobId:second.job.id});assert.equal((await h.state()).tenancies.length,3)
 const conflict=await h.command('import.preview',{csv,namespace:'archive-c'}),third=await h.command('import.apply',{csv,namespace:'archive-c',fingerprint:conflict.fingerprint})
 const added=(await h.state()).tenancies.find(x=>x.id===conflict.rows[0].targetId)
 const signed=await h.command('lease.prepare',leaseFields(added.id,'2026-08-01'));const signedBytes=Buffer.from(await(await h.request('/api/lease-source?id='+signed.leaseId)).arrayBuffer())
 await h.command('rent.charge',{tenancyId:added.id,dueDate:'2026-10-01',amount:'100',description:'Later work',reference:'later'})
 const charge=(await h.state(added.id)).ledger.charges.find(x=>x.reference==='later')
 await h.command('rent.receipt',{chargeId:charge.id,amount:'100',receivedDate:'2026-10-02',reference:'settled-import-receipt'})
 const refused=await h.command('import.undo',{jobId:third.job.id},{status:409})
 assert.equal(refused.error,'import_conflict');assert.ok(refused.report.rows[0].blockers.some(x=>x.kind==='tt_receipts'&&x.record.reference==='settled-import-receipt'))
 let state=await h.state();for(const row of conflict.rows)assert.ok(state.tenancies.some(t=>t.id===row.targetId),'preflight must preserve every row, including the untouched sibling')
 assert.equal((await h.command('import.journal',{jobId:third.job.id})).job.state,'completed','preflight does not commit reversal intent')
 let review=await h.command('import.compensation.preview',{jobId:third.job.id})
 assert.deepEqual(review.counts,{reverse:1,retain:1,reversed:0})
 assert.ok(review.rows[0].blockers.some(b=>b.kind==='tt_lease_versions'&&b.id===signed.leaseId))
 assert.equal((await h.command('import.compensate',{jobId:third.job.id,fingerprint:'0'.repeat(64),reason:'Reviewed receipt'},{status:409})).error,'review_changed')
 await h.command('import.compensate',{jobId:third.job.id,fingerprint:review.fingerprint,reason:'  '},{status:400})
 await h.command('import.compensate',{jobId:third.job.id,fingerprint:review.fingerprint,reason:'x'.repeat(2001)},{status:400})
 await h.command('rent.charge',{tenancyId:added.id,dueDate:'2026-10-03',amount:'25',description:'Second later charge',reference:'later-second'})
 const retainedBefore=await h.state(added.id)
 assert.equal((await h.command('import.compensate',{jobId:third.job.id,fingerprint:review.fingerprint,reason:'Reviewed receipt'},{status:409})).error,'review_changed')
 assert.deepEqual((await h.state(added.id)).ledger,retainedBefore.ledger)
 review=await h.command('import.compensation.preview',{jobId:third.job.id})
 const result=await h.command('import.compensate',{jobId:third.job.id,fingerprint:review.fingerprint,reason:'Keep the paid lease and its later work; remove the untouched duplicate.'})
 assert.equal(result.outcome,'compensated');assert.equal(result.counts.reversed,1);assert.equal(result.counts.retained,1)
 state=await h.state();assert.ok(!state.tenancies.some(t=>t.id===conflict.rows[1].targetId));assert.deepEqual(state.tenancies.find(t=>t.id===added.id),retainedBefore.tenancies.find(t=>t.id===added.id));assert.deepEqual((await h.state(added.id)).ledger,retainedBefore.ledger)
 assert.deepEqual(Buffer.from(await(await h.request('/api/lease-source?id='+signed.leaseId)).arrayBuffer()),signedBytes,'signed originals remain byte-identical')
 compensated=await h.command('import.journal',{jobId:third.job.id});assert.equal(compensated.outcome,'compensated');assert.equal(compensated.approvals.length,1);assert.equal(compensated.approvals[0].fingerprint,review.fingerprint);assert.ok(compensated.approvals[0].reason.includes('Keep the paid lease'));assert.equal(compensated.undoReport.dispositions.filter(x=>x.disposition==='retained').length,1);assert.ok(compensated.reconciliation.some(r=>r.targetId===added.id&&r.status==='imported, retained by compensation '+compensated.approvals[0].id))
 const historyBefore=(await(await h.request('/api/history?action=import.compensate')).json()).rows
 assert.ok(historyBefore.some(x=>x.subject===third.job.id&&x.source===compensated.approvals[0].reason&&JSON.parse(x.outcome).outcome==='compensated'))
 const allHistoryBefore=(await(await h.request('/api/history?action=import.')).json()).rows
 const finished=await h.command('import.compensation.preview',{jobId:third.job.id})
 await h.command('import.compensate',{jobId:third.job.id,fingerprint:review.fingerprint,reason:'Old approval is stale'},{status:409})
 assert.equal((await h.command('import.compensate',{jobId:third.job.id,fingerprint:finished.fingerprint,reason:'Read the existing outcome'})).outcome,'compensated')
 await h.command('import.apply',{csv,namespace:'archive-c',fingerprint:conflict.fingerprint})
 assert.deepEqual((await h.state()).tenancies,state.tenancies,'apply replay cannot recreate the removed lease')
 assert.deepEqual((await(await h.request('/api/history?action=import.')).json()).rows,allHistoryBefore,'apply replays do not append history')
 assert.deepEqual((await h.command('import.journal',{jobId:third.job.id})).approvals,compensated.approvals)
 assert.deepEqual((await(await h.request('/api/history?action=import.compensate')).json()).rows,historyBefore,'repeat and apply replay append no compensation history')
 // The previously uncovered cascade now blocks ordinary undo and survives compensation.
 const recovery=await h.command('import.preview',{csv,namespace:'archive-recovery'}),recoverJob=await h.command('import.apply',{csv,namespace:'archive-recovery',fingerprint:recovery.fingerprint})
 await h.command('recovery.authorize',{tenancyId:recovery.rows[0].targetId,utility:'water',reference:'Retain lease section 8'})
 const recoveryRefused=await h.command('import.undo',{jobId:recoverJob.job.id},{status:409})
 assert.ok(recoveryRefused.report.rows[0].blockers.some(x=>x.kind==='tt_recovery_authorizations'&&x.record.reference==='Retain lease section 8'))
 assert.ok((await h.state()).tenancies.some(t=>t.id===recovery.rows[1].targetId))
 const recoveryReview=await h.command('import.compensation.preview',{jobId:recoverJob.job.id})
 await h.command('import.compensate',{jobId:recoverJob.job.id,fingerprint:recoveryReview.fingerprint,reason:'Preserve the authorized utility lease'})
 const recoveryAfter=await h.command('import.compensation.preview',{jobId:recoverJob.job.id})
 assert.ok(recoveryAfter.rows[0].blockers.some(x=>x.kind==='tt_recovery_authorizations'&&x.record.reference==='Retain lease section 8'))
 const edited=await h.command('import.preview',{csv,namespace:'archive-edited'}),editedJob=await h.command('import.apply',{csv,namespace:'archive-edited',fingerprint:edited.fingerprint})
 await h.command('tenancy.end',{tenancyId:edited.rows[0].targetId,moveOut:'2026-10-01',reason:'Reviewed early departure'})
 const editedReview=await h.command('import.compensation.preview',{jobId:editedJob.job.id})
 assert.equal(editedReview.rows[0].action,'retain');assert.ok(editedReview.rows[0].changes.some(x=>x.field==='end_reason'&&x.applied===null&&x.current==='Reviewed early departure'))
 await h.command('import.undo',{jobId:editedJob.job.id},{status:409})
 await h.command('import.compensate',{jobId:editedJob.job.id,fingerprint:editedReview.fingerprint,reason:'Keep the staff-recorded move out'})
 assert.equal((await h.state(edited.rows[0].targetId)).tenancies.find(t=>t.id===edited.rows[0].targetId).end_reason,'Reviewed early departure')
 // SAFE-002: each applied and undone move-in is in the owner's history.
 const moves=(await(await h.request('/api/history?action=import.')).json()).rows;assert.ok(moves.some(x=>x.action==='import.apply'&&x.subject===third.job.id)&&moves.some(x=>x.action==='import.undo'&&x.subject===second.job.id))
})
test('ROLE-001: the invited scope is effective before the mail provider acknowledges the invitation',async()=>{
 const delivered=Promise.withResolvers(),finishDelivery=Promise.withResolvers()
 const email='instant-invite@example.test'
 const r=await installation({mailResponse:async message=>{
  if(message.to.includes(email)){delivered.resolve();await finishDelivery.promise}
  return Response.json({id:crypto.randomUUID()})
 }})
 let pending
 try {
  const assigned=await r.command('portfolio.add',{name:'Assigned housing'})
  await r.command('portfolio.add',{name:'Other housing'})
  await r.stepUp()
  pending=r.command('operator.invite',{displayName:'Housing coordinator',email,role:'maintenance_coordinator',portfolioIds:[assigned.id]})
  await Promise.race([delivered.promise,pending.then(()=>assert.fail('Invitation completed without reaching the provider edge'))])
  const as=await r.accept(email)
  const state=await (await r.request('/api/state',{as})).json()
  assert.equal(state.actor.staffRole,'maintenance_coordinator')
  assert.deepEqual(state.portfolios.map(p=>p.id),[assigned.id])
  assert.equal((await r.request('/api/backup',{as})).status,403)
 }finally{
  finishDelivery.resolve()
  try {await pending} finally {await r.close()}
 }
})
async function readableEntries(app) {
 const response=await app.request('/api/readable-export')
 assert.equal(response.status,200)
 const zip=Buffer.from(await response.arrayBuffer()), entries=new Map()
 for(let offset=0;zip.readUInt32LE(offset)===0x04034b50;){
  const size=zip.readUInt32LE(offset+18), length=zip.readUInt16LE(offset+26), extra=zip.readUInt16LE(offset+28)
  const start=offset+30+length+extra
  entries.set(zip.subarray(offset+30,offset+30+length).toString(),zip.subarray(start,start+size))
  offset=start+size
 }
 return entries
}
test('SAFE-005: Northwind report, scoped turnover and complete Move in original survive restore',async()=>{
 const source=await installation({bufferedTransport:true}),restored=await installation({bufferedTransport:true})
 try {
  const place=async (name,address)=>{
   const portfolio=await source.command('portfolio.add',{name})
   const property=await source.command('property.add',{portfolioId:portfolio.id,name,address,kind:'multifamily',timeZone:'America/New_York'})
   return {portfolio,property}
  }
  const columbus=await place('Columbus Driver Lodging','10 Example Avenue, Columbus, OH')
  const akron=await place('Akron Driver Lodging','20 Example Avenue, Akron, OH')
  const unit=(site,identifier)=>source.command('unit.add',{propertyId:site.property.id,identifier,bedrooms:2,bathrooms:1})
  const layover=await unit(columbus,'C-101'),relocation=await unit(columbus,'C-102'),other=await unit(akron,'A-201')
  const outside=await source.command('tenancy.create',{...tenancyInput,unitId:other.id,tenantEmail:'akron-driver@example.test'})
  const example=name=>readFile(`examples/northwind-freight/${name}`,'utf8')
  const fieldSpec=JSON.parse(await example('custom-field.json'))
  const field=await source.command('custom.field.define',{...fieldSpec,portfolioId:columbus.portfolio.id})
  for(const [entityId,value] of [[layover.id,'Overnight layover'],[relocation.id,'New-hire relocation']]){
   await source.command('custom.value.set',{fieldId:field.id,entityId,value,version:0,source:'NW-HOUSING-REGISTER-01'})
  }
  const report=await source.command('custom.report.save',{
   portfolioId:columbus.portfolio.id,entity:'unit',name:'Overnight layover units',readRoles:fieldSpec.readRoles,
   spec:JSON.parse(await example('layover-report.json')),reason:'Dispatch housing review',
  })
  const invite=async app=>{
   const email='housing-coordinator@example.test'
   await app.stepUp()
   await app.command('operator.invite',{displayName:'Jordan Lee',email,role:'maintenance_coordinator',portfolioIds:[columbus.portfolio.id]})
   const as=await app.accept(email)
   const {operator}=await (await app.request('/auth/session',{as})).json()
   return {as,id:operator.id}
  }
  const coordinator=await invite(source)
  const reportCsv=async (app,as)=>{
   const response=await app.request('/api/custom-report?id='+report.id+'&format=csv',{as})
   assert.equal(response.status,200)
   return response.text()
  }
  const expectedCsv=await reportCsv(source,coordinator.as)
  assert.match(expectedCsv,/C-101/)
  assert.doesNotMatch(expectedCsv,/C-102|A-201/)
  const checkScope=async (app,as)=>{
   assert.equal((await app.request('/api/state?tenancy='+outside.id,{as})).status,404)
   assert.equal((await app.request('/api/backup',{as})).status,403)
   assert.equal((await app.request('/api/readable-export',{as})).status,403)
   await app.command('maintenance.approve',{jobId:'absent',version:1},{as,status:403})
  }
  await checkScope(source,coordinator.as)
  const {operator:owner}=await (await source.request('/auth/session')).json()
  const [task,gate]=(await example('turnover-steps.txt')).trim().split('\n')
  const template=await source.command('workflow.template',{
   name:'Driver lodging turnover',kind:'unit_turn',propertyId:columbus.property.id,escalateTo:owner.id,
   steps:`${task} | ${coordinator.id}\n${gate}`,reference:'Driver lodging turnover playbook',
  })
  await source.command('turnover.open',{unitId:layover.id,moveOut:'2025-01-01'})
  assert.equal((await source.command('workflow.sweep')).started.length,1)
  const workflow=async (app,as)=>{
   const response=await app.request('/api/workflows',{as})
   assert.equal(response.status,200)
   const {runs}=await response.json()
   return runs.find(run=>run.template_key===template.templateKey)
  }
  const assigned=await workflow(source,coordinator.as)
  assert.equal(assigned.assignee,coordinator.id)
  const evidence='Columbus photo and key register NW-C101-01'
  await source.command('workflow.step',{runId:assigned.id,version:assigned.version,reference:evidence},{as:coordinator.as})
  const history=await workflow(source,source.cookie)
  assert.equal(history.step_index,1)
  assert.equal(history.events.find(event=>event.kind==='step_done').reference,evidence)

  const csv=await readFile('fixtures/terrace-tenancies.csv','utf8'),namespace='readable-original'
  const preview=await source.command('import.preview',{csv,namespace})
  const imported=await source.command('import.apply',{csv,namespace,fingerprint:preview.fingerprint})
  const archive=await source.request('/api/backup')
  assert.equal(archive.status,200)
  await restored.formCommand('data.restore',{confirm:'RESTORE',backup:new File([await archive.text()],'move-in.rer')})
  assert.equal((await restored.request('/api/state',{as:coordinator.as})).status,401)
  const reenrolled=await invite(restored)
  assert.notEqual(reenrolled.id,coordinator.id)
  await checkScope(restored,reenrolled.as)
  assert.equal(await reportCsv(restored,reenrolled.as),expectedCsv)
  const restoredRun=await workflow(restored,reenrolled.as)
  assert.deepEqual(restoredRun.events,history.events)
  assert.equal(restoredRun.step_index,history.step_index)
  assert.equal((await restored.request('/api/backup')).status,200)
  for(const app of [source,restored]){
   const entries=await readableEntries(app)
   const manifest=JSON.parse(entries.get('manifest.json'))
   const files=manifest.files.filter(f=>f.table==='ik_originals'&&f.jobId===imported.job.id)
   assert.equal(files.length,1,'a retained Move in import has one complete original')
   const [original]=files
   assert.match(original.name,/\.csv$/)
   assert.deepEqual(entries.get(original.path),Buffer.from(csv))
   assert.equal(original.sha256,createHash('sha256').update(csv).digest('hex'))
   assert.ok(entries.get('tables/ik_originals.csv').toString().includes(`file:${original.path} sha256:${original.sha256}`))
  }
 } finally {await restored.close();await source.close()}
})
test('complete backup restores into a fresh owner installation, preserving photos and import undo',async()=>{
 // Buffer the refused archive before checking the restored session through the real Worker.
 archiveBefore=await(await h.request('/api/backup')).text();const fresh=await installation({bufferedTransport:true})
 try{
  await fresh.formCommand('data.restore',{confirm:'RESTORE',backup:new File([archiveBefore],'backup.rer')})
  const original=await h.state(t.id),restored=await fresh.state(t.id);assert.deepEqual(restored.tenancies,original.tenancies);assert.deepEqual(restored.ledger,original.ledger);assert.deepEqual(restored.work.photos,original.work.photos)
  const photo=restored.work.photos[0];assert.deepEqual(Buffer.from(await(await fresh.request('/api/inspections/photos/'+photo.id)).arrayBuffer()),png)
  const restoredCompensation=await fresh.command('import.journal',{jobId:compensated.job.id});assert.equal(restoredCompensation.outcome,'compensated');assert.deepEqual(restoredCompensation.approvals,compensated.approvals);assert.deepEqual(restoredCompensation.undoReport.dispositions,compensated.undoReport.dispositions)
  await fresh.command('import.undo',{jobId:imported.id});const afterUndo=await fresh.state();assert.equal(afterUndo.tenancies.length,original.tenancies.length-2);assert.ok(afterUndo.tenancies.find(x=>x.id===t.id))
  await fresh.formCommand('data.restore',{confirm:'RESTORE',backup:new File([archiveBefore],'backup.rer')},{status:409})
  // SAFE-005: the source's sessions do not come across, and the readable export carries the same records, original files and what to reconnect.
  assert.equal((await fresh.request('/api/state',{as:h.cookie})).status,401,'sessions are never restored')
  const entries=await readableEntries(h)
  const manifest=JSON.parse(entries.get('manifest.json')),tenancyCsv=entries.get('tables/tt_tenancies.csv').toString(),photoCsv=entries.get('tables/tt_inspection_photos.csv').toString()
  for(const x of original.tenancies)assert.ok(tenancyCsv.includes(x.id)&&tenancyCsv.includes(x.tenant_email),'every tenancy is in its CSV')
  assert.equal(manifest.tables.find(x=>x.name==='tt_tenancies').rows,original.tenancies.length)
  for(const p of original.work.photos){const file=manifest.files.find(f=>f.path===`files/tt_inspection_photos/${p.id}.png`);assert.deepEqual(entries.get(file.path),png);assert.equal(file.sha256,p.sha256);assert.ok(photoCsv.includes(`file:${file.path} sha256:${p.sha256}`))}
  const chargeCsv=entries.get('tables/tt_charges.csv').toString();for(const q of original.ledger.charges)assert.ok(chargeCsv.includes(q.reference)&&chargeCsv.includes(String(q.amount_cents)))
  assert.ok(!manifest.tables.some(x=>/^(oa_|tt_totp|tt_recovery_codes|tt_factor_sessions)/.test(x.name)),'no sign-in secrets or sessions');assert.ok(manifest.tables.find(x=>x.name==='ik_jobs').rows>=1,'move-in import custody is exported')
  assert.equal((await h.request('/api/readable-export',{as:member})).status,403)
 }finally{await fresh.close()}
})
test('SAFE-004: reviewed resident retention, owner legal holds, eligible media erasure, opaque accounting and restore fence',retentionJourney)
test('a renewal waiting on the home is approved from its card and the manager lands back on the home',async()=>{
 const own=await h.command('tenancy.create',{...tenancyInput,address:'Unit 1D, 1840 Alder Street, Oakland, CA',tenantEmail:'sam@example.test'})
 const proposal=await h.command('renewal.prepare',{tenancyId:own.id,endDate:'2027-12-31',rent:'640.00',source:'Annual review'},{as:member})
 const home=await(await h.request('/app')).text()
 const card=home.match(new RegExp('<form[^>]*>(?:(?!</form>).)*name="proposalId" value="'+proposal.id+'"(?:(?!</form>).)*</form>','g'))?.find(f=>f.includes('value="proposal.approve"'))
 assert.ok(card,'the waiting card carries the approve form for this proposal')
 const fields=Object.fromEntries([...card.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map(m=>[m[1],m[2]]))
 const posted=await h.request('/app/command',{method:'POST',form:new URLSearchParams(fields)})
 assert.equal(posted.status,303)
 const back=new URL(posted.headers.get('location'),h.origin)
 assert.equal(back.pathname,'/app');assert.equal(back.searchParams.get('tab'),'tenancy');assert.equal(back.searchParams.get('tenancy'),'')
 const state=await h.state(own.id)
 assert.equal(state.proposals.find(p=>p.id===proposal.id).state,'approved')
 assert.equal(state.tenancies.find(x=>x.id===own.id).end_date,'2027-12-31')
})
test('BOUND-004: residential only — no commercial, CAM or association-dues door, the limit is stated and a commercial lease row is held; OPS-007 sibling links by address only; OPS-001 scoped API credentials',async()=>{
 const banned=/commercial|\bcam\b|association|\bhoa\b/i
 const {commands}=await(await h.request('/api/commands')).json()
 assert.ok(commands.length&&!commands.some(c=>banned.test(c)),'no API command offers commercial, CAM or association work')
 for(const tab of ['tenancy','ledger','work','import','settings']){
  const html=await(await h.request('/app?tab='+tab)).text(),controls=[...html.matchAll(/<(?:input|select|textarea|option)\b[^>]*>/g)].map(m=>m[0])
  assert.ok(controls.length&&!controls.some(c=>banned.test(c)),`${tab} offers no commercial, CAM or association field`)
 }
 assert.match(await(await h.request('/app?tab=import')).text(),/residential rentals only: it has no commercial leases, CAM reconciliation or homeowners’-association dues/)
 const fresh=await installation()
 try{assert.match(await(await fresh.request('/app')).text(),/residential rentals only: it has no commercial leases, CAM reconciliation or homeowners’-association dues/,'the first-run portfolio setup states the limit')}finally{await fresh.close()}
 const header='ref,address,owner_name,owner_email,tenant_name,tenant_email,start_date,end_date,rent,cadence,created_at,lease_type'
 const home='RES-1,"Unit 4A, 22 Birch Lane, Austin, TX 78701",Lark Holdings,lark@example.test,Ivy Moreno,ivy@example.test,2026-03-01,2027-02-28,1600.00,monthly,2026-02-10T00:00:00.000Z,residential'
 const office='COM-1,"Suite 200, 22 Birch Lane, Austin, TX 78701",Lark Holdings,lark@example.test,Birch Dental LLC,office@example.test,2026-01-01,2030-12-31,5400.00,monthly,2025-12-01T00:00:00.000Z,Commercial'
 const before=(await h.state()).tenancies.length,mixed=[header,home,office].join('\n')
 const preview=await h.command('import.preview',{csv:mixed,namespace:'bound-004'})
 assert.equal(preview.counts.rejected,1)
 const held=preview.rows.find(r=>r.ref==='COM-1');assert.match(held.rejection,/^Held as an exception: lease_type "Commercial" is not residential/);assert.equal(held.value,undefined)
 await h.command('import.apply',{csv:mixed,namespace:'bound-004',fingerprint:preview.fingerprint},{status:400})
 assert.equal((await h.state()).tenancies.length,before,'a file holding a commercial lease loads nothing')
 const residential=[header,home].join('\n'),reviewed=await h.command('import.preview',{csv:residential,namespace:'bound-004'})
 await h.command('import.apply',{csv:residential,namespace:'bound-004',fingerprint:reviewed.fingerprint})
 const after=(await h.state()).tenancies;assert.equal(after.length,before+1);assert.ok(!after.some(t=>t.address.startsWith('Suite 200')))
 await siblingJourney()
 await credentialJourney()
})
test('PORT-001: a US company in USD, two property time zones across daylight saving and an imported AUD tenancy kept as AUD; legacy money currency unconfirmed until the owner confirms it; PAY-001 runs post each period once; PORT-002 units keep their history; WORK-013 make-ready; PORT-004 households; REPORT-001 rent roll; ACCT-009 fees; ACCT-016 recoveries; ACCT-007 vendor bills; REPORT-007 cash and vacancy scenarios; REPORT-003 dated leasing performance; REPORT-002 delinquency',async()=>{
 const company={name:'Alder Court Property Management',officeAddress:'1840 Alder Street, Oakland, CA 94610',officeEmail:'office@example.test',officePhone:'(510) 555-0142',timeZone:'America/Los_Angeles'}
 await h.command('company.save',{...company,timeZone:'Australia/Sydney'},{status:400})
 await h.command('company.save',company)
 await h.stepUp()
 await h.command('entity.add',{legalName:'Alder Court LLC',ein:'12-34567'},{status:400})
 const entity=await h.command('entity.add',{legalName:'Alder Court LLC',ein:'123456789'})
 await h.command('account.add',{entityId:entity.id,name:'Operating',bankName:'First Bay Bank',last4:'4421'})
 const setup=await h.state()
 assert.deepEqual([setup.company.country,setup.company.currency,setup.company.time_zone],['US','USD','America/Los_Angeles'])
 assert.equal(setup.entities[0].ein,'12-3456789');assert.deepEqual([setup.accounts[0].currency,setup.accounts[0].last4],['USD','4421'])
 const settings=await(await h.request('/app?tab=settings')).text()
 assert.match(settings,/EIN 12-3456789 <span class="muted">\(format checked, not verified with the IRS\)/);assert.match(settings,/First Bay Bank ···4421 · USD/)
 // Two property time zones: one chosen, one defaulting to the office zone. New money is USD.
 const east=await h.command('tenancy.create',{...tenancyInput,address:'Unit 5A, 200 Hudson Street, New York, NY 10013',tenantEmail:'east@example.test',rent:'2400.00',timeZone:'America/New_York'})
 const west=await h.command('tenancy.create',{...tenancyInput,address:'Unit 5B, 1840 Alder Street, Oakland, CA 94610',tenantEmail:'west@example.test'})
 await h.command('tenancy.create',{...tenancyInput,tenantEmail:'far@example.test',timeZone:'Australia/Sydney'},{status:400})
 const rows=(await h.state()).tenancies,e=rows.find(x=>x.id===east.id),w=rows.find(x=>x.id===west.id)
 assert.deepEqual([e.currency,e.time_zone,e.rent_cents],['USD','America/New_York',240000]);assert.deepEqual([w.currency,w.time_zone],['USD','America/Los_Angeles'])
 // USD rent in exact cents across the 2 November 2025 end of daylight saving.
 await h.command('rent.charge',{tenancyId:east.id,dueDate:'2025-11-01',amount:'2400.005',description:'November rent',reference:'5A-2025-11'},{status:400})
 const nov=await h.command('rent.charge',{tenancyId:east.id,dueDate:'2025-11-01',amount:'2400.00',description:'November rent',reference:'5A-2025-11'})
 await h.command('rent.receipt',{chargeId:nov.id,amount:'2399.99',receivedDate:'2025-10-31',reference:'5A-ACH-1031'})
 await h.command('rent.charge',{tenancyId:west.id,dueDate:'2025-11-01',amount:'620.00',description:'November rent',reference:'5B-2025-11'})
 const statement=async id=>(await(await h.request(`/api/statement?tenancyId=${id}&from=2025-10-26&to=2025-11-08`)).text()).split('\r\n')
 const eastCsv=await statement(east.id),westCsv=await statement(west.id)
 for(const line of ['"Currency","USD"','"Property time zone","America/New_York"','"Period starts","2025-10-26T00:00:00-04:00"','"Period ends before","2025-11-09T00:00:00-05:00"','"Date","Kind","Reference","Charges USD","Receipts USD","Adjustments USD"','"2025-11-01","Charge","5A-2025-11","2400.00","0.00","0.00"','"Closing receivable USD","0.01"'])assert.ok(eastCsv.includes(line),line)
 for(const line of ['"Property time zone","America/Los_Angeles"','"Period starts","2025-10-26T00:00:00-07:00"','"Period ends before","2025-11-09T00:00:00-08:00"'])assert.ok(westCsv.includes(line),line)
 // An AUD historical tenancy imports as AUD and is never relabelled or converted.
 const csv=['ref,address,owner_name,owner_email,tenant_name,tenant_email,start_date,end_date,rent,cadence,created_at,currency,time_zone','HIST-1,"Unit 3, 12 Wattle Street, Sydney NSW 2000",Okafor Family Trust,okafor@example.test,Mia Park,mia@example.test,2024-02-01,2025-01-31,1850.00,monthly,2024-01-15T00:00:00.000Z,AUD,Australia/Sydney'].join('\n')
 const preview=await h.command('import.preview',{csv,namespace:'port-001'})
 assert.deepEqual([preview.rows[0].value.currency,preview.rows[0].value.rent_cents,preview.rows[0].value.time_zone],['AUD',185000,'Australia/Sydney'])
 await h.command('import.apply',{csv,namespace:'port-001',fingerprint:preview.fingerprint})
 const old=(await h.state()).tenancies.find(x=>x.tenant_email==='mia@example.test')
 assert.deepEqual([old.currency,old.rent_cents],['AUD',185000])
 await h.command('rent.charge',{tenancyId:old.id,dueDate:'2024-11-01',amount:'1850.00',description:'Historical rent',reference:'HIST-2024-11'})
 const ledger=(await h.state(old.id)).ledger;assert.equal(ledger.currency,'AUD');assert.equal(ledger.charges[0].currency,'AUD')
 const oldCsv=(await(await h.request(`/api/statement?tenancyId=${old.id}&from=2024-10-01&to=2024-11-30`)).text()).split('\r\n')
 for(const line of ['"Currency","AUD"','"Period starts","2024-10-01T00:00:00+10:00"','"Period ends before","2024-12-01T00:00:00+11:00"','"2024-11-01","Charge","HIST-2024-11","1850.00","0.00","0.00"','"Closing receivable AUD","1850.00"'])assert.ok(oldCsv.includes(line),line)
 assert.match(await(await h.request(`/app?tab=ledger&tenancy=${old.id}`)).text(),/<th>AUD<\/th>[\s\S]*A\$1,850\.00/)
 assert.match(await(await h.request(`/app?tab=tenancy&tenancy=${old.id}`)).text(),/A\$1,850\.00 monthly<small>AUD · recorded before USD; never converted<\/small>/)
 // This month's totals are kept per currency: USD and AUD are never added together.
 const first=new Date().toISOString().slice(0,8)+'01'
 await h.command('rent.charge',{tenancyId:old.id,dueDate:first,amount:'1850.00',description:'Rent',reference:'HIST-NOW'})
 await h.command('rent.charge',{tenancyId:east.id,dueDate:first,amount:'2400.00',description:'Rent',reference:'5A-NOW'})
 const home=await(await h.request('/app')).text()
 assert.match(home,/<strong>A\$0\.00<\/strong> recorded of A\$1,850\.00 due/);assert.match(home,/<strong>\$[\d,.]+<\/strong> recorded of \$[\d,.]+ due/)
 // Legacy currency: a tenancy recorded before PORT-001, while money showed as A$ and then $, is "currency unconfirmed":
 // shown with that label and totalled apart from USD until the owner confirms AUD or USD once (audited, no conversion).
 const legacy=await installation({legacy:db=>db.batch([
  db.prepare("INSERT INTO tt_tenancies(id,address,owner_name,owner_email,tenant_name,tenant_email,start_date,end_date,rent_cents,cadence,created_at) VALUES('legacy-1','Unit 2, 40 Pine Street, Oakland, CA 94610','Rowan Ellis','rowan@example.test','Sam Lee','sam@example.test','2025-01-01','2027-12-31',150000,'monthly','2025-01-01T00:00:00.000Z')"),
  db.prepare("INSERT INTO tt_charges(id,tenancy_id,due_date,amount_cents,description,reference,created_at) VALUES('legacy-c1','legacy-1',?,150000,'Rent','L-NOW','2025-01-01T00:00:00.000Z')").bind(first),
  db.prepare("INSERT INTO tt_receipts(id,charge_id,amount_cents,received_date,reference,created_at) VALUES('legacy-r1','legacy-c1',50000,?,'L-ACH-1','2025-01-01T00:00:00.000Z')").bind(first)])})
 try {
  const legacyAdmin=await legacy.invite('admin','legacy-admin@example.test')
  const usd=await legacy.command('tenancy.create',{...tenancyInput,tenantEmail:'usd@example.test',timeZone:'America/Los_Angeles'})
  await legacy.command('rent.charge',{tenancyId:usd.id,dueDate:first,amount:'620.00',description:'Rent',reference:'USD-NOW'})
  const before=await legacy.state('legacy-1')
  assert.deepEqual([before.tenancies.find(x=>x.id==='legacy-1').currency_confirmed,before.ledger.currency,before.legacyCurrency.unconfirmed],[0,'unconfirmed',1])
  const legacyPage=await(await legacy.request('/app?tab=tenancy&tenancy=legacy-1')).text()
  assert.match(legacyPage,/1,500\.00 \(currency unconfirmed\) monthly<small>currency unconfirmed/);assert.doesNotMatch(legacyPage,/A?\$1,500\.00/)
  const legacyHome=await(await legacy.request('/app')).text()
  assert.match(legacyHome,/<strong>\$0\.00<\/strong> recorded of \$620\.00 due/);assert.match(legacyHome,/<strong>500\.00 \(currency unconfirmed\)<\/strong> recorded of 1,500\.00 \(currency unconfirmed\) due/)
  const month=first.slice(0,7),split=(await(await legacy.request('/api/collections?month='+month)).json()).totals
  assert.deepEqual(split.map(x=>[x.currency,x.billedCents,x.collectedCents]).sort(),[['USD',62000,0],['unconfirmed',150000,50000]])
  assert.match(await(await legacy.request('/app?tab=settings')).text(),/1 tenancy was recorded before Terrace stored a currency[\s\S]*name="command" value="currency\.confirm"/)
  await legacy.command('currency.confirm',{currency:'USD'},{as:legacyAdmin,status:403})
  await legacy.command('currency.confirm',{currency:'EUR'},{status:400})
  assert.match((await legacy.command('currency.confirm',{currency:'USD'})).notice,/1 earlier tenancy is USD\. Labels changed only; no amount was converted/)
  await legacy.command('currency.confirm',{currency:'AUD'},{status:409})
  const after=await legacy.state('legacy-1')
  assert.deepEqual([after.ledger.currency,after.ledger.charges[0].currency,after.ledger.charges[0].amount_cents,after.ledger.receipts[0].currency,after.ledger.receipts[0].amount_cents,after.legacyCurrency.unconfirmed,after.legacyCurrency.confirmation.currency],['USD','USD',150000,'USD',50000,0,'USD'])
  assert.match(await(await legacy.request('/app')).text(),/<strong>\$500\.00<\/strong> recorded of \$2,120\.00 due/)
  assert.match(await(await legacy.request('/app?tab=settings')).text(),/1 earlier tenancy was confirmed as USD by Terrace owner on/)
  const audit=await(await legacy.mf.getD1Database('DB')).prepare("SELECT action,subject FROM tt_audit WHERE action='currency.confirm'").all()
  assert.deepEqual(audit.results,[{action:'currency.confirm',subject:'currency:USD'}])
 } finally { await legacy.close() }
 // A property's zone can move between US zones; its currency cannot change.
 await h.command('tenancy.timezone',{tenancyId:old.id,timeZone:'Australia/Perth'},{status:400})
 await h.command('tenancy.timezone',{tenancyId:west.id,timeZone:'America/Phoenix'})
 const moved=(await h.state()).tenancies.find(x=>x.id===west.id);assert.deepEqual([moved.time_zone,moved.currency],['America/Phoenix','USD'])
 // PAY-001: a mid-month move-in with pet rent and a concession, and a weekly lease crossing month boundaries.
 const a=await h.command('tenancy.create',{...tenancyInput,address:'Unit 7A, 1840 Alder Street, Oakland, CA',tenantEmail:'pay-a@example.test',startDate:'2026-11-15',endDate:'2027-11-14',rent:'2000.00',cadence:'monthly'})
 const b=await h.command('tenancy.create',{...tenancyInput,address:'Unit 7B, 1840 Alder Street, Oakland, CA',tenantEmail:'pay-b@example.test',startDate:'2026-11-26',endDate:'2027-05-31',rent:'500.00',cadence:'weekly'})
 const rent=await h.command('term.add',{tenancyId:a.id,kind:'rent',description:'Rent',amount:'2000.00',starts:'2026-11-15'})
 await h.command('term.add',{tenancyId:a.id,kind:'pet',description:'Pet rent',amount:'25.00',starts:'2026-11-15'})
 await h.command('term.add',{tenancyId:a.id,kind:'concession',description:'Move-in special',amount:'100.00',starts:'2026-11-15',ends:'2026-12-31'})
 await h.command('term.add',{tenancyId:b.id,kind:'rent',description:'Weekly rent',amount:'500.00',starts:'2026-11-26'})
 const novRun=await h.command('charges.preview',{month:'2026-11'}),line=(run,id,kind)=>run.lines.filter(l=>l.tenancyId===id&&l.kind===kind)
 assert.deepEqual(line(novRun,a.id,'rent').map(l=>[l.amountCents,l.coveredDays,l.periodDays,l.dueDate]),[[106667,16,30,'2026-11-15']])
 assert.deepEqual([line(novRun,a.id,'pet')[0].amountCents,line(novRun,a.id,'concession')[0].amountCents],[1333,5333])
 assert.deepEqual(line(novRun,b.id,'rent').map(l=>[l.periodStart,l.periodEnd,l.amountCents]),[['2026-11-26','2026-12-02',50000]])
 assert.ok(novRun.missing.some(x=>x.tenancyId===east.id&&x.reason==='No rent term covers this period'),'a lease without a rent term is surfaced')
 await h.command('charges.post',{month:'2026-11',fingerprint:'0'.repeat(64)},{status:409})
 assert.equal((await h.command('charges.post',{month:'2026-11',fingerprint:novRun.fingerprint})).posted,4)
 const replay=await h.command('charges.preview',{month:'2026-11'});assert.equal(replay.newLines,0);assert.equal((await h.command('charges.post',{month:'2026-11',fingerprint:replay.fingerprint})).posted,0)
 const dec=await h.command('charges.preview',{month:'2026-12'})
 assert.deepEqual(line(dec,b.id,'rent').map(l=>l.periodStart),['2026-12-03','2026-12-10','2026-12-17','2026-12-24','2026-12-31'])
 await h.command('charges.post',{month:'2026-12',fingerprint:dec.fingerprint})
 await h.command('term.amend',{termId:rent.id,effective:'2026-12-15',amount:'2100.00'},{status:409})
 const amended=await h.command('term.amend',{termId:rent.id,effective:'2027-01-01',amount:'2100.00'})
 const jan=await h.command('charges.preview',{month:'2027-01'});assert.deepEqual(line(jan,a.id,'rent').map(l=>[l.termId,l.amountCents]),[[amended.id,210000]]);assert.equal(line(jan,a.id,'concession').length,0)
 await h.command('charges.post',{month:'2027-01',fingerprint:jan.fingerprint})
 const la=(await h.state(a.id)).ledger,lb=(await h.state(b.id)).ledger
 assert.deepEqual(la.charges.filter(q=>q.term_id&&q.description.startsWith('Rent')).map(q=>q.amount_cents),[106667,200000,210000],'posted rent history is kept after the amendment')
 assert.deepEqual(la.adjustments.map(x=>x.amount_cents),[5333,10000]);assert.equal(la.balanceCents,106667+1333+200000+2500+210000+2500-5333-10000)
 assert.equal(lb.charges.filter(q=>q.period_start==='2026-12-31').length,1,'a period crossing a month boundary posts once');assert.equal(new Set(lb.charges.map(q=>q.reference)).size,lb.charges.length)
 // PORT-002: a duplex with two units; end one lease, move a resident to the other unit, read each unit's dated history.
 const portfolio=await h.command('portfolio.add',{name:'East Bay'})
 const duplex=await h.command('property.add',{portfolioId:portfolio.id,name:'Linden Duplex',address:'412 Linden Street, Oakland, CA 94607',kind:'duplex',timeZone:'America/Los_Angeles'})
 const upper=await h.command('unit.add',{propertyId:duplex.id,identifier:'A',bedrooms:'2',bathrooms:'1',amenities:'Washer/dryer, Parking'})
 const lower=await h.command('unit.add',{propertyId:duplex.id,identifier:'B',bedrooms:'3',bathrooms:'1.5',amenities:'Yard'})
 await h.command('unit.add',{propertyId:duplex.id,identifier:'A',bedrooms:'1',bathrooms:'1'},{status:409})
 const leaseA=await h.command('tenancy.create',{...tenancyInput,unitId:upper.id,tenantName:'Rosa Diaz',tenantEmail:'linden-a@example.test',startDate:'2025-06-01',endDate:'2036-05-31',rent:'2400.00',cadence:'monthly'})
 const leaseB=await h.command('tenancy.create',{...tenancyInput,unitId:lower.id,tenantName:'Sam Okoro',tenantEmail:'linden-b@example.test',startDate:'2025-03-01',endDate:'2027-02-28',rent:'2900.00',cadence:'monthly'})
 await h.command('tenancy.create',{...tenancyInput,unitId:upper.id,tenantEmail:'overlap@example.test',startDate:'2026-01-01',endDate:'2026-12-31',rent:'2400.00'},{status:409})
 const placed=(await h.state()).tenancies.find(x=>x.id===leaseA.id);assert.deepEqual([placed.address,placed.time_zone,placed.unit_id],['Unit A, 412 Linden Street, Oakland, CA 94607','America/Los_Angeles',upper.id])
 await h.command('tenancy.transfer',{tenancyId:leaseA.id,unitId:lower.id,moveIn:'2026-01-15'},{status:409})
 await h.command('tenancy.end',{tenancyId:leaseB.id,moveOut:'2025-12-31',reason:'Moved out early with notice'})
 const transfer=await h.command('tenancy.transfer',{tenancyId:leaseA.id,unitId:lower.id,moveIn:'2026-01-15'})
 const units=(await h.state()).portfolios.find(f=>f.id===portfolio.id).properties[0].units,unitA=units.find(u=>u.id===upper.id),unitB=units.find(u=>u.id===lower.id)
 assert.deepEqual([unitA.bedrooms,unitA.amenities,unitA.occupancy,unitB.occupancy],[2,['Washer/dryer','Parking'],'vacant','occupied'])
 assert.deepEqual(unitA.history.map(l=>[l.id,l.start_date,l.occupiedTo,l.end_reason,l.state]),[[leaseA.id,'2025-06-01','2026-01-14','Transferred to unit B','past']])
 assert.deepEqual(unitB.history.map(l=>[l.id,l.start_date,l.occupiedTo,l.state,l.transferred_from]),[[leaseB.id,'2025-03-01','2025-12-31','past',null],[transfer.id,'2026-01-15','2036-05-31','current',leaseA.id]])
 assert.ok((await h.state()).tenancies.some(x=>x.id===leaseA.id&&x.ended_on==='2026-01-14'),'the ended lease is kept')
 const page=await(await h.request('/app?tab=properties')).text()
 for(const text of ['Linden Duplex','Unit A · 2 bd · 1 ba · Washer/dryer, Parking','Unit B · 3 bd · 1.5 ba · Yard','Moved out early with notice','Transferred to unit B'])assert.ok(page.includes(text),text)

 // PORT-003: owners with shares, a dated transfer, and income, fee and reserve allocated on each side of the transfer date.
 const addOwner=p=>h.command('owner.add',{kind:'individual',mailingAddress:'1 Elm Street, Oakland, CA 94607',...p})
 const ruiz=await addOwner({legalName:'Ana Ruiz',email:'ana@example.test'}),holdings=await addOwner({kind:'entity',legalName:'Linden Holdings LLC',email:'llc@example.test'}),ito=await addOwner({legalName:'Ben Ito',email:'ben@example.test'})
 await h.command('owner.w9',{ownerId:ruiz.id,status:'requested',date:'2025-11-01'});await h.command('owner.w9',{ownerId:ruiz.id,status:'received',date:'2025-11-10',location:'Owner files: Ruiz W-9'})
 await h.command('owner.w9',{ownerId:holdings.id,status:'received',date:'2025-11-10'},{status:400})
 const setShares=(from,reason,list,opts)=>h.command('ownership.set',{propertyId:duplex.id,effectiveFrom:from,reason,...Object.fromEntries(list.map(([o,pct])=>['share:'+o.id,pct]))},opts)
 await setShares('2025-01-01','Deed 2019',[[ruiz,'60'],[holdings,'30']],{status:400})
 await setShares('2025-01-01','Deed 2019',[[ruiz,'66.67'],[holdings,'33.33']])
 await h.command('agreement.set',{propertyId:duplex.id,starts:'2025-01-01',feePercent:'8',reserve:'500.00',reference:'Management agreement 2025, section 4'})
 await setShares('2025-10-01','Grant deed 2025-0142: Ana Ruiz to Ben Ito',[[ito,'66.67'],[holdings,'33.33']])
 await setShares('2025-09-15','Earlier date',[[ito,'100']],{status:409})
 const linSep=await h.command('rent.charge',{tenancyId:leaseB.id,dueDate:'2025-09-01',amount:'1000.01',description:'September rent',reference:'LIN-SEP'})
 await h.command('rent.receipt',{chargeId:linSep.id,amount:'1000.01',receivedDate:'2025-09-30',reference:'LIN-R1'})
 const linOct=await h.command('rent.charge',{tenancyId:leaseB.id,dueDate:'2025-10-01',amount:'1000.00',description:'October rent',reference:'LIN-OCT'})
 await h.command('rent.receipt',{chargeId:linOct.id,amount:'1000.00',receivedDate:'2025-10-01',reference:'LIN-R2'})
 const allocation=async o=>(await(await h.request(`/api/owner-statement?ownerId=${o.id}&from=2025-09-01&to=2025-10-31`)).json())
 const [ruizStatement,itoStatement,holdingsStatement]=await Promise.all([ruiz,ito,holdings].map(allocation)),allocLine=r=>[r.date,r.reference,r.receiptCents,r.shareBp,r.allocatedCents,r.feeCents,r.netCents]
 assert.deepEqual(ruizStatement.rows.map(allocLine),[['2025-09-30','LIN-R1',100001,6667,66671,5334,61337]],'before the transfer the seller earns, with the remainder cent on the larger share')
 assert.deepEqual(itoStatement.rows.map(allocLine),[['2025-10-01','LIN-R2',100000,6667,66670,5334,61336]],'from the transfer date the buyer earns')
 assert.deepEqual(holdingsStatement.rows.map(allocLine),[['2025-09-30','LIN-R1',100001,3333,33330,2666,30664],['2025-10-01','LIN-R2',100000,3333,33330,2666,30664]])
 const reserve=r=>[r.from,r.to,r.reserveCents,r.shareBp,r.ownerReserveCents]
 assert.deepEqual([ruizStatement,itoStatement,holdingsStatement].map(x=>x.reserves.map(reserve)),[[['2025-09-01','2025-09-30',50000,6667,33335]],[['2025-10-01','2025-10-31',50000,6667,33335]],[['2025-09-01','2025-09-30',50000,3333,16665],['2025-10-01','2025-10-31',50000,3333,16665]]],'the reserve requirement is shared on each side of the transfer')
 const ownerCsv=await(await h.request(`/api/owner-statement?ownerId=${holdings.id}&from=2025-09-01&to=2025-10-31&format=csv`)).text()
 for(const text of ['Linden Holdings LLC','LIN-R2','"666.60"','"613.28"','Reserve requirement share','"166.65"','not cash held'])assert.ok(ownerCsv.includes(text),text)
 assert.equal((await h.request(`/api/owner-statement?ownerId=${ruiz.id}&from=2025-09-01&to=2025-10-31`,{as:member})).status,403)
 const heldShares=(await h.state()).ownership,memberShares=(await(await h.request('/api/state',{as:member})).json()).ownership
 assert.deepEqual(heldShares.byProperty[duplex.id].sets.map(s=>[s.effective_from,s.shares.map(x=>[x.legal_name,x.share_bp])]),[['2025-01-01',[['Ana Ruiz',6667],['Linden Holdings LLC',3333]]],['2025-10-01',[['Ben Ito',6667],['Linden Holdings LLC',3333]]]])
 assert.equal(memberShares.directory,null);assert.equal(memberShares.byProperty[duplex.id].sets.length,2)
 const ownersPage=await(await h.request('/app?tab=properties')).text()
 for(const text of ['Owners:</strong> Ben Ito 66.67%, Linden Holdings LLC 33.33% from Oct 1, 2025','Ana Ruiz 66.67%','W-9 received Nov 10, 2025','Management fee 8% of collected rent','reserve requirement $500.00'])assert.ok(ownersPage.includes(text),text)

 // WORK-013: make-ready unit A after its resident moved out; delay the repair and read the cleaning, listing and ready-date effects.
 await h.command('turnover.open',{unitId:lower.id,moveOut:'2026-01-14'},{status:409})
 const board={id:transfer.turnoverId}
 assert.ok(board.id,'PORT-006 transfer opens the WORK-013 board automatically')
 await h.command('turnover.open',{unitId:upper.id,moveOut:'2026-01-14'},{status:409})
 const read=async()=>(await h.state()).turnovers.find(x=>x.id===board.id),kind=(x,k)=>x.tasks.find(t=>t.kind===k),dates=(x,ks)=>ks.map(k=>[kind(x,k).start,kind(x,k).end])
 const planned=await read()
 assert.deepEqual(dates(planned,['inspection','repair','cleaning','listing']),[['2026-01-15','2026-01-15'],['2026-01-16','2026-01-18'],['2026-01-19','2026-01-19'],['2026-01-20','2026-01-20']]);assert.deepEqual([planned.readyDate,planned.vacancyDays],['2026-01-21',6])
 await h.command('turnover.task.update',{taskId:kind(planned,'repair').id,delayDays:'2',durationDays:'4',assignee:'River Plumbing',quote:'640.00'})
 const revised=await read()
 assert.deepEqual(dates(revised,['repair','cleaning','listing']),[['2026-01-18','2026-01-21'],['2026-01-22','2026-01-22'],['2026-01-23','2026-01-23']]);assert.deepEqual([revised.readyDate,revised.vacancyDays],['2026-01-24',9])
 for(const t of revised.tasks)await h.command('turnover.task.submit',{taskId:t.id},{as:member})
 await h.command('turnover.task.check',{taskId:kind(revised,'cleaning').id},{status:409})
 await h.command('turnover.task.check',{taskId:kind(revised,'inspection').id},{as:member,status:403})
 await h.command('turnover.publish',{turnoverId:board.id},{status:409})
 for(const k of ['inspection','utility','deposit','repair','cleaning','listing'])await h.command('turnover.task.check',{taskId:kind(revised,k).id})
 const local=(await h.state()).portfolios.find(f=>f.id===portfolio.id).properties[0].today,tomorrow=new Date(Date.parse(local+'T00:00:00Z')+864e5).toISOString().slice(0,10)
 const published=await h.command('turnover.publish',{turnoverId:board.id});assert.equal(published.availableOn,tomorrow>'2026-01-24'?tomorrow:'2026-01-24')
 assert.equal((await h.state()).portfolios.find(f=>f.id===portfolio.id).properties[0].units.find(u=>u.id===upper.id).available_on,published.availableOn)
 assert.ok((await(await h.request('/app?tab=properties')).text()).includes('Ready: available from '),'the board shows the published date')

 await householdJourney()
 await rulePackJourney()
 // PORT-004: co-tenants, a guarantor and others on Rosa's lease; move the co-tenant to another lease; balances, recipients and document rights stay with each household.
 const pine=await h.command('tenancy.create',{...tenancyInput,address:'Unit 2, 9 Pine Street, Oakland, CA',tenantName:'Ana Pine',tenantEmail:'pine@example.test',startDate:'2025-01-01',endDate:'2036-12-31',rent:'1500.00',cadence:'monthly'})
 const lee=await h.command('household.add',{tenancyId:transfer.id,role:'co_tenant',name:'Lee Park',email:'lee@example.test',joined:'2026-01-15'})
 await h.command('household.add',{tenancyId:transfer.id,role:'guarantor',name:'Maria Diaz',contactBy:'mail',joined:'2026-01-15'})
 await h.command('household.add',{tenancyId:transfer.id,role:'occupant',name:'Tomas Diaz',contactBy:'none',joined:'2026-01-15'})
 await h.command('household.add',{tenancyId:transfer.id,role:'emergency_contact',name:'Ines Diaz',phone:'(510) 555-0199',joined:'2026-01-15'})
 await h.command('household.add',{tenancyId:transfer.id,role:'co_tenant',name:'Nobody',contactBy:'email',joined:'2026-01-15'},{status:400})
 await h.command('rent.charge',{tenancyId:transfer.id,dueDate:'2026-02-01',amount:'2400.00',description:'February rent',reference:'LINDEN-B-2026-02'})
 await h.command('rent.charge',{tenancyId:pine.id,dueDate:'2026-02-01',amount:'1500.00',description:'February rent',reference:'PINE-2026-02'})
 await h.command('household.move',{memberId:lee.id,toTenancyId:transfer.id,date:'2026-02-01'},{status:400})
 const moveLee=await h.command('household.move',{memberId:lee.id,toTenancyId:pine.id,date:'2026-02-01'})
 const rosa=(await h.state(transfer.id)).household,ana=(await h.state(pine.id)).household,who=(hh,name)=>hh.members.find(m=>m.name===name)
 assert.deepEqual([rosa.balanceCents,rosa.recipients,rosa.liable],[240000,['Rosa Diaz','Maria Diaz'],['Rosa Diaz','Maria Diaz']])
 assert.deepEqual([who(rosa,'Lee Park').left_on,who(rosa,'Lee Park').current,who(rosa,'Lee Park').documents,who(rosa,'Lee Park').moved_to],['2026-01-31',false,false,moveLee.id])
 assert.deepEqual(['Tomas Diaz','Ines Diaz'].map(n=>[who(rosa,n).liable,who(rosa,n).recipient,who(rosa,n).documents]),[[false,false,false],[false,false,false]])
 assert.deepEqual([who(rosa,'Maria Diaz').liable,who(rosa,'Maria Diaz').recipient,who(rosa,'Maria Diaz').contact_by],[true,true,'mail'])
 assert.deepEqual([ana.balanceCents,ana.recipients,ana.liable,who(ana,'Lee Park').joined,who(ana,'Lee Park').documents],[150000,['Ana Pine','Lee Park'],['Ana Pine','Lee Park'],'2026-02-01',true])
 const leasePage=await(await h.request('/app?tab=tenancy&tenancy='+transfer.id)).text()
 for(const text of ['<strong>Maria Diaz</strong> · guarantor','liable for the balance · receives notices by mail · sees lease documents','<strong>Tomas Diaz</strong> · occupant','no lease rights','Balance $2,400.00 is this lease’s; liable: Rosa Diaz, Maria Diaz.'])assert.ok(leasePage.includes(text),text)

 // REPORT-001: an as-of rent roll before and after a scheduled move-in and renewal, its downloads, and one month's collections.
 await h.command('unit.update',{unitId:upper.id,bedrooms:'2',bathrooms:'1',amenities:'Washer/dryer, Parking',marketRent:'2500.00'})
 await h.command('unit.update',{unitId:lower.id,bedrooms:'3',bathrooms:'1.5',amenities:'Yard',marketRent:'2950.00'})
 // The scheduled move-in starts on the first of the month after next, so it stays ahead of today and is never this month's new lease (ACCT-009 below).
 const monthStart=n=>{const d=new Date(Date.parse(local.slice(0,8)+'01T00:00:00Z'));d.setUTCMonth(d.getUTCMonth()+n);return d.toISOString().slice(0,10)}
 const kaiStart=monthStart(2),kaiEnd=new Date(Date.parse(monthStart(14)+'T00:00:00Z')-864e5).toISOString().slice(0,10),beforeKai=monthStart(1).slice(0,8)+'15',afterKai=kaiStart.slice(0,8)+'15'
 const moveIn=await h.command('tenancy.create',{...tenancyInput,unitId:upper.id,tenantName:'Kai Moreno',tenantEmail:'kai@example.test',startDate:kaiStart,endDate:kaiEnd,rent:'2550.00',cadence:'monthly'})
 const renewal=await h.command('renewal.prepare',{tenancyId:transfer.id,endDate:'2037-05-31',rent:'2500.00',source:'Renewal letter'},{as:member});await h.command('proposal.approve',{proposalId:renewal.id})
 const roll=async asOf=>(await(await h.request(`/api/rent-roll?asOf=${asOf}&propertyId=${duplex.id}`)).json())
 const before=await roll(beforeKai),after=await roll(afterKai),renewed=await roll('2036-06-15')
 const st=(r,id)=>r.rows.find(x=>x.unitId===id)
 assert.deepEqual([before.totals.units,before.totals.occupiedUnits,before.totals.vacantUnits,before.totals.contractRent],[2,1,1,[{currency:'USD',cents:240000}]])
 assert.deepEqual([st(before,upper.id).state,st(before,upper.id).nextLease.tenancyId],['vacant, leased',moveIn.id])
 assert.deepEqual([after.totals.occupiedUnits,after.totals.vacantUnits,after.totals.contractRent,after.totals.marketRent],[2,0,[{currency:'USD',cents:495000}],[{currency:'USD',cents:545000}]])
 assert.deepEqual([st(renewed,lower.id).contractRentCents,st(after,lower.id).contractRentCents],[250000,240000],'the renewed rent applies after the earlier period ends')
 const vacantOnly=await(await h.request(`/api/rent-roll?asOf=${beforeKai}&propertyId=${duplex.id}&occupancy=vacant`)).json();assert.deepEqual(vacantOnly.rows.map(x=>x.unitId),[upper.id])
 const dl=async f=>Buffer.from(await(await h.request(`/api/rent-roll?asOf=${beforeKai}&propertyId=${duplex.id}&occupancy=vacant&format=${f}`)).arrayBuffer())
 const [rollCsv,rollXlsx,rollPdf]=[await dl('csv'),await dl('xlsx'),await dl('pdf')]
 assert.match(rollCsv.toString(),/"East Bay","Linden Duplex","A","2","vacant, leased"/);assert.ok(!rollCsv.toString().includes('"B"'),'the download keeps the filter')
 assert.equal(rollXlsx.subarray(0,2).toString(),'PK');assert.ok(rollXlsx.toString('latin1').includes('<t>vacant, leased</t>'))
 assert.equal(rollPdf.subarray(0,8).toString(),'%PDF-1.4');assert.ok(rollPdf.toString('latin1').includes('vacant, leased'))
 await h.command('rent.charge',{tenancyId:west.id,dueDate:'2026-02-01',amount:'620.00',description:'February rent',reference:'5B-2026-02'})
 await h.command('rent.charge',{tenancyId:east.id,dueDate:'2026-02-01',amount:'2400.00',description:'February rent',reference:'5A-2026-02'})
 const audFeb=await h.command('rent.charge',{tenancyId:old.id,dueDate:'2026-02-01',amount:'1850.00',description:'February rent',reference:'HIST-2026-02'})
 const feb=async id=>(await h.state(id)).ledger.charges.find(q=>q.due_date==='2026-02-01').id
 await h.command('rent.receipt',{chargeId:await feb(transfer.id),amount:'2400.00',receivedDate:'2026-02-02',reference:'ACH-ROSA-02',method:'ach'})
 await h.command('rent.receipt',{chargeId:await feb(west.id),amount:'620.00',receivedDate:'2026-02-03',reference:'CARD-5B-02',method:'card'})
 await h.command('rent.receipt',{chargeId:audFeb.id,amount:'1850.00',receivedDate:'2026-02-03',reference:'CASH-HIST-02',method:'cash'})
 await h.command('rent.receipt',{chargeId:await feb(pine.id),amount:'1000.00',receivedDate:'2026-02-04',reference:'CASH-PINE-02',method:'cash'})
 const month=await(await h.request('/api/collections?month=2026-02')).json(),lease=id=>month.leases.find(l=>l.tenancyId===id)
 assert.deepEqual([transfer.id,west.id,old.id,pine.id,east.id].map(id=>lease(id).state),['paid by ACH','paid by card','paid by cash','partial','unpaid'])
 for(const id of [transfer.id,west.id,old.id,pine.id,east.id]){const l=(await h.state(id)).ledger,ids=new Set(l.charges.filter(q=>q.due_date.startsWith('2026-02')).map(q=>q.id));assert.equal(lease(id).collectedCents,l.receipts.filter(r=>ids.has(r.charge_id)).reduce((s,r)=>s+r.amount_cents,0))}
 const usd=month.totals.find(x=>x.currency==='USD'),aud=month.totals.find(x=>x.currency==='AUD'),mine=month.leases.filter(l=>l.currency==='USD')
 assert.deepEqual([usd.billedCents,usd.collectedCents,usd.paidInFull,usd.leases,usd.pendingCents],[mine.reduce((s,l)=>s+l.billedCents,0),mine.reduce((s,l)=>s+l.collectedCents,0),mine.filter(l=>l.paidInFull).length,mine.length,0])
 assert.deepEqual([aud.billedCents,aud.collectedCents,aud.paidInFull],[185000,185000,1])
 const rollPage=await(await h.request(`/app?tab=properties&asOf=${afterKai}&propertyId=${duplex.id}&month=2026-02`)).text()
 assert.ok(rollPage.includes(`As of ${new Date(afterKai+'T00:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})}: 2 units · 2 occupied · 0 vacant`));assert.ok(rollPage.includes('A$1,850.00 collected of A$1,850.00 billed · 1 of 1 leases paid in full'))
 // ACCT-009: a dated 2026 fee schedule on the duplex; February's rent receipt and a new lease, then this month's approved renewal; replay charges nothing twice; the owner's override holds; each owner statement names the agreement.
 await h.command('agreement.set',{propertyId:duplex.id,starts:'2026-02-01',feePercent:'8',reserve:'500.00',leasingFee:'1000.00',renewalFee:'250.00',minimumFee:'300.00',feeTaxPercent:'4.5',markupPercent:'10',reference:'Management agreement 2026, schedule A'})
 const jo=await h.command('tenancy.create',{...tenancyInput,unitId:upper.id,tenantName:'Jo Lane',tenantEmail:'jo@example.test',startDate:'2026-02-15',endDate:'2026-11-30',rent:'2400.00',cadence:'monthly'})
 await h.command('fees.run',{propertyId:duplex.id,month:'2026-02'},{as:member,status:403})
 const febFees=await h.command('fees.run',{propertyId:duplex.id,month:'2026-02'}),feeLine=l=>[l.kind,l.ownerId,l.amountCents,l.taxCents]
 assert.equal(febFees.posted,6)
 assert.deepEqual(febFees.lines.map(feeLine),[['management',ito.id,12801,576],['management',holdings.id,6399,288],['leasing',ito.id,66670,3000],['leasing',holdings.id,33330,1500],['minimum',ito.id,7201,324],['minimum',holdings.id,3599,162]],'8% of each owner share, a flat leasing fee by share, and the top-up to the $300 minimum with the remainder cent on the larger share; 4.5% tax half up')
 assert.deepEqual([febFees.lines[0].sourceLabel,febFees.lines[0].baseCents,febFees.lines[0].rateBp,febFees.lines[0].agreementReference],['Receipt ACH-ROSA-02',160008,800,'Management agreement 2026, schedule A'],'each line shows its source and agreement')
 assert.equal((await h.command('fees.run',{propertyId:duplex.id,month:'2026-02'})).posted,0,'a replayed run charges nothing twice')
 const renewalMonth=local.slice(0,7),nowFees=await h.command('fees.run',{propertyId:duplex.id,month:renewalMonth})
 assert.deepEqual(nowFees.lines.map(feeLine),[['renewal',ito.id,16668,750],['renewal',holdings.id,8332,375]],'the renewal approved this month; no minimum until the month ends')
 const feeRows=(await(await h.mf.getD1Database('DB')).prepare("SELECT id,owner_id,kind FROM tt_fees WHERE property_id=? AND month='2026-02'").bind(duplex.id).all()).results,waived=feeRows.find(f=>f.kind==='minimum'&&f.owner_id===holdings.id)
 await h.command('fee.override',{feeId:waived.id,amount:'0',reason:'Minimum waived per owner email'},{as:member,status:403})
 await h.command('fee.override',{feeId:waived.id,amount:'0',reason:'Minimum waived per owner email'})
 assert.equal((await h.command('fees.run',{propertyId:duplex.id,month:'2026-02'})).posted,0,'a later run leaves the override alone')
 assert.equal((await h.command('fees.run',{propertyId:duplex.id,month:'2026-09'},{status:409})).error,'period_closed','September is closed (ACCT-011)')
 const feeStatement=async o=>(await(await h.request(`/api/owner-statement?ownerId=${o.id}&from=2026-02-01&to=${local}`)).json())
 const [itoFees,holdingsFees]=[await feeStatement(ito),await feeStatement(holdings)]
 assert.deepEqual(itoFees.rows.map(r=>[r.reference,r.allocatedCents,r.agreementReference]),[['ACH-ROSA-02',160008,'Management agreement 2026, schedule A']])
 assert.deepEqual(itoFees.fees.map(f=>[f.kind,f.amountCents,f.agreementReference]),[['management',12801,'Management agreement 2026, schedule A'],['leasing',66670,'Management agreement 2026, schedule A'],['minimum',7201,'Management agreement 2026, schedule A'],['renewal',16668,'Management agreement 2026, schedule A']])
 assert.deepEqual(holdingsFees.fees.filter(f=>f.kind==='minimum').map(f=>[f.amountCents,f.taxCents,f.override]),[[3599,162,null],[-3599,-162,'Minimum waived per owner email']])
 assert.deepEqual([itoFees.cash.availableCents,holdingsFees.cash.availableCents],[160008-103340-4650-33335,79992-48061-2163-16665],'owner cash after fees, tax and the reserve floor')
 const feeCsv=await(await h.request(`/api/owner-statement?ownerId=${holdings.id}&from=2026-02-01&to=${local}&format=csv`)).text()
 for(const text of ['Management agreement 2026, schedule A','Minimum waived per owner email','"131.03"'])assert.ok(feeCsv.includes(text),text)
 assert.ok((await(await h.request('/app?tab=properties')).text()).includes('leasing fee $1,000.00 · renewal fee $250.00 · monthly minimum $300.00 · tax on fees 4.50% · vendor bill markup 10%'))
 // ACCT-016: March's water invoice split by occupant-days across the duplex's leases that authorize water recovery, approved by a second person; a reviewed parking tax rule taxes parking, not storage; tax collected is never owner income.
 const bk=await h.signIn('bookkeeper@example.test'),ac=await h.signIn('accountant@example.test')
 for(const lease of [transfer,jo])await h.command('recovery.authorize',{tenancyId:lease.id,utility:'water',reference:'Lease section 12: water by occupants'},{as:bk})
 const water=await h.command('utility.prepare',{propertyId:duplex.id,utility:'water',vendor:'EBMUD',invoiceReference:'EBMUD-2026-03',periodStart:'2026-03-01',periodEnd:'2026-03-31',dueDate:'2026-04-15',amount:'180.00',formula:'occupants'},{as:bk})
 assert.deepEqual(water.lines.map(x=>[x.tenancyId,x.basisLabel,x.chargeCents]),[[jo.id,'31 occupant-days',6000],[transfer.id,'62 occupant-days',12000]],'Rosa and the occupant Tomas for 31 days; the guarantor and the co-tenant who left in January do not count')
 assert.deepEqual([water.recoverableCents,water.chargedCents,water.unrecoveredCents],[18000,18000,0])
 await h.command('utility.approve',{billId:water.id,fingerprint:water.fingerprint},{as:bk,status:403})
 await h.command('utility.approve',{billId:water.id,fingerprint:water.fingerprint},{as:member,status:403})
 await h.command('utility.approve',{billId:water.id,fingerprint:'0'.repeat(64)},{status:409})
 await h.command('utility.approve',{billId:water.id,fingerprint:water.fingerprint})
 const recovered=[transfer,jo].map(async lease=>(await h.state(lease.id)).ledger.charges.find(q=>q.reference.startsWith('UTIL-EBMUD-2026-03')))
 const [rosaWater,joWater]=await Promise.all(recovered)
 assert.deepEqual([rosaWater.reference,rosaWater.amount_cents,joWater.reference,joWater.amount_cents],['UTIL-EBMUD-2026-03-B',12000,'UTIL-EBMUD-2026-03-A',6000])
 assert.equal(rosaWater.amount_cents+joWater.amount_cents,water.recoverableCents,'source-linked allocations equal the approved recoverable total');assert.match(rosaWater.description,/EBMUD-2026-03 2026-03-01 to 2026-03-31 \(Occupant-days/)
 const rule=await h.command('tax.prepare',{propertyId:duplex.id,kind:'parking',ratePercent:'10',label:'Oakland parking tax',starts:'2026-01-01'},{as:bk})
 assert.equal((await h.command('ancillary.charge',{tenancyId:jo.id,kind:'parking',description:'Parking space 4, February',amount:'75.00',dueDate:'2026-02-15',reference:'PARK-A-2026-02'},{as:bk})).taxCents,0,'an unreviewed rule adds no tax')
 await h.command('tax.review',{ruleId:rule.id},{as:bk,status:403});await h.command('tax.review',{ruleId:rule.id},{as:ac})
 const parking=await h.command('ancillary.charge',{tenancyId:jo.id,kind:'parking',description:'Parking space 4, March',amount:'75.00',dueDate:'2026-03-01',reference:'PARK-A-2026-03'},{as:bk})
 assert.deepEqual([parking.taxCents,(await h.command('ancillary.charge',{tenancyId:jo.id,kind:'storage',description:'Storage locker, March',amount:'40.00',dueDate:'2026-03-01',reference:'STOR-A-2026-03'},{as:bk})).taxCents],[750,0])
 const joLedger=(await h.state(jo.id)).ledger,taxLine=joLedger.charges.find(q=>q.reference==='PARK-A-2026-03-TAX')
 assert.deepEqual([taxLine.amount_cents,taxLine.description,taxLine.tax_rule_id],[750,'Oakland parking tax 10.00% on Parking space 4, March',rule.id])
 await h.command('rent.receipt',{chargeId:parking.id,amount:'75.00',receivedDate:'2026-03-05',reference:'PARK-PAY-1',method:'card'})
 await h.command('rent.receipt',{chargeId:taxLine.id,amount:'7.50',receivedDate:'2026-03-05',reference:'PARK-TAX-PAY-1',method:'card'})
 const itoMarch=await(await h.request(`/api/owner-statement?ownerId=${ito.id}&from=2026-03-01&to=2026-03-31`)).json()
 assert.deepEqual(itoMarch.rows.map(r=>[r.reference,r.allocatedCents]),[['PARK-PAY-1',5001]],'parking is owner income; the tax collected is not')
 await h.command('term.add',{tenancyId:jo.id,kind:'parking',description:'Parking space 4',amount:'75.00',starts:'2026-04-01'})
 const april=await h.command('charges.preview',{month:'2026-04'});assert.deepEqual(line(april,jo.id,'tax').map(l=>[l.amountCents,l.taxRuleId]),[[750,rule.id]],'a recurring parking charge carries the reviewed tax')
 const recoveryPage=await(await h.request('/app?tab=properties')).text()
 for(const text of ['water · EBMUD invoice EBMUD-2026-03','Oakland parking tax · parking · 10.00%','Leases authorizing recovery'])assert.ok(recoveryPage.includes(text),text)

 await billsJourney()
 await scenarioJourney()
 await leasingReportJourney()
 await delinquencyJourney()
})

test('ROLE-002: residents, delegated contacts, joint owners and vendors see only the record a live grant names; ownership dates, assignments and revocation apply at once; document doors refuse them',()=>portalJourney())
test('PORT-007: versioned documents are found by unit and content, restricted records and other portfolios return 404, uploads are checked, downloads recorded, backup and readable export keep the originals',async()=>{await documentJourney();await documentSecurityJourney()})
test('ACCT-002 designated bank custody preserves beneficiary funds through approved transfers',async()=>{await trustJourney()})





test('ACCT-006: reviewed bank imports, exact matching, outstanding items and guarded three-way close',reconcileJourney)

test('ACCT-012: staff cash drafts preserve opening cash, ownership periods, liabilities and separate deposits',statementJourney)
test('AGENT-008: scoped workloads ignore document instructions, retain human approval, stop revoked queued bookings and cancel follow-ups',agentWorkloadJourney)
test('ACCT-013: cash and accrual statements reconcile unpaid rent and bills, settlement timing and immutable scoped source drills',financialReportJourney)

test('REPORT-006: reviewed owner links enforce send approval, live scope, frozen portal fields, archive isolation and audited hold-aware deletion',reportScheduleJourney)

test('PORTAL-007: scoped request actions, expiry, replacement, validated originals and exact owner decisions',actionRequestJourney)

import {journey as sharedThreadJourney} from './portal-threads.mjs'
test('PORTAL-006: private notes, scoped conversations, exact notices and per-recipient building service evidence survive restore',sharedThreadJourney)

test('LEASE-007: two private adult applications, durable drafts, originals, disclosed submission, requested revisions and verified household fee outcomes with read-only disclosed income review',applicationJourney)

import {journey as referralJourney} from './professional-referrals.mjs'
test('BOUND-002: scoped professional referrals retain held sources, documentary responses and fenced originals',referralJourney)

import {journey as shadowJourney} from './shadow-run.mjs'
test('MOVE-008: owner documentary rent comparison holds per-lease differences, binds exact reviews and preserves private custody',shadowJourney)
