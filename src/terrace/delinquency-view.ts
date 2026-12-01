import { escape as e, money, type Row } from './core'
import { usDate } from './format'
import { form, hidden, input, button } from './view'
import { arrearsHoldLabels } from './arrears-case'
import { arrearsInputKeys, arrearsOptionLabels } from './arrears-options'

const bucketLabels: [string, string][] = [['current','Current'],['days1to30','1–30 days'],['days31to60','31–60 days'],['days61to90','61–90 days'],['over90','Over 90 days']]
const ledgerLink = (id: string) => `/app?tab=ledger&amp;tenancy=${e(id)}`
const planLabels: Record<string, string> = {
 awaiting_agreement: 'Awaiting resident agreement', active: 'Active', open: 'Open', overdue: 'Overdue', paid: 'Paid',
}

function paymentPlans(x: Row, asOf: string, filters: Row) {
 const context = hidden('asOf',asOf) + hidden('propertyId',filters.propertyId ?? '') +
  hidden('ownerId',filters.ownerId ?? '') + hidden('reportTenancyId',filters.tenancyId ?? '')
 const fmt = (cents: number) => money(cents,x.currency)
 const plans = x.paymentPlans.map((p: Row) => {
  const agreement = p.agreement
   ? `<p>Resident agreed ${usDate(p.agreement.on)} · ${e(p.agreement.reference)}</p>`
   : x.canRecordPlanAgreement ? form('delinquency.plan.agree',context + hidden('planId',p.id) +
    input('Resident agreement date','agreedOn','date',asOf,`min="${e(p.approvedOn)}" max="${e(asOf)}"`) +
    input('Resident agreement reference','reference','text','','maxlength="500"') + button('Record resident agreement'),x.tenancyId,'delinquency') : ''
  const rows = p.installments.map((i: Row) => `<tr><td>${usDate(i.dueDate)}</td><td>${fmt(i.amountCents)}</td><td>${fmt(i.paidCents)}</td><td>${fmt(i.balanceCents)}</td><td>${e(planLabels[i.status])}${i.missedDeadline ? ' · Missed deadline' : ''}</td></tr>`).join('')
  const charges = p.charges.map((q: Row) => `<li>Charge ${e(q.chargeId)} · ${fmt(q.balanceAtApprovalCents)} outstanding at approval · ${fmt(q.baselineReceiptCents)} in prior net receipts.<ul>${q.receipts.map((r: Row) => `<li>Receipt ${e(r.id)} · ${usDate(r.date)} · ${fmt(r.cents)} · ${e(r.reference)}</li>`).join('')}</ul></li>`).join('')
  return `<div><h5>${e(planLabels[p.status])} · ${fmt(p.balanceCents)} remaining</h5><p>Staff approved ${usDate(p.approvedOn)} · ${e(p.approvalReference)}</p>${agreement}<div class="scroll" tabindex="0" aria-label="Payment plan installments"><table><thead><tr><th scope="col">Due</th><th scope="col">Scheduled</th><th scope="col">Paid</th><th scope="col">Remaining</th><th scope="col">Status</th></tr></thead><tbody>${rows}</tbody></table></div><details><summary>Covered charges and dated plan receipts</summary><ul>${charges}</ul></details></div>`
 }).join('')
 const approve = x.planChargeChoices.length ? `<details><summary>Approve an installment schedule</summary>${form('delinquency.plan.approve',context +
  `<fieldset><legend>Covered charges</legend>${x.planChargeChoices.map((q: Row) => `<label><input type="checkbox" name="cover:${e(q.chargeId)}" value="1"> ${e(q.description)} · due ${usDate(q.dueDate)} · ${fmt(q.outstandingCents)} outstanding</label>`).join('')}</fieldset>` +
  `<label>Installment schedule<textarea name="installments" rows="3" maxlength="4000" required aria-describedby="payment-plan-format-${e(x.tenancyId)}"></textarea></label>` +
  `<p id="payment-plan-format-${e(x.tenancyId)}">Enter one deadline and amount per line in YYYY-MM-DD | amount format. The total must equal the selected balances.</p>` +
  input('Approval reference','reference','text','','maxlength="500"') + button('Approve payment plan'),x.tenancyId,'delinquency')}</details>` : ''
 const today = x.planActionDay && x.planActionDay !== asOf && (x.balanceCents > 0 || plans)
  ? `<p><a href="/app?tab=delinquency&amp;tenancyId=${e(encodeURIComponent(x.tenancyId))}&amp;asOf=${e(x.planActionDay)}">View payment plans on the household’s current date</a></p>` : ''
 return `<section><h4>Rent payment plans</h4>${plans || '<p>No payment plan recorded by this date.</p>'}${approve}${today}</section>`
}

