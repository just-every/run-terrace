import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { installation } from './api/harness.mjs'

export async function journey() {
  const format = 'buildium-tenants-csv-v1'
  const settings = { format, namespace: 'buildium-harbor', ownerName: 'Harbor Homes LLC', ownerEmail: 'owner@harbor.example.test', residential: 'yes' }
  const fixture = await readFile(new URL('../fixtures/buildium-tenants.csv', import.meta.url), 'utf8')
  const lines = fixture.trimEnd().split('\n')
  const csv = '\uFEFF' + lines.slice(0, -4).join('\r\n') + '\r\n'
  const company = await installation()
  try {
    await company.stepUp()
    const timeZone = 'America/Chicago'
    await company.command('company.save', { name: 'Harbor Property Management', timeZone, officeEmail: 'office@harbor.example.test', officePhone: '617-555-0100', officeAddress: '1 Beacon Street, Boston, MA' })
    const member = await company.invite('member', 'preparer@example.test')
    await company.command('import.preview', { ...settings, csv }, { as: member, status: 403 })
    await company.command('import.preview', { ...settings, csv, residential: '' }, { status: 400 })
    await company.command('import.preview', { ...settings, csv: 'First name,Last name\nA,B' }, { status: 400 })
    await company.command('import.preview', { ...settings, csv: `${lines[0]},Rent\n${lines[1]},1650.25` }, { status: 400 })

    const mixedCsv = `${lines[0]},Lease type,Notes\n${lines[1]},Commercial,Office suite\n${lines[2]},Residential,Resident notes`
    const mixed = await company.command('import.preview', { ...settings, csv: mixedCsv })
    assert.equal(mixed.counts.effects, 1)
    assert.match(mixed.rows[0].rejection, /outside the supported residential scope/)
    assert.match(mixed.diagnostics.find(d => d.code === 'BUILDIUM_ORIGINAL_ONLY').message, /Home phone, Work phone, Mobile, Lease type, Notes/)
    await company.command('import.apply', { ...settings, csv: mixedCsv, fingerprint: mixed.fingerprint }, { status: 400 })

    const blocked = await company.command('import.preview', { ...settings, csv: fixture })
    assert.deepEqual([blocked.counts.input, blocked.counts.effects, blocked.counts.duplicates, blocked.counts.rejected], [17, 12, 1, 4])
    const rejected = blocked.rows.filter(row => row.rejection)
    assert.deepEqual(rejected.map(row => row.sourceRow), [16, 17, 18, 19])
    assert.match(rejected[0].rejection, /Login email is required/)
    assert.match(rejected[1].rejection, /Lease end date must be a real US date \(MM\/DD\/YYYY\)/)
    assert.match(rejected[2].rejection, /fixed lease needs both dates/)
    assert.match(rejected[3].rejection, /same unit and lease start.*record 2/)
    await company.command('import.apply', { ...settings, csv: fixture, fingerprint: blocked.fingerprint }, { status: 400 })
    assert.deepEqual((await company.state()).tenancies, [])

    const moveIn = await company.request('/app?tab=import')
    assert.equal(moveIn.status, 200)
    assert.match(await moveIn.text(), /<input type="file" name="buildiumFile"/)
    const upload = new FormData()
    for (const [key, value] of Object.entries({ command: 'import.preview', tab: 'import', ...settings })) upload.set(key, value)
    upload.set('buildiumFile', new File([csv], 'Tenants.csv', { type: 'text/csv' }))
    const response = await company.request('/app/command', { method: 'POST', form: upload })
    assert.equal(response.status, 200)
    const review = await response.text()
    assert.match(review, /13 source records · 12 tenancies · 0 rejected · 1 duplicate/)
    assert.match(review, /Zoë Muñoz/)
    assert.match(review, /Harbor Homes LLC/)
    assert.match(review, /retained in the original CSV only: Home phone, Work phone, Mobile/)
    const fingerprint = review.match(/name="fingerprint" value="([a-f0-9]{64})"/)?.[1]
    const csvBase64 = review.match(/name="csvBase64" value="([A-Za-z0-9+/=]+)"/)?.[1]
    assert.ok(fingerprint && csvBase64)
    assert.deepEqual(Buffer.from(csvBase64, 'base64'), Buffer.from(csv))
    const ready = await company.command('import.preview', { ...settings, csvBase64 })
    assert.equal(ready.fingerprint, fingerprint)
    assert.equal(ready.diagnostics.find(d => d.code === 'DUPLICATE_SOURCE').location.row, 15)
    assert.deepEqual((await company.state()).tenancies, [])
    await company.command('import.apply', { ...settings, csvBase64, fingerprint, ownerName: 'Changed owner' }, { status: 409 })

    const approval = new URLSearchParams({ command: 'import.apply', tab: 'import', ...settings, csvBase64, fingerprint })
    assert.equal((await company.request('/app/command', { method: 'POST', form: approval })).status, 303)
    let applied = await company.command('import.apply', { ...settings, csvBase64, fingerprint })
    for (let attempt = 0; applied.job.state === 'applying' && attempt < 12; attempt++) {
      applied = await company.command('import.apply', { jobId: applied.job.id, fingerprint })
    }
    assert.equal(applied.job.state, 'completed')
    const tenancies = (await company.state()).tenancies
    assert.equal(tenancies.length, 12)
    const first = tenancies.find(row => row.id === ready.rows[0].targetId)
    assert.deepEqual([first.address, first.tenant_name, first.tenant_email, first.owner_name, first.owner_email, first.start_date, first.end_date, first.rent_cents, first.currency, first.cadence, first.time_zone],
      ['74 Grove St, "The Elms", North Wing, Unit 2B, Boston, MA 02118', 'Zoë Muñoz', 'zoe.munoz@example.test', settings.ownerName, settings.ownerEmail, '2025-12-01', '2026-11-30', 165025, 'USD', 'monthly', timeZone])
    assert.equal(tenancies.find(row => row.tenant_name === 'Avery O’Neil').address, '219 Field Road, Boston, MA 02118')
    await company.restart()
    const replay = await company.command('import.apply', { ...settings, csvBase64, fingerprint })
    assert.equal(replay.replayed, true)
    assert.equal(replay.job.id, applied.job.id)
    assert.deepEqual((await company.state()).tenancies, tenancies)

    const jobId = replay.job.id
    const journal = await company.command('import.journal', { jobId })
    assert.equal(journal.kit, 'Buildium Tenants CSV')
    assert.equal(journal.originals[0].name, 'buildium-tenants.csv')
    assert.deepEqual(Buffer.from(journal.originals[0].original.base64, 'base64'), Buffer.from(csv))
    assert.equal(journal.provenance.length, 12)
    await company.command('import.journal', { jobId }, { as: member, status: 403 })
    const journalPage = await company.request('/app/command', { method: 'POST', form: new URLSearchParams({ command: 'import.journal', tab: 'import', jobId }) })
    assert.equal(journalPage.status, 200)
    const download = (await journalPage.text()).match(/download="buildium-tenants\.csv" href="data:text\/csv;base64,([A-Za-z0-9+/=]+)">Download exact original/)
    assert.ok(download, 'The owner can download the exact uploaded file from Move in')
    assert.deepEqual(Buffer.from(download[1], 'base64'), Buffer.from(csv))

    const other = await installation()
    try {
      await other.command('import.journal', { jobId }, { status: 404 })
      await other.command('import.apply', { jobId, fingerprint }, { status: 404 })
      assert.equal((await other.request('/api/state', { as: company.cookie })).status, 401)
      assert.deepEqual((await other.state()).tenancies, [])
      const local = { ...settings, ownerName: 'Field Road LLC', ownerEmail: 'owner@field.example.test', csv: lines.slice(0, 2).join('\n') }
      const localPreview = await other.command('import.preview', local)
      const localApplied = await other.command('import.apply', { ...local, fingerprint: localPreview.fingerprint })
      assert.equal((await other.state()).tenancies[0].owner_name, local.ownerName)
      assert.equal((await other.command('import.undo', { jobId: localApplied.job.id })).job.state, 'undone')
      assert.deepEqual((await other.state()).tenancies, [])
      assert.deepEqual((await company.state()).tenancies, tenancies)
    } finally {
      await other.close()
    }

    const newRow = lines[2].replace('11 Harbor Lane', '12 Harbor Lane')
    const changed = lines[1].replace('1,650.25', '1,700.25')
    const changedBatch = [lines[0], newRow, changed].join('\n')
    const changedReview = await company.command('import.preview', { ...settings, csv: changedBatch })
    assert.equal(changedReview.counts.effects, 1)
    assert.equal(changedReview.counts.rejected, 1)
    assert.match(changedReview.rows[1].rejection, /differs from its earlier import/)
    await company.command('import.apply', { ...settings, csv: changedBatch, fingerprint: changedReview.fingerprint }, { status: 409 })
    assert.deepEqual((await company.state()).tenancies, tenancies)

    const overlappingBatch = [lines[0], lines[1], newRow].join('\n')
    const overlappingReview = await company.command('import.preview', { ...settings, csv: overlappingBatch })
    assert.equal(overlappingReview.counts.effects, 1)
    assert.equal(overlappingReview.counts.duplicates, 1)
    assert.match(overlappingReview.rows[0].review, /already imported/)
    const overlappingJob = await company.command('import.apply', { ...settings, csv: overlappingBatch, fingerprint: overlappingReview.fingerprint })
    assert.equal(overlappingJob.job.state, 'completed')
    assert.equal((await company.state()).tenancies.length, tenancies.length + 1)
    assert.equal((await company.command('import.undo', { jobId: overlappingJob.job.id })).job.state, 'undone')

    await company.command('rent.charge', { tenancyId: first.id, dueDate: '2026-07-01', amount: '1650.25', description: 'July rent', reference: 'buildium-later-work' })
    const editedReview = await company.command('import.preview', { ...settings, csv: [lines[0], lines[1]].join('\n') })
    assert.match(editedReview.rows[0].rejection, /changed or acquired later work/)
    assert.equal((await company.command('import.apply', { ...settings, csvBase64, fingerprint })).replayed, true)
    await company.command('import.undo', { jobId }, { status: 409 })
    assert.deepEqual((await company.state()).tenancies, tenancies)
  } finally {
    await company.close()
  }
}
