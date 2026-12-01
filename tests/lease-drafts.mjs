import assert from 'node:assert/strict'
import { installation } from './api/harness.mjs'
import { applicantCookie, applicantEmail, applicantPost, applicationSetup, completeAnswers, ownData } from './applications.mjs'
import { syntheticPack } from './rule-packs.mjs'

const templateBody = [
 'Synthetic residential agreement', 'Signers:', '{{signers}}', 'Property: {{propertyAddress}} · Unit {{unit}}',
 'Term: {{startDate}} through {{endDate}}', 'Monthly rent: {{monthlyRent}} · Deposit: {{deposit}}'
].join('\n')

function leaseRows(archive) {
 const tables = ['tt_lease_draft_templates','tt_lease_drafts','tt_lease_draft_approvals','tt_lease_draft_issues']
 const items = archive.trimEnd().split('\n').map(line => JSON.parse(line)).flatMap(record => record.items ?? [])
 return Object.fromEntries(tables.map(table => [table,items.filter(item => item.kind === 'row' && item.table === table).map(item => item.row)]))
}

async function activate(h,code,version,disclosure,requiredAddenda) {
 const input = syntheticPack(code,version)
 input.fields.leaseDisclosures.value = {text:disclosure,requiredAddenda}
 const pack = await h.command('rules.pack',input)
 await h.command('rules.activate',{packId:pack.id,consent:'REVIEWED'})
}

