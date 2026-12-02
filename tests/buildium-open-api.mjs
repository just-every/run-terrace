import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { installation, tenancyInput } from './api/harness.mjs'

const format = 'buildium-open-api-v1'
const tableCounts = {
 tt_properties: 8, tt_units: 72, tt_owners: 8, tt_tenancies: 63, tt_household_members: 1,
 tt_migration_history: 122, tt_vendors: 1, tt_maintenance_jobs: 1, tt_documents: 1,
 tt_portal_identities: 60, tt_portal_grants: 60, tt_portal_links: 0, tt_charges: 0, tt_lease_terms: 0,
 oa_operators: 3, tt_role_portfolios: 1, tt_receipts: 0, tt_journal: 0, tt_maintenance_approvals: 0,
}

export async function journey() {
 const manifest = await readFile('fixtures/buildium-open-api.json', 'utf8')
 const source = JSON.parse(manifest)
 const payload = { format, manifest }
 const company = await installation({ now: '2026-12-02T16:00:00Z' })
 const command = company.command
 const sourceRows = path => source.responses[path].pages.flat()
 const snapshot = async () => Object.fromEntries(await Promise.all(Object.keys(tableCounts).map(async table =>
  [table, (await company.db.prepare('SELECT count(*) AS n FROM ' + table).first()).n])))
 const get = async (path, as) => {
  const response = await company.request(path, { as })
  assert.equal(response.status, 200, path)
  return response
 }
 try {
  await command('company.save', { name: 'Aster Court Management', timeZone: 'America/New_York', officeEmail: 'office@example.com', officePhone: '617-555-0190', officeAddress: '12 Aster Way, Boston, MA' })
  const member = await company.invite('member', 'test-preparer@example.com')
  const stepUpRefused = await command('migration.apply', { ...payload, fingerprint: '0'.repeat(64) }, { status: 403 })
  assert.equal(stepUpRefused.error, 'step_up_required')
  await company.stepUp()
  const noMail = company.messages.length
  const before = await snapshot()
  const unauthorized = await command('migration.preview', payload, { as: member, status: 403 })
  assert.equal(unauthorized.error, 'forbidden')
  const broken = structuredClone(source)
  broken.responses['/v1/rentals/units'].pages.pop()
  const incomplete = (await command('migration.preview', { format, manifest: JSON.stringify(broken) })).buildiumPreview
  assert.equal(incomplete.canApply, false)
  assert.match(incomplete.issues.join(), /X-Total-Count 74/)
  await command('migration.apply', { format, manifest: JSON.stringify(broken), fingerprint: incomplete.fingerprint }, { status: 409 })
  assert.deepEqual(await snapshot(), before)
  const begin = performance.now()
  const preview = (await command('migration.preview', payload)).buildiumPreview
  const previewMs = performance.now() - begin
  assert.equal(preview.canApply, true)
  assert.equal(preview.completeSwitch, false)
  assert.deepEqual(await snapshot(), before)
  const expectedSourceCounts = {
   '/v1/rentals': [10, 8, 2], '/v1/rentals/units': [74, 72, 2], '/v1/rentals/owners': [9, 8, 1],
   '/v1/leases': [64, 63, 1], '/v1/leases/tenants': [66, 64, 2], '/v1/leases/rent': [64, 63, 1],
   '/v1/leases/{leaseId}/transactions': [125, 122, 3], '/v1/leases/outstandingbalances': [1, 0, 1],
   '/v1/vendors': [2, 1, 1], '/v1/workorders': [2, 1, 1], '/v1/files': [2, 1, 1],
   '/v1/users': [2, 1, 1], '/v1/tasks': [1, 0, 1], 'Reviewed Resident Center grants': [62, 60, 2],
  }
  assert.deepEqual(Object.fromEntries(Object.entries(preview.counts).map(([kind, counts]) =>
   [kind, [counts.in, counts.carried, counts.reportedNotCarried]])), expectedSourceCounts)
  assert.ok(preview.records.every(row => row.targetIds.length ? row.reason === null : typeof row.reason === 'string'))
  const receipt = (path, id) => preview.records.find(row => row.endpoint === path && row.sourceId === id)
  const target = (path, id) => receipt(path, id).targetIds[0]
  assert.match(receipt('/v1/rentals', 109).reason, /Archived/)
  assert.match(receipt('/v1/rentals', 110).reason, /residential/)
  assert.match(receipt('/v1/files', 9102).reason, /downloaded attachment bytes/)
  assert.ok(preview.records.some(row => row.reason === 'Exact duplicate source row.'))
  assert.ok(preview.records.some(row => row.reason?.includes('Unreconciled')))
  assert.ok(receipt('/v1/workorders', 9001).omitted.includes('EntryNotes'))
  await command('migration.apply', { ...payload, fingerprint: '0'.repeat(64) }, { status: 409 })
  assert.deepEqual(await snapshot(), before)
  const applyStart = performance.now()
  const applied = await command('migration.apply', { ...payload, fingerprint: preview.fingerprint })
  const applyMs = performance.now() - applyStart
  assert.equal(applied.replayed, false)
  assert.deepEqual(await snapshot(), tableCounts)
  assert.equal(company.messages.length, noMail)

  // Compare every carried obligation, journal line and access grant with the input after commit.
  const byId = async query => new Map((await company.db.prepare(query).all()).results.map(r => [r.id, r]))
  const obligations = await byId('SELECT id, unit_id, tenant_email, start_date, end_date, rent_cents, currency FROM tt_tenancies')
  const historyRows = await byId('SELECT id, tenancy_id, day, kind, amount_cents, delta_cents FROM tt_migration_history')
  const grants = await byId('SELECT g.id,g.tenancy_id,i.email FROM tt_portal_grants g JOIN tt_portal_identities i ON i.id=g.identity_id')
  for (const lease of sourceRows('/v1/leases')) {
   const id = target('/v1/leases', lease.Id)
   if (!id) continue
   const residentId = source.review.primaryResidents[lease.Id] ?? lease.Tenants[0].Id
   const person = sourceRows('/v1/leases/tenants').find(p => p.Id === residentId)
   const terms = sourceRows('/v1/leases/rent').find(r => r.LeaseId === lease.Id)
   const schedule = receipt('/v1/leases/rent', terms.Id)
   assert.deepEqual(schedule.targetIds, [id])
   assert.ok(schedule.omitted.some(field => field.includes('recurring charge term')), 'Receipt must disclose the uncreated billing term for ' + terms.Id)
   assert.deepEqual(obligations.get(id), { id, unit_id: target('/v1/rentals/units', lease.UnitId), tenant_email: person.Email,
    start_date: lease.LeaseFromDate, end_date: lease.LeaseToDate, rent_cents: Math.round(terms.TotalAmount * 100), currency: source.review.currency })
   const path = '/v1/leases/' + lease.Id + '/transactions'
   for (const detail of preview.records.filter(r => r.endpoint === path && r.targetIds.length)) {
    const entry = sourceRows(path)[detail.row - 1], transactionId = detail.targetIds[0]
    const charge = entry.TransactionTypeEnum === 'Charge', amount = Math.round(entry.TotalAmount * 100)
    assert.deepEqual(historyRows.get(transactionId), {id: transactionId, tenancy_id: id, day: entry.Date,
     kind: charge ? 'charge' : 'receipt', amount_cents: amount, delta_cents: charge ? amount : -amount})
   }
  }
  for (const { sourceMembership, targetId } of preview.portalAccess) {
   if (!targetId) continue
   const [leaseId] = sourceMembership.split(':').map(Number)
   assert.deepEqual(grants.get(targetId), {id: targetId, tenancy_id: target('/v1/leases', leaseId), email: source.review.activeResidents[sourceMembership].email})
  }
  const staff = await company.db.prepare('SELECT o.status,r.role,r.all_portfolios FROM oa_operators o JOIN tt_staff_roles r ON r.operator_id=o.id WHERE o.email=?').bind('staff@example.com').first()
  assert.deepEqual(staff, { status:'active', role:'leasing', all_portfolios:0 })
  assert.equal((await company.db.prepare("SELECT count(*) AS n FROM tt_audit WHERE action='migration.apply'").first()).n, 1)

  const activeId = target('/v1/leases', 2001), pastId = target('/v1/leases', 2003), futureId = target('/v1/leases', 2002)
  const primary = await company.state(activeId)
  const first = primary.tenancies.find(row => row.id === activeId)
  const originalLease = sourceRows('/v1/leases')[0], originalPerson = sourceRows('/v1/leases/tenants')[0]
  assert.deepEqual([
   first.tenant_name, first.tenant_email, first.start_date, first.end_date, first.cadence, first.time_zone, first.rent_cents, first.address,
  ], [originalPerson.FirstName + ' ' + originalPerson.LastName, originalPerson.Email, originalLease.LeaseFromDate, originalLease.LeaseToDate,
   'monthly', 'America/New_York', 165025, '31 Aster Way, Unit 1É, Boston, MA, 02118'])
  const co = primary.household.members.find(row => row.id === target('/v1/leases/tenants', 3901))
  assert.deepEqual([co.name,co.email,co.phone,co.role,co.joined,co.left_on], ['Renée Nguyễn','renee.nguyen@example.com','617-555-0142','co_tenant','2026-09-01',null])
  const past = primary.tenancies.find(row => row.id === pastId), future = primary.tenancies.find(row => row.id === futureId)
  assert.deepEqual([past.start_date,past.end_date,past.ended_on,future.start_date,future.end_date], ['2025-12-01','2026-11-30','2026-10-31','2027-01-01','2027-12-31'])
  const originalWork = sourceRows('/v1/workorders')[0], job = primary.work.jobs[0]
  assert.deepEqual([job.id,job.title,job.scope,job.due_date,job.estimate_cents,job.state,job.trade_email],
   [target('/v1/workorders',9001),originalWork.Title,originalWork.WorkDetails,originalWork.DueDate,28425,'pending','vendor@example.com'])
  const workPage = await (await get('/app?tab=work&tenancy=' + activeId)).text()
  assert.ok(workPage.includes('Kitchen valve – étage 1') && workPage.includes('before/after photographs'))
  const properties = await (await get('/app?tab=properties')).text()
  assert.ok(properties.includes('Aster Court – L’Érable') && properties.includes('1É'))
  const originalFile = sourceRows('/v1/files')[0], docId = target('/v1/files', originalFile.Id)
  const documents = await (await get('/api/documents?tenancyId=' + activeId)).json()
  const document = documents.documents.find(row => row.documentId === docId)
  assert.deepEqual([document.title,document.name,document.mediaType,document.size,document.kind], [originalFile.Title,originalFile.PhysicalFileName,originalFile.ContentType,originalFile.Size,'inspection'])
  const downloaded = await get(document.url)
  assert.equal(downloaded.headers.get('content-type'), originalFile.ContentType)
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), Buffer.from(source.downloadedFiles[originalFile.Id].base64, 'base64'))
  const ownerStatement = await (await get('/api/statement?tenancyId=' + activeId + '&from=2026-10-01&to=2026-10-31')).text()
  assert.match(ownerStatement, /Migrated receipt.*Buildium 5012.*1650\.25/)

  // Only these explicit sign-in requests may produce messages in the local test sink.
  async function customerSession(address, displayName) {
   const customer = await company.db.prepare("SELECT id,display_name,status FROM tt_portal_identities WHERE kind='resident' AND email=?").bind(address).first()
   assert.deepEqual([customer.display_name, customer.status], [displayName, 'active'])
   const response = await company.request('/portal/signin', { method: 'POST', as: '', form: new URLSearchParams({ email: address }) })
   assert.equal(response.status, 202)
   return company.portalSignIn(address)
  }
  async function compareCustomer(leaseSourceId, person, ownerState) {
   const leaseId = target('/v1/leases', leaseSourceId)
   const contact = person.FirstName + ' ' + person.LastName, asResident = await customerSession(person.Email, contact)
   const lease = sourceRows('/v1/leases').find(row => row.Id === leaseSourceId)
   const unit = sourceRows('/v1/rentals/units').find(row => row.Id === lease.UnitId)
   const property = sourceRows('/v1/rentals').find(row => row.Id === lease.PropertyId)
   const native = ownerState.tenancies.find(row => row.id === leaseId)
   const visible = await (await get('/portal/api/resident?tenancyId=' + leaseId, asResident)).json()
   assert.deepEqual([visible.tenancy.address,visible.tenancy.unit,visible.tenancy.property,visible.tenancy.startDate,visible.tenancy.endDate,visible.tenancy.endedOn],
    [native.address,unit.UnitNumber,property.Name,lease.LeaseFromDate,lease.LeaseToDate,null])
   assert.deepEqual([native.tenant_name,native.tenant_email,native.start_date,native.end_date], [contact,person.Email,lease.LeaseFromDate,lease.LeaseToDate])
   const customerPage = await (await get('/portal/lease?tenancy=' + leaseId, asResident)).text()
   assert.ok(customerPage.includes(contact) && customerPage.includes('Unit ' + unit.UnitNumber))
   const month = await (await get('/portal/statement?tenancyId=' + leaseId + '&month=2026-10&format=json', asResident)).json()
   const sourceLedger = sourceRows('/v1/leases/' + leaseSourceId + '/transactions')
   const expected = sourceLedger.map(row => [row.Date,row.TransactionTypeEnum === 'Charge' ? 'charge' : 'receipt',
    Math.round(row.TotalAmount * 100),Math.round(row.TotalAmount * 100) * (row.TransactionTypeEnum === 'Charge' ? 1 : -1),'Buildium ' + row.Id])
   assert.deepEqual(ownerState.ledger.migrationHistory.rows.map(row => [row.day,row.kind,row.amount_cents,row.delta_cents,row.reference]), expected)
   assert.deepEqual(month.lines.map(line => [line.date,line.kind,line.amountCents,line.receivableDeltaCents,line.reference]),
    expected.map(([day,kind,amount,delta,ref]) => [day,'Migrated ' + kind,amount,delta,ref]))
   assert.equal(month.closingCents, 0)
   return asResident
  }
  const asResident = await compareCustomer(2001, originalPerson, primary)
  const otherPerson = sourceRows('/v1/leases/tenants').find(row => row.Id === 3010)
  const otherId = target('/v1/leases', 2010)
  await compareCustomer(2010, otherPerson, await company.state(otherId))
  const coTenant = await customerSession(co.email, co.name)
  assert.equal((await get('/portal/api/resident?tenancyId=' + activeId, coTenant)).status, 200)
  assert.equal((await company.request('/portal/api/resident?tenancyId=' + futureId, { as: asResident })).status, 404)
  assert.equal((await company.request('/portal/api/resident?tenancyId=' + otherId, { as: asResident })).status, 404)
  assert.equal((await company.request('/portal/api/resident?tenancyId=' + activeId, { as: '' })).status, 401)
  const asStaff = await company.signIn('staff@example.com')
  const staffState = await (await get('/api/state?tenancy=' + activeId, asStaff)).json()
  assert.ok(staffState.tenancies.some(t => t.id === activeId))
  assert.equal(staffState.ledger, undefined)
  assert.equal((await company.request('/api/statement?tenancyId=' + activeId + '&from=2026-10-01&to=2026-10-31', { as: asStaff })).status, 403)
  const afterSignIns = noMail + 4
  assert.equal(company.messages.length, afterSignIns)

  await company.restart()
  const beforeReplay = await snapshot()
  const replayStart = performance.now()
  const replay = await command('migration.apply', { ...payload, fingerprint: preview.fingerprint })
  const replayMs = performance.now() - replayStart
  assert.equal(replay.replayed, true)
  assert.equal(replay.migration.id, applied.migration.id)
  assert.deepEqual(await snapshot(), beforeReplay)
  assert.equal((await company.db.prepare("SELECT count(*) AS n FROM tt_audit WHERE action='migration.apply'").first()).n, 1)
  assert.equal(company.messages.length, afterSignIns)
  const journal = await command('migration.journal', { migrationId: replay.migration.id })
  assert.deepEqual(journal.migration.report, preview)
  const history = await company.request('/app/command', { method: 'POST', form: new URLSearchParams({ command: 'migration.journal', tab: 'import', migrationId: replay.migration.id }) })
  assert.equal(history.status, 200)
  const journalPage = await history.text()
  assert.ok(journalPage.includes(preview.fingerprint))
  assert.ok(journalPage.includes('<th>/v1/leases</th><td>64</td><td>63</td><td>1</td>'))
  const changedCapture = { ...source, asOf: '2026-11-11' }
  await command('migration.preview', { format, manifest: JSON.stringify(changedCapture) }, { status: 409 })
  const outside = await command('tenancy.create', tenancyInput)
  assert.equal((await company.request('/api/state?tenancy=' + outside.id, { as: asStaff })).status, 404)
  console.log('Buildium HTTP timings in ms', JSON.stringify({ preview: Math.round(previewMs), apply: Math.round(applyMs), replay: Math.round(replayMs) }))
 } finally {
  await company.close()
 }
}
