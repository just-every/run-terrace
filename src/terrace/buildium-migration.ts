import { canonicalJson, sha256 } from '../modules/import-kit/src/d1/index.ts'
import { all, commit, email, Fault, guard, insist, one, sql, type Context, type Row } from './core'
import { readCapture, endpoints, BUILDIUM_CAPTURE, CAPTURE_LIMIT } from './buildium-capture'
import { mapBuildium, type BuildiumPlan } from './buildium-map'
import { putBuildium } from './buildium-native'

export { BUILDIUM_CAPTURE }

function sourceSubjects(capture: ReturnType<typeof readCapture>) {
 return [...new Set((capture.records.get(endpoints.residents) ?? []).flatMap(({ data }) => {
  try { return [email(data.Email)] } catch (error) { if (!(error instanceof Fault)) throw error; return [] }
 }))]
}

function collisionChecks(plan: BuildiumPlan) {
 // Names and addresses are both native identifiers in a portfolio. Never guess a merge by them.
 const properties = [...plan.properties.values()].map(({ values: v }) => [v.name.toLowerCase(), v.address.toLowerCase()])
 const owners = [...plan.owners.values()].map(({ values: v }) => [v.name.toLowerCase(), v.email])
 const staffEmails = JSON.stringify([...plan.staff.values()].map(({ values: v }) => v.email))
 const originals = JSON.stringify(plan.files.map(file => file.digest))
 const residentEmails = [...new Set(plan.grants.map(g => g.email))]
 return [
  ['SELECT 1 FROM oa_operators WHERE email IN (SELECT value FROM json_each(?)) LIMIT 1', staffEmails, 'A reviewed staff account matches an existing native operator.'],
  ['SELECT 1 FROM tt_erased_document_files WHERE sha256 IN (SELECT value FROM json_each(?)) LIMIT 1', originals, 'A downloaded original matches a Terrace file erasure fence.'],
  ["SELECT 1 FROM tt_portfolios WHERE name=?", 'Buildium ' + plan.namespace, 'A portfolio already uses the Buildium account namespace.'],
  ['SELECT 1 FROM tt_properties WHERE lower(address) IN (SELECT value FROM json_each(?)) LIMIT 1', JSON.stringify(properties.map(p => p[1])), 'A carried property matches a native address.'],
  ["SELECT 1 FROM tt_owners o JOIN json_each(?) j ON lower(o.legal_name)=json_extract(j.value,'$[0]') AND lower(o.email)=json_extract(j.value,'$[1]') LIMIT 1", JSON.stringify(owners), 'A carried property owner matches a native directory entry.'],
  ["SELECT 1 FROM tt_portal_identities WHERE kind='resident' AND email IN (SELECT value FROM json_each(?)) LIMIT 1", JSON.stringify(residentEmails), 'A reviewed resident grant matches an existing identity. Review its native active or revoked grants first.'],
 ] as const
}

function admittedSubjects(plan: BuildiumPlan) {
 return [...new Set([...plan.leases.values()].flatMap(lease => lease.values.members.map((m: Row) => sha256(m.email))))]
}

