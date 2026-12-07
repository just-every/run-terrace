import branding from '../branding.json'
import {VENDOR_INVOICE_DECLARATION} from './portal-vendor-invoices'
import {APPOINTMENT_PROPOSAL_DECLARATION} from './portal-vendor-proposals'
import {QUOTE_DECLARATION} from './quote-requests'
import {COMPLETION_PHOTO_DECLARATION} from './portal-vendor-completion'
// ROLE-002: the portal pages. Plain server-rendered documents on the app theme; each page shows one person's own records.
import { fontHead } from '../base/font-head'
import { escape as e, money, type Row } from './core'
import { usDate } from './format'
import {monthlyStatementDetails,publicationVersions} from './owner-publication-view'
import type { ownerOccupancy, ownerRepairUpdates } from './portal-data'

type RepairUpdate = Awaited<ReturnType<typeof ownerRepairUpdates>>[number]

const styles = ['shell', 'controls', 'content', 'pages'].map(n => `<link rel="stylesheet" href="/app/${n}.css">`).join('')
const form = (action: string, body: string) => `<form method="post" action="${action}">${body}</form>`
export function shell(title: string, body: string, person?: Row) {
 const nav = person ? `<nav class="app-nav" aria-label="Portal">${person.can_threads?'<a href="/portal/threads">Conversations</a> ':''}<a href="/portal">Home</a></nav><form method="post" action="/portal/signout" class="person"><span class="person-name">${e(person.display_name)}</span> <button type="submit" class="secondary">Sign out</button></form>` : ''
 const enhancement = person ? '<script type="module" src="/app/form-accessibility.js"></script>' : ''
 return `<!doctype html><html lang="en" class="terrace-app terrace-portal"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)} · ${e(branding.name)} portal</title><link rel="icon" href="/brand/mark.svg">${fontHead}<link rel="stylesheet" href="/rer-theme.css">${styles}${enhancement}</head><body><a class="skip-link" href="#content">Skip to content</a><header class="app-header"><a class="app-brand" href="/portal"><img src="/brand/mark.svg" alt="" width="36" height="24"><span data-rer-name>${e(branding.name)}</span></a>${nav}</header><main id="content" tabindex="-1" aria-labelledby="page-heading"><div class="title-row"><div><h1 id="page-heading">${e(title)}<span class="dot" aria-hidden="true">.</span></h1></div></div>${body}</main></body></html>`
}
export const signinPage = (note = '') => shell('Sign in', `${note ? `<div role="status" class="notice">${e(note)}</div>` : ''}<section><p>Enter the email address your property manager invited. If it has portal access, a one-time sign-in link is sent to it.</p>${form('/portal/signin', '<label>Email<input type="email" name="email" required autocomplete="email"></label><button type="submit">Send sign-in link</button>')}</section>`)
export const acceptPage = (token: string) => shell('Open your portal', `<section><p>Continue to open your ${e(branding.name)} portal in this browser. The link works once.</p>${form('/portal/accept', `<input type="hidden" name="token" value="${e(token)}"><button type="submit">Continue</button>`)}</section>`)
export const failurePage = (message: string) => shell('Link not valid', `<section><p>${e(message)}</p><p><a href="/portal/signin">Request a new sign-in link</a></p></section>`)

