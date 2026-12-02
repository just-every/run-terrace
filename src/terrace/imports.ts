import { applyD1ImportBatches, createD1ImportJob, planD1Import, readD1ErasureJournal, readD1ImportJob, readD1ImportOriginals, readD1ImportUndoReport, retireD1ImportCustody } from '../modules/import-kit/src/d1/index.ts'
import { toD1Sql } from '../modules/erasure/index.mjs'
import { Context, Fault, Row, all, insist, one, allow, text } from './core'
import { CSV_BYTE_LIMIT, IMPORT_DESTINATION, IMPORT_KIT, IMPORT_VERSION, TENANCY_KIND, importNamespace, tenancyMapping, tenancySource } from './imports-source'
import { APPFOLIO_KIT, APPFOLIO_VERSION, appfolioMapping, appfolioOwner, appfolioSource } from './imports-appfolio'
import { appfolioUnitInventory, tenancyImportApproval, tenancyImportContext } from './imports-target'
import { importReversal } from './imports-compensation'
import { labelOutcome, unavailable } from './imports-review'
import { officeZone } from './company'
import { migrationCommand, migrationData } from './migration'
import { buildiumMigration, BUILDIUM_CAPTURE } from './buildium-migration'
import { BUILDIUM_BYTE_LIMIT, BUILDIUM_KIT, BUILDIUM_VERSION, buildiumMapping, buildiumOverlaps, buildiumOwner, buildiumSource } from './imports-buildium'
export { importView } from './imports-view'
export { IMPORT_KIT, CSV_HEADERS, LEASE_TYPE_HEADER, OPTIONAL_HEADERS, RESIDENTIAL_ONLY, tenancySource, tenancyMapping, tenancyImportId } from './imports-source'

async function importOwner(c: Context) {
  allow(c, 'import.apply')
  insist(await one(c, "SELECT 1 FROM oa_operators WHERE id=? AND status='active' AND role='owner' AND version=?", c.actor.id, c.actor.version ?? 1), 'forbidden', 'Your owner access changed. Sign in again.', 403)
}

async function csvInput(p: Row, appfolio: boolean): Promise<unknown> {
  if (p.csv !== undefined) return p.csv
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  if (appfolio && p.csvFile !== undefined) {
    const file = p.csvFile
    insist(file instanceof File && file.size > 0 && file.size <= CSV_BYTE_LIMIT, 'invalid_csv', 'Choose a Tenant Directory CSV file with 1–256,000 bytes.')
    try { return decoder.decode(await file.arrayBuffer()) }
    catch { throw new Fault('invalid_csv', 'The file must be a UTF-8 CSV.') }
  }
  insist(typeof p.csvBase64 === 'string' && p.csvBase64.length <= 350_000, 'invalid_csv', 'CSV source is required.')
  try { return decoder.decode(Uint8Array.from(atob(p.csvBase64), ch => ch.charCodeAt(0))) }
  catch { throw new Fault('invalid_csv', 'The preserved CSV source is invalid.') }
}

async function buildiumInput(p: Row) {
  if (p.buildiumFile === undefined) return csvInput(p, false)
  const file = p.buildiumFile
  insist(file instanceof File && file.size > 0 && file.size <= BUILDIUM_BYTE_LIMIT, 'invalid_csv', 'Choose a Buildium Tenants CSV file with 1–256,000 bytes.')
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer()) }
  catch { throw new Fault('invalid_csv', 'The Buildium Tenants file must be UTF-8 CSV.') }
}

const kitName = (version: string) => version === APPFOLIO_VERSION ? APPFOLIO_KIT : version === BUILDIUM_VERSION ? BUILDIUM_KIT : IMPORT_KIT

function appfolioRecordTime(c: Context, command: string, input: unknown) {
  if (command === 'import.preview') return c.now
  const value = typeof input === 'string' ? input : ''
  const date = new Date(value)
  insist(value.length === 24 && Number.isFinite(date.valueOf()) && date.toISOString() === value && value <= c.now,
    'review_changed', 'Preview the AppFolio file again to get its recorded timestamp.', 409)
  return value
}

async function jobContext(c: Context, jobId: string) {
  const row = await one(c, 'SELECT namespace,mapping_version FROM ik_jobs WHERE id=? AND destination=? AND principal_id=?', jobId, IMPORT_DESTINATION, 'role:owner')
  // The kit resolves absent and retired job IDs without exposing another destination.
  return tenancyImportContext(c, row?.namespace ?? 'terrace-tenancies-v1', row?.mapping_version)
}

/** POST /api/commands and owner forms both use this same authorization boundary.
 * Preview is read-only. Only import.apply accepts the owner's exact reviewed
 * fingerprint and creates/applies a durable job; it never approves a preview. */
