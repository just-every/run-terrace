// REPORT-003 extends the existing property report controls, cards and scrollable tables.
import { escape as e, money, type Row } from './core'
import { leaseFields } from './lease-draft-input'
import { button, form, hidden, input } from './view'
import { usDate } from './format'

const percent = (n: number | null) => n === null ? 'Not measurable' : `${n.toFixed(2)}%`
const amount = (n: number | null) => n === null ? 'Not measurable' : money(n, 'USD')
const link = (id: string) => `/app?tab=tenancy&amp;tenancy=${e(id)}`
function unitCard(u: Row) {
 const spells = u.vacancySpells.map((v: Row) => `<li>${usDate(v.windowFrom)} to ${usDate(v.windowTo)}: ${v.daysInWindow} vacant days in this window. ${v.nextTenancyId ? `<a href="${link(v.nextTenancyId)}">Next lease</a> recorded ${v.leaseRecordedOn ? usDate(v.leaseRecordedOn) : 'not recorded by this window end'}; move-in ${usDate(v.nextMoveIn)}; ${v.daysToLease === null ? 'unknown number of' : v.daysToLease} days to record the lease${v.preleased ? ' (pre-leased)' : ''}. Signature status is unknown.` : 'No next lease recorded.'}</li>`).join('')
 const leases = u.tenancies.map((t: Row) => `<li><a href="${link(t.tenancyId)}">Lease</a>: ${usDate(t.startDate)} to ${usDate(t.occupiedTo)}; recorded ${e(t.createdAt)}.</li>`).join('')
 const receipts = u.receipts.map((r: Row) => `<li>${usDate(r.date)} · ${amount(r.amountCents)} · ${e(r.reference)} · receipt ${e(r.receiptId)} / charge ${e(r.chargeId)}</li>`).join('')
 const ready = u.turnovers.map((t: Row) => `<li>Make-ready ${e(t.turnoverId)}: ${t.availableOn ? `recorded available ${usDate(t.availableOn)}` : 'not confirmed ready'}; planned ${usDate(t.forecastReadyDate)} (forecast).</li>`).join('')
 const listing = u.listingStatus === 'not_recorded' ? 'Listing not recorded (LEASE-001); freshness unknown.' :
  u.listingStatus === 'withdrawn' ? 'Own-site listing withdrawn.' :
   `Own-site listing published ${e(u.listingLastPublishedAt)} · ${u.listingDaysSincePublished} days since publication at window end.`
 const publication = u.listingEvents.map((v: Row) => `<li>${usDate(v.date)} · Own site · ${e(v.status)}${v.reason ? ' · ' + e(v.reason.replaceAll('_', ' ')) : ' · ' + amount(v.rentCents) + ' per month'} · event ${e(v.publicationId)}</li>`).join('')
 return `<article class="card"><h3>${e(u.property)} · Unit ${e(u.identifier)}</h3><p>${e(u.timeZone)} · ${u.rentable ? `${u.occupiedDays} occupied / ${u.rentableDays} rentable unit-days · ${u.vacantDays} vacant · occupancy ${percent(u.occupancyPercent)}` : 'Not rentable; excluded from occupancy denominator'}</p><p>Estimated market potential ${amount(u.potentialRentCents)} · recorded rent receipts ${amount(u.rentReceiptsCents)} · economic vacancy ${percent(u.economicVacancyPercent)} · coverage ${e(u.economicCoverage.replaceAll('_', ' '))}</p><p class="muted">Current market rent is an assumption, not historical rent or a forecast of collection. Recorded receipts are external records, not bank settlements. ${listing}</p><details><summary>Dated unit sources</summary><h4>Vacancy intervals</h4><ol>${spells || '<li>No vacancy in this window.</li>'}</ol><h4>Leases</h4><ol>${leases || '<li>No recorded lease.</li>'}</ol><h4>Recorded rent receipts</h4><ol>${receipts || '<li>No classified rent receipt in this window.</li>'}</ol><h4>Make-ready</h4><ol>${ready || '<li>No make-ready board recorded.</li>'}</ol><h4>Own-site publication</h4><ol>${publication || '<li>No publication event in this window.</li>'}</ol></details></article>`
}
function funnelCard(f: Row) {
 const drills = f.prospects?.map((p: Row) => `<li>Prospect ${e(p.prospectId)} · enquiry ${usDate(p.createdOn)} · ${e(p.stage)}<ol>${p.events.map((v: Row) => `<li>${usDate(v.date)} · ${e(v.stage)} · ${e(v.reference)} · event ${e(v.eventId)}</li>`).join('')}</ol></li>`).join('')
 return `<article class="card"><h3>${e(f.source.replaceAll('_', ' '))}</h3><p>${f.leads} leads · ${f.showing} shown · ${f.applied} applied · ${f.leased} leased · conversion ${percent(f.conversionPercent)}</p><p>Showing → application drop-off: ${e(f.showingToApplicationDropoff)} (${percent(f.showingToApplicationDropoffPercent)}) · application → lease drop-off: ${e(f.applicationToLeaseDropoff)} (${percent(f.applicationToLeaseDropoffPercent)})</p>${drills ? `<details><summary>Dated prospect sources</summary><ol>${drills}</ol></details>` : '<p class="muted">Prospect source details require access to prospects.</p>'}</article>`
}
export function leasingSection(properties: Row[], q: Row, r?: Row) {
 const form = `<form method="get" action="/app"><input type="hidden" name="tab" value="leasing-report"><label>From<input type="date" name="from" value="${e(q.from)}" required></label><label>To<input type="date" name="to" value="${e(q.to)}" required></label><label>Property<select name="propertyId"><option value="">All properties</option>${properties.map(p => `<option value="${e(p.id)}"${p.id === q.propertyId ? ' selected' : ''}>${e(p.name)}</option>`).join('')}</select></label><button type="submit">Run leasing report</button></form>`
 if (!r) return `<section><h2>Leasing performance</h2><p>Choose an inclusive property-local date window ending today or earlier. Drill occupancy, vacancy, enquiries and recorded renewals back to their sources.</p>${form}</section>`
 const s = r.summary
 const renewals = r.renewals.map((x: Row) => `<li><a href="${link(x.tenancyId)}">Lease ending ${usDate(x.leaseEnd)}</a> · ${e(x.status)}${x.approvedOn ? ` · approved ${usDate(x.approvedOn)}` : ''}${x.proposalId ? ` · proposal ${e(x.proposalId)}` : ''}</li>`).join('')
 return `<section><h2>Leasing performance</h2>${form}<p>${usDate(r.from)} to ${usDate(r.to)} · source snapshot ${e(r.asOf)}</p><p>${s.occupiedDays} occupied / ${s.rentableDays} rentable unit-days · occupancy ${percent(s.occupancyPercent)} · ${s.vacantDays} vacant unit-days</p><p>Economic vacancy ${percent(s.economicVacancyPercent)} · estimated market potential ${amount(s.potentialRentCents)} less recorded external rent receipts ${amount(s.rentReceiptsCents)} · coverage ${e(s.economicCoverage.replaceAll('_', ' '))} (${s.economicUnits} units included, ${s.economicExcludedUnits} excluded)</p><details><summary>Formulas and coverage</summary>${Object.entries(r.formulas).map(([k,v]) => `<p><strong>${e(k)}</strong>: ${e(v)}</p>`).join('')}${r.gaps.length ? `<h3>Source gaps</h3><ul>${r.gaps.map((g: Row) => `<li>${e(g.code)}: ${e(g.message ?? g.reason ?? JSON.stringify(g))}</li>`).join('')}</ul>` : ''}</details></section><section><h2>Vacancy and occupancy sources</h2>${r.units.map(unitCard).join('') || '<p>No units match this window.</p>'}</section><section><h2>Lead sources and conversion</h2><p>First-contact attribution; reviewed merged leads count once. Outcomes are dated staff records.</p>${r.funnel.map(funnelCard).join('') || '<p>No eligible enquiries in this window.</p>'}</section><section><h2>Renewal retention</h2><p>${s.renewalAccepted} accepted recorded renewals / ${s.renewalCohort} lease ends · ${percent(s.renewalRetentionPercent)}</p><p class="muted">Recorded approved terms are not delivered offers or verified signatures. Campaign execution is LEASE-012.</p><ol>${renewals || '<li>No lease ends in this window.</li>'}</ol></section>`
}

