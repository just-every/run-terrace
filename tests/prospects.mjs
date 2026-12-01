import assert from 'node:assert/strict'
import {installation,tenancyInput} from './api/harness.mjs'

/** LEASE-005 and LEASE-006, invoked inside the leasing integration test: await journey(). No new test count. */
export async function journey() {
 const h=await installation({now:'2026-10-27T16:00:00.000Z'});try {
 const place=async(name,n)=>{const f=await h.command('portfolio.add',{name}),p=await h.command('property.add',{portfolioId:f.id,name:name+' Flats',address:`${n} ${name} Road, Oakland, CA 94607`,kind:'multifamily',timeZone:'America/Los_Angeles'});return {f,p}}
 const north=await place('North','10'),west=await place('West','30')
 await h.stepUp()
 const staff={},join=async(key,role,at)=>{const email=key+'@example.test';await h.command('operator.invite',{displayName:key,email,role,['portfolio:'+at.f.id]:'1'});staff[key]=await h.accept(email)}
 await join('leasing','leasing',north);await join('books','bookkeeper',north);await join('reader','member',north);await join('westlease','leasing',west)
 const people=await(await h.request('/auth/operators')).json(),who=k=>people.find(x=>x.email===k+'@example.test').id,as=k=>({as:staff[k]})
 const list=async k=>(await(await h.request('/api/prospects',k?as(k):{})).json()).prospects,get=async(id,k)=>(await list(k)).find(x=>x.id===id)
 // A marketplace listing enquiry with household preferences and per-channel consent.
 const lead={propertyId:north.p.id,name:'Dana Ortiz',email:'dana@example.test',phone:'(510) 555-0142',source:'marketplace',reference:'Zillow enquiry Z-881 for 2-bed at North Flats',bedrooms:'2',occupants:'3',moveIn:'2026-12-01',budget:'2400.00',pets:'one cat',consent_email:'granted',consent_text:'refused'}
 await h.command('prospect.add',lead,{...as('books'),status:403})
 await h.command('prospect.add',lead,{...as('reader'),status:403})
 await h.command('prospect.add',lead,{...as('westlease'),status:404})
 assert.equal((await h.request('/api/prospects',as('books'))).status,403)
 const p1=await h.command('prospect.add',lead,as('leasing'));assert.equal(p1.review,'clear')
 // The same person emails: held as a possible duplicate, never merged or worked until a person reviews it.
 const p2=await h.command('prospect.add',{propertyId:north.p.id,name:'Dana O.',email:'DANA@example.test',source:'email',reference:'Email 2026-10-19 asking about parking'},as('leasing'))
 assert.equal(p2.review,'possible_duplicate');assert.equal(p2.duplicateOf,p1.id)
 assert.equal((await h.command('prospect.assign',{prospectId:p2.id,version:1,assignedTo:who('leasing')},{...as('leasing'),status:409})).error,'review_required')
 assert.match(await(await h.request('/app?tab=prospects',as('leasing'))).text(),/possible duplicate[\s\S]*name="command" value="prospect.review"/)
 assert.equal((await list('reader')).length,2,'a member reads the portfolio prospects');assert.equal((await list('westlease')).length,0,'another portfolio sees none')
 await h.command('prospect.review',{prospectId:p2.id,version:1,decision:'merge',reference:'Same email; same household'},{...as('westlease'),status:404})
 const merged=await h.command('prospect.review',{prospectId:p2.id,version:1,decision:'merge',reference:'Same email; same household'},as('leasing'))
 assert.equal(merged.id,p1.id);assert.deepEqual((await list('leasing')).map(x=>x.id),[p1.id])
 let x=await get(p1.id,'leasing')
 assert.equal(x.first_source,'marketplace');assert.equal(x.first_reference,lead.reference);assert.deepEqual(x.sources,['marketplace','email'],'first-contact attribution stays; the later source is added')
 assert.equal(x.consent.email.state,'unknown','merged consent is the most restrictive');assert.equal(x.consent.text.state,'refused')
 assert.deepEqual(x.preferences,{bedrooms:2,occupants:3,moveIn:'2026-12-01',budgetCents:240000,pets:'one cat',notes:null})
 // Assign leasing staff in the portfolio, respond within consent, and follow the stages to a lease.
 assert.equal((await h.command('prospect.assign',{prospectId:p1.id,version:x.version,assignedTo:who('westlease')},{...as('leasing'),status:409})).error,'not_eligible')
 await h.command('prospect.assign',{prospectId:p1.id,version:x.version,assignedTo:who('leasing')},as('leasing'))
 x=await get(p1.id);assert.equal(x.assigned_to,who('leasing'))
 assert.equal((await h.command('prospect.respond',{prospectId:p1.id,version:x.version,channel:'text',reference:'Texted showing times'},{...as('leasing'),status:409})).error,'consent_refused')
 const r=await h.command('prospect.respond',{prospectId:p1.id,version:x.version,channel:'phone',reference:'Called Dana: offered Saturday showing'},as('leasing'));assert.match(r.notice,/recorded by staff; Terrace did not contact the prospect/)
 let v=r.version
 // Email from the record through the installation's mail provider, only with email consent; an opt-out stops it.
 assert.equal((await h.command('prospect.email',{prospectId:p1.id,version:v,subject:'Showing times',body:'Hi Dana'},{...as('leasing'),status:409})).error,'consent_required')
 v=(await h.command('prospect.consent',{prospectId:p1.id,version:v,channel:'email',state:'granted',reference:'Dana on the phone: email me'},as('leasing'))).version
 await h.command('prospect.email',{prospectId:p1.id,version:v,subject:'x',body:'y'},{...as('reader'),status:403})
 const out=h.messages.length,mailed=await h.command('prospect.email',{prospectId:p1.id,version:v,subject:'Showing times at North Flats',body:'Hi Dana,\nSaturday 10:00 works for a showing.'},as('leasing'))
 assert.equal(mailed.emailOutcome,'accepted');assert.match(mailed.notice,/accepted by the mail provider; delivery to the prospect is not confirmed/)
 const sentMail=h.messages.slice(out);assert.equal(sentMail.length,1);assert.deepEqual(sentMail[0].to,['dana@example.test']);assert.equal(sentMail[0].subject,'Showing times at North Flats');assert.match(sentMail[0].text,/Saturday 10:00/)
 v=(await h.command('prospect.consent',{prospectId:p1.id,version:mailed.version,channel:'email',state:'refused',reference:'Dana replied: unsubscribe'},as('leasing'))).version
 assert.equal((await h.command('prospect.email',{prospectId:p1.id,version:v,subject:'Again',body:'Again'},{...as('leasing'),status:409})).error,'consent_required');assert.equal(h.messages.length,out+1)
 for(const [stage,ref] of [['showing_scheduled','Showing Sat 10:00, office calendar'],['shown','Shown by leasing; liked the unit'],['applied','Paper application received with ID']]){v=(await h.command('prospect.stage',{prospectId:p1.id,version:v,stage,on:'2026-10-24',reference:ref},as('leasing'))).version}
 assert.equal((await h.command('prospect.stage',{prospectId:p1.id,version:v,stage:'shown',on:'2026-10-25',reference:'back'},{...as('leasing'),status:400})).error,'invalid_stage')
 v=(await h.command('prospect.stage',{prospectId:p1.id,version:v,stage:'offer',on:'2026-10-26',reference:'Offer letter 2026-10-26'},as('leasing'))).version
 await h.command('prospect.stage',{prospectId:p1.id,version:v,stage:'leased',on:'2026-10-28',reference:'Lease signed for Unit 2B'},as('leasing'))
 x=await get(p1.id);assert.equal(x.stage,'leased');assert.equal(x.first_source,'marketplace')
 assert.deepEqual(x.history.map(e=>e.kind),['enquiry','enquiry','duplicate_held','source','merged','assigned','response','consent','email','email_result','consent','stage','stage','stage','stage','stage'])
 const [written,result]=x.history.filter(e=>e.kind.startsWith('email'));assert.equal(written.detail.subject,'Showing times at North Flats');assert.match(written.detail.body,/Saturday 10:00/);assert.equal(result.detail.outcome,'accepted');assert.equal(result.detail.emailEvent,written.id)
 assert.deepEqual(x.history.filter(e=>e.kind==='stage').map(e=>e.detail.to),['showing_scheduled','shown','applied','offer','leased'])
 await h.command('prospect.respond',{prospectId:p1.id,version:x.version,channel:'phone',reference:'late'},{...as('leasing'),status:409})
 // A lost prospect needs a reason; a phone lead kept separate after review; no bank data reaches leasing.
 const p3=await h.command('prospect.add',{propertyId:north.p.id,name:'Lee Park',phone:'+1 510 555 0142',source:'phone',reference:'Call log 2026-10-20 09:12'},as('leasing'))
 assert.equal(p3.review,'clear','the matching prospect is leased, so this is not a duplicate')
 assert.equal((await h.command('prospect.stage',{prospectId:p3.id,version:1,stage:'lost',on:'2026-10-21',reference:'Call',lostReason:'other'},{...as('leasing'),status:400})).error,'invalid_input')
 await h.command('prospect.stage',{prospectId:p3.id,version:1,stage:'lost',on:'2026-10-21',reference:'Call: found a cheaper place',lostReason:'price'},as('leasing'))
 assert.equal((await get(p3.id)).lost_reason,'price')
 const p4=await h.command('prospect.add',{propertyId:north.p.id,name:'Sam Park',phone:'510-555-0199',source:'walk_in',reference:'Walk-in 2026-10-21'},as('leasing')),p5=await h.command('prospect.add',{propertyId:north.p.id,name:'Sam Park Jr',phone:'5105550199',source:'referral',reference:'Referred by Dana'},as('leasing'))
 assert.equal(p5.duplicateOf,p4.id);await h.command('prospect.review',{prospectId:p5.id,version:1,decision:'separate',reference:'Different person, same family phone'},as('leasing'))
 assert.equal((await get(p5.id)).review,'kept_separate')
 assert.ok(!/routing|bank|\bein\b/i.test(JSON.stringify(await list('leasing'))));await h.command('account.add',{},{...as('leasing'),status:403})
 await vacancyShowings(h,north.p,west.p,[p4,p5],as,get)
 // SAFE-004: the owner erases a prospect on request; history keeps an opaque alias.
 await h.setTime('2026-10-27T16:01:00.000Z')
 await h.command('prospect.erase',{prospectId:p3.id,version:2,reason:'Erasure request email 2026-10-22'},{...as('leasing'),status:403})
 await h.command('prospect.erase',{prospectId:p3.id,version:2,reason:'Erasure request email 2026-10-22'})
 assert.equal(await get(p3.id),undefined);const rows=(await(await h.request('/api/history?action=prospect.erase')).json()).rows;assert.equal(rows[0].subject,'prospect-'+p3.id);assert.ok(!JSON.stringify(rows).includes('Lee Park'))
 } finally {await h.close()}
}