export function homePage(person: Row, grants: Row[]) {
 const items = grants.map(g => g.tenancy_id ? `<li><a href="/portal/lease?tenancy=${encodeURIComponent(g.tenancy_id)}">${g.access === 'delegate' ? 'Delegated account' : 'Lease account'}: ${e(g.label)}</a></li>` : g.owner_id ? `<li><a href="/portal/owner">Owned properties and statements</a></li>` : `<li><a href="/portal/work">Assigned work and invoices</a></li>`).join('')
 return shell('Your portal', `<section><p>Signed in as ${e(person.email)}. You see only the records below.</p>${items ? `<ul>${items}</ul>` : '<p class="empty">Nothing is shared with you right now.</p>'}</section>`, {...person,can_threads:grants.some(g=>['resident','delegate','owner','vendor'].includes(g.access))})
}
export function leasePage(person: Row, d: Row, revoked = false) {
 const t = d.tenancy, cur = d.currency
 const shared = d.delegates ? `<section><h2>Delegated contacts</h2><p>People you allowed to see this account's balance and charges.</p>${d.delegates.length ? `<ul>${d.delegates.map((x: Row) => `<li>${e(x.name)} ${form('/portal/delegate/revoke', `<input type="hidden" name="grantId" value="${e(x.grantId)}"><button type="submit" class="secondary">Revoke access</button>`)}</li>`).join('')}</ul>` : '<p class="empty">Nobody else sees this account.</p>'}</section>` : ''
 const charges = d.charges.map((q: Row) => `<tr><td data-label="Due">${usDate(q.dueDate)}</td><td data-label="Description">${e(q.description)}</td><td data-label="Amount">${money(q.amountCents, cur)}</td><td data-label="Balance">${money(q.balanceCents, cur)}</td></tr>`).join('')
 const pha=d.housingAuthority?`<section><h2>Separate housing authority balance</h2><p>Housing authority balance: <strong>${money(d.housingAuthority.balanceCents,cur)}</strong>; PHA credit: ${money(d.housingAuthority.creditCents,cur)}. This is not resident debt and never becomes a resident late fee.</p><ul>${d.housingAuthority.charges.map((q:Row)=>`<li>${usDate(q.dueDate)} · ${e(q.payer)} · revised portion ${money(q.amountCents,cur)} · unpaid ${money(q.balanceCents,cur)}</li>`).join('')}</ul></section>`:''
 const deposit=d.securityDeposit
 const depositDue=deposit?.remainingCents==null?'':`<p>Remaining security deposit due <strong>${money(deposit.remainingCents,'USD')}</strong></p>`
 const depositReceipts=deposit?.receipts.length?`<h3>Security deposit receipts</h3><ul>${deposit.receipts.map((r:Row)=>
  `<li>${usDate(r.date)} · ${money(r.amountCents,'USD')}${r.reversedOn?` · Reversed ${usDate(r.reversedOn)}, not counted`:''} · <a href="${e(r.url)}">View receipt</a></li>`).join('')}</ul>`:''
 const depositEntries=d.deposits?.filter((entry:Row)=>!entry.issuedReceipt&&!entry.reversedReceipt)??[]
 const otherDeposits=depositEntries.length?`<ul>${depositEntries.map((p:Row)=>`<li>${usDate(p.date)} · ${money(p.amountCents,cur)}</li>`).join('')}</ul>`:''
 const account=d.access==='resident'?`<section><h2>Pending payments</h2><p>Pending ${money(d.pendingCents,cur)} · unapplied credit ${money(d.creditCents,cur)}. Pending funds do not reduce your balance.</p><ul>${d.pending.map((p:Row)=>`<li>${usDate(p.initiatedOn)} · ${e(p.method)} · ${money(p.amountCents,cur)} pending</li>`).join('')}</ul></section><section><h2>Deposits</h2><p>Recorded deposit balance: <strong>${money(d.depositCents,cur)}</strong>. This records external custody, not bank verification.</p>${depositDue}${depositReceipts}${otherDeposits}</section><section><h2>Lease documents</h2>${d.documents.length?`<ul>${d.documents.map((f:Row)=>`<li>${e(f.title)} · <a href="${e(f.url)}">Download ${e(f.name)}</a></li>`).join('')}</ul>`:'<p>No lease originals have been shared.</p>'}</section><section><h2>Household obligations</h2><p>The itemized lease charges above are the household account obligations. Private guarantor and screening records are not shared here.</p><a href="/portal/settings?tenancyId=${e(t.id)}">Contact Settings</a></section>`:''
 const receipts = (d.receipts ?? []).map((r: Row) => `<tr><td>${usDate(r.date)}</td><td>${money(r.amountCents, cur)}</td><td>${r.amountCents>0?`<a href="${e(r.url)}">Download receipt (PDF)</a>`:''}</td></tr>`).join('')
 return shell(t.address, `${revoked ? '<div role="status" class="notice">Access revoked. That person’s open sessions have ended.</div>' : ''}<section><h2>Balance</h2><p><strong>${money(d.balanceCents, cur)}</strong>${d.arrearsCents > 0 ? ` · ${money(d.arrearsCents, cur)} past due` : ''}</p>${t.startDate ? `<p>Lease ${usDate(t.startDate)} to ${usDate(t.endDate)}${t.unit ? ` · Unit ${e(t.unit)}` : ''}</p>` : ''}<p><a href="/portal/statement?tenancyId=${encodeURIComponent(t.id)}">Download statement (CSV)</a></p>${d.access==='resident'?`<p><a href="/portal/card?tenancy=${e(t.id)}">Pay by card</a></p><form method="get" action="/portal/statement"><input type="hidden" name="tenancyId" value="${e(t.id)}"><label>Statement month<input type="month" name="month" required></label><button>View monthly statement</button></form>`:''}</section><section><h2>Charges</h2><div class="table-scroll" style="overflow-x:auto"><table class="resident-charges"><thead><tr><th scope="col">Due</th><th>Description</th><th>Amount</th><th>Balance</th></tr></thead><tbody>${charges || '<tr><td colspan="4">No charges.</td></tr>'}</tbody></table></div></section>${pha}${account}${d.receipts ? `<section><h2>Recorded payments</h2><div class="table-scroll" tabindex="0" aria-label="Recorded payments"><table><thead><tr><th>Date</th><th>Amount</th><th>Receipt</th></tr></thead><tbody>${receipts || '<tr><td colspan="3">No payments recorded.</td></tr>'}</tbody></table></div><p class="muted">${e(d.boundary)}</p></section>` : ''}${d.access === 'resident' ? `<section><h2>Repairs</h2><a href="/portal/repairs?tenancy=${e(t.id)}">Request a repair and track your reports</a></section>` : ''}${shared}`, person)
}
export function depositReceiptPage(person:Row,receipt:Row) {
 return shell('Security deposit receipt',`<section><dl>
  <dt>Receipt number</dt><dd>${e(receipt.id)}</dd>
  <dt>Resident</dt><dd>${e(receipt.resident)}</dd>
  <dt>Rental address</dt><dd>${e(receipt.address)}</dd>
  <dt>Date received</dt><dd>${usDate(receipt.date)}</dd>
  <dt>Amount received</dt><dd>${money(receipt.amountCents,'USD')}</dd>
  ${receipt.reversedOn?`<dt>Reversed</dt><dd>${usDate(receipt.reversedOn)}</dd>`:''}
 </dl><p>${receipt.reversedOn?'Management reversed this recorded installment. It no longer counts toward your security deposit.':'This acknowledges the security deposit installment recorded by management as received outside Terrace.'}</p></section>`,person)
}
type OwnerOccupancy = Awaited<ReturnType<typeof ownerOccupancy>>

