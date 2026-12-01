import { sha256 } from '../modules/import-kit/src/d1/index.ts'
import type { D1Database as KitDatabase, D1ImportContext, D1Sql, D1TargetAdapter, TargetRow } from '../modules/import-kit/src/d1/index.ts'
import { all, type Context } from './core'
import type { AppfolioOccupancy, AppfolioUnit } from './imports-appfolio'
import { relatedTenancy } from './imports-dependencies'
import { IMPORT_DESTINATION, IMPORT_VERSION, TENANCY_KIND } from './imports-source'
import { freeUnitCondition } from './properties'

export const kitSql = (sql: string, ...params: unknown[]): D1Sql => ({ sql, params })
const fields = ['address','owner_name','owner_email','tenant_name','tenant_email','start_date','end_date','rent_cents','cadence','created_at','version','currency','time_zone'] as const
const related = relatedTenancy
const relatedMarker = '|related-work'
const nativeMarker='|native-edit'
const editedFields = ['ended_on','end_reason','transferred_from','erased_at']
const nativeEdit=(alias:string)=>`(${editedFields.map(k=>`${alias}.${k} IS NOT NULL`).join(' OR ')} OR ${alias}.currency_confirmed<>1)`
const toTarget = (r: Record<string,any>): TargetRow => ({
  destination: IMPORT_DESTINATION, targetKind: TENANCY_KIND, targetId: r.id,
  revision: (r.import_revision ?? '') + (r.related_work ? relatedMarker : '') + (editedFields.some(k=>r[k]!=null)||r.currency_confirmed===0?nativeMarker:''),
  value: { ...Object.fromEntries(fields.map(field => [field,r[field]])), ...(r.unit_id != null ? { unit_id: r.unit_id } : {}) },
})

export const appfolioUnitInventory = (c: Context) => Promise.all([
  all<AppfolioUnit>(c, 'SELECT u.id,u.identifier,u.rentable,p.address AS property_address,p.time_zone FROM tt_units u JOIN tt_properties p ON p.id=u.property_id'),
  all<AppfolioOccupancy>(c, 'SELECT id,unit_id,start_date,COALESCE(ended_on,end_date) AS occupied_to FROM tt_tenancies WHERE unit_id IS NOT NULL'),
])

/** A tenancy is a complete native row. Import does not write rent ledger,
 * inspection or maintenance rows. Their later presence blocks reversal, as does
 * every native field edit, including an edit that did not increment version. */
