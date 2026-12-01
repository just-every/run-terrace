import {escape as e, money} from './core'
import type {YearEndReview} from './year-end-review'

type Source = YearEndReview['unattributed'][number]

function sourceItem(source: Source) {
 const detail = source.statementId
  ? `<a href="/app?tab=reconcile&amp;statementId=${e(encodeURIComponent(source.statementId))}">Bank statement</a> · Bank date ${e(source.bankDay ?? 'unavailable')} · Match ${e(source.matchId)}`
  : source.kind === 'Journal' ? 'Missing bank reconciliation' : 'Verify against incumbent records'
 const duplicates = source.duplicateJournalIds.length
  ? ` · Duplicate journal IDs ${e(source.duplicateJournalIds.join(', '))}` : ''
 const record = source.kind === 'Journal'
  ? `<a href="/app?tab=journal&amp;from=${e(source.day)}&amp;to=${e(source.day)}#entry-${e(encodeURIComponent(source.id))}">Journal entry</a>`
  : `${e(source.kind)} ${e(source.id)}`
 return `<li>${e(source.day)} · ${e(money(source.cents, 'USD'))} · ${e(source.reference)} · ${record} · ${detail}${duplicates}</li>`
}

export const yearEndReviewLink = '<section><h2>Year-end 1099 review</h2><p>Review prior-year payee totals, W-9 status and reconciliation evidence.</p><a href="/app?tab=1099-review">Open year-end 1099 review</a></section>'

export function yearEndReviewView(review: YearEndReview) {
 const rows = review.rows.map(row => `<tr><th scope="row">${e(row.name)}</th><td>${e(row.kind)}</td><td>${e(row.w9)}</td>
 <td>${e(money(row.reportableCents, review.currency))}</td><td>${e(money(row.reviewCents, review.currency))}</td>
 <td>${e(row.issues.join(' · ') || '—')}</td><td>${row.sources.length
  ? `<details><summary>View sources for ${e(row.name)}</summary><ul>${row.sources.map(sourceItem).join('')}</ul></details>`
  : 'No recorded cash evidence'}</td></tr>`).join('')
 const unattributed = review.unattributed.length
  ? `<h3>Cash evidence without a directory payee</h3><p>Identify the payees for these entries before including them in a total.</p><ul>${review.unattributed.map(sourceItem).join('')}</ul>`
  : ''
 return `<p><a href="/app?tab=properties">Back to Properties</a></p><section><h2>${review.year} payee review</h2>
 <form action="/app" method="get"><input type="hidden" name="tab" value="1099-review"><label>Tax year <input name="year" type="number" min="1000" max="${review.latestYear}" value="${review.year}" required></label> <button type="submit">View year</button></form>
 <p>Reportable review totals use USD owner receipts and vendor payments posted and bank-matched in the selected year. Verify tax classifications, filing thresholds and amounts awaiting review with your accountant before preparing forms.</p>
 <p><a href="/api/1099-review?year=${review.year}&amp;format=csv">Download ${review.year} review (CSV)</a></p>
 ${rows ? `<div class="scroll"><table><thead><tr><th scope="col">Payee</th><th scope="col">Type</th><th scope="col">W-9</th><th scope="col">Reportable review total</th><th scope="col">Amount awaiting review</th><th scope="col">Review flags</th><th scope="col">Sources</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p>No owners or vendors are recorded.</p>'}
 ${unattributed}</section>`
}
