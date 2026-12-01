import { all, cents, commit, date, guard, id, insist, one, reachesPortfolio, sql, tenancy, tenancyGuard, text, type Context, type Row } from './core'
import { residentReceivableSources } from './ledger'
import { effectiveCharges, hapEffects } from './hap-balances'
import { ageReceivables } from './delinquency-math'
import { dayStart, localDate, nextDay } from './zones'

export const PLAN_COMMANDS = ['delinquency.plan.approve', 'delinquency.plan.agree']

type Installment = { dueDate: string; amountCents: number }
type CoveredCharge = { charge_id: string; balance_cents: number; baseline_receipt_cents: number }
type Receivables = ReturnType<typeof ageReceivables>

function schedule(input: unknown, today: string): Installment[] {
 const lines = Array.isArray(input) ? input : text(input, 'Installment schedule', 4000).split(/\r?\n/).filter(line => line.trim()).map(line => {
  const fields = line.split('|').map(field => field.trim())
  insist(fields.length === 2, 'invalid_schedule', 'Enter one installment per line as YYYY-MM-DD | amount.')
  return { dueDate: fields[0], amount: fields[1] }
 })
 insist(lines.length >= 2 && lines.length <= 60, 'invalid_schedule', 'Enter between 2 and 60 installments.')
 return lines.map((line, index) => {
  const dueDate = date(line?.dueDate, 'Installment due date')
  insist(dueDate >= today, 'invalid_schedule', 'Installment deadlines must be today or later.')
  insist(index === 0 || dueDate > date(lines[index - 1]?.dueDate, 'Installment due date'), 'invalid_schedule', 'Enter installment deadlines in increasing order.')
  return { dueDate, amountCents: cents(line?.amount) }
 })
}

export async function paymentPlanCommand(c: Context, name: string, p: Row) {
 const t = await tenancy(c, p.tenancyId)
 const property = t.unit_id ? await one(c, 'SELECT p.portfolio_id,p.time_zone FROM tt_units u JOIN tt_properties p ON p.id=u.property_id WHERE u.id=?', t.unit_id) : null
 insist(!t.unit_id || property && reachesPortfolio(c, property.portfolio_id), 'not_found', 'Tenancy not found.', 404)
 const timeZone = property?.time_zone ?? t.time_zone
 const today = localDate(c.now, timeZone)
 const writes = [tenancyGuard(c, t)]
 if (property) writes.push(guard(c, 'EXISTS(SELECT 1 FROM tt_units u JOIN tt_properties p ON p.id=u.property_id WHERE u.id=? AND p.portfolio_id=? AND p.time_zone=?)', t.unit_id, property.portfolio_id, timeZone))

 if (name === 'delinquency.plan.agree') {
  const plan = await one(c, 'SELECT id,approved_on,agreed_on FROM tt_rent_plans WHERE id=? AND tenancy_id=?', text(p.planId, 'Payment plan', 100), t.id)
  insist(plan, 'not_found', 'Payment plan not found.', 404)
  insist(!plan.agreed_on, 'conflict', 'The resident agreement is already recorded.', 409)
  const agreedOn = date(p.agreedOn, 'Agreement date')
  insist(agreedOn >= plan.approved_on && agreedOn <= today, 'invalid_agreement_date', 'The agreement date must be between staff approval and today.')
  const reference = text(p.reference, 'Resident agreement reference')
  writes.push(
   guard(c, 'EXISTS(SELECT 1 FROM tt_rent_plans WHERE id=? AND tenancy_id=? AND agreed_on IS NULL)', plan.id, t.id),
   sql(c, 'UPDATE tt_rent_plans SET agreed_on=?,agreement_reference=?,recorded_by=?,recorded_at=? WHERE id=?', agreedOn, reference, c.actor.id, c.now, plan.id),
  )
  c.source = reference
  await commit(c, [...writes, sql(c, 'UPDATE tt_tenancies SET version=version+1 WHERE id=?', t.id)], name, plan.id)
  return { id: plan.id, tenancyId: t.id, tab: 'delinquency', notice: 'Resident agreement recorded.' }
 }

 const inputs = p.chargeIds ?? Object.keys(p).filter(key => key.startsWith('cover:')).map(key => key.slice(6))
 insist(Array.isArray(inputs) && inputs.length > 0, 'invalid_plan_charges', 'Choose at least one outstanding charge.')
 const chargeIds = new Set(inputs.map(value => text(value, 'Charge', 100)))
 insist(chargeIds.size === inputs.length, 'invalid_plan_charges', 'Choose each charge once.')
 const installments = schedule(p.installments, today)
 const reference = text(p.reference, 'Approval reference')
 const [charges, receipts, adjustments, effects] = await Promise.all([
  all(c, 'SELECT * FROM tt_charges WHERE tenancy_id=?', t.id), residentReceivableSources(c, t.id),
  all(c, 'SELECT a.* FROM tt_adjustments a JOIN tt_charges q ON q.id=a.charge_id WHERE q.tenancy_id=?', t.id), hapEffects(c, t.id),
 ])
 const aging = ageReceivables({ ...t, time_zone: timeZone }, effectiveCharges(charges, effects, today, 'resident'), receipts, adjustments, today)
 const covered = aging.charges.filter(q => chargeIds.has(q.chargeId) && q.outstandingCents > 0)
 insist(covered.length === chargeIds.size, 'invalid_plan_charges', 'Choose outstanding charges due on or before today in this household.', 409)
 insist(covered.reduce((sum,q) => sum + q.outstandingCents, 0) === installments.reduce((sum,i) => sum + i.amountCents, 0),
  'plan_total_mismatch', 'The installment total must equal the outstanding balance of the selected charges.')
 const planId = id()
 const tomorrow = dayStart(nextDay(today), timeZone)
 const baselines = JSON.stringify(covered.map(q => ({
  chargeId: q.chargeId, balanceCents: q.outstandingCents, receiptCents: q.receiptsCents,
 })))
 // Fence the source amounts through the approval day as well as concurrent claims on a covered charge.
 writes.push(
  guard(c, `NOT EXISTS(
   SELECT 1 FROM json_each(?) source
   LEFT JOIN tt_charges q ON q.id=json_extract(source.value,'$.chargeId') AND q.tenancy_id=?
   WHERE q.id IS NULL
    OR EXISTS(SELECT 1 FROM tt_rent_plan_charges WHERE charge_id=q.id)
    OR q.amount_cents + COALESCE((SELECT SUM(resident_delta) FROM tt_hap_effects WHERE resident_charge_id=q.id AND posting_day<=?),0)
      - COALESCE((SELECT SUM(amount_cents) FROM tt_adjustments WHERE charge_id=q.id
       AND (posting_day<=? OR (posting_day IS NULL AND julianday(at)<julianday(?)))),0)
      <> json_extract(source.value,'$.balanceCents') + json_extract(source.value,'$.receiptCents')
    OR COALESCE((SELECT SUM(amount_cents) FROM tt_net_receipts WHERE charge_id=q.id AND received_date<=?),0)
      <> json_extract(source.value,'$.receiptCents'))`, baselines, t.id, today, today, tomorrow, today),
  sql(c, 'INSERT INTO tt_rent_plans(id,tenancy_id,installments,approved_by,approved_at,approved_on,approval_reference) VALUES(?,?,?,?,?,?,?)',
   planId, t.id, JSON.stringify(installments), c.actor.id, c.now, today, reference),
  sql(c, `INSERT INTO tt_rent_plan_charges(plan_id,charge_id,balance_cents,baseline_receipt_cents)
   SELECT ?,json_extract(value,'$.chargeId'),json_extract(value,'$.balanceCents'),json_extract(value,'$.receiptCents') FROM json_each(?)`, planId, baselines),
 )
 c.source = reference
 // Retention reviews are versioned on the tenancy and must see new plan evidence.
 await commit(c, [...writes, sql(c, 'UPDATE tt_tenancies SET version=version+1 WHERE id=?', t.id)], name, planId)
 return { id: planId, tenancyId: t.id, tab: 'delinquency', notice: 'Payment plan approved. Record the resident’s agreement when received.' }
}

