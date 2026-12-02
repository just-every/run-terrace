import assert from 'node:assert/strict'
import { basename } from 'node:path'
import { build } from 'esbuild'
import { installation } from './api/harness.mjs'

export async function journey() {
 const profile = {
  name: 'Alder Quay Residential', timeZone: 'America/Denver', email: 'office@alderquay.example',
  phone: '+1 720-555-0142', address: '22 Example Avenue, Denver, CO',
  about: 'Residential rentals & repairs in Denver.',
  hours: { mon: ['09:00-17:00'], sun: [] },
 }
 const companyFiles = {
  'first-run.json': { content: profile },
  'branding.json': { name: profile.name, primaryColor: '#12163A' },
 }
 const { outputFiles } = await build({
  stdin: {
   contents: "export { applyFirstRun } from './src/terrace/first-run'; export { companyHomeResponse } from './src/terrace/company-home';",
   resolveDir: process.cwd(),
  },
  bundle: true, write: false, format: 'esm',
  plugins: [{
   name: 'company-fixture',
   setup(build) {
    build.onLoad({ filter: /[/\\](branding|first-run)\.json$/ }, ({ path }) => ({
     contents: JSON.stringify(companyFiles[basename(path)]), loader: 'json',
    }))
   },
  }],
 })
 const { applyFirstRun, companyHomeResponse } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'))
 const authOrigin = 'https://terrace.example'
 const bindings = { AUTH_ORIGIN: authOrigin }
 const publicPage = await companyHomeResponse(new Request(authOrigin), bindings)
 assert.equal(publicPage.status, 200)
 const body = await publicPage.text()
 for (const part of [profile.name, 'Residential rentals &amp; repairs in Denver.', profile.email, '09:00-17:00', 'Closed', 'href="/portal/signin"', 'href="/vacancies"']) {
  assert.ok(body.includes(part), part)
 }
 assert.ok(!body.includes(profile.address))
 assert.equal(await companyHomeResponse(new Request(authOrigin), { ...bindings, RER_DEMO: '1' }), null)

 const h = await installation()
 try {
  const env = { DB: h.db }
  const readProfile = () => h.db.prepare('SELECT * FROM tt_company').first()
  const readHistory = async () => {
   const response = await h.request('/app?tab=history&action=company.first-run')
   assert.equal(response.status, 200)
   return response.text()
  }

  await Promise.all([applyFirstRun(env, profile), applyFirstRun(env, profile)])
  const created = await readProfile()
  assert.deepEqual(
   [created.name, created.time_zone, created.office_email, created.office_phone, created.office_address, created.currency],
   [profile.name, profile.timeZone, profile.email, profile.phone, profile.address, 'USD'],
  )
  assert.equal(created.version, 1)
  assert.equal(created.updated_by, 'installer:first-run')
  const history = await readHistory()
  assert.match(history, /installer:first-run/)
  assert.equal([...history.matchAll(/>company\.first-run<\/td>/g)].length, 1)

  await h.command('company.save', {
   name: 'Alder Quay Management', timeZone: profile.timeZone, officeEmail: profile.email,
   officePhone: profile.phone, officeAddress: profile.address,
  })
  const edited = await readProfile()
  await applyFirstRun(env, { ...profile, timeZone: 'America/Chicago' })
  assert.equal(edited.name, 'Alder Quay Management')
  assert.deepEqual(await readProfile(), edited)
  assert.equal(await readHistory(), history)
 } finally {
  await h.close()
 }
}
