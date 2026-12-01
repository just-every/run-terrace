import { all, type Context } from './core'

// A single read ties the latest reviewed visit to the same current payable
// expense the owner can open on their statement.
export const repairSources = `SELECT j.id, j.title, j.resolution, t.id AS tenancy_id,
 u.identifier AS unit, p.id AS property_id, p.name AS property, h.owner_id,
 a.id AS attempt_id, a.completed_date, a.summary, a.field_evidence,
 x.id AS expense_id, x.property_cents, x.amount_cents,
 date(x.day,'start of month') AS period_from,
 date(x.day,'start of month','+1 month','-1 day') AS period_to
 FROM tt_maintenance_jobs j
 JOIN tt_tenancies t ON t.id=j.tenancy_id AND t.erased_at IS NULL AND t.custody_retired_at IS NULL
 JOIN tt_units u ON u.id=t.unit_id
 JOIN tt_properties p ON p.id=u.property_id
 JOIN tt_completion_attempts a ON a.id=(
   SELECT id FROM tt_completion_attempts WHERE job_id=j.id ORDER BY attempt DESC LIMIT 1
 )
 JOIN tt_ownership_shares h ON h.set_id=(
   SELECT id FROM tt_ownership_sets WHERE property_id=p.id
   AND effective_from<=a.completed_date ORDER BY effective_from DESC LIMIT 1
 )
 JOIN tt_bill_expenses x ON x.owner_id=h.owner_id AND x.property_id=p.id
 JOIN tt_bills b ON b.id=x.bill_id AND b.version=x.version AND b.state='payable'
 JOIN tt_bill_revisions r ON r.bill_id=b.id AND r.version=b.version
 JOIN json_each(r.terms,'$.allocations') allocation
   ON json_extract(allocation.value,'$.propertyId')=p.id AND json_extract(allocation.value,'$.jobId')=j.id
 WHERE j.state='sent' AND j.resolution IN ('resolved','closed')
 AND NOT EXISTS(SELECT 1 FROM tt_resident_checks WHERE attempt_id=a.id AND outcome='unresolved')
 AND (SELECT COUNT(DISTINCT json_extract(photo.value,'$.id')) FROM json_each(a.field_evidence) photo
   WHERE photo.key IN ('beforePhoto','afterPhoto') AND (
    ((json_extract(photo.value,'$.recordMedia') IS NULL OR json_extract(photo.value,'$.recordMedia')=0)
     AND EXISTS(SELECT 1 FROM tt_inspection_photos f JOIN tt_inspections i ON i.id=f.inspection_id
      WHERE f.id=json_extract(photo.value,'$.id') AND f.sha256=json_extract(photo.value,'$.sha256') AND i.tenancy_id=t.id))
    OR (json_extract(photo.value,'$.recordMedia')=1
     AND EXISTS(SELECT 1 FROM tt_record_media m LEFT JOIN tt_inspections i ON i.id=m.inspection_id
      WHERE m.id=json_extract(photo.value,'$.id') AND m.sha256=json_extract(photo.value,'$.sha256')
      AND m.state='ready' AND m.media_type IN ('image/jpeg','image/png') AND (m.job_id=j.id OR i.tenancy_id=t.id)))
  ))=2
 AND x.share_set_id=(
   SELECT id FROM tt_ownership_sets WHERE property_id=p.id
   AND effective_from<=x.day ORDER BY effective_from DESC LIMIT 1
 )`

export function repairRows(c: Context, ownerId: string, jobId?: string) {
 return all(c, `SELECT * FROM (${repairSources}) WHERE owner_id=?
  ${jobId === undefined ? '' : 'AND id=?'}
  ORDER BY completed_date DESC, id, period_from, expense_id`, ownerId, ...(jobId === undefined ? [] : [jobId]))
}
