import { escape as e, money, type Row } from './core'
import { usDate } from './format'
import { form, hidden, input, button } from './view'
import { arrearsChannels } from './arrears-followup'
import { localDate } from './zones'

const bucketLabels: [string, string][] = [['current','Current'],['days1to30','1–30 days'],['days31to60','31–60 days'],['days61to90','61–90 days'],['over90','Over 90 days']]
const ledgerLink = (id: string) => `/app?tab=ledger&amp;tenancy=${e(id)}`
const caseLabels: Record<string,string> = {
 review:'Needs review', missed:'Missed promise', waiting:'Waiting for promised payment', disputed:'On hold · disputed charge',
 balance_review:'Zero balance · needs review', settled:'Closed · settled receipt',
}
const eventLabels: Record<string,string> = {
 attempt:'Contact attempt', reply:'Resident reply', promise:'Payment promise', dispute:'Disputed charge', dispute_resolved:'Dispute review',
}

function followupCard(x: Row, asOf: string, filters: Row) {
 const followup = x.followup
 const fields = hidden('version',followup.version) + hidden('asOf',asOf) + hidden('propertyId',filters.propertyId ?? '') + hidden('ownerId',filters.ownerId ?? '') + hidden('reportTenancyId',filters.tenancyId ?? '')
 const record = (kind: string, label: string, reference: string, extra = '') => `<details><summary>${e(label)}</summary>${form('delinquency.record',fields + hidden('kind',kind) + extra + input(reference,'reference','text','','maxlength="500"') + button(label),x.tenancyId,'delinquency')}</details>`
 const forms = []
 if (followup.canRecord && followup.state !== 'settled') {
  if (followup.state !== 'disputed' && x.balanceCents > 0) {
   const channel = `<label>Contact channel<select name="channel" required>${arrearsChannels.map(value => `<option value="${e(value)}">${e(value.replaceAll('_',' '))}</option>`).join('')}</select></label>`
   forms.push(record('attempt','Record contact attempt','Attempt outcome or reference',channel + input('Contact consent reference','consentReference','text','','maxlength="500"')),
    record('promise','Record payment promise','Promise evidence reference',input('Promised payment date','promisedOn','date')))
  }
  forms.push(record('reply','Record resident reply','Reply summary or reference'))
  if (!followup.disputeOpen) forms.push(record('dispute','Record disputed charge','Disputed charge and evidence reference'))
 }
 if (followup.canRecord && followup.disputeOpen) forms.push(record('dispute_resolved','Record dispute decision','Decision and evidence reference'))
 if (x.localToday !== asOf) forms.push(`<p><a href="/app?${e(new URLSearchParams({tab:'delinquency',tenancyId:x.tenancyId,asOf:x.localToday}).toString())}">Open this case for today</a></p>`)
 const promise = followup.promisedOn ? `<p>Promised payment ${usDate(followup.promisedOn)}${followup.promiseMissed ? ' · date passed before recorded resolution' : ''}</p>` : ''
 const receipts = followup.settled ? `<ul>${followup.settled.receipts.map((receipt: Row) => `<li>Settled receipt ${e(receipt.reference)} · ${usDate(receipt.on)} · ${e(receipt.id)}</li>`).join('')}</ul>` : ''
 const history = followup.events.length ? `<details><summary>Follow-up history</summary><ol>${followup.events.map((event: Row) => `<li>${e(event.missed ? 'Missed payment promise' : eventLabels[event.kind])} · ${usDate(localDate(event.recorded_at,x.timeZone))} · ${e(event.reference)}${event.channel ? ` · ${e(event.channel.replaceAll('_',' '))} · Consent ${e(event.consent_reference)}` : ''}${event.promised_on ? ` · due ${usDate(event.promised_on)}` : ''}</li>`).join('')}</ol></details>` : ''
 return `<article class="card"><h4><a href="${ledgerLink(x.tenancyId)}">${e(x.resident)} · ${e(x.property)}${x.unit ? ` · Unit ${e(x.unit)}` : ''}</a></h4><p><strong>${e(caseLabels[followup.state])}</strong> · ${money(x.balanceCents,x.currency)} balance · ${money(x.overdueCents,x.currency)} overdue</p><p>${e(followup.nextAction)}</p>${promise}${receipts}${history}${forms.join('')}</article>`
}

