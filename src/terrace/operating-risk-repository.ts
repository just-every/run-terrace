import {all,commit,guard,one,sql,type Context} from './core'

export type CallbackSource = {
 attemptId: string, jobId: string, tenancyId: string,
 completedOn: string, recordedAt: string, kind: 'warranty' | 'billable'
}

const equipment = `FROM tt_assets a JOIN tt_tenancies t ON t.id=a.tenancy_id
 JOIN tt_units u ON u.id=COALESCE(a.unit_id,t.unit_id)
 WHERE u.property_id=? AND t.erased_at IS NULL`

export const riskProperties = (c:Context) => all(c,'SELECT id,name,time_zone FROM tt_properties ORDER BY name,id')
export const riskAssets = (c:Context,propertyId:string) => all(c,
 `SELECT a.id,a.kind,a.location,a.serial,a.state ${equipment} ORDER BY a.kind,a.location,a.id`,propertyId)

export function repairEvidence(c:Context,jobId:string) {
 return Promise.all([
  all(c,'SELECT id,attempt,completed_date,summary,reference,callback,recorded_by,recorded_at FROM tt_completion_attempts WHERE job_id=? ORDER BY attempt',jobId),
  all(c,'SELECT id,attempt_id,outcome,note,label,recorded_by,recorded_at FROM tt_resident_checks WHERE job_id=? ORDER BY recorded_at,rowid',jobId),
 ])
}

// Both periods count classified return visits by completion date, including on jobs started earlier.
const callbackRows = `FROM tt_completion_attempts e JOIN tt_maintenance_jobs j ON j.id=e.job_id
 JOIN tt_tenancies t ON t.id=j.tenancy_id JOIN tt_units u ON u.id=t.unit_id
 WHERE u.property_id=? AND j.asset_id=? AND t.erased_at IS NULL AND e.callback IS NOT NULL
 AND e.completed_date BETWEEN ? AND ? AND e.recorded_at<?`
export const callbackSources = (c:Context,scope:CallbackScope,after:string) => all<CallbackSource>(c,
 `SELECT e.id AS attemptId,j.id AS jobId,t.id AS tenancyId,e.completed_date AS completedOn,
 e.recorded_at AS recordedAt,e.callback AS kind ${callbackRows} AND e.recorded_at>?
 ORDER BY e.completed_date,e.id`,...scope,after)
export type CallbackScope = [propertyId:string,assetId:string,from:string,to:string,before:string]

export const preventivePlanRows = (c:Context,propertyId:string) => all(c,
 'SELECT * FROM tt_preventive_plans WHERE property_id=? ORDER BY approved_at DESC,id',propertyId)
export const approvedPreventivePlan = (c:Context,assetId:string,from:string,to:string) => one(c,
 'SELECT id FROM tt_preventive_plans WHERE asset_id=? AND baseline_from=? AND baseline_to=?',assetId,from,to)

export async function savePreventivePlan(c:Context,action:string,id:string,baseline:CallbackScope,timeZone:string,
 sources:CallbackSource[],forecast:string,fingerprint:string) {
 const [propertyId,assetId,from,to]=baseline
 const reviewedIds=JSON.stringify(sources.map(s=>s.attemptId).sort())
 await commit(c,[
  guard(c,`EXISTS(SELECT 1 ${equipment} AND a.id=? AND a.state='in_service')`,propertyId,assetId),
  guard(c,'EXISTS(SELECT 1 FROM tt_properties WHERE id=? AND time_zone=?)',propertyId,timeZone),
  guard(c,`(SELECT json_group_array(id) FROM (SELECT e.id ${callbackRows} ORDER BY e.id))=?`,...baseline,reviewedIds),
  guard(c,'NOT EXISTS(SELECT 1 FROM tt_preventive_plans WHERE asset_id=? AND baseline_from=? AND baseline_to=?)',assetId,from,to),
  sql(c,`INSERT INTO tt_preventive_plans(id,property_id,asset_id,baseline_from,baseline_to,forecast,fingerprint,approved_by,approved_at)
   VALUES(?,?,?,?,?,?,?,?,?)`,id,propertyId,assetId,from,to,forecast,fingerprint,c.actor.id,c.now),
 ],action,id)
}