export async function importCommand(c: Context, command: string, p: Row): Promise<Row | undefined> {
  if (['migration.preview','migration.apply','migration.journal'].includes(command)) {
    await importOwner(c)
    if (p.format === BUILDIUM_CAPTURE && command !== 'migration.journal') return buildiumMigration(c, command, p)
    return migrationCommand(c,command,p)
  }
  if (!['import.preview','import.apply','import.undo','import.journal','import.compensation.preview','import.compensate'].includes(command)) return undefined
  await importOwner(c)
  try {
    if (command === 'import.apply' && p.jobId !== undefined) {
      const jobId = text(p.jobId, 'Import job', 100), context = await jobContext(c,jobId)
      const current = await readD1ImportJob(jobId,context)
      insist(p.fingerprint === current.fingerprint, 'review_changed', 'The retained import changed. Review its journal before continuing.',409)
      insist(['queued','applying','completed'].includes(current.state), 'import_conflict', 'This import cannot continue forward. Review its journal or undo it.',409)
      return { kit: kitName(current.mappingVersion), job: await applyD1ImportBatches(jobId, { ...context, reviewedFingerprint: current.fingerprint }), replayed:current.state==='completed' }
    }
    if (command === 'import.preview' || command === 'import.apply') {
      const version = p.format ?? IMPORT_VERSION
      insist(version === IMPORT_VERSION || version === APPFOLIO_VERSION || version === BUILDIUM_VERSION, 'invalid_input', 'Choose a supported tenancy CSV format.')
      const appfolio = version === APPFOLIO_VERSION, buildium = version === BUILDIUM_VERSION
      const namespace = importNamespace(p.namespace)
      const csv = buildium ? await buildiumInput(p) : await csvInput(p, appfolio)
      const owner = appfolio ? appfolioOwner(p) : buildium ? buildiumOwner(p) : null
      const zone = await officeZone(c)
      const context = tenancyImportContext(c, namespace, version)
      const source = appfolio ? appfolioSource(csv, namespace) : buildium ? buildiumSource(csv, namespace) : tenancySource(csv, namespace)
      const recordedAt = appfolio ? appfolioRecordTime(c, command, p.recordedAt) : null
      const mapping = owner && recordedAt
        ? appfolioMapping(zone, owner, recordedAt, source, ...await appfolioUnitInventory(c))
        : owner && buildium ? buildiumMapping(zone, owner) : tenancyMapping(zone)
      const plan = await planD1Import(source, mapping, context)
      if (command === 'import.preview') {
        const overlaps = buildium ? await buildiumOverlaps(c, plan) : undefined
        const existing = overlaps ? [...overlaps.values()] : []
        const counts = { ...plan.counts, effects: plan.counts.effects - existing.length,
          duplicates: plan.counts.duplicates + existing.filter(d => d.severity === 'warning').length,
          rejected: plan.counts.rejected + existing.filter(d => d.severity === 'error').length }
        const rows = plan.entries.map(entry => {
          const overlap = overlaps?.get(entry.identity)
          return { ref: entry.source.sourceId, sourceRow: entry.source.location.row, targetId: entry.effects[0]?.targetId, value: entry.effects[0]?.value,
            rejection: entry.rejection ?? (overlap?.severity === 'error' ? overlap.message : null), review: overlap?.message }
        })
        const original = plan.source.artifacts[0].original
        const intake = owner ? { format: version, ownerName: owner.name, ownerEmail: owner.email, residential: 'yes', ...(appfolio ? { recordedAt, csv } : {}) } : { csv }
        return { kit: kitName(version), namespace, ...intake, csvBase64: original?.status === 'available' ? original.base64 : '', fingerprint: plan.fingerprint, counts, diagnostics: [...plan.diagnostics, ...existing], rows, approvalRequired: true }
      }
      const fingerprint = text(p.fingerprint, 'Reviewed fingerprint', 64)
      insist(/^[a-f0-9]{64}$/.test(fingerprint) && fingerprint === plan.fingerprint, 'review_changed', 'The import details changed. Preview it and approve the new fingerprint.', 409)
      insist(plan.counts.rejected === 0 && !plan.diagnostics.some(d => d.severity === 'error'), 'invalid_import', 'Resolve every rejected record before approving this import.')
      const reviewed = { ...context, reviewedFingerprint: fingerprint, operationKey: `terrace-csv:${fingerprint}`, reversalPolicy: 'preserve-conflicts' as const }
      if (buildium && !await tenancyImportApproval(c, context, reviewed.operationKey)) {
        const overlaps = await buildiumOverlaps(c, plan)
        insist(![...overlaps.values()].some(d => d.severity === 'error'), 'import_conflict', 'A Buildium lease conflicts with its earlier import. Preview the batch again to see which records need review.', 409)
      }
      const created = await createD1ImportJob(plan, reviewed)
      const job = ['undone','undoing','rolled_back','rolling_back'].includes(created.state) ? created : await applyD1ImportBatches(created.id, reviewed)
      return { kit: kitName(version), job, replayed:['completed','undone','undoing','rolled_back','rolling_back'].includes(created.state) }
    }
    const jobId = text(p.jobId, 'Import job', 100), context = await jobContext(c,jobId)
    if (['import.undo','import.compensation.preview','import.compensate'].includes(command)) return await importReversal(c,command,p,context)
    const originals = await readD1ImportOriginals(jobId,context)
    const journal = await all(c, 'SELECT action,position,end_position,fence FROM ik_batches WHERE job_id=? ORDER BY fence,position',jobId)
    const provenance = await all(c, 'SELECT source_identity,target_kind,target_id,reversed,record_json FROM ik_provenance WHERE job_id=? ORDER BY ordinal,effect_ordinal',jobId)
    const job = await readD1ImportJob(jobId,context)
    const undoReport=await readD1ImportUndoReport(jobId,context),approvals=await all(c,'SELECT * FROM tt_import_compensations WHERE job_id=? ORDER BY at,id',jobId)
    const reconciliation=provenance.map(row=>{
      const disposition=undoReport.dispositions.find(d=>d.targetId===row.target_id),approval=approvals.find(a=>JSON.parse(a.target_ids).includes(row.target_id))
      return {sourceIdentity:row.source_identity,targetId:row.target_id,status:row.reversed?'removed':disposition?.disposition==='retained'?`imported, retained by compensation ${approval?.id??'recorded'}`:'imported',compensationId:approval?.id??null}
    })
    return { kit: kitName(job.mappingVersion), job, outcome:labelOutcome(job,undoReport.dispositions), undoReport, approvals, reconciliation, originals, journal, provenance, erasureJournal: await readD1ErasureJournal(context) }
  } catch (error) {
    if (error instanceof Fault) throw error
    const code = error instanceof Error ? error.message : ''
    if (code==='IMPORT_JOB_RETIRED'&&command.startsWith('import.compen'))throw unavailable()
    if (/^IMPORT_JOB_RETIRED$/.test(code)) throw new Fault('import_retired', `Import retired by erasure; receipt ${(error as Error & {receiptId?: string}).receiptId ?? 'recorded in erasure journal'}.`,410)
    if (/^(IMPORT_JOB_NOT_FOUND|JOB_BINDING_MISMATCH)$/.test(code)) throw new Fault('not_found','Import job not found.',404)
    if (code.includes('IMPORT_ATOMIC_GUARD') || code.includes('IMPORT_FINAL_GUARD')) throw new Fault('import_conflict','Your owner access, the import, or a tenancy changed. Reload and review it again.',409)
    if (code === 'NATIVE_EDIT_CONFLICT') throw new Fault('import_conflict','A tenancy has later edits or related work. Undo preserved that work and stopped.',409)
    if (code === 'TARGET_REVISION_CONFLICT') throw new Fault('import_conflict','A tenancy with this source reference already exists. This kit does not replace existing tenancies.',409)
    if (/^(IMPORT_|TARGET_|NATIVE_|OPERATION_KEY_|SOURCE_|STORED_|REVIEW_|UNDO_|REVERSAL_)/.test(code)) throw new Fault('import_conflict',code,409)
    if (code.includes('CHECK constraint')) throw new Fault('import_conflict','An erased tenant, changed unit availability or later tenancy work prevents this change.',409)
    throw error
  }
}