export async function buildiumMigration(c: Context, command: string, p: Row) {
 let manifest = p.manifest
 if (p.buildiumCapture !== undefined) {
  const file = p.buildiumCapture
  insist(file instanceof File && file.size > 0 && file.size <= CAPTURE_LIMIT, 'buildium_size', 'Choose a Buildium capture file of up to 4 MB.', 413)
  try { manifest = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()) }
  catch { throw new Fault('buildium_shape', 'Choose a UTF-8 JSON capture file.') }
 }
 const capture = readCapture(manifest)
 const namespace = 'buildium:' + capture.namespace
 const prior = await one(c, 'SELECT id,report,fingerprint,retired_at FROM tt_migrations WHERE namespace=?', namespace)
 if (prior) {
  insist(!prior.retired_at, 'migration_retired', 'Migration custody was retired by resident erasure.', 410)
  const report = JSON.parse(prior.report)
  if (capture.digest === report.captureSha256) {
   if (command === 'migration.preview') return { buildiumPreview: { ...report, canApply: false, replayed: true }, notice: 'This exact Buildium capture has already been imported.' }
   insist(p.fingerprint === prior.fingerprint, 'review_changed', 'Supply the exact approved fingerprint.', 409)
   return { migration: { id: prior.id, report }, replayed: true, notice: 'Buildium migration already applied.' }
  }
  throw new Fault('review_changed', 'This Buildium account namespace already has a different approved capture. Review the changes separately.', 409)
 }

 const subjects = new Map(sourceSubjects(capture).map(address => [sha256(address), address]))
 const erasures = await all<{ subject: string }>(c, 'SELECT subject FROM tt_erasures WHERE subject IN (SELECT value FROM json_each(?))', JSON.stringify([...subjects.keys()]))
 const plan = await mapBuildium(capture, c.now, new Set(erasures.map(row => subjects.get(row.subject)!)))
 for (const [query, params, message] of collisionChecks(plan)) if (await one(c, query, params)) capture.issues.push(message)
 const naturalKeys = [
  [...plan.properties.values()].map(p => p.values.name.toLowerCase()),
  [...plan.units.values()].map(u => canonicalJson([u.values.property.id, u.values.identifier.toLowerCase()])),
  [...plan.owners.values()].map(o => canonicalJson([o.values.name.toLowerCase(), o.values.email])),
  [...plan.staff.values()].map(s => s.values.email),
 ]
 if (naturalKeys.some(keys => new Set(keys).size !== keys.length)) capture.issues.push('Two source records would use the same native property name, unit identifier, directory entry or staff email.')
 const records = [...capture.records.values()].flat().map(r => r.receipt)
 const counts: Record<string, { in: number; carried: number; reportedNotCarried: number }> = {}
 for (const [path, rows] of capture.records) {
  // Lease-specific pages reconcile independently against X-Total-Count and roll up together in the receipt.
  const entity = /^\/v1\/leases\/\d+\/transactions$/.test(path) ? '/v1/leases/{leaseId}/transactions' : path
  const total = counts[entity] ??= { in: 0, carried: 0, reportedNotCarried: 0 }
  total.in += rows.length
  total.carried += rows.filter(row => row.receipt.targetIds.length).length
  total.reportedNotCarried += rows.filter(row => !row.receipt.targetIds.length).length
 }
 const granted = new Map(plan.grants.map(g => [g.sourceKey, g.id]))
 const portalAccess = Object.keys(capture.access).sort().map(key => ({
  sourceMembership: key, targetId: granted.get(key) ?? null,
  reason: granted.has(key) ? null : plan.unreconciled.has(Number(key.split(':')[0]))
   ? 'Resident access held because the lease ledger has an unreconciled balance.'
   : 'No carried current member with matching reviewed access evidence and an unambiguous login email.',
 }))
 counts['Reviewed Resident Center grants'] = { in: portalAccess.length, carried: granted.size, reportedNotCarried: portalAccess.length - granted.size }
 const summary = {
  format: BUILDIUM_CAPTURE, namespace: capture.namespace, asOf: capture.asOf, captureSha256: capture.digest,
  counts, records, portalAccess, issues: capture.issues, completeSwitch: false,
  canApply: capture.issues.length === 0 && records.some(r => r.targetIds.length),
 }
 const report = { ...summary, fingerprint: sha256(canonicalJson(summary)) }
 if (command === 'migration.preview') return { buildiumPreview: report, notice: 'Read-only Buildium migration preview.' }
 insist(report.canApply && p.fingerprint === report.fingerprint, 'review_changed', 'Apply requires the exact fingerprint of an applicable Buildium preview.', 409)
 const id = plan.id('capture', 'approved')
 const serialized = canonicalJson(report)
 insist(new TextEncoder().encode(serialized).length < 1_500_000, 'buildium_size', 'The Buildium receipt exceeds its durable storage limit.', 413)
 const checks = collisionChecks(plan).map(([query, params]) => guard(c, 'NOT EXISTS(' + query + ')', params))
 try {
  await commit(c, [
   guard(c, 'NOT EXISTS(SELECT 1 FROM tt_migrations WHERE namespace=?)', namespace),
   guard(c, 'NOT EXISTS(SELECT 1 FROM tt_erasures WHERE subject IN (SELECT value FROM json_each(?)))', JSON.stringify(admittedSubjects(plan))),
   ...checks,
   sql(c, 'INSERT INTO tt_migrations(id,namespace,fingerprint,cutover_day,report,approved_by,approved_at) VALUES(?,?,?,?,?,?,?)',
    id, namespace, report.fingerprint, capture.asOf, serialized, c.actor.id, c.now),
   ...putBuildium(c, plan, id, capture.asOf, capture.namespace),
  ], command, id)
 } catch (error) {
  if (!(error instanceof Fault && error.code === 'conflict')) throw error
  const concurrent = await one(c, 'SELECT id,fingerprint,retired_at FROM tt_migrations WHERE namespace=?', namespace)
  if (concurrent?.fingerprint === report.fingerprint && !concurrent.retired_at)
   return { migration: { id: concurrent.id, report }, replayed: true, notice: 'Buildium migration already applied.' }
  throw error
 }
 return { migration: { id, report }, replayed: false, notice: 'Reviewed Buildium records applied atomically. No invitations, messages or money movements were created.' }
}
