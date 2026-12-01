import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { installation, tenancyInput } from './api/harness.mjs'
import { png, upload } from './record-media.mjs'

export async function journey() {
 const h = await installation({ now: '2026-10-26T12:00:00.000Z' })
 try {
  const portfolio = await h.command('portfolio.add', { name: 'Deposit review portfolio' })
  const other = await h.command('portfolio.add', { name: 'Unrelated deposit portfolio' })
  const property = await h.command('property.add', {
   portfolioId: portfolio.id, name: 'Deposit review duplex', address: tenancyInput.address,
   kind: 'duplex', timeZone: 'America/Los_Angeles',
  })
  const unit = await h.command('unit.add', { propertyId: property.id, identifier: '1C', bedrooms: '2', bathrooms: '1' })
  const owner = await h.command('owner.add', {
   kind: 'individual', legalName: 'Deposit owner', email: 'deposit-owner@example.test', mailingAddress: tenancyInput.address,
  })
  await h.command('ownership.set', {
   propertyId: property.id, effectiveFrom: '2025-01-01', reason: 'Recorded ownership',
   shares: [{ ownerId: owner.id, percent: '100' }],
  })
  const { id: tenancyId } = await h.command('tenancy.create', { ...tenancyInput, unitId: unit.id })
  const post = (amount, reference) => h.command('journal.post', {
   propertyId: property.id, ownerId: owner.id, tenancyId, day: '2026-10-01',
   reference, kind: 'deposit', fund: 'deposit',
   lines: [{ account: 'cash', debit: amount, credit: 0 }, { account: 'deposit_liability', debit: 0, credit: amount }],
  })
  await post(180000, 'Recorded security deposit')
  const duplicate = await post(25000, 'Duplicate deposit posting')
  await h.command('journal.reverse', { entryId: duplicate.id, day: '2026-10-02', reference: 'Correct duplicate' })
  const page = '/app?tab=tenancy&tenancy=' + tenancyId
  assert.doesNotMatch(await (await h.request(page)).text(), /Security deposit disposition/)
  await h.command('deposit.prepare', { tenancyId }, { status: 409 })
  await h.command('tenancy.end', { tenancyId, moveOut: '2026-10-22', reason: 'Resident surrendered the keys' })

  const checklist = [
   { key: 'sink', room: 'Kitchen', asset: 'Sink' },
   { key: 'floor', room: 'Kitchen', asset: 'Floor' },
   { key: 'door', room: 'Entry', asset: 'Door' },
  ]
  async function inspect(kind, date, entryId) {
   const inspection = await h.command('inspection.create', { tenancyId, date, notes: 'Walkthrough' })
   await h.command('inspection.configure', { inspectionId: inspection.id, version: 1, kind, checklist, entryId })
   const original = await upload(h, {
    kind: 'inspection', recordId: inspection.id, bytes: Buffer.concat([png, Buffer.from(kind)]), name: kind + '.png',
   })
   return { inspectionId: inspection.id, capturedAt: date, source: 'Sourced walkthrough', items: checklist.map(({ key }) => ({
    key, condition: kind === 'move_in' ? 'good' : { sink: 'damaged', floor: 'worn', door: 'damaged' }[key],
    notes: 'Walkthrough finding for ' + key, reading: 'none', mediaIds: key === 'door' ? [] : [original.id],
   })) }
  }
  const entry = await inspect('move_in', '2026-10-01')
  await h.command('inspection.capture', { ...entry, version: 2, clientId: randomUUID() })
  const exit = await inspect('move_out', '2026-10-22', entry.inspectionId)
  const capture = await h.command('inspection.capture', { ...exit, version: 2, clientId: randomUUID() })
  const propose = (itemKey, amount) => h.command('inspection.propose', {
   captureId: capture.id, itemKey, amount, kind: 'deduction', reason: 'Reviewed repair estimate for ' + itemKey,
  })
  const sink = await propose('sink', '125.01'), floor = await propose('floor', '80.00'), door = await propose('door', '90.00')
  const tooMuch = await propose('sink', '1800.01')
  const decide = (proposal, status) => h.command('inspection.decide', {
   proposalId: proposal.id, decision: 'approved', reason: 'Compare sourced conditions',
  }, { status })
  await decide(sink, 200)
  await decide(tooMuch, 200)
  assert.equal((await decide(floor, 409)).error, 'unsupported_finding')
  assert.equal((await decide(door, 409)).error, 'unsupported_finding')

  await h.stepUp()
  async function staff(role, portfolioId, name) {
   const email = name + '@example.test'
   await h.command('operator.invite', { displayName: name, email, role, portfolioIds: [portfolioId] })
   return h.accept(email)
  }
  const books = await staff('bookkeeper', portfolio.id, 'deposit-bookkeeper')
  const manager = await staff('portfolio_manager', portfolio.id, 'deposit-manager')
  const outsider = await staff('portfolio_manager', other.id, 'other-deposit-manager')
  const get = async () => (await h.state(tenancyId)).depositDisposition
  const journal = async () => (await (await h.request('/api/journal?fund=deposit&tenancyId=' + tenancyId)).json())
  const before = await journal()
  const { basis, version, heldCents, items } = await get()
  assert.equal(heldCents, 180000)
  assert.deepEqual(items.map(i => i.id).sort(), [sink.id, tooMuch.id].sort())
  const fields = { tenancyId, basis, version }
  for (const requested of [[floor.id], [door.id], [sink.id, sink.id], [sink.id, tooMuch.id]]) {
   assert.equal((await h.command('deposit.prepare', { ...fields, proposalIds: requested }, { as: books, status: 409 })).error,
    'unsupported_deduction')
  }
  assert.equal((await h.command('deposit.prepare', { ...fields, proposalIds: [tooMuch.id] }, { as: books, status: 409 })).error,
   'deposit_balance')
  await h.command('deposit.prepare', { ...fields, proposalIds: [sink.id] }, { as: outsider, status: 404 })

  const panel = await (await h.request(page, { as: books })).text()
  assert.match(panel, /Security deposit disposition/)
  assert.match(panel, /Open deposit liability <strong>\$1,800\.00/)
  assert.match(panel, /Kitchen · Sink · \$125\.01/)
  assert.doesNotMatch(panel, /name="deduction:[^"]+"[^>]*> Kitchen · Floor/)
  const form = new FormData()
  for (const [key, value] of Object.entries({ ...fields, command: 'deposit.prepare', tab: 'tenancy', ['deduction:' + sink.id]: 'on' })) form.set(key, value)
  const prepared = await h.request('/app/command', { method: 'POST', form, as: books })
  assert.equal(prepared.status, 303)
  const pending = (await get()).current
  assert.equal(pending.refundCents, 167499)
  assert.deepEqual(pending.items.map(x => [x.id, x.amountCents]), [[sink.id, 12501]])
  const approval = { tenancyId, reviewId: pending.id, fingerprint: pending.fingerprint }
  await h.command('deposit.approve', approval, { as: books, status: 403 })
  await h.command('deposit.approve', approval, { as: outsider, status: 404 })
  await h.command('deposit.approve', { ...approval, fingerprint: 'different exact amounts' }, { as: manager, status: 409 })
  assert.match(await (await h.request(page, { as: manager })).text(), /Approve exact deposit amounts/)
  assert.equal((await h.command('deposit.approve', approval, { as: manager })).status, 'refund_pending')
  assert.match(await (await h.request(page)).text(), /Approved amounts · Refund pending/)
  assert.deepEqual((await journal()).entries, before.entries)
  const liability = (await journal()).trialBalance.find(row => row.code === 'deposit_liability')
  assert.equal(liability.creditCents - liability.debitCents, 180000)

  const recapture = await h.command('inspection.capture', {
   ...exit, source: 'Corrected move-out condition', version: 3, clientId: randomUUID(),
   items: exit.items.map(item => item.key === 'sink' ? { ...item, condition: 'worn' } : item),
  })
  assert.notEqual(recapture.id, capture.id)
  const changed = await get()
  assert.equal(changed.current.status, 'stale')
  assert.equal(changed.current.refundCents, 167499, 'the original approved amounts remain in the record')
  assert.ok(changed.current.approvedAt)
  assert.deepEqual(changed.items, [])
  assert.match(await (await h.request(page)).text(), /Review required\. The lease, deposit balance or inspection evidence changed/)
  assert.equal((await h.command('deposit.approve', approval, { as: manager, status: 409 })).error, 'deposit_review_changed')
  assert.equal((await h.command('deposit.prepare', {
   tenancyId, basis: changed.basis, version: changed.version, proposalIds: [sink.id],
  }, { as: books, status: 409 })).error, 'unsupported_deduction')
  const revised = await h.command('deposit.prepare', { tenancyId, basis: changed.basis, version: changed.version, proposalIds: [] }, { as: books })
  assert.equal(revised.refundCents, 180000)
  assert.equal(revised.status, 'awaiting_approval')
  await h.restart()
  assert.equal((await get()).history[0].status, 'superseded')
  assert.deepEqual((await journal()).entries, before.entries)

  const archive = await (await h.request('/api/backup')).text()
  const restored = await installation({ now: '2026-10-26T12:00:00.000Z' })
  try {
   await restored.formCommand('data.restore', { confirm: 'RESTORE', backup: new File([archive], 'deposit-review.rer') })
   const data = (await restored.state(tenancyId)).depositDisposition
   assert.equal(data.heldCents, 180000)
   assert.deepEqual(data.current, (await get()).current)
   assert.deepEqual(data.history, (await get()).history)
  } finally {
   await restored.close()
  }
 } finally {
  await h.close()
 }
}