const termNames:Row = {unit:'Unit',startDate:'Lease start',endDate:'Lease end',monthlyRent:'Monthly rent',deposit:'Security deposit',petDetails:'Pet details'}
const draftPath = (appId:string) => '/app?tab=lease-drafts&applicationId='+encodeURIComponent(appId)
const select = (label:string,name:string,options:Row[],value:string) =>
 `<label>${e(label)}<select name="${e(name)}" required><option value="">Choose ${e(label.toLowerCase())}</option>${options.map(o =>
  `<option value="${e(o.id)}"${o.id===value?' selected':''}>${e(o.label)}</option>`).join('')}</select></label>`
const confirm = (value:string,label:string) =>
 `<label><input type="checkbox" name="consent" value="${e(value)}" required> ${e(label)}</label>`
const wording = (label:string,name:string,required=false,value='',limit=16000) =>
 `<label>${e(label)}<textarea name="${e(name)}" rows="5" maxlength="${limit}"${required?' required':''}>${e(value)}</textarea></label>`
const gaps = (reasons:string[]) => reasons.length ? `<ul>${reasons.map(reason => `<li>${e(reason)}</li>`).join('')}</ul>` : ''
const postDraft = (command:string,body:string,d:Row) => form(command,hidden('propertyId',d.property.id)+
 (d.app ? hidden('applicationId',d.app.id) : '')+body,'','lease-drafts')