const assumptionFields = (q: Row) => arrearsInputKeys.filter(key => q[key] !== undefined).map(key => hidden(key,q[key])).join('')
const reportFields = (q: Row) => ['asOf','propertyId','ownerId','tenancyId'].filter(key => q[key]).map(key => hidden(key,q[key])).join('')
const optionName = (key: keyof typeof arrearsOptionLabels) => arrearsOptionLabels[key]

function arrearsControls(q: Row) {
 const number = (label: string, key: string, range: string) => input(label,key,'number',q[key] ?? '',range)
 return `<details${q.estimateDate ? ' open' : ''}><summary>Compare arrears options</summary>
 <p>Set one turnover scenario for the households in this report. Terrace uses each household’s dated receipts and its property’s reviewed notice period.</p>
 <form method="get" action="/app">${hidden('tab','delinquency')}${reportFields(q)}
 <div class="form-columns"><div>
 ${number('Vacant days after move-out','vacantDays','min="0" max="365" step="1"')}
 ${number('Additional days from modeled cure to move-out','turnoverLagDays','min="0" max="365" step="1"')}
 ${number('Households expected to cure after notice (%)','noticeCurePercent','min="0" max="100" step="1"')}
 </div><div>
 ${number('Make-ready cost (tenancy currency)','makeReady','min="0" max="1000000" step="0.01"')}
 ${number('Leasing cost (tenancy currency)','leasing','min="0" max="1000000" step="0.01"')}
 ${input('Estimate date','estimateDate','date',q.estimateDate ?? q.asOf,`max="${e(q.asOf)}"`)}
 ${input('Estimate source reference','estimateReference','text',q.estimateReference ?? '','maxlength="300"')}
 </div></div><p>Include zero when you expect no cost or delay.</p>${button('Compare options')}</form></details>`
}

export function arrearsComparisonView(r: Row) {
 if (r.state === 'held') return `<div><h4>Arrears comparison held</h4><ul>${r.gaps.map((s: string) => `<li>${e(s)}</li>`).join('')}</ul></div>`
 const m = (n: number) => money(n,r.currency)
 const options = r.options.map((o: Row) => `<tr><th scope="row">${optionName(o.id)}${r.recommendation === o.id ? ' · Recommended' : ''}</th><td>${m(o.expectedCashCents)}</td><td>${o.expectedVacantDays}</td><td>${m(o.expectedTurnoverCostCents)}</td><td>${m(o.netCashCents)}</td><td>${m(o.expectedLossCents)}</td></tr>`).join('')
 const installments = r.planPayments.map((p: Row) => `<li>${usDate(p.on)} · proposed ${m(p.proposedCents)} · expected ${m(p.expectedCents)}</li>`).join('')
 const packs = r.notices.map((p: Row) => `<li>${e(p.code)} v${e(p.version)}, effective ${usDate(p.packEffectiveFrom)} · ${e(p.calendarDays)} calendar days effective ${usDate(p.effectiveDate)} · ${e(p.citation)}</li>`).join('')
 const evidence = r.history.map((p: Row) => `<li>Charge ${e(p.chargeId)}, due ${usDate(p.dueDate)} · ${m(p.netReceivedCents)} received of ${m(p.billedCents)} after reductions<ul>${p.receipts.map((receipt: Row) => `<li>${usDate(receipt.date)} · ${m(receipt.cents)} · ${e(receipt.reference)}</li>`).join('')}</ul></li>`).join('')
 return `<div><h4>Arrears options</h4><p>Recommended option is ${optionName(r.recommendation)}. Confidence is ${e(r.confidence)}.</p>
 <div class="table-scroll" tabindex="0" role="region" aria-label="Arrears option estimates"><table><caption>Estimates on ${m(r.overdueCents)} of overdue resident charges</caption><thead><tr><th scope="col">Option</th><th scope="col">Expected receipts</th><th scope="col">Expected vacant days</th><th scope="col">Expected turnover cost</th><th scope="col">Expected net cash</th><th scope="col">Expected loss</th></tr></thead><tbody>${options}</tbody></table></div>
 <details><summary>Dated assumptions and payment history</summary>
 <p>Estimate from ${usDate(r.inputs.estimateDate)} · ${e(r.inputs.estimateReference)}. Current recorded rent is ${m(r.rent.cents)} ${e(r.rent.cadence)} (tenancy version ${e(r.rent.tenancyVersion)}).</p>
 <p>Plan receipts use the share collected to date on charges due 30–180 days before the report date (${r.planRecoveryPercent}%). Waiting uses the share collected by day 14 on those same charges (${r.waitRecoveryPercent}%). Review waiting on ${usDate(r.dates.waitUntil)}. The plan and waiting scenarios assume continued occupancy.</p>
 <ul>${installments}</ul>
 <p>The notice estimate assumes ${r.inputs.noticeCurePercent}% pay in full. For the rest, the model uses ${usDate(r.dates.modeledCureDay)} as the modeled cure date, ${usDate(r.dates.assumedMoveOut)} as assumed move-out, and ${usDate(r.dates.assumedReadyOn)} as assumed ready. These dates are for forecasting.</p>
 <p>Turnover assumes ${r.inputs.vacantDays} vacant days costing ${m(r.vacantRentCents)} at recorded rent, ${m(r.inputs.makeReadyCents)} make-ready and ${m(r.inputs.leasingCents)} leasing. The notice option weights those costs and days by the assumed share of households that move out.</p>
 <h5>Notice rule sources</h5><ul>${packs}</ul><h5>Resident receipt history through ${usDate(r.asOf)}</h5><ul>${evidence}</ul>
 </details></div>`
}