function householdCard(x: Row, asOf: string, canAssign: boolean, filters: Row) {
 const charges = x.charges.map((q: Row) => `<li>Charge ${e(q.chargeId)} · due ${usDate(q.dueDate)} · ${q.ageDays} days · ${money(q.outstandingCents, x.currency)} outstanding of ${money(q.billedCents, x.currency)} billed.<ul>${q.receipts.map((p: Row) => `<li>External receipt ${e(p.id)} · ${usDate(p.date)} · ${money(p.cents, x.currency)} · ${e(p.reference)}</li>`).join('')}${q.reductions.map((a: Row) => `<li>Reduction ${e(a.id)} · ${usDate(a.date)} · ${money(a.cents, x.currency)} · ${e(a.reason)}</li>`).join('')}</ul></li>`).join('')
 const phaSources=x.phaAging.charges.map((q:Row)=>`<li>PHA charge ${e(q.chargeId)} · due ${usDate(q.dueDate)} · revised entitlement ${money(q.billedCents,x.currency)} · unpaid ${money(q.outstandingCents,x.currency)} · credit ${money(q.creditCents,x.currency)}.<ul>${q.receipts.map((r:Row)=>`<li>External PHA receipt ${e(r.id)} · ${usDate(r.date)} · ${money(r.cents,x.currency)} · ${e(r.reference)}</li>`).join('')}</ul></li>`).join('')
 const corrections=(x.payerCorrections??[]).map((r:Row)=>`<li>${e(r.kind)} ${e(r.id)} · effective ${usDate(r.effective_from)} through ${usDate(r.effective_to)} · posted ${usDate(r.posting_day)} · resident ${money(r.resident_delta,x.currency)} · PHA ${money(r.pha_delta,x.currency)} · ${e(r.reference)}${r.notice_version_id?` · <a href="/api/document?id=${e(r.notice_version_id)}">PHA notice</a>`:''}</li>`).join('')
 const owners = x.ownership.map((o: Row) => `<li>${e(o.name)} · ${(o.basisPoints / 100).toFixed(2)}% · effective ${usDate(o.effectiveFrom)} · set ${e(o.setId)} · ${e(o.reference)}</li>`).join('')
 const household = x.household.map((m: Row) => `<li>${e(m.name)} · ${e(m.role.replaceAll('_',' '))} · ${m.liable ? 'liable for the shared lease balance' : 'not liable'} · joined ${usDate(m.joined)}${m.leftOn ? ` · left ${usDate(m.leftOn)}` : ''}</li>`).join('')
 const draftAdvice = x.followup && x.followup.state !== 'review' ? x.followup.nextAction : 'Review current balances and authority before sending externally.'
 const draft = x.approvedDraft ? `<p>Approved unsent draft ${e(x.approvedDraft.proposalId)} · approved ${e(x.approvedDraft.approvedAt)} · follow-up ${usDate(x.approvedDraft.followUpDate)}</p><blockquote>${e(x.approvedDraft.message)}</blockquote><p class="muted">Terrace has not sent this draft. ${e(draftAdvice)}</p>` : '<p>No approved arrears draft recorded by this date.</p>'
 const assignment = x.assignment?.assignedTo ? `<p>Follow-up owner: ${e(x.assignment.name)} · assigned ${e(x.assignment.assignedAt)} · ${e(x.assignment.reference)}</p>` : `<p>Follow-up owner: Unassigned${x.assignment?.reason ? ' · the recorded assignee is no longer eligible' : ''}.</p>`
 const assign = canAssign && x.assignees.length ? form('delinquency.assign', hidden('version',x.assignmentVersion) + hidden('asOf',asOf) + hidden('propertyId',filters.propertyId ?? '') + hidden('ownerId',filters.ownerId ?? '') + `<label>Follow-up owner<select name="assignedTo" required>${x.assignees.map((p: Row) => `<option value="${e(p.id)}"${p.id === x.assignment?.assignedTo ? ' selected' : ''}>${e(p.name)}</option>`).join('')}</select></label>` + input('Assignment reference','reference') + button(x.assignment?.assignedTo ? 'Reassign follow-up' : 'Assign follow-up'), x.tenancyId, 'delinquency') : ''
 return `<article class="card"><h3><a href="${ledgerLink(x.tenancyId)}">${e(x.property)}${x.unit ? ` · Unit ${e(x.unit)}` : ''}</a> · ${e(x.resident)}</h3><p>${money(x.balanceCents,x.currency)} recorded balance · ${money(x.overdueCents,x.currency)} overdue · ${e(x.timeZone)}</p><dl>${bucketLabels.map(([key,label])=>`<dt>${e(label)}</dt><dd>${money(x.buckets[key],x.currency)}</dd>`).join('')}</dl><p>Housing authority balance: ${money(x.phaAging.balanceCents,x.currency)} · overdue ${money(x.phaAging.overdueCents,x.currency)}. PHA credit ${money(x.phaAging.creditCents,x.currency)}; resident credit ${money(x.creditCents,x.currency)}. Excluded from resident arrears.</p><details><summary>Dated housing authority and payer correction sources</summary><ol>${phaSources}</ol><ul>${corrections||'<li>No payer corrections posted by this date.</li>'}</ul></details>${assignment}<p><strong>Next action:</strong> ${e(x.nextAction)}</p>${assign}<details><summary>Household and dated ownership</summary><p>The household shares one balance. Ownership is shown as of ${usDate(asOf)}; amounts above are the full household balance.</p><ul>${household || '<li>No current household member at this date.</li>'}</ul><ul>${owners || '<li>Ownership not recorded at this date.</li>'}</ul></details><details><summary>Dated charge, receipt and reduction sources</summary><ol>${charges || '<li>No charges due by this date.</li>'}</ol></details><details><summary>Approved collection draft</summary>${draft}</details><p class="muted">Manually recorded pending funds: ${money(x.pendingExternalCents??0,x.currency)}. Formal plans, processor returns, notice delivery and historical shared-charge splits are outside the report.</p></article>`
}