export async function importData(c: Context) {
  await importOwner(c)
  const jobs = await all(c, `SELECT id,namespace,mapping_version AS mappingVersion,fingerprint,state,CASE WHEN state='undone' AND reversal_policy='preserve-conflicts' AND EXISTS(SELECT 1 FROM ik_d1_reversal_reports r WHERE r.job_id=ik_jobs.id AND json_extract(r.record_json,'$.disposition')='retained') THEN 'compensated' ELSE state END AS outcome,checkpoint,total,error FROM ik_jobs WHERE destination=? AND principal_id=? ORDER BY rowid DESC LIMIT 30`,IMPORT_DESTINATION,'role:owner')
  const erasureJournal = await readD1ErasureJournal(tenancyImportContext(c,'terrace-tenancies-v1'))
  await importOwner(c)
  return { kit: IMPORT_KIT, jobs, erasureJournal, migrations: await migrationData(c) }
}

/** The caller supplies full native erasure and portability checkpoint statements.
 * Both commit atomically with withdrawn originals, import tombstones and journal.
 * Erasure addresses this tenancy only; an owner's other tenancies remain usable. */
export async function retireTenancy(c: Context, tenancyRow: Row, nativeStatements: D1PreparedStatement[], checkpoint: D1PreparedStatement[]) {
  await importOwner(c)
  const tenancyId = text(tenancyRow.id,'Tenancy',100)
  return retireD1ImportCustody(
    { target: { kind: TENANCY_KIND, id: tenancyId }, values: [tenancyId] },
    nativeStatements.map(toD1Sql), tenancyImportContext(c,'terrace-tenancies-v1'), checkpoint.map(toD1Sql),
  )
}
