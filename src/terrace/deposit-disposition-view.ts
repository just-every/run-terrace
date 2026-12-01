import { escape as e, money, type Row } from './core'
import type { depositDispositionData } from './deposit-dispositions'
import { button, form, hidden } from './view'

type Disposition = NonNullable<Awaited<ReturnType<typeof depositDispositionData>>>
type Review = NonNullable<Disposition['current']>
const usd = (cents: number) => money(cents, 'USD')
const line = (item: Review['items'][number]) =>
 `${e(item.room)} · ${e(item.asset)} · ${usd(item.amountCents)} (${e(item.before)} → ${e(item.after)})<br>${e(item.reason)}`

function reviewSummary(row: Review) {
 const status = {
  stale: 'Review required. The lease, deposit balance or inspection evidence changed.',
  refund_pending: 'Approved amounts · Refund pending',
  disposition_pending: 'Approved amounts · Disposition pending',
  awaiting_approval: 'Awaiting manager approval',
  superseded: 'Superseded by a later review',
 }[row.status]
 return `<p><strong>${status}</strong></p><dl class="side-metrics"><div><dt>Held at review</dt><dd>${usd(row.heldCents)}</dd></div>
  <div><dt>Proposed deductions</dt><dd>${usd(row.heldCents - row.refundCents)}</dd></div>
  <div><dt>Proposed refund</dt><dd>${usd(row.refundCents)}</dd></div></dl>
  ${row.items.length ? `<ul>${row.items.map(item => `<li>${line(item)}</li>`).join('')}</ul>` : '<p>No deductions selected.</p>'}
  ${row.approvedAt ? `<p>Approval recorded ${e(row.approvedAt)}${row.approvalLabel ? ' · ' + e(row.approvalLabel) : ''}.</p>` : ''}`
}

export function depositDispositionSection(t: Row, data: Disposition | null) {
 if (!data) return ''
 const { current, history } = data
 const prepare = data.mayPrepare && data.heldCents > 0
  ? form('deposit.prepare', hidden('basis', data.basis) + hidden('version', data.version) +
   (data.items.length ? `<fieldset><legend>Select supported inspection deductions</legend>${data.items.map(item =>
    `<label><input type="checkbox" name="deduction:${e(item.id)}"${current?.items.some(old => old.id === item.id) ? ' checked' : ''}> ${line(item)}</label>`).join('')}</fieldset>`
    : '<p>No current, supported inspection deductions. A full refund can be proposed.</p>') +
   button(current ? 'Prepare revised disposition' : 'Prepare deposit disposition'), t.id)
  : ''
 return `<section id="deposit-disposition"><h2>Security deposit disposition</h2>
  <p>Open deposit liability <strong>${usd(data.heldCents)}</strong>. <a href="/app?tab=journal&amp;fund=deposit&amp;tenancyId=${e(t.id)}">Open deposit ledger</a></p>
  <p class="muted">Internal review of recorded USD deposits and approved move-out findings. New damage needs matching entry and exit originals. Disputed findings are held. Approval leaves the journal liability open.</p>
  ${data.mayApprove ? `<p><a href="/app?tab=field&amp;tenancy=${e(t.id)}#mobile-inspections">Review inspection evidence and proposals</a></p>` : ''}
  ${current ? reviewSummary(current) : '<p>No disposition prepared.</p>'}
  ${current?.status === 'awaiting_approval' && data.mayApprove ? form('deposit.approve',
   hidden('reviewId', current.id) + hidden('fingerprint', current.fingerprint) + button('Approve exact deposit amounts'), t.id) : ''}
  ${prepare}
  ${history.length ? `<details><summary>Earlier deposit reviews</summary>${history.map(row =>
   `<article><h3>Revision ${row.version}</h3>${reviewSummary(row)}</article>`).join('')}</details>` : ''}
 </section>`
}
