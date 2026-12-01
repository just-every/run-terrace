import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {installation,tenancyInput} from './api/harness.mjs'
import {leaseFields,signedPdf} from './leases.mjs'

const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const raw=pdf=>Buffer.from(pdf.base64,'base64')

/** The published Inkwell HTTP boundary. No mail delivery or real Inkwell runtime is simulated by Terrace. */
function inkwellBoundary() {
 const inkwell={origin:'https://inkwell.example.test',credential:randomUUID()}
 const envelopes=new Map(), completed=new Map()
 let disconnect=true
 const inkwellRequest=async request=>{
  assert.equal(request.method,'POST')
  const path=new URL(request.url).pathname
  if(path==='/api/inkwell/agent/prepare'){
   assert.ok(request.headers.get('authorization')==='Bearer '+inkwell.credential,'Inkwell draft preparation uses the configured credential')
   const input=await request.json()
   assert.deepEqual(input.signers,[{name:'Alex Chen',email:tenancyInput.tenantEmail},{name:'Rowan Ellis',email:'manager@example.test'}])
   assert.equal(input.filename,'signed-lease.pdf')
   const existing=envelopes.get(input.commandId)
   if(existing)assert.deepEqual(input,existing.input,'a retry sends the identical approved request under the original ID')
   else envelopes.set(input.commandId,{input,id:randomUUID(),state:'prepared',signers:[]})
   if(disconnect){disconnect=false;return new Response('',{status:503})}
   return Response.json({ok:true,result:{id:envelopes.get(input.commandId).id}})
  }
  assert.equal(path,'/api/verify')
  assert.equal(request.headers.get('authorization'),null,'public verification never receives the preparation credential')
  assert.equal(request.headers.get('content-type'),'application/pdf')
  const sha256=digest(Buffer.from(await request.arrayBuffer()))
  return Response.json(completed.get(sha256)??{match:false,sha256})
 }
 function releaseAndSign(signingId, signerCount, terminal) {
  const record=envelopes.get(signingId)
  assert.ok(record)
  record.state=terminal
  const completedAt='2026-08-02T12:15:00Z'
  record.signers=record.input.signers.slice(0,signerCount).map((s,i)=>({...s,signedAt:'2026-08-02T12:1'+i+':00Z'}))
  if(terminal!=='completed')return
  const executed=signedPdf('Inkwell executed '+record.id), certificate=signedPdf('Inkwell certificate '+record.id)
  for(const [document,pdf] of [['executed',executed],['certificate',certificate]]){
   const sha256=digest(raw(pdf))
   completed.set(sha256,{match:true,document,sha256,envelope:{
    id:record.id,title:record.input.title,completedAt,signers:record.signers,
    originalSha256:digest(Buffer.from(record.input.pdfBase64,'base64'))
   }})
  }
  return {executed,certificate}
 }
 return {inkwell,inkwellRequest,envelopes,releaseAndSign}
}

