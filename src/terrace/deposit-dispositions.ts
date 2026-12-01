import { all, allow, can, commit, guard, id, insist, sha256, shown, sql, tenancy, tenancyGuard, text, type Context, type Row } from './core'
import { independence } from './dual-control'
import { depositEvidence, depositEvidenceQuery, type DepositFinding } from './field-evidence-inspections'
import { depositJournal, depositJournalQuery } from './journal'
import { localDate } from './zones'

export const DEPOSIT_COMMANDS = ['deposit.prepare', 'deposit.approve']
const fingerprint = (input: unknown) => sha256(new TextEncoder().encode(JSON.stringify(input)))

export const depositReviewOpen = (c: Context, t: Row) =>
 Boolean(t.ended_on && t.ended_on <= localDate(c.now, t.time_zone) && shown(t) === 'USD')

async function inputs(c: Context, t: Row) {
 const [journal, evidence, rows] = await Promise.all([
  depositJournal(c, t.id),
  depositEvidence(c, t.id),
  all(c, 'SELECT * FROM tt_deposit_dispositions WHERE tenancy_id=? ORDER BY version DESC', t.id),
 ])
 const journalValue = journal!.value, evidenceValue = evidence!.value
 const sources: { id: string; cents: number }[] = JSON.parse(journalValue)
 const { items }: { items: DepositFinding[] } = JSON.parse(evidenceValue)
 const heldCents = sources.reduce((total, source) => total + source.cents, 0)
 const basis = await fingerprint([t.version, t.ended_on, journalValue, evidenceValue])
 return { basis, sources, items, heldCents, rows, journalValue, evidenceValue }
}

function review(row: Row, basis: string, superseded = false) {
 const items: DepositFinding[] = JSON.parse(row.items)
 const status = superseded ? 'superseded'
  : row.basis !== basis ? 'stale'
  : !row.approved_at ? 'awaiting_approval'
  : row.refund_cents > 0 ? 'refund_pending' : 'disposition_pending'
 return {
  id: row.id as string, version: row.version as number, fingerprint: row.fingerprint as string,
  heldCents: row.held_cents as number, refundCents: row.refund_cents as number, items,
  preparedAt: row.prepared_at as string, approvedAt: row.approved_at as string | null,
  approvalLabel: row.approval_label as string | null,
  status,
 }
}

export async function depositDispositionData(c: Context, t: Row) {
 if (c.actor.credential || !can(c, 'deposit.read') || !depositReviewOpen(c, t)) return null
 const { basis, sources, items, heldCents, rows } = await inputs(c, t)
 const [latest, ...previous] = rows
 const current = latest ? review(latest, basis) : null
 return {
  basis, sources, items, heldCents, version: current?.version ?? 0, current,
  history: previous.map(row => review(row, basis, true)),
  mayPrepare: can(c, 'deposit.prepare'), mayApprove: can(c, 'deposit.approve'),
 }
}

export async function depositCommand(c: Context, command: string, p: Row) {
 if (!DEPOSIT_COMMANDS.includes(command)) return
 allow(c, command)
 const t = await tenancy(c, p.tenancyId)
 insist(depositReviewOpen(c, t), 'deposit_lease', 'Record the move-out of a confirmed USD tenancy before reviewing its deposit.', 409)
 const data = await inputs(c, t)
 const current = data.rows[0]
 const guards = [
  tenancyGuard(c, t),
  // Number parameters inside the evidence subquery are relative to this standalone guard.
  guard(c, `(${depositEvidenceQuery})=?2`, t.id, data.evidenceValue),
  guard(c, `(${depositJournalQuery})=?`, t.id, data.journalValue),
  guard(c, 'COALESCE((SELECT MAX(version) FROM tt_deposit_dispositions WHERE tenancy_id=?),0)=?', t.id, current?.version ?? 0),
 ]
 if (command === 'deposit.approve') {
  insist(current && current.id === p.reviewId && current.fingerprint === p.fingerprint &&
   current.basis === data.basis && !current.approved_at,
  'deposit_review_changed', 'The deposit review or its source evidence changed. Review the current amounts and prepare a new revision if needed.', 409)
  const independent = await independence(c, command, [current.prepared_by])
  await commit(c, [...guards, ...independent.guards,
   guard(c, 'EXISTS(SELECT 1 FROM tt_deposit_dispositions WHERE id=? AND approved_at IS NULL)', current.id),
   sql(c, 'UPDATE tt_deposit_dispositions SET approved_at=?,approved_by=?,approval_label=? WHERE id=?',
    c.now, c.actor.id, independent.label, current.id),
  ], command, current.id)
  return { tenancyId: t.id, ...review({ ...current, approved_at: c.now, approval_label: independent.label }, data.basis),
   notice: 'Exact deposit amounts approved for internal review. Refund pending and deposit liability open.' }
 }
 insist(p.basis === data.basis && String(p.version) === String(current?.version ?? 0),
  'deposit_review_changed', 'The deposit review changed. Reload the panel before preparing amounts.', 409)
 insist(data.heldCents > 0, 'deposit_balance', 'Record a positive deposit liability before preparing a disposition.', 409)
 const selected = p.proposalIds ?? Object.keys(p).filter(key => key.startsWith('deduction:')).map(key => key.slice(10))
 insist(Array.isArray(selected) && selected.length <= 50 && selected.every(key => typeof key === 'string'),
  'deposit_items', 'Choose up to 50 inspection deduction proposals.')
 const items = data.items.filter(item => selected.includes(item.id))
 const distinctItems = new Set(items.map(item => JSON.stringify([item.itemKey, item.room, item.asset])))
 insist(items.length === selected.length && distinctItems.size === items.length, 'unsupported_deduction',
  'Choose only current, supported and undisputed inspection deductions, once per finding.', 409)
 const deductionCents = items.reduce((total, item) => total + item.amountCents, 0)
 insist(deductionCents <= data.heldCents, 'deposit_balance', 'Deductions cannot exceed the recorded deposit liability.', 409)
 const refundCents = data.heldCents - deductionCents
 const key = id(), version = (current?.version ?? 0) + 1, hash = await fingerprint([data.basis, items, refundCents])
 await commit(c, [...guards, sql(c, `INSERT INTO tt_deposit_dispositions
  (id,tenancy_id,version,basis,fingerprint,held_cents,refund_cents,items,prepared_by,prepared_at)
  VALUES(?,?,?,?,?,?,?,?,?,?)`, key, t.id, version, data.basis, hash, data.heldCents, refundCents, JSON.stringify(items), c.actor.id, c.now)], command, key)
 return { id: key, tenancyId: t.id, version, fingerprint: hash, heldCents: data.heldCents, refundCents, items,
  status: 'awaiting_approval', notice: 'Deposit disposition saved for manager review.' }
}