function templateForm(d:Row) {
 const previous = d.latestWording
 const addenda = [...new Set(['pet',...d.requiredAddenda,...Object.keys(previous?.addenda ?? {})])]
 return `<details><summary>Publish reviewed lease wording</summary>
 <p>Paste plain text with the merge fields ${leaseFields.map(k => `<code>{{${k}}}</code>`).join(', ')}.
 Use <code>{{petDetails}}</code> in pet wording. Required disclosures are taken from the property’s active packs.</p>
 ${postDraft('lease.template.publish',hidden('baseVersion',d.templates[0]?.version ?? 0)
 +input('Template title','title','text',previous?.title)
 +wording('Lease wording','body',true,previous?.body)
 +addenda.map(key => wording(`${key} addendum wording`,`addendum:${key}`,false,previous?.addenda[key])).join('')
 +input('Wording reviewer','reviewer')+input('Wording review reference','reference')
 +confirm('PUBLISH REVIEWED TEMPLATE','I confirm this exact wording has been reviewed.')+button('Publish template version'),d)}</details>`
}

function prepareDraft(d:Row) {
 if (!d.roster) return '<p>Every adult must submit their application before you can prepare a draft.</p>'
 const templates = d.templates.filter((t:Row) => t.applicable)
 if (!templates.length || !d.units.length) return '<p>Set up a reviewed template for this jurisdiction and a rentable unit at this property.</p>'
 const latest = d.drafts[0], prior = latest?.snapshot.terms
 const templateId = latest?.template_id ?? templates[0]?.id
 const decimal = (cents:number|undefined) => cents === undefined ? '' : (cents/100).toFixed(2)
 return `<section><h2>${latest ? 'Prepare revised terms' : 'Prepare a lease draft'}</h2>
 <p>Review the <a href="/app?tab=applications#application-${e(d.app.id)}">submitted application</a> before confirming the signer roster.</p>
 <ul>${d.roster.roster.map((a:Row) => `<li>${e(a.name)} · submitted revision ${e(a.version)}</li>`).join('')}</ul>
 ${postDraft('lease.draft.prepare',hidden('baseRevision',latest?.revision ?? 0)+hidden('rosterRevision',d.roster.revision)
 +select('Reviewed template','templateId',templates.map((t:Row) => ({id:t.id,label:`${t.title} · v${t.version}`})),templateId)
 +select('Unit','unitId',d.units.map((u:Row) => ({id:u.id,label:u.identifier})),prior?.unitId)
 +input('Lease start','startDate','date',prior?.startDate)+input('Lease end','endDate','date',prior?.endDate)
 +input('Monthly rent (USD)','monthlyRent','text',decimal(prior?.monthlyRent),'inputmode="decimal"')
 +input('Security deposit (USD)','deposit','text',decimal(prior?.deposit),'inputmode="decimal"')
 +wording('Pet details (leave blank for none)','petDetails',false,prior?.petDetails,1000)
 +input('Application review reference','reference','text',latest?.snapshot.applicationReview)
 +confirm('REVIEWED APPLICATION','I reviewed every submitted application and confirmed the signer names.')
 +button(latest ? 'Prepare revision' : 'Generate draft'),d)}</section>`
}

function wordingChanges(before:Row, after:Row) {
 const sections = (document:Row) => new Map<string,string>([
  ['Lease wording',document.body],
  ...document.disclosures.map((item:Row) => [`${item.code} disclosure`,`Pack v${item.version} · ${item.citation}\n${item.text}`]),
  ...document.addenda.map((item:Row) => [`${item.key} addendum`,item.text])
 ])
 const prior = sections(before), current = sections(after)
 const changes = [...new Set([...prior.keys(),...current.keys()])].filter(label => prior.get(label) !== current.get(label))
 return changes.length ? `<details><summary>Compare lease wording, disclosures and addenda</summary>${changes.map(label =>
  `<h5>${e(label)}</h5><p>Previous wording</p><pre><del>${e(prior.get(label) ?? 'Absent')}</del></pre>
   <p>Revised wording</p><pre><ins>${e(current.get(label) ?? 'Absent')}</ins></pre>`).join('')}</details>` : ''
}