function arrearsOptions(x: Row, q: Row, mayPrepare: boolean) {
 const r = x.arrearsComparison
 if (!r) return ''
 const draft = mayPrepare && r.state === 'compared' && r.recommendation !== 'wait' && x.today === q.asOf
  ? form('arrears.prepare',hidden('asOf',q.asOf) + hidden('comparisonRevision',r.revision) + assumptionFields(q) + button('Prepare recommended draft'),x.tenancyId)
  : ''
 return arrearsComparisonView(r) + draft
}

function arrearsHold(x: Row, q: Row, mayHold: boolean) {
 const record = x.arrearsCase
 const note = record ? `<p><strong>${record.label ? 'Arrears case held' : 'Arrears hold cleared'}</strong>${record.label ? ' · ' + e(record.label) : ''} · ${usDate(record.recordedAt)}${record.reference ? ' · ' + e(record.reference) : ''}</p>` : ''
 if (!mayHold || x.today !== q.asOf || !x.overdueCents && !record?.label) return note
 const choices = [...Object.entries(arrearsHoldLabels), ...(record?.label ? [['cleared','Clear hold']] : [])]
 const fields = hidden('version',x.arrearsCaseVersion) + hidden('reportTenancyId',q.tenancyId ?? '')
  + reportFields({...q,tenancyId:null}) + assumptionFields(q)
  + `<label>Case status<select name="state" required>${choices.map(([key,label]) => `<option value="${e(key)}">${e(label)}</option>`).join('')}</select></label>`
  + input('Case evidence reference','reference','text','','maxlength="500"') + button('Save case status')
 return note + `<details><summary>Record or clear an arrears hold</summary>${form('delinquency.hold',fields,x.tenancyId,'delinquency')}</details>`
}