export const tenancyTargets: D1TargetAdapter = {
  ownedContent(row) { return {revision:row.revision.replace(relatedMarker,''),value:row.value,attachment:row.attachment??null} },
  async read(db, destination, kind, id) {
    if (destination !== IMPORT_DESTINATION || kind !== TENANCY_KIND) return undefined
    const row = await db.prepare(`SELECT t.*, (${related('t.id')}) AS related_work FROM tt_tenancies t WHERE t.id=? AND t.custody_retired_at IS NULL`).bind(id).first()
    return row ? toTarget(row) : undefined
  },
  matches(row, destination, kind, id) {
    if (destination !== IMPORT_DESTINATION || kind !== TENANCY_KIND) return kitSql('0')
    if (!row) return kitSql('NOT EXISTS(SELECT 1 FROM tt_tenancies WHERE id=? AND custody_retired_at IS NULL)', id)
    const value = row.value as Record<string,any>, hasRelated = row.revision.includes(relatedMarker), hasNative = row.revision.includes(nativeMarker)
    const revision = row.revision.replace(relatedMarker,'').replace(nativeMarker,'')
    // Journals written before PORT-001 hold no currency or time_zone; those match on the fields they hold.
    const held = fields.filter(field => field in value)
    return kitSql(`EXISTS(SELECT 1 FROM tt_tenancies t WHERE t.id=? AND t.custody_retired_at IS NULL AND ${held.map(field => `t.${field} IS ?`).join(' AND ')} AND t.unit_id IS ? AND t.import_revision IS ? AND (${related('t.id')})=? AND ${nativeEdit('t')}=?)`, id, ...held.map(field => value[field]), value.unit_id ?? null, revision || null, hasRelated ? 1 : 0, hasNative?1:0)
  },
  matchesCount(count) { return kitSql('(SELECT count(*) FROM tt_tenancies WHERE import_revision IS NOT NULL)=?', count) },
  write(row) {
    const value = row.value as Record<string,any>
    const unit = value.unit_id ?? null
    return [
      kitSql("INSERT INTO tt_guard(ok) VALUES(CASE WHEN NOT EXISTS(SELECT 1 FROM tt_erasures WHERE subject=?) THEN 1 ELSE 0 END)", sha256(value.tenant_email)),
      ...(unit ? [kitSql(`INSERT INTO tt_guard(ok) VALUES(CASE WHEN EXISTS(
        SELECT 1 FROM tt_units u JOIN tt_properties p ON p.id=u.property_id
        WHERE u.id=? AND u.rentable=1 AND ('Unit ' || u.identifier || ', ' || p.address)=? AND p.time_zone=?
      ) AND ${freeUnitCondition} THEN 1 ELSE 0 END)`, unit, value.address, value.time_zone, unit, row.targetId, value.end_date, value.start_date)] : []),
      kitSql(`INSERT INTO tt_tenancies(id,${fields.join(',')},unit_id,import_revision) VALUES(${Array(fields.length+3).fill('?').join(',')})`, row.targetId, ...fields.map(field => value[field]), unit, row.revision),
    ]
  },
  remove(_destination, _kind, id) {
    return [
      kitSql(`INSERT INTO tt_guard(ok) VALUES(CASE WHEN NOT EXISTS(SELECT 1 FROM tt_tenancies t WHERE t.id=? AND t.custody_retired_at IS NULL AND (${related('t.id')})) THEN 1 ELSE 0 END)`, id),
      kitSql('DELETE FROM tt_tenancies WHERE id=?', id),
    ]
  },
  async list(db) {
    const { results } = await db.prepare(`SELECT t.*, (${related('t.id')}) AS related_work FROM tt_tenancies t WHERE import_revision IS NOT NULL ORDER BY id`).all()
    return results.map(toTarget)
  },
}

/** Role custody survives an installation restore. Authority always checks the
 * acting operator's durable row and session generation again inside D1. */
export function tenancyImportContext(c: Context, namespace: string, mappingVersion = IMPORT_VERSION): D1ImportContext {
  return {
    destination: IMPORT_DESTINATION, namespace, mappingVersion, batchSize: 1, maxBatches: 10,
    storage: { database: c.db as unknown as KitDatabase, targets: tenancyTargets },
    authorization: {
      principalId: 'role:owner',
      predicate: (_action,destination) => kitSql("?=? AND EXISTS(SELECT 1 FROM oa_operators WHERE id=? AND status='active' AND role='owner' AND version=?)", destination, IMPORT_DESTINATION, c.actor.id, c.actor.version ?? 1),
    },
  }
}

export function tenancyImportApproval(c: Context, context: D1ImportContext, operationKey: string) {
  return c.db.prepare('SELECT 1 FROM ik_jobs WHERE destination=? AND principal_id=? AND operation_key=?')
    .bind(context.destination, context.authorization.principalId, operationKey).first()
}

export async function tenancyImportClaims(c: Context, identities: string[]) {
  const { results } = await c.db.prepare(`SELECT s.identity,s.source_hash,s.effects_hash,s.mapping_version,t.*,
    (${related('t.id')}) AS related_work,
    json_extract(p.record_json,'$.appliedRevision') AS applied_revision,
    json_extract(p.record_json,'$.valueHash') AS value_hash
    FROM ik_sources s
    LEFT JOIN ik_provenance p ON p.source_identity=s.identity AND p.reversed=0 AND p.target_kind=?
    LEFT JOIN tt_tenancies t ON t.id=p.target_id AND t.custody_retired_at IS NULL
    WHERE s.identity IN (SELECT value FROM json_each(?))`).bind(TENANCY_KIND, JSON.stringify(identities)).all<Record<string, any>>()
  return new Map(results.map(row => [row.identity, { sourceHash: row.source_hash, effectsHash: row.effects_hash,
    mappingVersion: row.mapping_version, appliedRevision: row.applied_revision, valueHash: row.value_hash,
    target: row.id ? toTarget(row) : undefined }]))
}
