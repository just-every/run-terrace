import { commit, guard, insist, one, sql, tenancy, tenancyGuard, text, type Context, type Row } from './core'

export const arrearsHoldLabels: Record<string, string> = {
 disputed: 'Disputed balance',
 accommodation: 'Accommodation review',
 contact_limit: 'Contact limit reached',
}

const caseVersion = '(SELECT COALESCE(MAX(version),0) FROM tt_arrears_case_events WHERE tenancy_id=?)'
export const arrearsCase = (c: Context, tenancyId: string) => one(c, 'SELECT version,state,reference,recorded_at FROM tt_arrears_case_events WHERE tenancy_id=? ORDER BY version DESC LIMIT 1', tenancyId)
export const arrearsCaseFence = (c: Context, tenancyId: string, version: number) => guard(c, caseVersion + '=?', tenancyId, version)

export async function unheldArrearsCase(c: Context, tenancyId: string) {
 const latest = await arrearsCase(c, tenancyId)
 insist(!latest || latest.state === 'cleared', 'arrears_held', arrearsHoldLabels[latest?.state] ?? 'Arrears case held.', 409)
 return latest?.version ?? 0
}

export async function recordArrearsHold(c: Context, p: Row) {
 const t = await tenancy(c, p.tenancyId)
 const state = text(p.state, 'Case status', 20), reference = text(p.reference, 'Case evidence reference', 500)
 const current = await arrearsCase(c, t.id), version = current?.version ?? 0
 insist(String(p.version) === String(version), 'conflict', 'Reload the current arrears case status.', 409)
 insist(Object.hasOwn(arrearsHoldLabels, state) || state === 'cleared' && current && current.state !== 'cleared',
  'invalid_arrears_hold', 'Choose a hold reason or clear an active hold.')
 await commit(c, [
  tenancyGuard(c, t),
  arrearsCaseFence(c, t.id, version),
  sql(c, 'INSERT INTO tt_arrears_case_events(tenancy_id,version,state,reference,recorded_at) VALUES(?,?,?,?,?)', t.id, version + 1, state, reference, c.now),
 ], 'delinquency.hold', t.id)
 return { tenancyId: t.id, version: version + 1, state, notice: state === 'cleared' ? 'Arrears hold cleared.' : 'Arrears case held for human review.' }
}
