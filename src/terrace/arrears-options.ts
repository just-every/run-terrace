import { cents, date, insist, money, sha256, text, UNCONFIRMED, type Context, type Row } from './core'
import { rulePreview } from './rule-packs'
import type { ageReceivables } from './delinquency-math'

export const arrearsOptionLabels = { plan: 'Payment plan', notice: 'Pay-or-quit notice', wait: 'Wait' }
export const arrearsInputKeys = ['vacantDays', 'turnoverLagDays', 'noticeCurePercent', 'makeReady', 'leasing', 'estimateDate', 'estimateReference'] as const
const periods: Record<string, number> = { weekly: 52, fortnightly: 26, monthly: 12 }
const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const round = (n: bigint, d: bigint) => Number((2n * n + d) / (2n * d))
const total = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0)
const inRange = (n: unknown, max: number) => Number.isInteger(n) && Number(n) >= 0 && Number(n) <= max
const assumedAmount = (v: unknown) => /^0+(\.0{1,2})?$/.test(String(v)) ? 0 : cents(v)
const whole = (v: unknown, label: string, max: number) => {
 const value = text(String(v ?? ''), label, 3)
 insist(/^\d+$/.test(value) && inRange(Number(value), max), 'arrears_assumption', `${label} must be a whole number from 0 to ${max}.`)
 return Number(value)
}
export function arrearsInputs(q: Row, asOf: string) {
 if (!arrearsInputKeys.some(key => q[key] !== undefined)) return null
 const estimateDate = date(q.estimateDate, 'Estimate date')
 insist(estimateDate <= asOf, 'arrears_assumption', 'The estimate date must be on or before the report date.')
 return {
  vacantDays: whole(q.vacantDays, 'Vacant days after move-out', 365),
  turnoverLagDays: whole(q.turnoverLagDays, 'Additional days before assumed move-out', 365),
  noticeCurePercent: whole(q.noticeCurePercent, 'Notice cure estimate (%)', 100),
  makeReadyCents: assumedAmount(q.makeReady), leasingCents: assumedAmount(q.leasing),
  estimateDate, estimateReference: text(q.estimateReference, 'Estimate source', 300),
 }
}

export async function arrearsNotice(c: Context, propertyId: string, asOf: string) {
 const preview = await rulePreview(c, { propertyId, on: asOf, action: 'pay_or_quit' })
 const gaps: string[] = [...preview.gaps]
 const sources = (preview.calculations as Row[]).flatMap(p => {
  const field = p.fields.payOrQuit, pack = preview.packs.find((pack: Row) => pack.code === p.code)
  const days = field.value?.calendarDays
  if (!inRange(days, 366)) {
   gaps.push(`${p.code}: supply a reviewed pay-or-quit period in calendar days for this estimate.`)
   return []
  }
  return [{ code: p.code, packId: pack.id, version: p.version, packEffectiveFrom: pack.effectiveFrom,
   effectiveDate: field.effectiveDate as string, citation: field.citation as string, calendarDays: days as number }]
 })
 return { gaps, sources, days: gaps.length || !sources.length ? null : Math.max(...sources.map(s => s.calendarDays)) }
}

type Aging = ReturnType<typeof ageReceivables>
type Assumptions = NonNullable<ReturnType<typeof arrearsInputs>>
type Notice = Awaited<ReturnType<typeof arrearsNotice>>
type OptionId = keyof typeof arrearsOptionLabels