export async function journey() {
 const edge=inkwellBoundary()
 const h=await installation({...edge,now:'2026-08-02T12:00:00Z'})
 try {
  const portfolio=await h.command('portfolio.add',{name:'Alder Homes'})
  const property=await h.command('property.add',{portfolioId:portfolio.id,name:'Alder Court',address:'1840 Alder Street, Oakland, CA',kind:'duplex',timeZone:'America/Los_Angeles'})
  const unit=await h.command('unit.add',{propertyId:property.id,identifier:'2B',bedrooms:2,bathrooms:1})
  const t=await h.command('tenancy.create',{...tenancyInput,unitId:unit.id,startDate:'2026-08-01',endDate:'2027-07-31',cadence:'monthly'})
  await h.stepUp()
  const email='manager@example.test'
  await h.command('operator.invite',{displayName:'Lease manager',email,role:'portfolio_manager',['portfolio:'+portfolio.id]:'1'})
  const manager=await h.accept(email)
  const outsiderEmail='outside-manager@example.test'
  const otherPortfolio=await h.command('portfolio.add',{name:'Other homes'})
  await h.command('operator.invite',{displayName:'Other manager',email:outsiderEmail,role:'portfolio_manager',['portfolio:'+otherPortfolio.id]:'1'})
  const outsider=await h.accept(outsiderEmail)
  const member=await h.invite('member','observer@example.test')
  const input={...leaseFields(t.id,'2026-08-01'),routing:'Alex Chen | '+tenancyInput.tenantEmail+'\nRowan Ellis | '+email}
  const path='/app?tab=tenancy&tenancy='+t.id
  const page=async()=> (await h.request(path,{as:manager})).text()
  assert.match(await page(),/Electronic signing with Inkwell/)
  await h.command('lease.sign.prepare',input,{as:outsider,status:404})
  await h.command('lease.sign.prepare',input,{as:member,status:403})
  const prepare=async(fields)=>{
   const {signingId}=await h.command('lease.sign.prepare',fields,{as:manager})
   const record={signingId,month:'2026-08'}
   await h.command('lease.sign.send',record,{as:manager,status:409})
   const preview=await h.command('lease.sign.preview',record,{as:manager})
   await h.command('lease.sign.approve',{...record,fingerprint:'stale'},{status:409})
   const approved={...record,fingerprint:preview.signingPreview.fingerprint}
   await h.command('lease.sign.approve',approved,{as:manager,status:403})
   const screen=await h.request('/app/command',{method:'POST',form:new URLSearchParams({command:'lease.sign.preview',...record})})
   assert.equal(screen.status,200)
   assert.match(await screen.text(),/Approve PDF, signers and charges/)
   await h.command('lease.sign.approve',approved)
   return record
  }
  const first=await prepare(input)
  assert.deepEqual(Buffer.from(await(await h.request('/api/lease-signing-original?id='+first.signingId,{as:manager})).arrayBuffer()),raw(input.source))
  assert.equal((await h.request('/api/lease-signing-original?id='+first.signingId,{as:outsider})).status,404)
  await h.command('lease.sign.prepare',input,{status:409})
  assert.equal(edge.envelopes.size,0,'approval alone has no outbound effect')

  await h.command('lease.sign.send',first,{as:manager,status:502})
  assert.equal(edge.envelopes.size,1,'a lost response can leave a draft at the provider')
  const transferred=await h.command('lease.sign.send',first,{as:manager})
  assert.equal((await h.command('lease.sign.send',first,{as:manager})).envelopeId,transferred.envelopeId)
  assert.equal(edge.envelopes.size,1)
  assert.equal(Buffer.from(edge.envelopes.get(first.signingId).input.pdfBase64,'base64').compare(raw(input.source)),0)
  assert.match(await page(),/Open Inkwell to release or check signers/)
  edge.releaseAndSign(first.signingId,1,'awaiting_signature')
  await h.command('lease.sign.progress',{...first,signedCount:1},{as:manager})
  const progress=(await h.state(t.id)).leaseSigning[0]
  assert.deepEqual(progress.signers.map(s=>[s.name,s.signed]),[['Alex Chen',true],['Rowan Ellis',false]])
  assert.match(await page(),/Rowan Ellis · manager@example.test · Signature not yet recorded/)
  edge.releaseAndSign(first.signingId,1,'declined')
  await h.command('lease.sign.progress',{...first,signedCount:1,outcome:'declined'},{as:manager})
  await h.command('lease.sign.complete',{...first,executed:input.source,certificate:input.source},{status:409})
  const declined=await h.state(t.id)
  assert.deepEqual(declined.leaseVersions,[])
  assert.equal(declined.leaseSigning[0].state,'declined')
  assert.deepEqual((await h.command('charges.preview',{month:'2026-08'})).lines,[])

  const second=await prepare({...input,reference:'Reviewed replacement',source:signedPdf('Reviewed replacement')})
  const replacement=await h.command('lease.sign.send',second,{as:manager})
  assert.notEqual(replacement.envelopeId,transferred.envelopeId)
  const artifacts=edge.releaseAndSign(second.signingId,2,'completed')
  await h.setTime('2026-08-02T12:16:00Z')
  await h.command('lease.sign.complete',{...second,...artifacts,certificate:artifacts.executed},{as:manager,status:409})
  await h.command('lease.sign.complete',{...second,...artifacts},{as:outsider,status:404})
  const completed=await Promise.all([1,2].map(()=>h.command('lease.sign.complete',{...second,...artifacts},{as:manager})))
  assert.ok(completed.every(r=>r.leaseId===second.signingId))
  assert.equal((await h.command('lease.sign.complete',{signingId:second.signingId})).leaseId,second.signingId)
  const signed=await h.state(t.id)
  assert.equal(signed.leaseVersions.length,1)
  assert.equal(signed.leaseVersions[0].state,'approved')
  assert.equal(signed.leaseVersions[0].payload.inkwell.id,replacement.envelopeId)
  assert.equal(signed.leaseVersions[0].payload.inkwell.certificateSha256,digest(raw(artifacts.certificate)))
  assert.deepEqual(signed.leaseSigning.map(s=>s.state).sort(),['completed','declined'])
  const run=await h.command('charges.preview',{month:'2026-08'})
  assert.equal(run.lines.filter(l=>l.kind==='rent').length,1)
  assert.ok(run.lines.every(l=>l.leaseVersionId===second.signingId&&l.sourceClause))
  await h.command('charges.post',{month:run.month,fingerprint:run.fingerprint})
  assert.equal((await h.command('charges.preview',{month:run.month})).newLines,0)
  const url='/api/lease-source?id='+second.signingId
  for(const [suffix,file] of [['',artifacts.executed],['&kind=certificate',artifacts.certificate]]){
   const stored=await h.request(url+suffix,{as:manager})
   assert.equal(stored.headers.get('cache-control'),'private, no-store')
   assert.deepEqual(Buffer.from(await stored.arrayBuffer()),raw(file))
   assert.equal((await h.request(url+suffix,{as:outsider})).status,404)
   assert.equal((await h.request(url+suffix,{as:''})).status,401)
  }
  assert.match(await page(),/Download Inkwell certificate/)
  const backup=await h.request('/api/backup')
  const restore=await installation(edge)
  try {
   await restore.formCommand('data.restore',{confirm:'RESTORE',backup:new File([await backup.arrayBuffer()],'terrace.rer')})
   assert.deepEqual(Buffer.from(await(await restore.request(url+'&kind=certificate')).arrayBuffer()),raw(artifacts.certificate))
   await restore.command('lease.sign.complete',second,{status:409})
  } finally {await restore.close()}
 } finally {await h.close()}
}
