import { readFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'

async function main() {
 const [url, captureFile, cookieFile, mode, fingerprint, ...rest] = process.argv.slice(2)
 if (!url || !captureFile || !cookieFile || rest.length || (mode !== undefined && (mode !== '--approve' || !/^[a-f0-9]{64}$/.test(fingerprint ?? '')))) {
  throw new Error('Usage: node scripts/buildium-move-in.mjs TERRACE_ORIGIN CAPTURE_JSON OWNER_COOKIE_FILE [--approve FINGERPRINT]')
 }
 const address = new URL(url)
 const localHttp = address.protocol === 'http:' && (['localhost', '[::1]'].includes(address.hostname) || /^127(?:\.\d+){3}$/.test(address.hostname))
 if ((address.protocol !== 'https:' && !localHttp) || address.username || address.password || address.href !== address.origin + '/') {
  throw new Error('Use an HTTPS Terrace origin or local loopback HTTP origin without credentials or a path.')
 }
 const [bytes, cookie] = await Promise.all([readFile(captureFile), readFile(cookieFile, 'utf8')])
 const manifest = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
 const command = mode ? 'migration.apply' : 'migration.preview'
 const begin = performance.now()
 const response = await fetch(new URL('/api/commands', address), {
  method: 'POST',
  redirect: 'error',
  signal: AbortSignal.timeout(120_000),
  headers: { 'Content-Type': 'application/json', origin: address.origin, cookie: cookie.trim() },
  body: JSON.stringify({ command, format: 'buildium-open-api-v1', manifest, fingerprint }),
 })
 if (!response.ok) throw new Error('Terrace returned HTTP ' + response.status + '.')
 const { result } = await response.json()
 const { counts, records, portalAccess, ...report } = result.buildiumPreview ?? result.migration.report
 console.log(JSON.stringify({
  command, elapsedMs: Math.round(performance.now() - begin), migrationId: result.migration?.id ?? null,
  replayed: result.replayed ?? report.replayed ?? false, ...report, counts, records, portalAccess,
 }, null, 2))
 if (!mode && !report.canApply && !report.replayed) process.exitCode = 1
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
