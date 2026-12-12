// OPEN-001: the credential-free public deployment door discloses provider costs.
// Run outside the emitted-app queue: the deploy probe enters its own queue.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
const root = new URL('../..', import.meta.url).pathname

// The public command enters the real deployment hook with no credentials.
// Real deployment must disclose providers before missing credentials refuse it.
// This checkout uses the seed defaults. Opt in to them so the credentials
// and pricing preflight runs under the current runner. A plain rer deploy
// prints the route a release can take and stops; Terrace's printed route is
// the operator-trusted one, so the probe takes it as a stranger would.
const env = Object.fromEntries(['PATH','HOME','USER','TMPDIR','RER_LOCAL_OPERATION','RER_JOB_MEMBERSHIP','RER_JOB_POLICY'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
env.RER_DEPLOY_TRUST = 'operator-trusted'
// Answer first-deploy setup without supplying any provider credentials.
env.OWNER_EMAIL = 'owner@example.test'
const deploy = spawnSync(join(root,'node_modules/.bin/rer'), ['deploy', '--allow-seed-defaults'], {cwd:root,env,encoding:'utf8'})
if (deploy.error) throw deploy.error
assert.notEqual(deploy.status,0,'Credential-free deployment must refuse before provisioning')
const output = deploy.stdout + deploy.stderr
for (const provider of ['Cloudflare','Resend','https://developers.cloudflare.com/workers/platform/pricing/','https://resend.com/pricing']) assert.ok(output.includes(provider),'OPEN-001: pre-connection pricing '+provider)
console.log('OPEN-001 passed: provider costs before deployment')
