import { guard, one, type Context } from './core'

// Use the same ordered source records for forecasting and for the write-time check.
const sourceQuery = `SELECT
 (SELECT json_group_array(json_object('id',id,'starts',starts,'reserve_cents',reserve_cents,'reference',reference))
  FROM (SELECT id,starts,reserve_cents,reference FROM tt_management_agreements
   WHERE property_id=?1 AND starts<=?3 AND (starts>=?2 OR starts=(
    SELECT MAX(starts) FROM tt_management_agreements WHERE property_id=?1 AND starts<=?2
   )) ORDER BY starts)) AS agreements,
 (SELECT json_group_array(json_object('id',id,'version',version,'invoice',invoice,'date',day,'currency',currency,'amountCents',amount))
  FROM (SELECT b.id,b.version,b.invoice_number AS invoice,b.day,json_extract(r.terms,'$.currency') AS currency,
    json_extract(a.value,'$.amountCents') AS amount
   FROM tt_bills b JOIN tt_bill_revisions r ON r.bill_id=b.id AND r.version=b.version
   JOIN json_each(r.terms,'$.allocations') a ON json_extract(a.value,'$.propertyId')=?1
   WHERE b.state='payable' ORDER BY b.day,b.id)) AS payables`

export function scenarioSources(c: Context, propertyId: string, from: string, to: string) {
 return one<{ agreements: string; payables: string }>(c, sourceQuery, propertyId, from, to)
}

export function scenarioSourceGuard(c: Context, baseline: { propertyId: string; from: string; to: string; reserveSchedule: unknown; payables: unknown }) {
 return guard(c, `EXISTS(SELECT 1 FROM (${sourceQuery}) WHERE agreements=?4 AND payables=?5)`,
  baseline.propertyId, baseline.from, baseline.to, JSON.stringify(baseline.reserveSchedule), JSON.stringify(baseline.payables))
}
