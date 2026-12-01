import {all, guard, insist, one, type Context, type Row} from './core'
import {ageReceivables} from './delinquency-math'
import {effectiveCharges} from './hap-balances'
import {BALANCE} from './ledger'
import {localDate} from './zones'

export const arrearsEventKinds = ['attempt','reply','promise','dispute','dispute_resolved']
export const arrearsChannels = ['email','phone','text','letter','in_person']

export type ArrearsEvent = {
 tenancy_id: string; version: number; kind: string; recorded_at: string; recorded_by: string
 reference: string; channel: string | null; consent_reference: string | null; promised_on: string | null
}

export const arrearsEvents = (c: Context, tenancyId: string) =>
 all<ArrearsEvent>(c,'SELECT * FROM tt_arrears_followup_events WHERE tenancy_id=? ORDER BY version',tenancyId)

const latestDispute = "SELECT kind FROM tt_arrears_followup_events WHERE tenancy_id=? AND kind IN ('dispute','dispute_resolved') ORDER BY version DESC LIMIT 1"
export const arrearsOnHold = async (c: Context, tenancyId: string) => (await one(c,latestDispute,tenancyId))?.kind === 'dispute'
export function assertArrearsNotHeld(held: boolean) {
 insist(!held,'arrears_disputed','Arrears follow-up is on hold. Review the dispute before preparing or approving follow-up.',409)
}
export async function arrearsFollowupGuards(c: Context, t: Row) {
 const today = localDate(c.now,t.time_zone)
 assertArrearsNotHeld(await arrearsOnHold(c,t.id))
 assertArrearsOutstanding(await arrearsBalanceCleared(c,t.id,today))
 return [guard(c,`(${latestDispute}) IS NOT 'dispute'`,t.id), arrearsBalanceGuard(c,t.id,today)]
}

const noBalance = `NOT EXISTS(SELECT 1 FROM tt_charges q WHERE q.tenancy_id=? AND q.due_date<=? AND ${BALANCE}>0)`
const trackedAndCleared = `EXISTS(SELECT 1 FROM tt_arrears_followup_events WHERE tenancy_id=?) AND ${noBalance}`
export const arrearsBalanceCleared = async (c: Context, tenancyId: string, today: string) =>
 !!(await one(c,`SELECT 1 WHERE ${trackedAndCleared}`,tenancyId,tenancyId,today))
function assertArrearsOutstanding(cleared: boolean) {
 insist(!cleared,'arrears_inactive','The recorded balance is zero. Review the ledger before taking further collection action.',409)
}
export const arrearsBalanceGuard = (c: Context, tenancyId: string, today: string, trackedOnly = true) =>
 trackedOnly ? guard(c,`NOT (${trackedAndCleared})`,tenancyId,tenancyId,today) : guard(c,`NOT (${noBalance})`,tenancyId,today)

type Aging = ReturnType<typeof ageReceivables>

// A receipt batch must have cleared the due balance using the reductions and entitlement
// changes already recorded at that point. A later correction cannot turn a partial receipt
// into settlement evidence. The current ledger also has to show zero after any reversals.
function settlement(t: Row, aging: Aging, openedAt: string, charges: Row[], receipts: Row[], adjustments: Row[], effects: Row[]) {
 if (aging.balanceCents !== 0) return null
 const dueIds = new Set(aging.charges.map(q => q.chargeId))
 const paid = receipts.filter(r => dueIds.has(r.charge_id) && r.received_date <= aging.asOf)
 const reversals = new Map<string,number>()
 for (const receipt of paid) if (receipt.reversal_of) {
  reversals.set(receipt.reversal_of,(reversals.get(receipt.reversal_of) ?? 0) + receipt.amount_cents)
 }
 const candidates = paid.filter(r => !r.reversal_of && r.created_at >= openedAt && r.amount_cents + (reversals.get(r.id) ?? 0) > 0)
 const batchAt = candidates.map(r => r.created_at as string).sort().at(-1)
 if (!batchAt) return null
 const atReceipt = paid.filter(r => r.created_at <= batchAt)
 // A correction with the same recorded instant cannot prove it preceded the receipt.
 const reductions = adjustments.filter(a => a.at < batchAt)
 const due = effectiveCharges(charges,effects.filter(e => e.created_at < batchAt),aging.asOf,'resident')
 if (ageReceivables(t,due,atReceipt,reductions,aging.asOf).balanceCents !== 0) return null
 if (ageReceivables(t,due,paid,reductions,aging.asOf).balanceCents !== 0) return null
 const sources = candidates.filter(r => r.created_at === batchAt)
 const ids = new Set(sources.map(r => r.id))
 const before = atReceipt.filter(r => !ids.has(r.id) && !ids.has(r.reversal_of))
 if (ageReceivables(t,due,before,reductions,aging.asOf).balanceCents === 0) return null
 return {recordedAt:batchAt,receipts:sources.map(r => ({id:r.id,chargeId:r.charge_id,on:r.received_date,reference:r.reference}))}
}

export function arrearsCase(t: Row, aging: Aging, events: ArrearsEvent[], charges: Row[], receipts: Row[], adjustments: Row[], effects: Row[], canRecord: boolean, asOfToday: boolean) {
 const chargesOnPromise = (event: ArrearsEvent) => {
  const recordedDay = localDate(event.recorded_at,aging.timeZone)
  return charges.filter(charge => charge.due_date <= recordedDay && charge.created_at <= event.recorded_at)
 }
 const history = events.filter(event => localDate(event.recorded_at,aging.timeZone) <= aging.asOf).map(event => {
  if (!event.promised_on || event.promised_on >= aging.asOf) return {...event,missed:false}
  const promisedCharges = chargesOnPromise(event)
  const atDeadline = ageReceivables(t,effectiveCharges(promisedCharges,effects,event.promised_on,'resident'),receipts,adjustments,event.promised_on)
  const met = settlement(t,atDeadline,event.recorded_at,promisedCharges,receipts,adjustments,effects)
  return {...event,missed:!met}
 })
 if (!history.length && !aging.overdueCents) return null
 const dispute = history.findLast(event => event.kind === 'dispute' || event.kind === 'dispute_resolved')
 const promise = history.findLast(event => event.kind === 'promise')
 const settled = history.length ? settlement(t,aging,history[0].recorded_at,charges,receipts,adjustments,effects) : null
 const promisedChargeIds = new Set(promise ? chargesOnPromise(promise).map(q => q.id) : [])
 const promiseOutstanding = aging.charges.some(line => line.outstandingCents > 0 && promisedChargeIds.has(line.chargeId))
 let state = 'review', nextAction = 'Review the balance and contact history. Choose the permitted next step.'
 if (dispute?.kind === 'dispute') {
  state = 'disputed'; nextAction = 'Pause follow-up. Review the disputed charge and record the decision.'
 } else if (settled) {
  state = 'settled'; nextAction = 'Closed by recorded settled receipts.'
 } else if (!aging.balanceCents) {
  state = 'balance_review'; nextAction = 'Review the zero balance. No clearing receipt is recorded for this case.'
 } else if (promiseOutstanding && promise?.missed) {
  state = 'missed'; nextAction = 'Review the missed promise and decide whether to follow up.'
 } else if (promiseOutstanding) {
  state = 'waiting'; nextAction = 'Wait through the promised date and check for a settled receipt.'
 }
 return {state,nextAction,version:history.at(-1)?.version ?? 0,events:history,settled:state === 'settled' ? settled : null,disputeOpen:dispute?.kind === 'dispute',
  promisedOn:promise?.promised_on ?? null,promiseMissed:promise?.missed ?? false,canRecord:canRecord && asOfToday}
}