export async function compareArrears(t: Row, aging: Aging, inputs: Assumptions, notice: Notice | null, hold: string | null, caseVersion: number) {
 const { asOf, currency, overdueCents } = aging
 const charges = aging.charges.filter(q => q.ageDays >= 30 && q.ageDays <= 180)
 const history = charges.map(q => {
  const billedCents = Math.max(0, q.billedCents - q.reductionsCents)
  const netReceivedCents = Math.min(billedCents, q.receiptsCents)
  const earlyReceiptIds = new Set(q.receipts.filter(r => !r.reversalOf && r.date <= addDays(q.dueDate, 14)).map(r => r.id))
  const earlyCents = total(q.receipts.filter(r => earlyReceiptIds.has(r.reversalOf ?? r.id)).map(r => r.cents))
  return { chargeId: q.chargeId, dueDate: q.dueDate, billedCents, netReceivedCents,
   earlyCents: Math.max(0, Math.min(earlyCents, netReceivedCents)), receipts: q.receipts }
 })
 const billed = total(history.map(q => q.billedCents))
 const notices = notice?.sources ?? []
 const gaps = [...(notice?.gaps ?? ['A property-linked tenancy is required for the reviewed notice period.'])]
 if (!billed) gaps.push('No net resident charges due 30–180 days ago are available to estimate recovery.')
 if (currency === UNCONFIRMED || !periods[t.cadence] || !Number.isSafeInteger(t.rent_cents) || t.rent_cents <= 0)
  gaps.push('Confirm the currency and recorded rent before comparing options.')
 if (t.start_date > asOf || t.ended_on && t.ended_on < asOf) gaps.push('The tenancy was outside its occupancy dates on the report day.')
 if (hold) gaps.unshift(hold)
 if (gaps.length || notice?.days == null) return { state: 'held' as const, gaps, recommendation: null, options: [], inputs, notices }

 const rate = (key: 'netReceivedCents' | 'earlyCents') => BigInt(total(history.map(q => q[key])))
 const planPaid = rate('netReceivedCents'), waitPaid = rate('earlyCents'), base = BigInt(billed)
 const overdue = BigInt(overdueCents), cure = BigInt(inputs.noticeCurePercent), turnover = 100n - cure
 const vacantRent = round(BigInt(inputs.vacantDays) * BigInt(t.rent_cents) * BigInt(periods[t.cadence]), 365n)
 const expectedTurnoverCostCents = round(BigInt(vacantRent + inputs.makeReadyCents + inputs.leasingCents) * turnover, 100n)
 const planTotal = round(overdue * planPaid, base), first = Math.ceil(overdueCents / 2)
 const firstExpected = round(BigInt(first) * planPaid, base)
 const planPayments = [
  { on: addDays(asOf, 7), proposedCents: first, expectedCents: firstExpected },
  { on: addDays(asOf, 21), proposedCents: overdueCents - first, expectedCents: planTotal - firstExpected },
 ].filter(p => p.proposedCents > 0)
 const noticeDay = addDays(asOf, notice.days), moveOut = addDays(noticeDay, inputs.turnoverLagDays)
 const dates = { modeledCureDay: noticeDay, assumedMoveOut: moveOut, assumedReadyOn: addDays(moveOut, inputs.vacantDays), waitUntil: addDays(asOf, 14) }
 const option = (id: OptionId, expectedCashCents: number, expectedVacantDays = 0, cost = 0) => ({
  id, expectedCashCents, expectedVacantDays, expectedTurnoverCostCents: cost, netCashCents: expectedCashCents - cost,
  expectedLossCents: overdueCents - expectedCashCents + cost,
 })
 const options = [
  option('wait', round(overdue * waitPaid, base)),
  option('plan', planTotal),
  option('notice', round(overdue * cure, 100n), inputs.vacantDays * Number(turnover) / 100, expectedTurnoverCostCents),
 ]
 insist(options.every(o => Number.isSafeInteger(o.expectedLossCents)), 'arrears_amount', 'Expected arrears loss exceeds exact integer cents.')
 // A tie favors the option with fewer expected vacant days, then the least intervention.
 const recommendation = [...options].sort((a, b) => b.netCashCents - a.netCashCents || a.expectedVacantDays - b.expectedVacantDays)[0].id
 const rent = { cents: t.rent_cents as number, cadence: t.cadence as string, tenancyVersion: t.version as number }
 const confidence = history.filter(q => q.billedCents > 0).length < 3 ? 'Low · fewer than three dated charges' : 'Limited · observed receipt amounts, no measured option outcomes'
 const overdueCharges = aging.charges.filter(q => q.ageDays > 0 && q.outstandingCents > 0)
  .map(q => ({ chargeId: q.chargeId, dueDate: q.dueDate, outstandingCents: q.outstandingCents }))
 const evidence = { tenancyId: t.id as string, propertyId: t.property_id as string, currency, overdueCents, overdueCharges, inputs, rent, notices,
  history, billed, planRecoveryPercent: round(planPaid * 10000n, base) / 100, waitRecoveryPercent: round(waitPaid * 10000n, base) / 100,
  vacantRentCents: vacantRent, confidence, options, recommendation }
 const evidenceRevision = await sha256(new TextEncoder().encode(JSON.stringify(evidence)))
 const facts = { ...evidence, asOf, dates, planPayments, evidenceRevision, caseVersion }
 const revision = await sha256(new TextEncoder().encode(JSON.stringify(facts)))
 return { state: 'compared' as const, ...facts, revision }
}

type Comparison = Extract<Awaited<ReturnType<typeof compareArrears>>, { state: 'compared' }>
export function savedArrearsInputs(comparison: Comparison) {
 const { inputs } = comparison
 return { ...inputs, makeReady: (inputs.makeReadyCents / 100).toFixed(2), leasing: (inputs.leasingCents / 100).toFixed(2) }
}

export function arrearsDraft(comparison: Comparison) {
 const { recommendation, overdueCents, currency, dates, planPayments, asOf } = comparison
 const amount = (n: number) => money(n, currency)
 if (recommendation === 'plan') return {
  followUpDate: planPayments[0].on,
  message: `Proposed payment plan for ${amount(overdueCents)} overdue as of ${asOf}. ${planPayments.map(p => `${amount(p.proposedCents)} on ${p.on}`).join('. ')}. Please contact the office to review the proposed schedule.`,
 }
 if (recommendation === 'notice') return {
  followUpDate: asOf,
  message: `Draft for review: ‘Our records show ${amount(overdueCents)} overdue as of ${asOf}. Pay [reviewed amount] by [reviewed cure deadline] or vacate [premises].’ Confirm the notice-eligible amount, applicable template, service and legal deadline before issuing. The forecast assumes cure by ${dates.modeledCureDay} if served on ${asOf}.`,
 }
 return null
}