export async function journey() {
 const h = await installation({now:'2026-10-28T12:00:00.000Z'})
 try {
  const {f,property,open} = await applicationSetup(h)
  const unit = await h.command('unit.add',{propertyId:property.id,identifier:'2B',bedrooms:2,bathrooms:1})
  await activate(h,'CA',1,'Synthetic state disclosure.',[])
  await activate(h,'CA:los_angeles',1,'Synthetic local disclosure.',['local-rider'])
  await h.command('property.rules',{propertyId:property.id,stateCode:'CA',overlays:['CA:los_angeles'],version:0,reference:'Synthetic jurisdiction review'})
  const app = await h.command('application.open',open)
  const query = 'applicationId='+app.id, endpoint = '/api/lease-drafts?'+query, page = '/app?tab=lease-drafts&'+query
  const read = async (target=h,as) => {
   const response = await target.request(endpoint,{as})
   assert.equal(response.status,200,await response.clone().text())
   assert.match(response.headers.get('cache-control'),/no-store/)
   return response.json()
  }
  const post = async (command,fields,options={}) => h.request('/app/command',{
   method:'POST',form:new URLSearchParams({tab:'lease-drafts',propertyId:property.id,command,...fields}),...options
  })
  const template = {
   propertyId:property.id,baseVersion:0,title:'Synthetic reviewed lease',body:templateBody,
   reviewer:'Synthetic counsel fixture',reference:'Wording review source 1',consent:'PUBLISH REVIEWED TEMPLATE'
  }
  assert.match(await (await h.request('/app?tab=applications')).text(),/Open lease drafts/)
  assert.match(await (await h.request(page)).text(),/Every adult must submit/)
  await h.command('lease.template.publish',{...template,body:templateBody+' {{unknown}}'},{status:400})
  const publish = await post('lease.template.publish',{...template,'addendum:pet':'Animal terms for {{petDetails}}.',
   'addendum:local-rider':'Synthetic required building rider for {{unit}}.'})
  assert.equal(publish.status,303,await publish.text())
  const firstTemplate = (await read()).templates[0]
  assert.equal(firstTemplate.version,1)
  const staff = {}
  const other = await h.command('portfolio.add',{name:'Other lease-draft portfolio'})
  for (const [name,role,portfolio] of [['draft-manager','portfolio_manager',f.id],['draft-outside','portfolio_manager',other.id],
   ['draft-leasing','leasing',f.id]]) {
   const email = applicantEmail(name)
   await h.command('operator.invite',{displayName:name,email,role,['portfolio:'+portfolio]:'1'})
   staff[name] = await h.accept(email)
  }
  assert.equal((await h.request(endpoint,{as:staff['draft-outside']})).status,404)
  assert.equal((await h.request(endpoint+'&propertyId='+other.id)).status,404)
  assert.equal((await h.request(page,{as:staff['draft-leasing']})).status,403)
  await h.command('lease.template.publish',template,{as:staff['draft-manager'],status:403})
  await h.command('lease.draft.prepare',{applicationId:app.id},{status:409})
  for (const [i,adult] of app.adults.entries()) {
   const {cookie} = await applicantCookie(h,app,adult,i+1)
   await applicantPost(h,cookie,{action:'save',version:1,...completeAnswers})
   await applicantPost(h,cookie,{action:'upload',version:2,purpose:'income',file:new File(['Synthetic original'],'income.txt',{type:'text/plain'})})
   const {disclosureHash} = await ownData(h,cookie)
   await applicantPost(h,cookie,{action:'submit',version:3,disclosureHash,consent:'SUBMIT MY ANSWERS'})
   assert.equal((await h.request(endpoint,{as:cookie})).status,401)
  }
  const manager = staff['draft-manager']
  const {roster} = await read(h,manager)
  const terms = {
   applicationId:app.id,templateId:firstTemplate.id,baseRevision:0,rosterRevision:roster.revision,unitId:unit.id,
   startDate:'2026-12-01',endDate:'2027-11-30',monthlyRent:'1800',deposit:'0.00',petDetails:'One cat named Juniper',
   reference:'Reviewed both adults and verified their names',consent:'REVIEWED APPLICATION'
  }
  assert.equal((await h.command('lease.draft.prepare',{...terms,rosterRevision:'stale'},{as:manager,status:409})).error,'stale_source')
  await h.command('lease.draft.prepare',terms,{as:staff['draft-outside'],status:404})
  const prepared = await post('lease.draft.prepare',terms,{as:manager})
  assert.equal(prepared.status,303,await prepared.text())
  assert.match(prepared.headers.get('location'),new RegExp(app.id))
  let {drafts:[first]} = await read(h,manager)
  assert.equal(first.revision,1)
  assert.deepEqual(first.snapshot.document.gaps,[])
  const preview = await (await h.request(page,{as:manager})).text()
  for (const copy of ['Synthetic adult A','Synthetic adult B','One cat named Juniper','Synthetic local disclosure.','Synthetic required building rider for 2B.'])
   assert.ok(preview.includes(copy),copy)
  assert.match(preview,/name="fingerprint"/)
  assert.ok(!preview.includes(completeAnswers.income),'the draft does not merge private screening evidence')
  const exact = (draft,consent) => ({applicationId:app.id,draftId:draft.id,fingerprint:draft.fingerprint,consent})
  const approval = {...exact(first,'APPROVE DRAFT'),reference:'Manager reviewed proposed terms'}
  assert.equal((await h.command('lease.draft.approve',approval,{as:manager,status:403})).error,'preparer_cannot_approve')
  assert.equal((await h.command('lease.draft.approve',{...approval,fingerprint:'stale'},{status:409})).error,'stale_draft')
  await h.command('lease.draft.approve',approval)
  const firstFile = '/api/lease-draft-file?'+query+'&draftId='+first.id
  assert.equal((await h.request(firstFile,{as:manager})).status,404,'Approval alone does not issue a download.')

  await activate(h,'CA:los_angeles',2,'',['local-rider'])
  assert.equal((await h.command('lease.draft.issue',exact(first,'ISSUE DRAFT'),{as:manager,status:409})).error,'draft_held')
  const held = await (await h.request(page,{as:manager})).text()
  assert.match(held,/required lease disclosure text is missing/)
  assert.doesNotMatch(held,/>Issue draft<\/button>/)
  assert.equal((await h.request(firstFile)).status,404)

  await h.command('lease.template.publish',{...template,baseVersion:1,title:'Later wording',body:templateBody+'\nLater wording.'})
  await activate(h,'CA:los_angeles',3,'Synthetic corrected local disclosure.',['local-rider'])
  const revised = await h.command('lease.draft.prepare',{...terms,baseRevision:1,templateId:undefined,monthlyRent:'1875.25'},{as:manager})
  assert.equal(revised.templateVersion,1,'Revision keeps its pinned template after publication of version 2.')
  assert.equal((await h.command('lease.draft.issue',exact(first,'ISSUE DRAFT'),{status:409})).error,'stale_draft')
  let {drafts:[second,original]} = await read()
  assert.deepEqual(second.snapshot.redline,[{field:'monthlyRent',before:'$1,800.00',after:'$1,875.25'}])
  assert.equal(second.snapshot.template.version,1)
  assert.equal(second.snapshot.terms.currency,'USD')
  assert.equal(second.snapshot.baselineRevision,1)
  assert.deepEqual(original.snapshot,first.snapshot,'Earlier wording, original terms and sources are retained.')
  const comparison = await (await h.request(page)).text()
  assert.match(comparison,/<del>\$1,800\.00<\/del> → <ins>\$1,875\.25<\/ins>/)
  assert.match(comparison,/<del>Pack v1[^<]+Synthetic local disclosure\.<\/del>/)
  assert.match(comparison,/<ins>Pack v3[^<]+Synthetic corrected local disclosure\.<\/ins>/)
  const approved = await post('lease.draft.approve',{...exact(second,'APPROVE DRAFT'),reference:'Approved revised rent and corrected disclosure'})
  assert.equal(approved.status,303,await approved.text())
  const issued = await post('lease.draft.issue',exact(second,'ISSUE DRAFT'),{as:manager})
  assert.equal(issued.status,303,await issued.text())
  assert.equal((await h.command('lease.draft.issue',exact(second,'ISSUE DRAFT'),{status:409})).error,'issue_state')
  await h.restart()
  const {drafts:[retained]} = await read()
  assert.ok(retained.approved_at && retained.issued_at)
  assert.deepEqual(retained.snapshot,second.snapshot,'Approval and issue preserve the redline and exact rendered snapshot.')
  const filePath = '/api/lease-draft-file?'+query+'&draftId='+second.id
  const file = await h.request(filePath,{as:manager}), content = await file.text()
  assert.equal(file.status,200,content)
  assert.match(file.headers.get('cache-control'),/private, no-store/)
  assert.match(content,/Unsigned lease draft/)
  assert.match(content,/\$1,875\.25/)
  assert.match(content,/Synthetic corrected local disclosure/)
  assert.doesNotMatch(content,/Later wording/)
  assert.equal((await h.request(filePath,{as:staff['draft-outside']})).status,404)
  assert.equal((await h.state()).tenancies.length,0,'Issuing a draft does not activate lease terms.')
  const preparedThird = await h.command('lease.draft.prepare',{...terms,baseRevision:2,monthlyRent:'1900'},{as:manager})
  await h.command('lease.draft.approve',{...exact(preparedThird,'APPROVE DRAFT'),reference:'Approved third revision'})
  const {drafts:sourceDrafts,templates:sourceTemplates} = await read()
  const archived = await (await h.request('/api/backup')).text()
  const sourceRows = leaseRows(archived)
  assert.deepEqual(Object.values(sourceRows).map(rows => rows.length),[2,3,3,1])
  const readable = await h.request('/api/readable-export')
  assert.equal(readable.status,200)
  const zip = Buffer.from(await readable.arrayBuffer())
  for (const table of Object.keys(sourceRows)) assert.ok(zip.includes(`tables/${table}.csv`))
  const restored = await installation({now:'2030-10-28T12:00:00.000Z'})
  try {
   await restored.formCommand('data.restore',{confirm:'RESTORE',backup:new File([archived],'lease-draft.rer')})
   assert.equal(await (await restored.request(filePath)).text(),content)
   const restoredData = await read(restored)
   assert.equal(restoredData.roster.revision,roster.revision)
   assert.deepEqual(restoredData.drafts,sourceDrafts)
   assert.deepEqual(restoredData.templates,sourceTemplates)
   assert.deepEqual(leaseRows(await (await restored.request('/api/backup')).text()),sourceRows)
   assert.equal(restoredData.historicalApproval,true)
   assert.equal((await restored.command('lease.draft.issue',exact(preparedThird,'ISSUE DRAFT'),{status:409})).error,'historical_approval')
   const restoredPage = await (await restored.request(page)).text()
   assert.match(restoredPage,/This approval is historical/)
   assert.doesNotMatch(restoredPage,/>Issue draft<\/button>/)
   await restored.stepUp()
   await restored.command('application.erase',{applicationId:app.id,reference:'Synthetic retention request'})
   assert.equal((await restored.request(filePath)).status,404)
   const after = await (await restored.request('/api/backup')).text()
   assert.ok(!after.includes('One cat named Juniper'),'Application erasure removes private draft content from backups.')
  } finally { await restored.close() }
 } finally { await h.close() }
}