async function vacancyShowings(h,property,otherProperty,prospects,as,get) {
 const unit=(identifier,at=property)=>h.command('unit.add',{propertyId:at.id,identifier,bedrooms:2,bathrooms:1})
 const vacant=await unit('2B'),occupied=await unit('4C'),laterOccupied=await unit('8A'),outside=await unit('1A',otherProperty)
 const occupy=u=>h.command('tenancy.create',{...tenancyInput,unitId:u.id,tenantName:'Private Resident',startDate:'2026-10-20',endDate:'2026-11-10'})
 await occupy(occupied)
 const command='prospect.showing.offer',day='2026-10-29',staff=as('leasing')
 const input=(p,u,start,end)=>({prospectId:p.id,unitId:u.id,day,start,end})
 const base=input(prospects[0],vacant,'09:00','10:00')
 await h.command(command,base,{...as('reader'),status:403})
 await h.command(command,base,{...as('westlease'),status:404})
 await h.command(command,{...base,unitId:outside.id},{...staff,status:404})
 assert.equal((await h.command(command,{...base,unitId:occupied.id},{...staff,status:409})).error,'unit_occupied')
 await h.command(command,{...base,day:'2026-11-01',start:'01:15',end:'02:00'},{...staff,status:400})
 // Use the actual staff form door for the first offer and the command door for the additional windows.
 const offered=await h.request('/app/command',{...staff,method:'POST',form:new URLSearchParams({...base,command,tab:'prospects'})})
 assert.equal(offered.status,303)
 const linkFrom=(html,name)=>{
  const cards=[...html.matchAll(/<article class="card"><h3>(Sam Park(?: Jr)?) <span[\s\S]*?<\/article>/g)]
  const card=cards.find(match=>match[1]===name)?.[0]??''
  const link=card.match(/name="showingLink" type="url" readonly value="([^"]+)"/)?.[1]
  assert.ok(link,'leasing can copy the private link from the right prospect card')
  const parsed=new URL(link)
  return {card,path:parsed.pathname+parsed.search}
 }
 const staffPage=async()=>await(await h.request('/app?tab=prospects',staff)).text()
 const earlyLink=linkFrom(await staffPage(),'Sam Park')
 await h.command(command,base,{...staff,status:409})
 const cases=[]
 for (const [index,prospect] of prospects.entries()) {
  const offer=(u,start,end)=>h.command(command,input(prospect,u,start,end),staff)
  const exact=index ? await offer(vacant,'09:00','10:00') : null
  const shortLink=index ? linkFrom(await staffPage(),'Sam Park Jr') : earlyLink
  const overlap=await offer(vacant,'09:30','10:30'),alternate=await offer(vacant,'11:00','12:00')
  const invalidated=await offer(laterOccupied,'13:00','14:00')
  cases.push({prospect,exact:exact?.id,overlap:overlap.id,alternate:alternate.id,invalidated:invalidated.id,shortLink})
 }
 await occupy(laterOccupied)
 const staffHtml=await staffPage()
 const readerHtml=await(await h.request('/app?tab=prospects',as('reader'))).text()
 const otherHtml=await(await h.request('/app?tab=prospects',as('westlease'))).text()
 assert.ok(!readerHtml.includes('name="showingLink"')&&!otherHtml.includes('name="showingLink"'))
 for (const [index,c] of cases.entries()) {
  const {card,path}=linkFrom(staffHtml,index ? 'Sam Park Jr' : 'Sam Park')
  assert.ok(card.includes('Offer showing slot'))
  assert.ok(!card.includes('>Unit 4C</option>')&&!card.includes('>Unit 8A</option>'))
  c.path=path
 }
 const read=c=>h.request(c.path,{as:''})
 const submit=(c,action,offerId='',currentId='',opts={})=>h.request(c.path,{
  as:'',method:'POST',form:new URLSearchParams({action,offerId,currentId}),...opts,
 })
 const bookingId=html=>{
  const value=html.match(/name="currentId" value="([^"]+)"/)?.[1]
  assert.ok(value,'the page identifies the current reservation for safe changes')
  return value
 }
 const [first,second]=cases
 assert.equal((await read(earlyLink)).status,200)
 assert.equal((await submit(earlyLink,'book',first.alternate)).status,409,'a link cannot book times beyond its expiry')
 const response=await read(first)
 assert.equal(response.status,200)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.equal(response.headers.get('referrer-policy'),'strict-origin')
 const page=await response.text()
 assert.match(page,/Thursday, October 29, 2026, 9:00 AM PDT/)
 assert.ok(!/Sam Park|Private Resident|4C|8A/.test(page),'the private page projects only bookable times on this record')
 first.exact=[...page.matchAll(/<option value="([^"]+)">Unit 2B · [^<]*9:00 AM PDT/g)][0]?.[1]
 assert.ok(first.exact)
 assert.equal((await read({path:first.path.slice(0,-1)+(first.path.endsWith('0')?'1':'0')})).status,404)
 assert.equal((await h.request('/showing',{as:''})).status,404)
 assert.equal((await submit(first,'book',first.exact,'',{originHeader:'https://other.example.test'})).status,403)
 assert.equal((await submit(first,'book',second.exact)).status,409,'a valid invitation cannot claim another prospect’s offer')
 assert.equal((await submit(first,'book',first.invalidated)).status,409,'recheck occupancy after an offer was issued')
 const race=await h.atOnce(cases.map(c=>[c.path,{as:'',method:'POST',form:new URLSearchParams({action:'book',offerId:c.exact,currentId:''})}]))
 assert.deepEqual(race.map(r=>r.status).sort(),[303,409],'exactly one of two competing prospects can claim the unit')
 const winner=race[0].status===303?first:second,loser=winner===first?second:first
 const booked=await(await read(winner)).text(),oldId=bookingId(booked)
 assert.match(booked,/Booked: Unit 2B/)
 assert.equal((await get(winner.prospect.id)).stage,'showing_scheduled')
 assert.equal((await submit(loser,'book',loser.overlap)).status,409,'partial overlaps also conflict')
 assert.equal((await submit(winner,'book',winner.alternate,oldId)).status,303)
 assert.equal((await submit(winner,'cancel','',oldId)).status,409,'a stale form cannot cancel the new booking')
 const newId=bookingId(await(await read(winner)).text())
 assert.equal((await read(winner.shortLink)).status,404,'an older link cannot display a booking beyond its cutoff')
 assert.equal((await submit(winner.shortLink,'cancel','',newId)).status,404,'an older link cannot cancel a booking beyond its cutoff')
 assert.equal((await submit(loser,'book',loser.exact)).status,303,'rescheduling releases the previous window')
 assert.equal((await submit(winner,'book',winner.overlap,newId)).status,409,'failed reschedule preserves the current reservation')
 assert.equal(bookingId(await(await read(winner)).text()),newId)
 assert.equal((await submit(winner,'cancel','',newId)).status,303)
 const loserId=bookingId(await(await read(loser)).text())
 assert.equal((await submit(loser,'book',loser.alternate,loserId)).status,303,'cancellation releases the time')
 const staffAfter=await staffPage()
 assert.ok(staffAfter.includes(' · rescheduled')&&staffAfter.includes(' · cancelled')&&staffAfter.includes(' · booked'))
 const winnerRecord=await get(winner.prospect.id)
 assert.deepEqual(winnerRecord.history.filter(e=>e.kind.startsWith('showing_')&&e.recorded_by==='prospect:showing').map(e=>e.kind),
  ['showing_booked','showing_rescheduled','showing_cancelled'])
 await h.setTime('2026-10-29T17:01:00.000Z')
 assert.equal((await read(earlyLink)).status,404,'the old invitation expires with its last offered window')
 assert.equal((await read(first)).status,200,'the replacement invitation is still current')
 await h.setTime('2026-10-27T16:00:00.000Z')
 const loserRecord=await get(loser.prospect.id)
 const offMarket=await unit('9D')
 const held=await h.command(command,input(winner.prospect,offMarket,'13:00','14:00'),staff)
 const renewed=linkFrom(await staffPage(),winner===first?'Sam Park':'Sam Park Jr')
 assert.equal((await submit(renewed,'book',held.id)).status,303)
 await occupy(offMarket)
 const ineligible=await(await read(renewed)).text()
 assert.match(ineligible,/Your booked unit is no longer available/)
 assert.match((await staffPage()),/Booked · unit unavailable\. Contact the prospect\./)
 assert.equal((await submit(renewed,'cancel','',bookingId(ineligible))).status,303)
 await h.command('prospect.stage',{prospectId:loser.prospect.id,version:loserRecord.version,stage:'lost',lostReason:'price',on:'2026-10-27',reference:'Prospect closed'},staff)
 assert.equal((await read(loser)).status,404,'closing a prospect ends their link')
 assert.equal((await submit(winner,'book',winner.alternate)).status,303,'closing a prospect releases their booking')
 const before=await showingBackup(h)
 await restoredShowings(h,before,winner,linkFrom)
 const latest=await get(winner.prospect.id)
 await h.command('prospect.erase',{prospectId:winner.prospect.id,version:latest.version,reason:'Prospect requested erasure'})
 assert.equal((await read(winner)).status,404,'erasing a prospect ends their link')
 const after=await showingBackup(h)
 assert.ok(showingRows(after).offers.every(offer=>offer.prospect_id!==winner.prospect.id))
 const remainingOffers=new Set(showingRows(after).offers.map(offer=>offer.id))
 assert.ok(showingRows(after).bookings.every(booking=>remainingOffers.has(booking.offer_id)))
 const empty=await installation({now:'2026-10-27T16:00:00.000Z',bufferedTransport:true})
 try {
  const refusal=await empty.formCommand('data.restore',{confirm:'RESTORE',backup:archiveFile(before),journal:archiveFile(after)},{status:409})
  assert.equal(refusal.error,'erasure_fence','the later journal prevents resurrection of erased showings')
 } finally {await empty.close()}
}

