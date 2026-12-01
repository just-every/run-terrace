import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { installation, tenancyInput } from './api/harness.mjs'

const source = {
  format: 'appfolio-tenant-directory-v1',
  namespace: 'appfolio-portland',
  ownerName: 'Cedar Key Properties',
  ownerEmail: 'CEDAR-KEY@example.com',
  residential: 'yes',
}

export async function journey() {
  const [header, ...records] = (await readFile('fixtures/appfolio-tenant-directory.csv', 'utf8')).trimEnd().split('\n')
  const mixed = [header, ...records].join('\n')
  const csv = '\ufeff' + [header, ...records.slice(0, -3), ''].join('\r\n')
  const recordedAt = '2026-04-01T16:00:00.000Z'
  const office = await installation({ now: recordedAt })
  try {
    const other = await installation()
    try {
      const otherTenancy = await other.command('tenancy.create', tenancyInput)
      const otherBefore = (await other.state()).tenancies
      await office.command('company.save', {
        name: 'Cedar Key', timeZone: 'America/Los_Angeles', officeEmail: 'office@example.com',
        officePhone: '503-555-0100', officeAddress: '100 Fictional Avenue, Portland, OR',
      })
      const portfolio = await office.command('portfolio.add', { name: 'Cedar Key homes' })
      const property = await office.command('property.add', {
        portfolioId: portfolio.id, name: 'Côte Way', address: '28 Côte Way, Portland, OR 97201',
        kind: 'multifamily', timeZone: 'America/Denver',
      })
      const unit = await office.command('unit.add', { propertyId: property.id, identifier: '2A', bedrooms: 2, bathrooms: 1 })
      const member = await office.invite('member', 'appfolio-reviewer@example.com')
      const page = await office.request('/app?tab=import')
      assert.equal(page.status, 200)
      assert.match(await page.text(), /AppFolio Tenant Directory CSV/)
      await office.command('import.preview', { ...source, csv }, { as: member, status: 403 })
      await office.command('import.preview', { ...source, csv, residential: 'no' }, { status: 400 })
      const wrongHeader = await office.command('import.preview', { ...source, csv: mixed.replace('Lease To', 'End Date') }, { status: 400 })
      assert.match(wrongHeader.message, /Lease To/)
      const conflict = await office.command('import.preview', { ...source, csv: [header, records[0], records[1].replace('1,875.50', '1,876.50')].join('\n') }, { status: 400 })
      assert.match(conflict.message, /records 2 and 3 disagree/)
      const extraColumnConflict = await office.command('import.preview', {
        ...source,
        csv: [header + ',Phone', records[0] + ',503-555-0101', records[1] + ',503-555-0102'].join('\n'),
      }, { status: 400 })
      assert.match(extraColumnConflict.message, /records 2 and 3 disagree/)
      const review = await office.command('import.preview', { ...source, csv: mixed })
      const rejected = review.rows.filter(row => row.rejection)
      assert.deepEqual(rejected.map(row => row.sourceRow), [14, 15, 16])
      assert.match(rejected[0].rejection, /Email is required/)
      assert.match(rejected[1].rejection, /Lease To is required/)
      assert.match(rejected[2].rejection, /outside the supported residential types/)
      assert.equal(review.counts.input, 15)
      assert.equal(review.counts.duplicates, 1)
      assert.equal(review.counts.effects, 11)
      assert.equal(review.counts.rejected, 3)
      assert.match(review.diagnostics.find(item => item.field === 'Property Type').message, /used to check residential scope/)
      await office.command('import.apply', { ...source, csv: mixed, recordedAt: review.recordedAt, fingerprint: review.fingerprint }, { status: 400 })
      assert.deepEqual((await office.state()).tenancies, [], 'preview and rejection leave native records untouched')

      const preview = await office.command('import.preview', { ...source, csv })
      assert.equal(preview.recordedAt, recordedAt)
      const first = preview.rows[0]
      assert.deepEqual(first.value, {
        address: 'Unit 2A, 28 Côte Way, Portland, OR 97201', unit_id: unit.id,
        tenant_name: 'Reyes, Ana María', tenant_email: 'ana.reyes@example.com',
        start_date: '2026-01-05', end_date: '2027-01-04', rent_cents: 187550,
        owner_name: source.ownerName, owner_email: 'cedar-key@example.com', cadence: 'monthly', currency: 'USD',
        time_zone: 'America/Denver', version: 1, created_at: recordedAt,
      })
      assert.equal(preview.rows[1].value.tenant_name, 'O’Neill, Casey "Kit"')
      assert.equal(preview.rows[1].value.time_zone, 'America/Los_Angeles')
      assert.match(preview.diagnostics.find(item => item.field === 'Unit' && item.location?.row === 4).message, /kept in the tenancy address/)
      const overlappingRows = await office.command('import.preview', {
        ...source, csv: [header, records[0], records[0].replace('1/5/2026', '2/5/2026')].join('\n'),
      })
      assert.equal(overlappingRows.counts.rejected, 2)
      assert.match(overlappingRows.rows[0].rejection, /overlap with CSV record 3/)
      const withPhone = await office.command('import.preview', {
        ...source, csv: [header + ',Phone', records[0] + ',503-555-0101', records[2] + ','].join('\n'),
      })
      assert.deepEqual(withPhone.diagnostics.find(item => item.field === 'Phone'), {
        severity: 'warning', code: 'APPFOLIO_SOURCE_ONLY', field: 'Phone',
        message: 'Phone: 1 of 2 source records populated. This field is retained in the original CSV only and has no tenancy field.',
      })
      assert.equal(withPhone.counts.effects, 2)

      // Upload and approval use the same HTML forms as the owner, preserving BOM and CRLF.
      const form = new FormData()
      for (const [name, value] of Object.entries({ command: 'import.preview', tab: 'import', ...source })) form.set(name, value)
      form.set('csvFile', new File([csv], 'Tenant Directory.csv', { type: 'text/csv' }))
      const rendered = await office.request('/app/command', { method: 'POST', form })
      assert.equal(rendered.status, 200)
      const html = await rendered.text()
      assert.match(html, /Approve and import these tenancies/)
      assert.match(html, /CSV record 3[^<]*Identical source identity collapsed/)
      assert.match(html, /Property Type: 11 of 12 source records populated.*has no tenancy field/)
      assert.match(html, /Matched Terrace unit/)
      assert.equal(html.match(/name="fingerprint" value="([a-f0-9]+)"/)?.[1], preview.fingerprint)
      assert.equal(html.match(/name="recordedAt" value="([^"]+)"/)?.[1], recordedAt)
      const csvBase64 = html.match(/name="csvBase64" value="([^"]+)"/)?.[1]
      assert.deepEqual(Buffer.from(csvBase64, 'base64'), Buffer.from(csv))
      const approval = { ...source, ownerEmail: preview.ownerEmail, csvBase64, fingerprint: preview.fingerprint, recordedAt }
      await office.command('import.apply', { ...approval, recordedAt: '2026-04-02T16:00:00.000Z' }, { status: 409 })
      await office.command('import.apply', { ...approval, ownerName: 'Another owner' }, { status: 409 })
      await office.command('unit.update', { unitId: unit.id, bedrooms: 2, bathrooms: 1, rentable: false })
      await office.command('import.apply', approval, { status: 409 })
      assert.deepEqual((await office.state()).tenancies, [], 'the outdated review writes no tenancies')
      await office.command('unit.update', { unitId: unit.id, bedrooms: 2, bathrooms: 1, rentable: true })
      const accepted = await office.request('/app/command', { method: 'POST', form: new URLSearchParams({ command: 'import.apply', tab: 'import', ...approval }) })
      assert.equal(accepted.status, 303, await accepted.text())

      let { job } = await office.command('import.apply', approval)
      for (let retry = 0; job.state === 'applying' && retry < 10; retry++) {
        job = (await office.command('import.apply', { jobId: job.id, fingerprint: job.fingerprint })).job
      }
      assert.equal(job.state, 'completed')
      const tenancies = (await office.state()).tenancies
      assert.equal(tenancies.length, 11)
      for (const { targetId, value } of preview.rows) {
        const stored = tenancies.find(row => row.id === targetId)
        assert.ok(stored, targetId)
        for (const [key, expected] of Object.entries(value)) assert.equal(stored[key], expected, key)
      }
      const replay = await office.command('import.apply', approval)
      assert.equal(replay.job.id, job.id)
      assert.equal(replay.replayed, true)
      assert.deepEqual((await office.state()).tenancies, tenancies)

      const journal = await office.command('import.journal', { jobId: job.id })
      assert.equal(journal.kit, 'AppFolio Tenant Directory CSV')
      assert.equal(journal.provenance.length, 11)
      assert.equal(journal.originals[0].name, 'appfolio-tenant-directory.csv')
      assert.deepEqual(Buffer.from(journal.originals[0].original.base64, 'base64'), Buffer.from(csv))
      const overlappingUnit = await office.command('import.preview', {
        ...source, namespace: 'another-appfolio-file', csv: [header, records[0]].join('\n'),
      })
      assert.match(overlappingUnit.rows[0].rejection, /Terrace unit already has a lease/)

      await other.command('import.journal', { jobId: job.id }, { status: 404 })
      await other.command('import.apply', { jobId: job.id, fingerprint: job.fingerprint }, { status: 404 })
      await other.command('import.undo', { jobId: job.id }, { status: 404 })
      assert.deepEqual((await other.state()).tenancies, otherBefore)
      assert.ok(otherBefore.some(row => row.id === otherTenancy.id))

      const backup = await (await office.request('/api/backup')).text()
      const restored = await installation({ bufferedTransport: true })
      try {
        await restored.formCommand('data.restore', { confirm: 'RESTORE', backup: new File([backup], 'backup.rer') })
        assert.deepEqual((await restored.state()).tenancies, tenancies)
        const restoredJournal = await restored.command('import.journal', { jobId: job.id })
        assert.deepEqual(restoredJournal.originals, journal.originals)
        await restored.command('import.undo', { jobId: job.id })
        assert.deepEqual((await restored.state()).tenancies, [], 'undo removes both linked and address-only tenancies')
        assert.ok((await restored.command('import.journal', { jobId: job.id })).originals.length)
      } finally {
        await restored.close()
      }

      await office.command('rent.charge', {
        tenancyId: first.targetId, dueDate: '2026-04-01', amount: '25',
        description: 'Recorded after move-in', reference: 'appfolio-after-move-in',
      })
      const refusedUndo = await office.command('import.undo', { jobId: job.id }, { status: 409 })
      const linkedReport = refusedUndo.report.rows.find(row => row.targetId === first.targetId)
      assert.deepEqual(linkedReport.changes, [])
      assert.ok(linkedReport.blockers.some(item => item.kind === 'tt_charges'))
      assert.deepEqual((await office.state()).tenancies, tenancies, 'later ledger work blocks the whole undo')
    } finally {
      await other.close()
    }
  } finally {
    await office.close()
  }
}
