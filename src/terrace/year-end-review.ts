import {can, insist, type Context} from './core'
import {ownerTaxPayees} from './owners'
import {taxBalanceForwards, taxCash} from './reconcile-data'
import {redactSensitive} from './sensitive-metadata'
import {vendorTaxPayees} from './vendors'
import {DEFAULT_ZONE, localDate} from './zones'

export function canReview1099(c: Context) {
 const staff = c.actor.staff
 return !!c.session && !c.actor.credential && (c.actor.role === 'owner' ||
  (!!staff?.all && ['bookkeeper', 'accountant'].includes(staff.role) && can(c, 'reconcile.read')))
}

type Cash = Awaited<ReturnType<typeof taxCash>>[number]
type PayeeKind = 'Owner' | 'Vendor'
type Source = {
 kind: 'Journal' | 'Imported balance'
 id: string
 day: string
 propertyId: string | null
 reference: string
 cents: number
 statementId: string | null
 matchId: string | null
 bankDay: string | null
 duplicateJournalIds: string[]
}
type PayeeReview = {
 kind: PayeeKind
 id: string
 name: string
 w9: string
 eligible1099: number | null
 sources: Source[]
}

// Identical manual postings can be duplicate evidence, but distinct matched
// postings each account for real bank movement (including allocations in a batch).
function uniqueVendorCash(entries: Cash[]) {
 const byEvidence = new Map<string, Cash[]>()
 for (const entry of entries) {
  const key = JSON.stringify([entry.vendorId, entry.propertyId, entry.ownerId,
   entry.originalDay ?? entry.day, (entry.originalReference ?? entry.reference).trim(),
   Math.abs(entry.cents)])
  const group = byEvidence.get(key) ?? []
  group.push(entry)
  byEvidence.set(key, group)
 }
 return [...byEvidence.values()].flatMap(group => {
  const originals = group.filter(entry => !entry.originalId)
  const corrections = group.filter(entry => entry.originalId)
  const matched = group.filter(entry => entry.matchId)
  const reversed = new Set(corrections.map(entry => entry.originalId))
  const matchedReversals = new Set(matched.map(entry => entry.originalId))
  const primary = matched[0] ?? originals.find(entry => !reversed.has(entry.journalId)) ?? originals[0] ?? group[0]
  const kept = new Set([...matched, primary].map(entry => entry.journalId))
  for (const original of originals) {
   if (matchedReversals.has(original.journalId)) kept.add(original.journalId)
  }
  for (const correction of corrections) {
   if (correction.originalId && kept.has(correction.originalId)) kept.add(correction.journalId)
  }
  const duplicateJournalIds = group.filter(entry => !kept.has(entry.journalId)).map(entry => entry.journalId)
  return group.filter(entry => kept.has(entry.journalId)).map(entry => ({
   entry, duplicateJournalIds: entry === primary ? duplicateJournalIds : [],
  }))
 })
}

export async function yearEndReview(c: Context, requestedYear: string | null) {
 insist(canReview1099(c), 'forbidden', 'This review requires the owner or an accounting role with access to every portfolio.', 403)
 const currentYear = Number(localDate(c.now, c.zone ?? DEFAULT_ZONE).slice(0, 4))
 const year = requestedYear === null ? currentYear - 1 : Number(requestedYear)
 insist(requestedYear === null || (/^[1-9]\d{3}$/.test(requestedYear) && year < currentYear),
  'invalid_year', 'Choose a completed four-digit tax year.')
 const from = `${year}-01-01`, through = `${year}-12-31`
 const [owners, vendors, cash, forwards] = await Promise.all([
  ownerTaxPayees(c), vendorTaxPayees(c), taxCash(c, from, through), taxBalanceForwards(c, year),
 ])
 const rows: PayeeReview[] = [
  ...owners.map(payee => ({...payee, kind: 'Owner' as const, eligible1099: null, sources: []})),
  ...vendors.map(payee => ({...payee, kind: 'Vendor' as const, sources: []})),
 ]
 const byPayee = new Map(rows.map(row => [`${row.kind}:${row.id}`, row]))
 const unattributed: Source[] = []
 const add = (kind: PayeeKind, id: string | null, source: Source) => {
  const payee = byPayee.get(`${kind}:${id}`)
  if (payee) payee.sources.push(source)
  else unattributed.push(source)
 }
 const ownerCash = cash.filter(entry => !entry.vendorId).map(entry => ({entry, duplicateJournalIds: []}))
 const vendorCash = uniqueVendorCash(cash.filter(entry => entry.vendorId))
 for (const {entry, duplicateJournalIds} of [...ownerCash, ...vendorCash]) {
  add(entry.vendorId ? 'Vendor' : 'Owner', entry.vendorId ?? entry.ownerId, {
   kind: 'Journal', id: entry.journalId, day: entry.day, propertyId: entry.propertyId,
   reference: redactSensitive(entry.reference), cents: entry.vendorId ? -entry.cents : entry.cents,
   statementId: entry.statementId, matchId: entry.matchId, bankDay: entry.bankDay, duplicateJournalIds,
  })
 }
 for (const forward of forwards) {
  add(forward.vendorId ? 'Vendor' : 'Owner', forward.vendorId ?? forward.ownerId, {
   kind: 'Imported balance', id: forward.id, day: forward.day, propertyId: forward.propertyId,
   reference: redactSensitive(forward.reference), cents: forward.cents,
   statementId: null, matchId: null, bankDay: null, duplicateJournalIds: [],
  })
 }
 return {year, latestYear: currentYear - 1, from, through, currency: 'USD', unattributed, rows: rows.map(row => {
  const {sources} = row
  const inYear = (source: Source) => source.bankDay?.startsWith(`${year}-`)
  const issues = []
  if (row.w9 !== 'received') issues.push('W-9 not received')
  if (sources.some(source => source.kind === 'Journal' && !source.bankDay)) issues.push('Missing bank reconciliation')
  if (sources.some(source => source.bankDay && !inYear(source))) issues.push('Bank activity in a different year')
  if (sources.some(source => source.kind === 'Imported balance')) issues.push('Verify imported balance and cutover coverage')
  if (sources.some(source => source.duplicateJournalIds.length)) issues.push('Duplicate journal evidence counted once')
  if (row.eligible1099 === 0) issues.push('Vendor recorded as ineligible. Confirm classification.')
  const reportableCents = row.eligible1099 === 0 ? 0 : sources.reduce((sum, source) => sum + (inYear(source) ? source.cents : 0), 0)
  const reviewCents = sources.reduce((sum, source) => sum + source.cents, 0) - reportableCents
  return {...row, name: redactSensitive(row.name), reportableCents, reviewCents, issues}
 })}
}

export type YearEndReview = Awaited<ReturnType<typeof yearEndReview>>

export function yearEndReviewTable(review: YearEndReview) {
 return [[
  'Tax year', 'Payee type', 'Payee ID', 'Payee name', 'W-9 status',
  'Reportable review total (USD cents)', 'Amount awaiting review (USD cents)', 'Review flags', 'Source evidence',
 ], ...review.rows.map(row => [
  review.year, row.kind, row.id, row.name, row.w9, row.reportableCents, row.reviewCents,
  row.issues.join(' | '), JSON.stringify(row.sources),
 ])]
}