function householdCard(x: Row, q: Row, may: { assign: boolean; hold: boolean; prepare: boolean }) {
 const asOf = q.asOf
 const charges = x.charges.map((q: Row) => `<li>Charge ${e(q.chargeId)} · due ${usDate(q.dueDate)} · ${q.ageDays} days · ${money(q.outstandingCents, x.currency)} outstanding of ${money(q.billedCents, x.currency)} billed.<ul>${q.receipts.map((p: Row) => `<li>External receipt ${e(p.id)} · ${usDate(p.date)} · ${money(p.cents, x.currency)} · ${e(p.reference)}</li>`).join('')}${q.reductions.map((a: Row) => `<li>Reduction ${e(a.id)} · ${usDate(a.date)} · ${money(a.cents, x.currency)} · ${e(a.reason)}</li>`).join('')}</ul></li>`).join('')
 const phaSources=x.phaAging.charges.map((q:Row)=>`<li>PHA charge ${e(q.chargeId)} · due ${usDate(q.dueDate)} · revised entitlement ${money(q.billedCents,x.currency)} · unpaid ${money(q.outstandingCents,x.currency)} · credit ${money(q.creditCents,x.currency)}.<ul>${q.receipts.map((r:Row)=>`<li>External PHA receipt ${e(r.id)} · ${usDate(r.date)} · ${money(r.cents,x.currency)} · ${e(r.reference)}</li>`).join('')}</ul></li>`).join('')
 const corrections=(x.payerCorrections??[]).map((r:Row)=>`<li>${e(r.kind)} ${e(r.id)} · effective ${usDate(r.effective_from)} through ${usDate(r.effective_to)} · posted ${usDate(r.posting_day)} · resident ${money(r.resident_delta,x.currency)} · PHA ${money(r.pha_delta,x.currency)} · ${e(r.reference)}${r.notice_version_id?` · <a href="/api/document?id=${e(r.notice_version_id)}">PHA notice</a>`:''}</li>`).join('')
 const owners = x.ownership.map((o: Row) => `<li>${e(o.name)} · ${(o.basisPoints / 100).toFixed(2)}% · effective ${usDate(o.effectiveFrom)} · set ${e(o.setId)} · ${e(o.reference)}</li>`).join('')
 const household = x.household.map((m: Row) => `<li>${e(m.name)} · ${e(m.role.replaceAll('_',' '))} · ${m.liable ? 'liable for the shared lease balance' : 'not liable'} · joined ${usDate(m.joined)}${m.leftOn ? ` · left ${usDate(m.leftOn)}` : ''}</li>`).join('')
 const draft = x.approvedDraft ? `<p>Approved unsent draft ${e(x.approvedDraft.proposalId)} · approved ${e(x.approvedDraft.approvedAt)} · follow-up ${usDate(x.approvedDraft.followUpDate)}</p><blockquote>${e(x.approvedDraft.message)}</blockquote><p class="muted">Terrace has not sent this draft. Review current balances and authority before sending externally.</p>` : '<p>No approved arrears draft recorded by this date.</p>'
 const assignment = x.assignment?.assignedTo ? `<p>Follow-up owner: ${e(x.assignment.name)} · assigned ${e(x.assignment.assignedAt)} · ${e(x.assignment.reference)}</p>` : `<p>Follow-up owner: Unassigned${x.assignment?.reason ? ' · the recorded assignee is no longer eligible' : ''}.</p>`
 const assign = may.assign && x.assignees.length ? form('delinquency.assign', hidden('version',x.assignmentVersion) + hidden('reportTenancyId',q.tenancyId ?? '') + reportFields({...q,tenancyId:null}) + assumptionFields(q) + `<label>Follow-up owner<select name="assignedTo" required>${x.assignees.map((p: Row) => `<option value="${e(p.id)}"${p.id === x.assignment?.assignedTo ? ' selected' : ''}>${e(p.name)}</option>`).join('')}</select></label>` + input('Assignment reference','reference') + button(x.assignment?.assignedTo ? 'Reassign follow-up' : 'Assign follow-up'), x.tenancyId, 'delinquency') : ''
 return `<article class="card"><h3><a href="${ledgerLink(x.tenancyId)}">${e(x.property)}${x.unit ? ` · Unit ${e(x.unit)}` : ''}</a> · ${e(x.resident)}</h3><p>${money(x.balanceCents,x.currency)} recorded balance · ${money(x.overdueCents,x.currency)} overdue · ${e(x.timeZone)}</p><dl>${bucketLabels.map(([key,label])=>`<dt>${e(label)}</dt><dd>${money(x.buckets[key],x.currency)}</dd>`).join('')}</dl><p>Housing authority balance: ${money(x.phaAging.balanceCents,x.currency)} · overdue ${money(x.phaAging.overdueCents,x.currency)}. PHA credit ${money(x.phaAging.creditCents,x.currency)}; resident credit ${money(x.creditCents,x.currency)}. Excluded from resident arrears.</p><details><summary>Dated housing authority and payer correction sources</summary><ol>${phaSources}</ol><ul>${corrections||'<li>No payer corrections posted by this date.</li>'}</ul></details>${assignment}<p><strong>Next action:</strong> ${e(x.nextAction)}</p>${assign}${arrearsHold(x,q,may.hold)}${arrearsOptions(x,q,may.prepare)}${paymentPlans(x,asOf,q)}<details><summary>Household and dated ownership</summary><p>The household shares one balance. Ownership is shown as of ${usDate(asOf)}; amounts above are the full household balance.</p><ul>${household || '<li>No current household member at this date.</li>'}</ul><ul>${owners || '<li>Ownership not recorded at this date.</li>'}</ul></details><details><summary>Dated charge, receipt and reduction sources</summary><ol>${charges || '<li>No charges due by this date.</li>'}</ol></details><details><summary>Approved collection draft</summary>${draft}</details><p class="muted">Manually recorded pending funds: ${money(x.pendingExternalCents??0,x.currency)}. Processor pending payments, returned ACH, standalone promises, notices delivered, collection outcomes and historical shared-charge splits: not inferred. Recorded external receipts do not prove bank settlement.</p></article>`
}

