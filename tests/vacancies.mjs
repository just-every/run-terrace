import assert from 'node:assert/strict'
import { installation, tenancyInput } from './api/harness.mjs'

export const now = '2026-11-03T06:30:00.000Z'
export const day = '2026-11-02'
export const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jz1sAAAAASUVORK5CYII=', 'base64')
export const path = unit => '/vacancies/' + unit.id
export const preview = unit => '/app?tab=vacancies&unitId=' + unit.id

export async function inventory(h) {
 const portfolio = await h.command('portfolio.add', { name: 'Oakland homes' })
 const property = await h.command('property.add', { portfolioId: portfolio.id, name: 'Parkside', address: '24 Park Avenue, Oakland, CA', kind: 'duplex', timeZone: 'America/Los_Angeles' })
 const unit = (identifier) => h.command('unit.add', { propertyId: property.id, identifier, bedrooms: '2', bathrooms: '1.5', amenities: 'Balcony, Laundry', marketRent: '1650.00' })
 return { portfolio, property, first: await unit('A'), second: await unit('B') }
}

export const lease = (h, unit) => h.command('tenancy.create', { ...tenancyInput, unitId: unit.id,
 startDate: '2026-11-18', endDate: '2027-11-17', tenantName: 'Private resident', tenantEmail: 'private-resident@example.test' })

const draftFields = {
 description: 'Sunny courtyard home', rent: '1825.15', deposit: '900.50', fees: 'Parking monthly | 40.05\nMove-in fee | 25.00',
 availableOn: '2026-11-06', alt1: 'Courtyard entrance',
}
const revision = html => html.match(/name="revision" value="([^"]+)"/)?.[1]
const draftId = html => html.match(/name="draftId" value="([^"]+)"/)?.[1]