/** Reuses the native report form, cards and scrollable tables. */
export function delinquencySection(properties: Row[], owners: Row[], q: Row, r?: Row, canAssign = false) {
 const controls = `<form method="get" action="/app"><input type="hidden" name="tab" value="delinquency"><label>As of<input type="date" name="asOf" value="${e(q.asOf)}" required></label><label>Property<select name="propertyId"><option value="">All properties</option>${properties.map(p => `<option value="${e(p.id)}"${p.id === q.propertyId ? ' selected' : ''}>${e(p.name)}</option>`).join('')}</select></label><label>Owner<select name="ownerId"><option value="">All owners</option>${owners.map(o => `<option value="${e(o.id)}"${o.id === q.ownerId ? ' selected' : ''}>${e(o.name)}</option>`).join('')}</select></label>${q.tenancyId ? hidden('tenancyId',q.tenancyId) : ''}<button type="submit">Run delinquency report</button></form>`
 if (!r) return `<section><h2>Delinquency and collection follow-up</h2><p>Choose a property-local date today or earlier. Aging reconciles recorded household charges, external receipts and reductions; each household is counted once.</p>${controls}</section>`
 const query = new URLSearchParams({ asOf:r.asOf, format:'csv', ...Object.fromEntries(Object.entries(r.filters).filter(([,v])=>v).map(([k,v])=>[k,String(v)])) })
 const totals = r.totals.map((t: Row) => `<article class="card"><h3>${e(t.currency)}</h3><p>${t.households} households · ${money(t.balanceCents,t.currency)} balance · ${money(t.overdueCents,t.currency)} overdue in ${t.overdueHouseholds} households. Resident credit ${money(t.creditCents,t.currency)}. Separate PHA balance ${money(t.phaBalanceCents,t.currency)}, overdue ${money(t.phaOverdueCents,t.currency)} and credit ${money(t.phaCreditCents,t.currency)}.</p><p>${bucketLabels.map(([key,label])=>`${e(label)}: ${money(t.buckets[key],t.currency)}`).join(' · ')}</p></article>`).join('')
 const queueRows = r.rows.filter((x: Row) => x.followup)
 const queue = [
  ['Needs review',['missed','review','balance_review']],
  ['Waiting or on hold',['disputed','waiting']],
  ['Closed',['settled']],
 ].map(([heading,states]) => {
  const cards = queueRows.filter((x: Row) => states.includes(x.followup.state)).map((x: Row) => followupCard(x,r.asOf,r.filters))
  return cards.length ? `<h3>${heading}</h3>${cards.join('')}` : ''
 }).join('')
 return `<section><h2>Delinquency and collection follow-up</h2>${controls}<p>As of ${usDate(r.asOf)} · source snapshot ${e(r.snapshotAt)} · <a href="/api/delinquency?${e(query.toString())}">Download CSV</a></p><p class="muted">Owner filtering selects full household balances using ownership at this date. Amounts are not allocated by ownership share.</p>${totals || '<p>No recorded households match these filters.</p>'}<details><summary>Formulas and coverage</summary>${Object.entries(r.formulas).map(([key,value])=>`<p><strong>${e(key)}:</strong> ${e(value)}</p>`).join('')}<p>${e(r.boundary)}</p><ul>${r.gaps.map((g: Row)=>`<li>${e(g.message)}${g.tenancyId ? ` · tenancy ${e(g.tenancyId)}` : ''}</li>`).join('')}</ul></details></section><section><h2>Arrears follow-up queue</h2>${queue || '<p>No arrears cases in this date and scope.</p>'}</section><section><h2>Households and permitted next actions</h2>${r.rows.map((x: Row)=>householdCard(x,r.asOf,canAssign,r.filters)).join('') || '<p>No households match this date and scope.</p>'}</section>`
}