/** Reuses the native report form, cards and scrollable tables. */
export function delinquencySection(properties: Row[], owners: Row[], q: Row, r: Row, may: { assign: boolean; hold: boolean; prepare: boolean }) {
 const controls = `<form method="get" action="/app"><input type="hidden" name="tab" value="delinquency"><label>As of<input type="date" name="asOf" value="${e(q.asOf)}" required></label><label>Property<select name="propertyId"><option value="">All properties</option>${properties.map(p => `<option value="${e(p.id)}"${p.id === q.propertyId ? ' selected' : ''}>${e(p.name)}</option>`).join('')}</select></label><label>Owner<select name="ownerId"><option value="">All owners</option>${owners.map(o => `<option value="${e(o.id)}"${o.id === q.ownerId ? ' selected' : ''}>${e(o.name)}</option>`).join('')}</select></label>${q.tenancyId ? hidden('tenancyId',q.tenancyId) : ''}<button type="submit">Run delinquency report</button></form>`
 const query = new URLSearchParams({ asOf:r.asOf, format:'csv', ...Object.fromEntries([...Object.entries(r.filters), ...arrearsInputKeys.map(key => [key,q[key]])].filter(([,v])=>v !== undefined && v !== null).map(([k,v])=>[k,String(v)])) })
 const totals = r.totals.map((t: Row) => `<article class="card"><h3>${e(t.currency)}</h3><p>${t.households} households · ${money(t.balanceCents,t.currency)} balance · ${money(t.overdueCents,t.currency)} overdue in ${t.overdueHouseholds} households. Resident credit ${money(t.creditCents,t.currency)}. Separate PHA balance ${money(t.phaBalanceCents,t.currency)}, overdue ${money(t.phaOverdueCents,t.currency)} and credit ${money(t.phaCreditCents,t.currency)}.</p><p>${bucketLabels.map(([key,label])=>`${e(label)}: ${money(t.buckets[key],t.currency)}`).join(' · ')}</p></article>`).join('')
 return `<section><h2>Delinquency and collection follow-up</h2>${controls}${arrearsControls(q)}<p>As of ${usDate(r.asOf)} · source snapshot ${e(r.snapshotAt)} · <a href="/api/delinquency?${e(query.toString())}">Download CSV</a></p><p class="muted">Owner filtering selects full household balances using ownership at this date. Amounts are not allocated by ownership share.</p>${totals || '<p>No recorded households match these filters.</p>'}<details><summary>Formulas and coverage</summary>${Object.entries(r.formulas).map(([key,value])=>`<p><strong>${e(key)}:</strong> ${e(value)}</p>`).join('')}<p>${e(r.boundary)}</p><ul>${r.gaps.map((g: Row)=>`<li>${e(g.message)}${g.tenancyId ? ` · tenancy ${e(g.tenancyId)}` : ''}</li>`).join('')}</ul></details></section><section><h2>Households and permitted next actions</h2>${r.rows.map((x: Row)=>householdCard(x,q,may)).join('') || '<p>No households match this date and scope.</p>'}</section>`
}
