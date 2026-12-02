import {localDate} from './zones'
import {residentDepositSummary} from './deposits'
import {residentDocuments} from './resident-account'
import {externalFundsAsOf} from './payments'
import {ownerPayerBalances} from './hap-portal'
import {repairCompletionPhoto,repairCompletionPhotos} from './completions'
import {repairRows} from './owner-repair-sources'
import {vendorAppointmentProposals} from './portal-vendor-proposals'
import {vendorCompletionPhotos} from './portal-vendor-completion'
import {vendorAppointments,vendorEstimates,vendorResponses} from './portal-vendor'
// ROLE-002: what each kind of portal person may read. Every function takes the one record a live grant names and projects
// only that record's fields: no owner contact, screening, bank, trust or other household data is ever selected.
import { all, date, one, shown, text, type Context, type Row } from './core'
import { ledgerData } from './ledger'
import { ownerJournalUnitCollections, ownerPropertyShareSets, ownerReceiptShare, ownerStatement, recordedPropertyReceipts, sharesOn } from './owners'
import { propertyUnitRent } from './rent-roll'

const day = (v: string) => new Date(Date.parse(v + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10)

export async function residentData(c: Context, grant: Row) {
 const t = await one(c, 'SELECT t.id,t.address,t.start_date,t.end_date,t.ended_on,u.identifier AS unit,p.name AS property,p.time_zone AS property_zone FROM tt_tenancies t LEFT JOIN tt_units u ON u.id=t.unit_id LEFT JOIN tt_properties p ON p.id=u.property_id WHERE t.id=? AND t.erased_at IS NULL', grant.tenancy_id)
 if (!t) return null
 const l = await ledgerData(c, t.id), delegate = grant.access === 'delegate'
 const deposits=delegate?[]:await all(c,`SELECT CASE WHEN source_kind IN ('deposit_receipt','deposit_receipt_reversal') THEN source_id ELSE id END AS receipt_id,
  day,source_kind,SUM(credit_cents-debit_cents) AS amount_cents FROM tt_journal_lines
  WHERE tenancy_id=? AND fund='deposit' AND account='deposit_liability'
  GROUP BY source_kind,receipt_id,day,CASE WHEN source_kind NOT IN ('deposit_receipt','deposit_receipt_reversal') THEN position END
  ORDER BY day,receipt_id,MIN(position)`,t.id)
 const funds=delegate?null:await externalFundsAsOf(c,t.id,l.today)
 return {
  access: grant.access, tenancy: delegate ? { id: t.id, address: t.address } : { id: t.id, address: t.address, unit: t.unit ?? null, property: t.property ?? null, startDate: t.start_date, endDate: t.end_date, endedOn: t.ended_on ?? null },
  currency: l.currency, balanceCents: l.balanceCents, arrearsCents: l.arrearsCents,
  charges: l.charges.map(q => ({ id: q.id, dueDate: q.due_date, description: q.description, amountCents: q.amount_cents, balanceCents: q.balance_cents })),
  boundary: delegate?'Shared charges and balance only.':'Recorded payments are not proof of bank settlement. Hosted card payments require a verified provider event.',
  ...(delegate ? {} : {
   housingAuthority:l.hapCharges.length?{balanceCents:l.hapBalanceCents,creditCents:l.hapCreditCents,charges:l.hapCharges.map(q=>({id:q.id,dueDate:q.due_date,payer:q.payer,amountCents:q.effective_amount_cents,balanceCents:q.balance_cents}))}:null,
   payerCorrections:l.hapEffects.map(x=>({id:x.id,kind:x.kind,residentDeltaCents:x.resident_delta,phaDeltaCents:x.pha_delta,postingDay:x.posting_day,effectiveFrom:x.effective_from,effectiveTo:x.effective_to})),
   pending:funds!.pending, pendingCents:funds!.pendingCents, creditCents:funds!.creditCents,
   securityDeposit:await residentDepositSummary(c,t.id,t.property_zone?localDate(c.now,t.property_zone):l.today,t.start_date,l.currency),
   deposits:deposits.map(r=>({id:r.receipt_id,date:r.day,amountCents:r.amount_cents,...(r.source_kind==='deposit_receipt'?{issuedReceipt:true}:r.source_kind==='deposit_receipt_reversal'?{reversedReceipt:true}:{})})),depositCents:deposits.reduce((n,r)=>n+r.amount_cents,0),
   documents:await residentDocuments(c,grant),
   obligations:l.charges.map(q=>({chargeId:q.id,dueDate:q.due_date,description:q.description,amountCents:q.amount_cents,balanceCents:q.balance_cents})),
   receipts: l.receipts.map(r => ({ id:r.id,date: r.received_date, amountCents: r.amount_cents,url:'/portal/receipt?tenancyId='+encodeURIComponent(t.id)+'&id='+encodeURIComponent(r.id) })),
   adjustments: l.adjustments.map(a => ({ date: a.at.slice(0, 10), amountCents: a.amount_cents })),
   delegates: (await all(c, "SELECT g.id,i.display_name FROM tt_portal_grants g JOIN tt_portal_identities i ON i.id=g.identity_id WHERE g.tenancy_id=? AND g.access='delegate' AND g.revoked_at IS NULL ORDER BY g.granted_at,g.id", t.id)).map(r => ({ grantId: r.id as string, name: r.display_name as string })),
  }),
 }
}
const cell = (v: unknown) => '"' + String(v ?? '').replaceAll('"', '""').replace(/^[=+@-]/, "'$&") + '"'
export function residentCsv(d: NonNullable<Awaited<ReturnType<typeof residentData>>>) {
 const rows: unknown[][] = [['Terrace account statement', d.tenancy.address], ['Currency', d.currency], ['Date', 'Kind', 'Description', 'Amount'],
  ...d.charges.map(q => [q.dueDate, 'Charge', q.description, (q.amountCents / 100).toFixed(2)]), ...(d.receipts ?? []).map(r => [r.date, 'Recorded payment', '', (r.amountCents / 100).toFixed(2)]), ...(d.adjustments ?? []).map(a => [a.date, 'Charge reduction', '', (a.amountCents / 100).toFixed(2)]),
  ...(d.payerCorrections??[]).map(x=>[x.postingDay,'Reviewed payer correction',x.effectiveFrom+' through '+x.effectiveTo,(x.residentDeltaCents/100).toFixed(2)]),['Resident balance', '', '', (d.balanceCents / 100).toFixed(2)],...(d.housingAuthority?[['Separate PHA balance','','',(d.housingAuthority.balanceCents/100).toFixed(2)],['PHA credit','','',(d.housingAuthority.creditCents/100).toFixed(2)]]:[]),[d.boundary]]
 return rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

/** The properties an owner holds a share of and, for each, the dated periods they owned it. Other owners' names and shares are never read. */
export async function ownerData(c: Context, ownerId: string) {
 const mine = await all(c, 'SELECT s.id AS set_id,s.property_id,s.effective_from,h.share_bp FROM tt_ownership_shares h JOIN tt_ownership_sets s ON s.id=h.set_id WHERE h.owner_id=?', ownerId)
 const ids = [...new Set(mine.map(m => m.property_id))]
 if (!ids.length) return { properties: [] }
 const marks = ids.map(() => '?').join(','), props = await all(c, `SELECT id,name,address FROM tt_properties WHERE id IN (${marks}) ORDER BY name`, ...ids)
 const sets = await all(c, `SELECT id,property_id,effective_from FROM tt_ownership_sets WHERE property_id IN (${marks}) ORDER BY property_id,effective_from`, ...ids)
 const properties=await Promise.all(props.map(async p => {
  const list = sets.filter(s => s.property_id === p.id)
  return { id: p.id, name: p.name, address: p.address,payerBalances:await ownerPayerBalances(c,ownerId,p.id), periods: list.flatMap((s, i) => { const m = mine.find(x => x.set_id === s.id); return m ? [{ from: s.effective_from, to: list[i + 1] ? day(list[i + 1].effective_from) : null, shareBp: m.share_bp }] : [] }) }
 }));return {properties}
}

export async function ownerOccupancy(c: Context, ownerId: string, propertyValue: unknown, dateValue: unknown) {
 const propertyId = text(propertyValue, 'Property', 100), asOf = date(dateValue, 'As of date')
 const ownership = await ownerPropertyShareSets(c, propertyId, asOf, ownerId)
 const share = sharesOn(ownership, asOf)?.shares.find((s: Row) => s.owner_id === ownerId)
 if (!share) return null
 const collectionFrom = asOf.slice(0, 7) + '-01'
 const [units, receipts, journalCollections] = await Promise.all([
  propertyUnitRent(c, propertyId, asOf),
  recordedPropertyReceipts(c, propertyId, collectionFrom, asOf),
  ownerJournalUnitCollections(c, ownerId, propertyId, collectionFrom, asOf),
 ])
 const byUnit = new Map<string, Map<string, number>>()
 const add = (unitId: string, currency: string, cents: number) => {
  const totals = byUnit.get(unitId) ?? new Map<string, number>()
  totals.set(currency, (totals.get(currency) ?? 0) + cents)
  byUnit.set(unitId, totals)
 }
 for (const receipt of receipts) {
  if (receipt.refund_id) continue
  const allocation = ownerReceiptShare(ownership, receipt, ownerId)
  if (allocation) add(receipt.unit_id, shown(receipt), allocation.cents)
 }
 for (const collection of journalCollections) add(collection.unit_id, 'USD', collection.cents)
 return { propertyId, asOf, shareBp: share.share_bp as number, collectionFrom,
  units: units.map(({ unitId, ...unit }) => ({
   ...unit, collections: Array.from(byUnit.get(unitId) ?? [], ([currency, cents]) => ({ currency, cents })),
  })) }
}

export async function ownerPeriodStatement(c: Context, ownerId: string, from: unknown, to: unknown, propertyId?: string) {
 const s = await ownerStatement(c, ownerId, from, to, propertyId)
 return { owner: { id: s.owner.id, name: s.owner.name }, from: s.from, to: s.to, rows: s.rows, totals: s.totals, reserves: s.reserves, fees: s.fees, expenses: s.expenses, cash: s.cash, boundary: s.boundary }
}

/** Resolve from native records so reopening a job or revising its bill withdraws the affected evidence. */
export async function ownerRepairUpdates(c: Context, ownerId: string, jobId?: string) {
 const byJob = new Map<string, Row[]>()
 for (const row of await repairRows(c, ownerId, jobId)) {
  const rows = byJob.get(row.id) ?? []
  rows.push(row)
  byJob.set(row.id, rows)
 }
 return [...byJob.values()].map(repairUpdate)
}

export function repairUpdate(invoices: Row[]) {
  const [completion] = invoices
  const periods = new Map<string, { from: string; to: string; url: string; ownerCostCents: number }>()
  for (const invoice of invoices) {
   const from = invoice.period_from, to = invoice.period_to
   const period = periods.get(from) ?? { from, to, url: `/portal/owner-statement?from=${from}&to=${to}#expense-${encodeURIComponent(invoice.expense_id)}`, ownerCostCents: 0 }
   period.ownerCostCents += invoice.amount_cents
   periods.set(from, period)
  }
  const url = '/portal/owner-repair?id=' + encodeURIComponent(completion.id)
  return {
   id: completion.id, url, property: completion.property, unit: completion.unit, title: completion.title,
   summary: completion.summary, completedDate: completion.completed_date, resolution: completion.resolution,
   approvedCostCents: invoices.reduce((sum, invoice) => sum + invoice.property_cents, 0),
   statements: [...periods.values()],
   photos: repairCompletionPhotos(completion).map(photo => ({ label: photo.label, url: '/portal/owner-repair-photo?id=' + encodeURIComponent(completion.id) + '&photo=' + encodeURIComponent(photo.id) })),
  }
}

export async function ownerRepairPhoto(c: Context, ownerId: string, jobId: string, photoId: string) {
 const [repair] = await repairRows(c, ownerId, jobId)
 return repair ? repairCompletionPhoto(c, repair, photoId) : null
}

// A payee correction must not give the new supplier any files retained under the former supplier.
const vendorInvoiceFiles=`FROM tt_bill_attachments a
 JOIN tt_bills b ON b.id=a.bill_id
 JOIN tt_bill_revisions r ON r.bill_id=a.bill_id AND r.version=a.version
 WHERE b.vendor_id=? AND json_extract(r.terms,'$.vendorId')=b.vendor_id`

/** Approved or sent work currently assigned to the vendor, and the vendor's own bills with their original files. */
export async function vendorData(c: Context, vendorId: string) {
 const jobs = await all(c, "SELECT j.id,j.version,j.title,j.scope,j.checklist,j.state,j.due_date,j.estimate_cents,j.trade,t.address,t.time_zone FROM tt_maintenance_jobs j JOIN tt_tenancies t ON t.id=j.tenancy_id WHERE j.vendor_id=? AND j.state IN ('approved','sent') AND t.erased_at IS NULL ORDER BY j.due_date,j.id", vendorId)
 const bills = await all(c, 'SELECT b.id,b.invoice_number,b.day,b.state,b.version,(SELECT terms FROM tt_bill_revisions r WHERE r.bill_id=b.id AND r.version=b.version) AS terms FROM tt_bills b WHERE b.vendor_id=? ORDER BY b.day DESC,b.id', vendorId)
 const files = await all(c, `SELECT a.id,a.bill_id,a.name,a.type,a.sha256 ${vendorInvoiceFiles} ORDER BY a.recorded_at`, vendorId)
 return {
  completionPhotos:await vendorCompletionPhotos(c,vendorId),
  appointmentProposals:await vendorAppointmentProposals(c,vendorId),
  responses: await vendorResponses(c,vendorId),
  appointments: await vendorAppointments(c,vendorId),
  estimates: await vendorEstimates(c,vendorId),
  jobs: jobs.map(j => ({ id: j.id, version:j.version, title: j.title, scope:j.scope, checklist:JSON.parse(j.checklist), state: j.state, trade: j.trade, dueDate: j.due_date, estimateCents: j.estimate_cents, address: j.address,timeZone:j.time_zone })),
  invoices: bills.map(b => ({ id: b.id, invoiceNumber: b.invoice_number, day: b.day, totalCents: b.terms ? JSON.parse(b.terms).totalCents ?? null : null, payment: b.state === 'payable' ? 'Approved as payable. Terrace makes no payment; the payer records it elsewhere.' : 'Awaiting approval', files: files.filter(f => f.bill_id === b.id).map(f => ({ id: f.id, name: f.name, type: f.type, sha256: f.sha256, url: '/portal/invoice-file?id=' + f.id })) })),
 }
}
export async function invoiceFile(c: Context, vendorId: string, fileId: string) {
 return one(c, `SELECT a.name,a.type,a.bytes,a.sha256 ${vendorInvoiceFiles} AND a.id=?`, vendorId, fileId)
}