export async function paymentPlanSources(c: Context) {
 return Promise.all([
  all(c, 'SELECT * FROM tt_rent_plans ORDER BY approved_on,approved_at,id'),
  all<CoveredCharge & { plan_id: string }>(c, 'SELECT * FROM tt_rent_plan_charges ORDER BY charge_id'),
 ])
}

/** Net cash above the approval baseline covers installments in due-date order.
 * A later receipt can catch up the balance while the due-day calculation stays dated.
 */
export function paymentPlanProgress(plan: Row, covered: CoveredCharge[], aging: Receivables, asOf: string) {
 const agreement = plan.agreed_on && plan.agreed_on <= asOf
  ? { on: plan.agreed_on as string, reference: plan.agreement_reference as string, recordedAt: plan.recorded_at as string }
  : null
 const charges = covered.map(q => ({
  chargeId: q.charge_id, balanceAtApprovalCents: q.balance_cents, baselineReceiptCents: q.baseline_receipt_cents,
  receipts: aging.charges.find(charge => charge.chargeId === q.charge_id)?.receipts ?? [],
 }))
 const baseline = charges.reduce((sum,q) => sum + q.baselineReceiptCents, 0)
 const receipts = charges.flatMap(q => q.receipts)
 const cashThrough = (day: string) => Math.max(0, receipts.filter(r => r.date <= day).reduce((sum,r) => sum + r.cents, 0) - baseline)
 const cash = cashThrough(asOf)
 let precedingCents = 0
 const installments = (JSON.parse(plan.installments) as Installment[]).map(i => {
  const apply = (available: number) => Math.min(i.amountCents, Math.max(0, available - precedingCents))
  const paidCents = apply(cash)
  const missedDeadline = Boolean(agreement && i.dueDate < asOf && apply(cashThrough(i.dueDate)) < i.amountCents)
  precedingCents += i.amountCents
  const balanceCents = i.amountCents - paidCents
  const status = !agreement ? 'awaiting_agreement' : !balanceCents ? 'paid' : i.dueDate < asOf ? 'overdue' : 'open'
  return { ...i, paidCents, balanceCents, missedDeadline, status }
 })
 const balanceCents = installments.reduce((sum,i) => sum + i.balanceCents, 0)
 const status = !agreement ? 'awaiting_agreement' : !balanceCents ? 'paid' : installments.some(i => i.status === 'overdue') ? 'overdue' : 'active'
 return { id: plan.id as string, approvedOn: plan.approved_on as string, approvedAt: plan.approved_at as string,
  approvalReference: plan.approval_reference as string, agreement, status, balanceCents, charges, installments }
}
