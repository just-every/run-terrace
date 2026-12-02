import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installation, tenancyInput } from './api/harness.mjs'

const format = 'buildium-open-api-v1'
const leases = '/v1/leases', tenants = leases + '/tenants', work = '/v1/workorders'
const transactions = leases + '/2001/transactions'
const rows = (capture, path) => capture.responses[path].pages.flat()
const row = (report, path, id) => report.records.find(r => r.endpoint === path && r.sourceId === id)
const held = (report, path, id) => {
 const receipt = row(report, path, id)
 assert.deepEqual(receipt.targetIds, [])
 assert.ok(receipt.reason)
}
const noGrant = (report, membership) => {
 const grant = report.portalAccess.find(g => g.sourceMembership === membership)
 assert.equal(grant.targetId, null)
 assert.ok(grant.reason)
}

export async function review(t) {
 const original = await readFile('fixtures/buildium-open-api.json', 'utf8')
 const company = await installation({ now: '2026-12-02T16:00:00Z' })
 const preview = async change => {
  const capture = JSON.parse(original)
  change(capture)
  return (await company.command('migration.preview', { format, manifest: JSON.stringify(capture) })).buildiumPreview
 }
 try {
  for (const [name, change] of [
   ['negative charge', c => { const r = rows(c, transactions)[0]; r.TotalAmount *= -1; r.Journal.Lines[0].Amount *= -1 }],
   ['opposite-sign line', c => { rows(c, transactions)[1].Journal.Lines[0].Amount *= -1 }],
   ['wrong property', c => { rows(c, transactions)[0].Journal.Lines[0].PropertyId = 102 }],
   ['wrong unit', c => { rows(c, transactions)[0].Journal.Lines[0].UnitId = 1010 }],
   ['unrelated payee', c => { rows(c, transactions)[1].PayeeTenantId = 3010 }],
   ['offsetting balances by account', c => {
    c.responses[leases + '/outstandingbalances'].pages[0].push({ LeaseId: 2001, PropertyId: 101, UnitId: 1001,
     TotalBalance: 0, Balances: [{ GlAccountId: 701, TotalBalance: 100 }, { GlAccountId: 702, TotalBalance: -100 }] })
    c.responses[leases + '/outstandingbalances'].total++
   }],
  ]) await t.test(name, async () => {
   const r = await preview(change)
   held(r, transactions, 5011)
   held(r, transactions, 5012)
   noGrant(r, '2001:3001')
  })

  await t.test('duplicate JSON fields cannot discard source rows', async () => {
   const manifest = original.replace('"responses":', '"responses":{"/v1/tasks":{"total":1,"pages":[[{"Id":123}]]}},"responses":')
   assert.notEqual(manifest, original)
   const result = await company.command('migration.preview', { format, manifest }, { status: 400 })
   assert.equal(result.error, 'buildium_shape')
  })
  await t.test('sub-cent source literals cannot round into valid rent', async () => {
   const manifest = original.replaceAll('1650.25', '1650.25000000000001')
   const { buildiumPreview } = await company.command('migration.preview', { format, manifest })
   held(buildiumPreview, leases, 2001)
   noGrant(buildiumPreview, '2001:3001')
  })
  await t.test('one transaction ID appears in two lease ledgers', async () => {
   const r = await preview(c => { rows(c, leases + '/2010/transactions')[0].Id = 5011 })
   assert.equal(r.canApply, false)
  })
  await t.test('a capture file retains its exact bytes in the approval', async () => {
   const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(original)])
   const { buildiumPreview } = await company.formCommand('migration.preview', { format, buildiumCapture: new File([bytes], 'capture.json') })
   assert.equal(buildiumPreview.captureSha256, createHash('sha256').update(bytes).digest('hex'))
  })
  await t.test('unreviewed account currency', async () => {
   for (const currency of [undefined, 'CAD']) assert.equal((await preview(c => { c.review.currency = currency })).canApply, false)
  })
  await t.test('a deposit absent from the destination holds account access', async () => {
   const r = await preview(c => { rows(c, leases)[0].AccountDetails = { Rent: 1650.25, SecurityDeposit: 900 } })
   noGrant(r, '2001:3001')
  })
  await t.test('conflicting lease and schedule rents', async () => {
   const r = await preview(c => { rows(c, leases)[0].AccountDetails = { Rent: 2000 } })
   held(r, leases, 2001)
  })
  await t.test('shared mailbox even when only one resident has a reviewed grant', async () => {
   const r = await preview(c => { rows(c, tenants).find(p => p.Id === 3002).Email = rows(c, tenants)[0].Email.toUpperCase() })
   noGrant(r, '2001:3001')
   assert.ok(r.portalAccess.find(g => g.sourceMembership === '2001:3901').targetId)
  })
  await t.test('shared staff mailbox', async () => {
   const r = await preview(c => { rows(c, '/v1/users')[1].Email = rows(c, '/v1/users')[0].Email })
   held(r, '/v1/users', 9501)
  })
  await t.test('contradictory tenant membership', async () => {
   const r = await preview(c => { for (const person of rows(c, tenants).filter(p => p.Id === 3001)) person.UserLeases[0].LeaseId = 2010 })
   held(r, leases, 2001)
  })
  await t.test('a primary move-in cannot silently become the lease start', async () => {
   const r = await preview(c => { rows(c, leases)[0].Tenants[0].MoveInDate = '2026-10-01' })
   held(r, leases, 2001)
  })
  await t.test('a scheduled move-out cannot be dropped from current access', async () => {
   const r = await preview(c => { rows(c, leases)[0].MoveOutData = [{ TenantId: 3001, MoveOutDate: '2026-11-30' }] })
   noGrant(r, '2001:3001')
  })
  await t.test('grant expires between capture and apply', async () => {
   const r = await preview(c => {
    rows(c, leases)[0].LeaseToDate = '2026-11-30'
    rows(c, leases + '/rent')[0].EndDate = '2026-11-30'
   })
   noGrant(r, '2001:3001')
  })
  await t.test('work refers to another unit', async () => {
   const r = await preview(c => { rows(c, work)[0].Task.UnitId = 1010 })
   held(r, work, 9001)
  })
  await t.test('file metadata and work references must agree with their lease', async () => {
   const r = await preview(c => {
    rows(c, '/v1/files')[0].FileEntity.Href = '/v1/leases/2010'
    rows(c, work)[0].Task.UnitAgreement.Href = '/v1/leases/2010'
   })
   held(r, '/v1/files', 9101)
   held(r, work, 9001)
  })
  await t.test('unknown occupancy cannot create a rentable vacancy', async () => {
   const r = await preview(c => { delete rows(c, '/v1/rentals/units').find(u => u.Id === 1004).IsUnitOccupied })
   held(r, '/v1/rentals/units', 1004)
  })
  await t.test('an overlapping lease cannot win by page order', async () => {
   const r = await preview(c => {
    const from = rows(c, leases)[0], other = rows(c, leases).find(l => l.Id === 2005)
    Object.assign(other, { UnitId: from.UnitId, UnitNumber: from.UnitNumber })
   })
   assert.equal(r.canApply, false)
  })
  await t.test('exact page overlap does not displace a sole owner', async () => {
   const r = await preview(c => { c.responses['/v1/rentals/owners'].pages.push([rows(c, '/v1/rentals/owners')[0]]) })
   assert.equal(r.counts['/v1/rentals/owners'].reportedNotCarried, 2)
   assert.equal(r.counts[leases].carried, 63)
  })
  await t.test('rent conflict cannot disappear behind a second schedule', async () => {
   const r = await preview(c => {
    const rent = c.responses[leases + '/rent'], first = rent.pages[0][0]
    rent.pages[0].push({ ...first, TotalAmount: 2000 }, { ...first, Id: 9999 })
    rent.total++
   })
   held(r, leases, 2001)
  })
  await t.test('property inventory disagrees with captured units', async () => {
   const r = await preview(c => { rows(c, '/v1/rentals')[0].NumberUnits++ })
   assert.equal(r.canApply, false)
  })
  await t.test('malformed nested membership still has a row disposition', async () => {
   const r = await preview(c => { rows(c, leases)[0].Tenants.push(null) })
   held(r, leases, 2001)
  })
  await t.test('CLI sends owner sessions only over HTTPS or loopback and rejects invalid UTF-8', async () => {
   const dir = await mkdtemp(join(tmpdir(), 'buildium-cli-'))
   try {
    const input = join(dir, 'capture.json'), session = join(dir, 'session')
    await writeFile(session, 'test-only')
    // Intercept all traffic in the child. Exit 77 means it reached the transport.
    const hook = 'data:text/javascript,' + encodeURIComponent('globalThis.fetch = () => process.exit(77)')
    const run = origin => spawnSync(process.execPath, ['--import', hook, 'scripts/buildium-move-in.mjs', origin, input, session]).status
    await writeFile(input, original)
    assert.equal(run('https://terrace.example'), 77)
    assert.equal(run('http://127.0.0.1'), 77)
    assert.equal(run('http://terrace.example'), 1)
    const untrusted = 'globalThis.fetch = () => Response.json({error:"private upstream detail"},{status:401})'
    const refused = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(untrusted),
     'scripts/buildium-move-in.mjs', 'https://terrace.example', input, session], { encoding: 'utf8' })
    assert.equal(refused.status, 1)
    assert.ok(refused.stderr.includes('401') && !refused.stderr.includes('private upstream detail'))
    await writeFile(input, Buffer.from([0xff]))
    assert.equal(run('http://127.0.0.1'), 1)
   } finally { await rm(dir, { recursive: true, force: true }) }
  })
  await t.test('erased originals from other custody tables block apply', async () => {
   const bytes = Buffer.from(JSON.parse(original).downloadedFiles['9101'].base64, 'base64')
   const digest = createHash('sha256').update(bytes).digest('hex')
   for (const table of ['tt_erased_bill_files', 'tt_erased_lease_files', 'tt_erased_media_files']) {
    await company.db.prepare('INSERT INTO ' + table + '(sha256) VALUES (?)').bind(digest).run()
    try { assert.equal((await preview(() => {})).canApply, false, table) }
    finally { await company.db.prepare('DELETE FROM ' + table + ' WHERE sha256=?').bind(digest).run() }
   }
  })
  await t.test('a native property with the same accented address blocks approval', async () => {
   const portfolio = await company.command('portfolio.add', {name:'Local portfolio'})
   await company.command('property.add', {portfolioId:portfolio.id, name:'Local building', address:'31 Érable Way, Boston, MA, 02118', kind:'multifamily', timeZone:'America/New_York'})
   const r = await preview(c => { rows(c, '/v1/rentals')[0].Address.AddressLine1 = '31 Érable Way' })
   assert.equal(r.canApply, false)
  })
  await t.test('native migration and Buildium use separate target identities', async () => {
   // Native migration IDs are deterministic, including when the same owner chooses the same namespace.
   const genericId = 'move-' + createHash('sha256').update(JSON.stringify(['aster-court', 'vendor', '8001'])).digest('hex')
   const r = await preview(() => {})
   const ids = row(r, '/v1/vendors', 8001).targetIds
   assert.equal(ids.length, 1)
   assert.notEqual(ids[0], genericId)
  })
  await t.test('native tenancy without a portfolio blocks a stale approval', async () => {
   const prior = await preview(() => {})
   assert.equal(prior.canApply, true)
   await company.command('tenancy.create', { ...tenancyInput, address: '31 Aster Way, Unit 1É, Boston, MA, 02118',
    tenantEmail: 'zoe.munoz@example.com', startDate: '2026-09-01', endDate: '2027-08-31' })
   const current = await preview(() => {})
   assert.equal(current.canApply, false)
   await company.stepUp()
   await company.command('migration.apply', { format, manifest: JSON.stringify(JSON.parse(original)), fingerprint: prior.fingerprint }, {status: 409})
   assert.equal((await company.db.prepare('SELECT count(*) AS n FROM tt_migrations').first()).n, 0)
  })
 } finally { await company.close() }
}
