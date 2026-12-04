import assert from 'node:assert/strict'
import { installation, tenancyInput } from './api/harness.mjs'

const profile = {
 name: 'Alder Quay Residential', timeZone: 'America/Denver', email: 'office@alderquay.example',
 phone: '+1 720-555-0142', address: '22 Example Avenue, Denver, CO',
 about: 'Residential rentals & repairs in Denver.', website: 'https://alderquay.example/office',
 hours: { mon: ['09:00-17:00'], sun: [] },
}
const companyFilesFor = content => ({
 branding: { name: profile.name, primaryColor: '#12163A' },
 firstRun: { content },
})
const configured = (content = profile) => installation({
 companyFiles: companyFilesFor(content), bufferedTransport: true,
})
const history = async h => {
 const response = await h.request('/api/history?action=company.first-run')
 assert.equal(response.status, 200)
 return (await response.json()).rows
}

export async function journey(t) {
 await t.test('The installed Worker opens the resident and leasing page and preserves an office edit on restart', async () => {
  const h = await configured()
  try {
   const response = await h.request('/', { as: '' })
   assert.equal(response.status, 200)
   assert.equal(response.headers.get('cache-control'), 'no-store')
   const page = await response.text()
   for (const value of [profile.name, 'Residential rentals &amp; repairs in Denver.', profile.email, '09:00-17:00', profile.website]) {
    assert.ok(page.includes(value), 'Supplied public content appears at the installed root')
   }
   assert.ok(!page.includes(profile.address))
   assert.equal((await h.request('/', { as: '', method: 'HEAD' })).status, 200)
   for (const path of ['/portal/signin', '/vacancies']) {
    assert.ok(page.includes(`href="${path}"`))
    assert.equal((await h.request(path, { as: '' })).status, 200)
   }
   assert.equal((await h.request('/app?tab=settings', { as: '' })).headers.get('location'), '/signin')
   assert.equal((await h.request('/api/state', { as: '' })).status, 401)
   const created = (await h.state()).company
   assert.deepEqual(
    [created.name, created.time_zone, created.office_email, created.office_phone, created.office_address, created.currency, created.version],
    [profile.name, profile.timeZone, profile.email, profile.phone, profile.address, 'USD', 1],
   )
   const audit = await history(h)
   assert.equal(audit.length, 1)
   assert.equal(audit[0].actor, 'installer:first-run')
   await h.command('company.save', {
    name: 'Alder Quay Management', timeZone: profile.timeZone, officeEmail: profile.email,
    officePhone: profile.phone, officeAddress: profile.address,
   })
   const edited = (await h.state()).company
   await h.restart()
   assert.equal(edited.name, 'Alder Quay Management')
   const [home, state] = await Promise.all([h.request('/', { as: '' }), h.state()])
   assert.equal(home.status, 200)
   await home.body.cancel()
   assert.deepEqual(state.company, edited)
   assert.deepEqual(await history(h), audit)
  } finally {
   await h.close()
  }
 })

 await t.test('Staff can save changes to a company set up with partial contact details', async () => {
  const h = await configured({ name: profile.name, timeZone: profile.timeZone, email: profile.email })
  try {
   const settings = await h.request('/app?tab=settings')
   assert.equal(settings.status, 200)
   const page = await settings.text()
   for (const field of ['officePhone', 'officeAddress']) {
    const input = page.match(new RegExp(`<input name="${field}"[^>]*>`))
    assert.ok(input)
    assert.doesNotMatch(input[0], /\brequired\b/)
   }
   await h.command('company.save', {
    name: profile.name, timeZone: 'America/Chicago', officeEmail: profile.email, officePhone: '', officeAddress: '',
   })
   const company = (await h.state()).company
   assert.equal(company.time_zone, 'America/Chicago')
   assert.equal(company.office_email, profile.email)
   assert.equal(company.office_phone, '')
   assert.equal(company.office_address, '')
  } finally {
   await h.close()
  }
 })

 await t.test('The company archive restores into an empty installation with its office, History and tenancy intact', async () => {
  const source = await configured()
  const companyFiles = companyFilesFor(undefined)
  let fresh
  try {
   fresh = await installation({ companyFiles, bufferedTransport: true })
   await source.command('tenancy.create', tenancyInput)
   const response = await source.request('/api/backup')
   assert.equal(response.status, 200)
   const archive = new File([await response.text()], 'terrace.rer')
   await fresh.formCommand('data.restore', { confirm: 'RESTORE', backup: archive })
   const [before, after] = await Promise.all([source.state(), fresh.state()])
   assert.deepEqual(after.company, before.company)
   assert.deepEqual(after.tenancies, before.tenancies)
   assert.deepEqual(await history(fresh), await history(source))
   assert.equal((await fresh.request('/api/state', { as: source.cookie })).status, 401)
   companyFiles.firstRun.content = { ...profile, timeZone: 'America/Chicago' }
   await fresh.restart()
   assert.deepEqual((await fresh.state()).company, before.company)
   assert.deepEqual(await history(fresh), await history(source))
   await fresh.formCommand('data.restore', { confirm: 'RESTORE', backup: archive }, { status: 409 })
  } finally {
   await Promise.all([source.close(), fresh?.close()])
  }
 })

 await t.test('The production demo Worker leaves company setup content unapplied', async () => {
  const demo = await installation({ companyFiles: companyFilesFor(profile), demo: true, asyncDatabase: true })
  try {
   const response = await demo.request('/', { as: '' })
   assert.equal(response.headers.get('x-rer-document'), 'lobby')
   assert.ok(!(await response.text()).includes(profile.email))
   assert.deepEqual(await history(demo), [])
  } finally {
   await demo.close()
  }
 })
}