const archiveFile=contents=>new File([contents],'terrace.rer')
async function showingBackup(h) {
 const response=await h.request('/api/backup')
 assert.equal(response.status,200)
 return response.text()
}
function showingRows(archive) {
 const items=archive.trim().split('\n').map(line=>JSON.parse(line)).flatMap(record=>record.items??[])
 const rows=table=>items.filter(item=>item.kind==='row'&&item.table===table).map(item=>item.row).sort((a,b)=>a.id.localeCompare(b.id))
 return {offers:rows('tt_showing_offers'),bookings:rows('tt_showing_bookings')}
}
async function restoredShowings(source,archive,winner,linkFrom) {
 const rows=showingRows(archive)
 assert.ok(rows.offers.length>0&&rows.bookings.some(booking=>booking.state==='booked'))
 const readable=await source.request('/api/readable-export')
 assert.equal(readable.status,200)
 const zip=Buffer.from(await readable.arrayBuffer()).toString('utf8')
 assert.ok(zip.includes('tables/tt_showing_offers.csv')&&zip.includes('tables/tt_showing_bookings.csv'))
 assert.ok(rows.offers.every(offer=>zip.includes(offer.id))&&rows.bookings.every(booking=>zip.includes(booking.id)))
 const fresh=await installation({now:'2026-10-27T16:00:00.000Z',bufferedTransport:true})
 try {
  await fresh.formCommand('data.restore',{confirm:'RESTORE',backup:archiveFile(archive)})
  assert.deepEqual(showingRows(await showingBackup(fresh)),rows,'restore preserves every offer and booking field')
  assert.equal((await fresh.request(winner.path,{as:''})).status,404,'the originating link grants no authority at the destination')
  const prospects=await(await fresh.request('/api/prospects')).json()
  const winnerName=prospects.prospects.find(prospect=>prospect.id===winner.prospect.id).name
  const newLink=linkFrom(await(await fresh.request('/app?tab=prospects')).text(),winnerName)
  const page=await fresh.request(newLink.path,{as:''})
  assert.equal(page.status,200)
  assert.match(await page.text(),/Booked: Unit 2B/)
 } finally {await fresh.close()}
}
