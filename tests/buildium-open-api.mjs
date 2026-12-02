import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { installation } from './api/harness.mjs'

const format = 'buildium-open-api-v1'
const tableCounts = {
 tt_properties: 8, tt_units: 72, tt_owners: 8, tt_tenancies: 63, tt_household_members: 1,
 tt_migration_history: 122, tt_vendors: 1, tt_maintenance_jobs: 1, tt_documents: 1,
 tt_portal_identities: 60, tt_portal_grants: 60, tt_portal_links: 0, tt_charges: 0,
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

  // Synthetic local sessions exercise the ordinary customer doors with no sign-in emails.
  async function customerSession(address, displayName) {
   const customer = await company.db.prepare("SELECT id,display_name,status FROM tt_portal_identities WHERE kind='resident' AND email=?").bind(address).first()
   assert.deepEqual([customer.display_name, customer.status], [displayName, 'active'])
   const cookie = randomBytes(32).toString('hex')
   await company.db.prepare('INSERT INTO tt_portal_sessions(hash,identity_id,created_at,expires_at) VALUES(?,?,?,?)')
    .bind(createHash('sha256').update(cookie).digest('hex'), customer.id, '2026-12-02T00:00:00Z', '2027-12-02T00:00:00Z').run()
   return 'tt_portal=' + cookie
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
  assert.equal(company.messages.length, noMail)

  await company.restart()
  const beforeReplay = await snapshot()
  const replayStart = performance.now()
  const replay = await command('migration.apply', { ...payload, fingerprint: preview.fingerprint })
  const replayMs = performance.now() - replayStart
  assert.equal(replay.replayed, true)
  assert.equal(replay.migration.id, applied.migration.id)
  assert.deepEqual(await snapshot(), beforeReplay)
  assert.equal((await company.db.prepare("SELECT count(*) AS n FROM tt_audit WHERE action='migration.apply'").first()).n, 1)
  assert.equal(company.messages.length, noMail)
  const journal = await command('migration.journal', { migrationId: replay.migration.id })
  assert.deepEqual(journal.migration.report, preview)
  const history = await company.request('/app/command', { method: 'POST', form: new URLSearchParams({ command: 'migration.journal', tab: 'import', migrationId: replay.migration.id }) })
  assert.equal(history.status, 200)
  assert.match(await history.text(), /Buildium source reconciliation/)
  const changedCapture = { ...source, asOf: '2026-11-11' }
  await command('migration.preview', { format, manifest: JSON.stringify(changedCapture) }, { status: 409 })
  console.log('Buildium HTTP timings in ms', JSON.stringify({ preview: Math.round(previewMs), apply: Math.round(applyMs), replay: Math.round(replayMs) }))
 } finally {
  await company.close()
 }
}
