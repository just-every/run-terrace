import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { test } from 'node:test'
import { build } from 'esbuild'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { unstable_splitSqlQuery } from 'wrangler'

const secret = () => randomBytes(32).toString('hex')
const owner = 'owner@example.test'
const resident = 'resident@example.test'
const outboxPath = '/__dev/outbox'
const setupToken = secret()
const devKey = secret()
const { outputFiles: [worker] } = await build({
 entryPoints: ['src/server.dev.ts'], bundle: true, write: false, format: 'esm',
 platform: 'neutral', external: ['node:*', 'cloudflare:*'],
 loader: { '.css': 'text', '.svg': 'text', '.txt': 'text' },
 plugins: [{
  // Only the TanStack document renderer needs Vite's virtual modules. All
  // the auth, portal, outbox and backup routes below use the real dev entry.
  name: 'no-start-documents',
  setup(plugin) {
   plugin.onResolve({ filter: /^@tanstack\/react-start\/server-entry$/ }, () => ({ path: 'start', namespace: 'fixture' }))
   plugin.onLoad({ filter: /^start$/, namespace: 'fixture' }, () => ({
    contents: 'export default { fetch() { throw Error("Unexpected TanStack document request") } }',
   }))
  },
 }],
})

async function installation(t, origin, bindings = {}) {
 let outbound = 0
 const mf = new Miniflare(convertV4MiniflareOptions({
  modules: true, script: worker.text, d1Databases: ['DB'], upstream: origin,
  compatibilityDate: '2026-09-08', compatibilityFlags: ['nodejs_compat'],
  bindings: {
   AUTH_LOCAL: 'true', AUTH_ORIGIN: 'http://127.0.0.1:8787', RER_DEV_ORIGIN: origin,
   OWNER_EMAIL: owner, SESSION_SECRET: secret(), SETUP_TOKEN: setupToken,
   MAIL_PROVIDER: 'development', MAIL_FROM: 'auth@localhost.test',
   RER_DEV_KEY: devKey, TERRACE_LOCAL_MAIL_OUTBOX: '1', ...bindings,
  },
  outboundService() { outbound++; return new Response(null, { status: 500 }) },
 }))
 t.after(async () => { await mf.dispose(); assert.equal(outbound, 0, 'local mail makes no provider requests') })
 const db = await mf.getD1Database('DB')
 for (const file of (await readdir('migrations/core')).filter(file => file.endsWith('.sql')).sort()) {
  const sql = await readFile('migrations/core/' + file, 'utf8')
  await db.batch(unstable_splitSqlQuery(sql).map(statement => db.prepare(statement)))
 }
 const request = (path, init = {}) => mf.dispatchFetch(origin + path, {
  redirect: 'manual', ...init,
  headers: { origin, host: new URL(origin).host, 'cf-connecting-ip': '127.0.0.1', ...init.headers },
 })
 const post = (path, data, headers = {}) => request(path, {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data),
 })
 const claim = await post('/auth/bootstrap', { token: setupToken, displayName: 'Local owner' })
 assert.equal(claim.status, 303, claim.status === 403 ? (await claim.json()).error : 'owner claim')
 return { db, request, post }
}

const cookies = response => response.headers.getSetCookie().map(line => line.split(';')[0]).join('; ')

for (const origin of ['http://127.0.0.1:8787', 'http://terrace.localhost:8700']) {
 test(`local outbox supports a resident invitation and fresh sign-in at ${origin}`, async t => {
  const { request, post } = await installation(t, origin)
  const gate = await post('/__dev/key', { key: devKey })
  assert.equal(gate.status, 204)
  const admitted = { cookie: cookies(gate) }
  assert.equal((await request(outboxPath)).status, 404)
  assert.equal((await request(outboxPath, { headers: { ...admitted, 'sec-fetch-site': 'cross-site' } })).status, 404)
  const head = await request(outboxPath, { method: 'HEAD', headers: admitted })
  assert.equal(head.status, 200)
  assert.equal(head.headers.get('cache-control'), 'no-store')
  assert.equal(await head.text(), '')

  const signedIn = await request('/auth/dev/enter', { headers: admitted })
  assert.equal(signedIn.status, 303)
  const staff = { cookie: [admitted.cookie, cookies(signedIn)].join('; ') }
  assert.equal((await request('/setup', { method: 'POST', headers: staff, body: new URLSearchParams({ confirm: 'yes' }) })).status, 303)
  async function command(command, input) {
   const response = await post('/api/commands', { command, ...input }, staff)
   assert.equal(response.status, 200, command)
   return (await response.json()).result
  }
  const tenancy = await command('tenancy.create', {
   address: '12 Cedar St, Oakland, CA', ownerName: 'Cedar Homes', ownerEmail: 'landlord@example.test',
   tenantName: 'Local resident', tenantEmail: resident, startDate: '2026-02-01',
   endDate: '2027-01-31', rent: '1850.00', cadence: 'monthly',
  })
  const invited = await command('portal.invite', {
   kind: 'resident', tenancyId: tenancy.id, displayName: 'Local resident',
   email: resident, source: 'Local recovery drill',
  })
  assert.equal(invited.emailOutcome, 'development')
  assert.ok(invited.notice.includes(outboxPath), 'the invitation points staff to the captured mail')
  async function openNewestLink() {
   const response = await request(outboxPath, { headers: admitted })
   assert.equal(response.status, 200)
   const captures = await response.json()
   const message = captures.find(capture => capture.message.to.includes(resident))?.message
   const link = message?.text.match(/https?:\/\/[^\s]+\/portal\/accept\?token=[a-f0-9]+/)?.[0]
   assert.ok(Boolean(link), 'the resident received a usable link in the outbox')
   const url = new URL(link)
   assert.equal(url.origin, origin)
   const token = url.searchParams.get('token')
   assert.equal((await request(url.pathname + url.search)).status, 200)
   const accept = () => request(url.pathname, { method: 'POST', body: new URLSearchParams({ token }) })
   const session = await accept()
   assert.equal(session.status, 303)
   assert.equal((await accept()).status, 400)
   const record = await request('/portal/api/resident?tenancyId=' + tenancy.id, { headers: { cookie: cookies(session) } })
   assert.equal(record.status, 200)
   return token
  }
  const inviteToken = await openNewestLink()
  assert.equal((await request('/portal/signin', { method: 'POST', body: new URLSearchParams({ email: resident }) })).status, 202)
  const signInToken = await openNewestLink()
  assert.ok(inviteToken !== signInToken, 'fresh sign-in uses a separate link')
  const backup = await request('/api/backup', { headers: staff })
  assert.equal(backup.status, 200)
  const archive = await backup.text()
  const manifest = JSON.parse(archive.split('\n', 1)[0])
  assert.ok(!manifest.tables.some(table => table.name === 'rer_mail_development_outbox'), 'installation backups omit outbox rows')
  assert.ok(!archive.includes(inviteToken) && !archive.includes(signInToken), 'installation backups omit outbox sign-in links')
 })
}

test('the opt-in stores no message when the checkout has no usable dev key', async t => {
 const { db, request, post } = await installation(t, 'http://127.0.0.1:8787', { RER_DEV_KEY: '' })
 assert.equal((await post('/auth/magic-link', { email: owner })).status, 202)
 assert.equal((await request(outboxPath)).status, 404)
 const { count } = await db.prepare('SELECT count(*) AS count FROM rer_mail_development_outbox').first()
 assert.equal(count, 0)
})