export async function journey() {
 const h = await installation({ now })
 try {
  const { portfolio, property, first, second } = await inventory(h)
  const otherPortfolio = await h.command('portfolio.add', { name: 'Other portfolio' })
  await h.stepUp()
  await h.command('operator.invite', { displayName: 'Other manager', email: 'other-vacancy@example.test',
   role: 'portfolio_manager', portfolioIds: [otherPortfolio.id] })
  const other = await h.accept('other-vacancy@example.test')
  const member = await h.invite('member', 'vacancy-reader@example.test')
  assert.equal((await h.request(preview(first), { as: '' })).status, 303)
  assert.equal((await h.request(preview(first), { as: member })).status, 403)
  assert.equal((await h.request(preview(first), { as: other })).status, 404)
  await h.command('vacancy.draft', { unitId: first.id }, { as: other, status: 404 })
  await h.command('vacancy.publish', { unitId: first.id, version: 0 }, { status: 409 })
  const saved = await h.formCommand('vacancy.draft', { unitId: first.id, version: '0', ...draftFields,
   photo1: new File([photo], 'courtyard.png', { type: 'image/png' }) })
  const privateHtml = await (await h.request(preview(first))).text()
  const previewImage = privateHtml.match(/src="(\/api\/vacancy-preview-photo[^"]+)"/)?.[1].replaceAll('&amp;', '&')
  assert.ok(previewImage)
  const publicImage = path(first) + '/photo/' + new URL(previewImage, h.origin).searchParams.get('photoId')
  assert.equal((await h.request(previewImage, { as: '' })).status, 401)
  assert.equal((await h.request(previewImage, { as: other })).status, 404)
  assert.equal((await h.request(path(first), { as: '' })).status, 404)
  assert.equal((await h.request(publicImage, { as: '' })).status, 404)
  await h.command('vacancy.publish', { unitId: first.id, version: saved.version, draftId: 'wrong-revision' }, { status: 409 })
  const published = await h.command('vacancy.publish', { unitId: first.id, version: saved.version, draftId: draftId(privateHtml) })
  const original = await (await h.request(path(first), { as: '' })).text()
  assert.ok(revision(original))
  assert.match(original, /\$1,825.15/)
  const image = await h.request(publicImage, { as: '' })
  assert.equal(image.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), photo)

  const next = await h.formCommand('vacancy.draft', { unitId: first.id, version: String(published.version), ...draftFields, rent: '1900.25' })
  assert.match(await (await h.request(path(first), { as: '' })).text(), /\$1,825.15/, 'private edits stay private')
  await h.command('vacancy.publish', { unitId: first.id, version: published.version, draftId: draftId(privateHtml) }, { status: 409 })
  const updated = await (await h.request(preview(first))).text()
  await h.command('vacancy.publish', { unitId: first.id, version: next.version, draftId: draftId(updated) })
  const page = await (await h.request(path(first), { as: '' })).text()
  assert.match(page, /\$1,900.25/)
  const submit = (form, originHeader) => h.request(path(first) + '/enquiry', { method: 'POST', as: '', form: new URLSearchParams(form), originHeader })
  const enquiry = { revision: revision(page), name: 'Mina Diaz', email: 'mina@example.test', emailConsent: 'yes' }
  assert.equal((await submit(enquiry, 'https://foreign.example.test')).status, 403)
  assert.equal((await submit({ ...enquiry, revision: revision(original) })).status, 409)
  assert.equal((await submit({ ...enquiry, email: 'invalid' })).status, 400)
  const reports = '/api/leasing-report?from=' + day + '&to=' + day
  const getReport = async (installation = h) => (await installation.request(reports + '&propertyId=' + property.id)).json()
  const responses = await Promise.all([submit(enquiry), submit({ ...enquiry, email: 'MINA@example.test' })])
  assert.deepEqual(responses.map(response => response.status), [303, 303])
  assert.ok(responses.every(r => r.headers.get('location') === '/vacancies?enquiry=received'))
  const prospects = (await (await h.request('/api/prospects')).json()).prospects
  const [held, clear] = ['possible_duplicate', 'clear'].map(state => prospects.find(p => p.review === state))
  assert.equal(held.duplicate_of, clear.id)
  assert.ok(prospects.every(p => p.portfolio_id === portfolio.id && p.first_reference === path(first) && p.first_source === 'own_site'))
  assert.equal(held.history[0].detail.publicationId, revision(page))
  assert.equal(held.consent.email.state, 'granted')
  assert.equal(held.consent.phone.state, 'unknown')

  await lease(h, first)
  assert.equal((await h.request(path(first), { as: '' })).status, 404)
  assert.equal((await h.request(publicImage, { as: '' })).status, 404)
  assert.equal((await submit(enquiry)).status, 404)
  const report = await getReport()
  assert.equal(report.units.find(unit => unit.unitId === second.id).listingStatus, 'not_recorded')
  const history = report.units.find(unit => unit.unitId === first.id)
  assert.equal(history.listingStatus, 'withdrawn')
  assert.deepEqual(history.listingEvents.map(event => [event.status, event.rentCents, event.reason]), [
   ['published', 182515, null], ['published', 190025, null], ['withdrawn', null, 'leased'],
  ])
  assert.ok(history.listingEvents.every(event => event.channel === 'own_site' && event.date === day))
  assert.equal((await h.request(reports + '&propertyId=' + property.id, { as: other })).status, 404)
  assert.equal((await (await h.request('/api/prospects', { as: other })).json()).prospects.length, 0)

  const secondDraft = await h.formCommand('vacancy.draft', { unitId: second.id, version: '0', ...draftFields,
   photo1: new File([photo], 'courtyard.png', { type: 'image/png' }) })
  const secondPreview = await (await h.request(preview(second))).text()
  const secondPublish = await h.command('vacancy.publish', { unitId: second.id, version: secondDraft.version, draftId: draftId(secondPreview) })
  const secondUrl = path(second)
  assert.equal((await h.request(secondUrl, { as: '' })).status, 200)
  await h.command('vacancy.withdraw', { unitId: second.id, version: secondPublish.version })
  assert.equal((await h.request(secondUrl, { as: '' })).status, 404)
  assert.equal((await getReport()).units.find(unit => unit.unitId === second.id).listingEvents.at(-1).reason, 'manager_withdrawal')

  const renewalUnit = await h.command('unit.add', { propertyId: property.id, identifier: 'C', bedrooms: '1', bathrooms: '1' })
  const oldLease = await h.command('tenancy.create', { ...tenancyInput, unitId: renewalUnit.id, endDate: '2026-11-01' })
  await h.command('tenancy.timezone', { tenancyId: oldLease.id, timeZone: 'America/New_York' })
  const renewalDraft = await h.formCommand('vacancy.draft', { unitId: renewalUnit.id, version: '0', ...draftFields,
   photo1: new File([photo], 'courtyard.png', { type: 'image/png' }) })
  const renewalPreview = await (await h.request(preview(renewalUnit))).text()
  await h.command('vacancy.publish', { unitId: renewalUnit.id, version: renewalDraft.version, draftId: draftId(renewalPreview) })
  const proposal = await h.command('renewal.prepare', { tenancyId: oldLease.id, endDate: day, rent: '1850.00', source: 'Renewal letter' }, { as: member })
  await h.command('proposal.approve', { proposalId: proposal.id })
  assert.equal((await h.request(path(renewalUnit), { as: '' })).status, 404)
  assert.equal((await getReport()).units.find(unit => unit.unitId === renewalUnit.id).listingEvents.at(-1).reason, 'leased',
   'a renewal blocks the listing through the property-local day even if the tenancy uses another time zone')

  const republished = await h.command('vacancy.publish', { unitId: second.id, version: secondPublish.version + 1, draftId: draftId(secondPreview) })
  await h.formCommand('vacancy.draft', { unitId: second.id, version: String(republished.version), ...draftFields,
   description: 'Unreleased edit', rent: '2010.50' })
  const livePage = await (await h.request(secondUrl, { as: '' })).text()
  assert.match(livePage, /Sunny courtyard home/)
  const livePhoto = livePage.match(/src="(\/vacancies\/[^"]+\/photo\/[^"]+)"/)?.[1]
  assert.ok(livePhoto)
  const secondHistory = (await getReport()).units.find(unit => unit.unitId === second.id).listingEvents

  const backup = await (await h.request('/api/backup')).text()
  const fresh = await installation({ now })
  try {
   assert.equal((await fresh.request(path(first), { as: '' })).status, 404)
   assert.equal((await fresh.request(secondUrl, { as: '' })).status, 404, 'another installation cannot serve the listing')
   await fresh.formCommand('data.restore', { confirm: 'RESTORE', backup: new File([backup], 'vacancies.rer') })
   assert.equal((await fresh.request(path(first), { as: '' })).status, 404)
   assert.deepEqual((await getReport(fresh)).units.find(unit => unit.unitId === first.id).listingEvents, history.listingEvents)
   assert.deepEqual((await getReport(fresh)).units.find(unit => unit.unitId === second.id).listingEvents, secondHistory)
   assert.equal(await (await fresh.request(secondUrl, { as: '' })).text(), livePage, 'restore preserves the exact public snapshot')
   assert.match(await (await fresh.request(preview(second))).text(), /Unreleased edit/)
   assert.deepEqual(Buffer.from(await (await fresh.request(livePhoto, { as: '' })).arrayBuffer()), photo)
   const restored = await fresh.request(previewImage, { as: fresh.cookie })
   assert.deepEqual(Buffer.from(await restored.arrayBuffer()), photo)
  } finally { await fresh.close() }
  await h.setTime('2026-11-04T18:00:00.000Z')
  assert.equal((await h.request(path(renewalUnit), { as: '' })).status, 404, 'an expired renewal never republishes the withdrawn listing')
 } finally { await h.close() }
}