function draftCard(d:Row, row:Row, latest:boolean, baseline?:Row) {
 const {document,template,redline,baselineRevision,templateChange,applicationReview} = row.snapshot
 const base = hidden('draftId',row.id)+hidden('fingerprint',row.fingerprint)
 const stale = latest && d.sourceChanged && !row.issued_at
 const historical = latest && d.historicalApproval
 const held = document.gaps.length || (latest && d.gaps.length) || stale || historical
 const state = row.issued_at ? 'Issued unsigned' : !latest ? 'Superseded' : held ? 'Held' : row.approved_at ? 'Approved for issue' : 'Awaiting approval'
 const approval = row.approved_at ? `<p>Approved ${e(row.approved_at)} · ${e(row.approval_reference)}${row.approval_label ? ' · '+e(row.approval_label) : ''}</p>` : ''
 let action = ''
 if (row.issued_at) {
  action = `<p><a href="/api/lease-draft-file?applicationId=${e(d.app.id)}&amp;draftId=${e(row.id)}">Download unsigned draft</a></p>`
 } else if (latest && !held) {
  action = row.approved_at
   ? postDraft('lease.draft.issue',base+confirm('ISSUE DRAFT','Issue a private unsigned copy for download.')+button('Issue draft'),d)
   : postDraft('lease.draft.approve',base+input('Approval reference','reference')
    +confirm('APPROVE DRAFT','I approve these exact terms, wording, disclosures and changes.')+button('Approve draft'),d)
 }
 const comparison = redline.map((change:Row) =>
  `<li>${e(termNames[change.field])} <del>${e(change.before)}</del> → <ins>${e(change.after)}</ins></li>`).join('')
 const wordingComparison = baseline ? wordingChanges(baseline.snapshot.document,document) : ''
 const documents = `<h4>Lease wording</h4><pre>${e(document.body)}</pre>`
  +document.disclosures.map((item:Row) => `<h4>${e(item.code)} disclosure</h4><p>Pack v${e(item.version)} · ${e(item.citation)}</p><pre>${e(item.text)}</pre>`).join('')
  +document.addenda.map((item:Row) => `<h4>${e(item.key)} addendum</h4><pre>${e(item.text)}</pre>`).join('')
 return `<article class="card"><h3>Revision ${e(row.revision)} · ${state}</h3>
 <p>${e(template.title)} · template v${e(template.version)} · wording reviewed by ${e(template.reviewer)} · ${e(template.reference)}</p>
 <p>Application review · ${e(applicationReview)}</p>${approval}
 ${gaps(document.gaps)}${stale ? '<p>The application, unit or governing rules changed. Prepare a new revision for review.</p>' : ''}
 ${historical ? '<p>This approval is historical. Prepare and approve a revision in this installation before issuing.</p>' : ''}
 ${comparison || templateChange || wordingComparison ? `<h4>Changes from revision ${e(baselineRevision)}</h4>` : ''}
 ${comparison || templateChange ? `<ul>${templateChange ? `<li>Template v${e(templateChange.before)} → v${e(templateChange.after)}</li>` : ''}${comparison}</ul>` : ''}
 ${wordingComparison}
 <details${latest?' open':''}><summary>Lease text, disclosures and addenda</summary>${documents}</details>${action}</article>`
}

export function leaseDraftView(d:Row) {
 const pickProperty = `<form method="get" action="/app">${hidden('tab','lease-drafts')}
 ${select('Property','propertyId',d.properties.map((p:Row) => ({id:p.id,label:p.name})),d.property?.id)}
 ${button('Open property')}</form>`
 if (!d.property) return `<section><p><a href="/app?tab=applications">Applications</a></p><h2>Choose a property</h2>${pickProperty}</section>`
 const pickApplication = `<form method="get" action="/app">${hidden('tab','lease-drafts')}${hidden('propertyId',d.property.id)}
 ${select('Application','applicationId',d.applications.map((a:Row) => ({id:a.id,label:a.name})),d.app?.id)}
 ${button('Open application')}</form>`
 const revisions = new Map<number,Row>(d.drafts.map((row:Row) => [row.revision,row]))
 return `<section><p><a href="/app?tab=applications">Applications</a>${d.owner ? ' · <a href="/app?tab=rules">State &amp; local rules</a>' : ''}</p>
 <h2>${e(d.property.name)}</h2>${pickProperty}${d.applications.length ? pickApplication : '<p>No applications at this property.</p>'}
 ${d.gaps.length ? '<h3>Current rule setup gaps</h3>'+gaps(d.gaps) : ''}
 ${d.owner && d.jurisdiction ? templateForm(d) : ''}</section>
 ${d.app ? `<section><h2>Draft revisions</h2>${d.drafts.length ? d.drafts.map((r:Row,i:number) => draftCard(d,r,i===0,revisions.get(r.snapshot.baselineRevision))).join('') : '<p>No draft prepared.</p>'}</section>${prepareDraft(d)}` : ''}`
}

export const openLeaseDraft = (appId:string) => `<a href="${e(draftPath(appId))}">Open lease drafts</a>`