function occupancySection(properties: Row[], occupancy: OwnerOccupancy) {
 if (!properties.length) return ''
 const options = properties.map(p => `<option value="${e(p.id)}"${p.id === occupancy?.propertyId ? ' selected' : ''}>${e(p.name)} · ${e(p.address)}</option>`).join('')
 const filters = `<form method="get" action="/portal/owner"><label><span id="occupancy-property-label">Property</span><select name="propertyId" aria-labelledby="occupancy-property-label" required>${options}</select></label><label>As of date<input type="date" name="asOf" value="${e(occupancy?.asOf)}" required></label><button type="submit">View occupancy and rent</button></form>`
 if (!occupancy) return `<section><h2>Occupancy and rent</h2><p>Choose a date within one of your ownership periods above.</p>${filters}</section>`
 const rows = occupancy.units.map(u => {
  const state = u.state === 'occupied' ? 'Occupied' : 'Vacant'
  const rent = u.contractRentCents === null || u.currency === null ? '—' : `${money(u.contractRentCents, u.currency)} · ${e(u.cadence)}`
  const collections = u.collections.map(x => money(x.cents, x.currency)).join(' · ') || '—'
  return `<tr><th scope="row">${e(u.unit)}</th><td>${state}</td><td>${rent}</td><td>${collections}</td></tr>`
 }).join('')
 const property = properties.find(p => p.id === occupancy.propertyId)
 const period = `${usDate(occupancy.collectionFrom)} through ${usDate(occupancy.asOf)}`
 const table = rows ? `<div class="table-scroll" tabindex="0" aria-label="Unit occupancy and rent" style="overflow-x:auto"><table><thead><tr><th scope="col">Unit</th><th scope="col">Occupancy</th><th scope="col">Contracted rent</th><th scope="col">Your share of recorded collections</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="empty">No units are recorded for this property.</p>'
 return `<section><h2>Occupancy and rent</h2>${filters}<h3>${e(property?.name)} · ${usDate(occupancy.asOf)}</h3><p>Your share on this date is ${(occupancy.shareBp / 100).toFixed(2)}%. Collections cover ${period} and include amounts allocated to you. Recorded collections do not confirm bank settlement.</p>${table}</section>`
}

export function ownerPage(person: Row, d: Row, from: string, to: string, publications: Row[], occupancy: OwnerOccupancy) {
 const props = d.properties.map((p: Row) => `<article><h3>${e(p.name)}</h3><p>${e(p.address)}</p><ul>${p.periods.map((x: Row) => `<li>${usDate(x.from)} to ${x.to ? usDate(x.to) : 'now'} · ${(x.shareBp / 100).toFixed(2)}% share</li>`).join('')}</ul>${p.payerBalances?`<h4>Separate payer balances</h4><p>Your resident receivable: ${money(p.payerBalances.residentCents,'USD')}; your PHA receivable: ${money(p.payerBalances.phaCents,'USD')}; combined: ${money(p.payerBalances.totalCents,'USD')}.</p><p>${e(p.payerBalances.boundary)}</p>`:''}</article>`).join('')
 const repairs = d.repairUpdates.map((r: RepairUpdate) => `<li><a href="${e(r.url)}">${e(r.property)} · Unit ${e(r.unit)} · ${e(r.title)}</a> · ${money(r.approvedCostCents,'USD')}</li>`).join('')
 return shell('Your properties', `<section><h2>Properties and ownership periods</h2>${props || '<p class="empty">You hold no property share right now.</p>'}</section>${occupancySection(d.properties, occupancy)}
 <section><h2>Repair updates</h2>${repairs ? `<ul>${repairs}</ul>` : '<p>No completed repairs with approved invoices.</p>'}</section>
 <section><h2>Published monthly statements</h2>${publications.length?publicationVersions(publications):'<p>No monthly statements have been published for you.</p>'}</section>
 <section><h2>Allocation statement</h2><form method="get" action="/portal/owner-statement"><label>From<input type="date" name="from" value="${e(from)}" required></label><label>To<input type="date" name="to" value="${e(to)}" required></label><button type="submit">View statement</button><button type="submit" name="format" value="csv" class="secondary">Download CSV</button></form></section>`, person)
}
export function monthlyOwnerStatementPage(person:Row,s:Row){
 const state=s.version===s.latestVersion?'Current version':`Superseded by version ${s.latestVersion}`
 const name=`Version ${s.version} · ${state} · Published ${usDate(s.publishedAt)}`
 return shell('Monthly owner statement',`<section><p><a href="/portal/owner">Back to your properties</a></p>
 <p>${e(name)}</p><p><a href="/portal/owner-statement?month=${e(s.month)}&amp;version=${s.version}&amp;format=csv">Download statement CSV</a></p>
 ${s.history.length>1?publicationVersions(s.history,s.version):''}</section>${monthlyStatementDetails(s,s.invoices,true)}`,person)
}
export function ownerRepairPage(person: Row, repair: RepairUpdate) {
 const periods = repair.statements.map(s => `<li><a href="${e(s.url)}">${usDate(s.from)} to ${usDate(s.to)} statement</a> · your expense ${money(s.ownerCostCents,'USD')}</li>`).join('')
 const photos = repair.photos.map(p => `<figure><a href="${e(p.url)}"><img src="${e(p.url)}" alt="${e(p.label)}" loading="lazy" style="max-width:100%;max-height:24rem"></a><figcaption>${e(p.label)}</figcaption></figure>`).join('')
 const resolution = repair.resolution === 'closed' ? 'Closed by staff' : 'Resident confirmation recorded by staff'
 return shell(repair.title, `<section><p><a href="/portal/owner">Back to your properties</a></p><h2>${e(repair.property)} · Unit ${e(repair.unit)}</h2><p>${resolution} · work completed ${usDate(repair.completedDate)}</p><p>${e(repair.summary)}</p><p>Approved invoice cost <strong>${money(repair.approvedCostCents,'USD')}</strong></p><h3>Statement periods</h3><ul>${periods}</ul></section><section><h2>Completion photos</h2>${photos || '<p>No completion photos recorded.</p>'}</section>`, person)
}
export function statementPage(person: Row, s: Row) {
 const rows = s.rows.map((r: Row) => `<tr><td>${usDate(r.date)}</td><td>${e(r.property)}</td><td>${e(r.address)}</td><td>${money(r.allocatedCents, r.currency === 'unconfirmed' ? 'USD' : r.currency)}</td><td>${money(r.netCents, r.currency === 'unconfirmed' ? 'USD' : r.currency)}</td></tr>`).join('')
 const expenses=(s.expenses??[]).map((x:Row)=>`<li id="expense-${e(x.id)}">${usDate(x.day)} · ${e(x.property)} · invoice ${e(x.invoice_number)} · your approved expense ${money(x.amount_cents,'USD')}</li>`).join('')
 const invoices=(s.invoices??[]).map((i:Row)=>`<li>Invoice ${e(i.invoiceNumber)} · ${usDate(i.day)}${i.files.map((f:Row)=>` · <a href="${e(f.url)}">Download ${e(f.name)}</a>`).join('')}</li>`).join('')
 const fees=(s.fees??[]).map((f:Row)=>`<li>${usDate(f.date)} · ${e(f.property)} · ${e(f.kind)} · ${money(f.amountCents,'USD')} · tax ${money(f.taxCents,'USD')}</li>`).join('')
 const reserves=(s.reserves??[]).map((r:Row)=>`<li>${e(r.property)} · ${usDate(r.from)} to ${usDate(r.to)} · your reserve requirement ${money(r.ownerReserveCents,'USD')}</li>`).join('')
 const details=`<section><h2>Approved expenses</h2>${expenses?`<ul>${expenses}</ul>`:'<p>No approved expenses in this period.</p>'}<p>Approved bills are unpaid obligations. No payment is claimed.</p><h3>Source invoices</h3>${invoices?`<ul>${invoices}</ul>`:'<p>No source originals available.</p>'}<p>Originals shared with other beneficiaries stay with staff for review.</p></section><section><h2>Fees and reserve requirements</h2>${fees?`<ul>${fees}</ul>`:'<p>No recorded fees in this period.</p>'}${reserves?`<ul>${reserves}</ul>`:''}</section>`
 return shell('Statement', `<section><p>${usDate(s.from)} to ${usDate(s.to)} · only periods you owned</p><div class="table-scroll" style="overflow-x:auto"><table style="min-width:48rem"><thead><tr><th>Received</th><th>Property</th><th>Tenancy</th><th>Your share</th><th>Net of fee</th></tr></thead><tbody>${rows || '<tr><td colspan="5">Nothing was allocated to you in this period.</td></tr>'}</tbody></table></div><p class="muted">${e(s.boundary)}</p></section>${s.invoices===undefined?'':details}`, person)
}
function quoteRequests(requests: Row[]) {
 const cards = requests.map(r => {
  const q = r.quote
  const response = q ? `<p role="status">Quote submitted for staff review.</p><p>${e(q.scope)} · available ${usDate(q.availableDate)} · ${money(q.amountCents,q.currency)} plus ${money(q.taxCents,q.currency)} tax · ${money(q.totalCents,q.currency)} total</p>` : form('/portal/quote',
   `<input type="hidden" name="requestId" value="${e(r.id)}"><label>Quoted scope<textarea name="scope" maxlength="2000" required></textarea></label>` +
   '<label>Available from<input type="date" name="availableDate" required></label>' +
   `<label>Price before tax (${e(r.currency)})<input type="number" name="amount" min="0.01" step="0.01" required></label>` +
   '<label>Tax<input type="number" name="tax" min="0" step="0.01" value="0" required></label>' +
   `<label><input type="checkbox" name="consent" value="yes" required> ${e(QUOTE_DECLARATION)}</label><button>Submit quote</button>`)
  return `<li><p>${e(r.scope)}</p>${response}</li>`
 }).join('')
 return `<section id="quote-requests"><h2>Quote requests</h2>${cards ? `<ul>${cards}</ul>` : '<p class="empty">You have no open quote requests.</p>'}</section>`
}

export function workPage(person: Row, d: Row) {
 const jobs = d.jobs.map((j: Row) => {
  const photoPairs=d.completionPhotos.filter((p:Row)=>p.jobId===j.id).map((p:Row)=>`<li><p>Submitted for staff review · ${usDate(p.recordedAt)}</p><ul><li><a href="${e(p.before.url)}">Download before photo</a> · ${e(p.before.name)}</li><li><a href="${e(p.after.url)}">Download after photo</a> · ${e(p.after.name)}</li></ul></li>`).join('')
  const completionPhotos=`<details id="completion-photos-${e(j.id)}"${photoPairs?' open':''}><summary>Completion photos</summary>${photoPairs?`<ul>${photoPairs}</ul>`:''}<form method="post" action="/portal/completion-photos" enctype="multipart/form-data"><input type="hidden" name="jobId" value="${e(j.id)}"><input type="hidden" name="version" value="${e(j.version)}"><p>Choose the original before and after photos (JPEG or PNG, up to 5 MB each).</p><label>Before photo<input type="file" name="before" accept="image/jpeg,image/png" required></label><label>After photo<input type="file" name="after" accept="image/jpeg,image/png" required></label><label><input type="checkbox" name="consent" value="yes" required> ${e(COMPLETION_PHOTO_DECLARATION)}</label><button>Submit photos for review</button></form></details>`
  const appointments=d.appointments.filter((a:Row)=>a.job_id===j.id).map((a:Row)=>{
   const time=(iso:string)=>new Intl.DateTimeFormat('en-US',{timeZone:a.time_zone,dateStyle:'medium',timeStyle:'short'}).format(new Date(iso))
   const window=`${time(a.starts_at)} to ${time(a.ends_at)} (${a.time_zone})`
   return `<div><h4>Appointment</h4><p>${e(window)}</p><p role="status">Appointment: ${e(a.state)}${a.vendor_confirmed_at?' · vendor confirmed':''}</p>${['proposed','confirmed'].includes(a.state)?form('/portal/appointment-response',`<input type="hidden" name="appointmentId" value="${e(a.id)}"><input type="hidden" name="version" value="${e(a.version)}"><label>Response reason<input name="reference" required maxlength="1000"></label><label><input type="checkbox" name="consent" value="yes" required> I confirm this response to the displayed appointment.</label>${!a.vendor_confirmed_at?'<button name="outcome" value="confirmed">Confirm appointment</button> ':''}<button name="outcome" value="cancelled" class="secondary">Cancel appointment</button><p>Staff arrange any new window and resident permission. No notification is sent.</p>`):''}</div>`
  }).join('')
  const availability=`<details><summary>Propose an appointment</summary><p>Property time zone: ${e(j.timeZone)}. Include the local UTC offset in each time.</p>${form('/portal/appointment-proposal',`<input type="hidden" name="jobId" value="${e(j.id)}"><input type="hidden" name="version" value="${e(j.version)}"><label>Proposed start<input name="startsAt" placeholder="2026-11-02T09:00-08:00" required maxlength="32"></label><label>Proposed end<input name="endsAt" placeholder="2026-11-02T11:00-08:00" required maxlength="32"></label><label>Proposal reason<input name="reason" required maxlength="1000"></label><label><input type="checkbox" name="consent" value="yes" required> ${e(APPOINTMENT_PROPOSAL_DECLARATION)}</label><button>Submit availability</button>`)}</details>`
  const proposals=(d.appointmentProposals??[]).filter((p:Row)=>p.job_id===j.id).map((p:Row)=>`<p>Proposed availability: ${e(p.starts_at)} to ${e(p.ends_at)} (${e(p.time_zone)}) · ${e(p.reason)} · awaiting staff booking and resident permission</p>`).join('')
  const estimates=d.estimates.filter((q:Row)=>q.job_id===j.id).map((q:Row)=>`<li>${e(q.scope)} · available ${usDate(q.available_date)} · ${money(q.amount_cents+q.tax_cents,q.currency)} · submitted for staff review</li>`).join('')
  const estimate=`<h4>Your estimates</h4>${estimates?`<ul>${estimates}</ul>`:''}${j.state==='approved'?`<details><summary>Submit an estimate</summary>${form('/portal/estimate',`<input type="hidden" name="jobId" value="${e(j.id)}"><input type="hidden" name="version" value="${e(j.version)}"><label>Estimated scope<textarea name="scope" maxlength="2000" required></textarea></label><label>Available from<input type="date" name="availableDate" required></label><label>Amount before tax<input name="amount" inputmode="decimal" required></label><label>Tax<input name="tax" inputmode="decimal" value="0" required></label><label><input type="checkbox" name="consent" value="yes" required> I submit this estimate for staff review only. It does not authorize work or change approved spend.</label><button>Submit estimate</button>`)}</details>`:''}`
  const invoice=`<details><summary>Submit an invoice</summary><p>Original and entered amounts go to staff review for this work’s property. Staff review expense coding, allocation and approval before a payable exists.</p><form method="post" action="/portal/invoice" enctype="multipart/form-data"><input type="hidden" name="jobId" value="${e(j.id)}"><input type="hidden" name="version" value="${e(j.version)}"><label>Invoice number<input name="invoiceNumber" required maxlength="100"></label><label>Invoice date<input name="date" type="date" required></label><label>Invoice description<input name="description" required maxlength="500"></label><label>Invoice amount before tax<input name="amount" type="number" min="0.01" step="0.01" required></label><label>Invoice tax<input name="tax" type="number" min="0" step="0.01" value="0" required></label><label>Original invoice<input name="original" type="file" accept="application/pdf,image/jpeg,image/png,message/rfc822" required></label><label><input type="checkbox" name="consent" value="yes" required> ${e(VENDOR_INVOICE_DECLARATION)}</label><button>Submit invoice for review</button></form></details>`
  const response=d.responses.find((r:Row)=>r.job_id===j.id&&r.job_version===j.version)
  const action=response?`<p role="status">Your response: ${e(response.outcome)}. Staff arrange the next step.</p>`:form('/portal/work-response',`<input type="hidden" name="jobId" value="${e(j.id)}"><input type="hidden" name="version" value="${e(j.version)}"><label><input type="checkbox" name="consent" value="yes" required> I confirm this is my response to this exact approved work.</label><button type="submit" name="outcome" value="accepted">Accept work</button> <button type="submit" name="outcome" value="declined" class="secondary">Decline work</button>`)
  return `<li><h3>${e(j.title)}</h3><p>${e(j.address)} · due ${usDate(j.dueDate)} · ${e(j.state === 'sent' ? 'sent to you' : 'approved')} · estimate ${money(j.estimateCents, 'USD')}</p>${j.scope?`<p>${e(j.scope)}</p>`:''}${j.checklist.length?`<ul>${j.checklist.map((task:string)=>`<li>${e(task)}</li>`).join('')}</ul>`:''}${action}${proposals}${availability}${appointments}${estimate}${completionPhotos}${invoice}</li>`
 }).join('')
 const invoices = d.invoices.map((i: Row) => `<li>${e(i.invoiceNumber)} · ${usDate(i.day)}${i.totalCents === null ? '' : ' · ' + money(i.totalCents, 'USD')} · ${e(i.payment)}${i.files.map((f: Row) => ` · <a href="${e(f.url)}">${e(f.name)}</a>`).join('')}</li>`).join('')
 return shell('Your work', `${quoteRequests(d.quoteRequests)}<section><h2>Assigned work</h2>${jobs ? `<ul>${jobs}</ul>` : '<p class="empty">No work is assigned to you.</p>'}</section><section><h2>Your invoices</h2>${invoices ? `<ul>${invoices}</ul>` : '<p class="empty">No invoices recorded.</p>'}</section>`, person)
}
