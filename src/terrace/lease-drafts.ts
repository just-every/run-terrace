import { allow, commit, insist, id, reachesPortfolio, recordRead, sha256, text, type Context, type Row } from './core'
import { applicationRecord, leaseRosterGuards, submittedLeaseRoster } from './applications'
import { applicationReviewer } from './application-review'
import { independence } from './dual-control'
import { journalProperty } from './journal'
import { ruleSource, ruleSourceGuards } from './rule-sources'
import { localDate } from './zones'
import { composeLease, leaseJurisdiction, leaseRedline, leaseRequirements, leaseTemplateInput, leaseTerms } from './lease-draft-input'
import {
 approveLeaseDraft, draftApprovalGuard, draftApplications, draftProperties, draftRevisions, draftUnitGuard, draftUnits, draftVersionGuard,
 exactDraft, issueLeaseDraft, latestApprovedDraft, latestDraft, propertyTemplates, readLeaseDraft, saveDraftTemplate,
 saveLeaseDraft, templateVersionGuard, touchDraftApplication
} from './lease-draft-repository'

export const LEASE_DRAFT_COMMANDS = ['lease.template.publish','lease.draft.prepare','lease.draft.approve','lease.draft.issue']
const fingerprint = (value:string) => sha256(new TextEncoder().encode(value))
const approvalInstallation = (c:Context) => fingerprint(`terrace:lease-draft-approval:${c.secret}`)
const sourceFor = (c:Context, property:Row) => ruleSource(c,property.id,localDate(c.now,property.time_zone))
const sourceKey = (source:Awaited<ReturnType<typeof ruleSource>>) => ({jurisdiction:source.jurisdiction,packs:source.packs})
const changedSource = (snapshot:Row, property:Row, source:Awaited<ReturnType<typeof ruleSource>>,
 roster:Awaited<ReturnType<typeof submittedLeaseRoster>>, unit:Row|undefined) =>
 JSON.stringify(snapshot.source) !== JSON.stringify(sourceKey(source)) || snapshot.roster.revision !== roster?.revision ||
 snapshot.propertyAddress !== property.address || snapshot.unitVersion !== unit?.version
const showDraft = ({approval_installation:_,...row}:Row):Row => ({...row,snapshot:JSON.parse(row.snapshot)})
const selectUnit = (units:Row[], value:unknown) => {
 const unit = units.find(unit => unit.id === value)
 insist(unit,'not_found','Choose a rentable unit at this property.',404)
 return unit
}
const result = (property:Row, app:Row|null, fields:Row, notice:string) =>
 ({...fields,tab:'lease-drafts',propertyId:property.id,applicationId:app?.id,notice})

export async function leaseDraftCommand(c:Context, command:string, p:Row) {
 if (!LEASE_DRAFT_COMMANDS.includes(command)) return
 applicationReviewer(c)
 allow(c,command)
 c.source = null
 if (command === 'lease.template.publish') {
  insist(c.actor.role === 'owner','forbidden','Only the owner publishes reviewed lease templates.',403)
  const property = await journalProperty(c,p.propertyId)
  const source = await sourceFor(c,property), jurisdiction = leaseJurisdiction(source)
  insist(jurisdiction,'jurisdiction_required','Confirm the property jurisdiction before publishing reviewed wording.',409)
  const current = (await propertyTemplates(c,property.id))[0]?.version ?? 0
  insist(Number(p.baseVersion) === current,'conflict','Reload the current template version before publishing.',409)
  insist(p.consent === 'PUBLISH REVIEWED TEMPLATE','review_required','Confirm the recorded review of this exact wording.')
  const t = leaseTemplateInput(p), key = id()
  await commit(c,[templateVersionGuard(c,property.id,current),...ruleSourceGuards(c,source),
   saveDraftTemplate(c,key,property.id,current+1,jurisdiction,t)],command,key)
  return result(property,null,{id:key,version:current+1},'Reviewed wording published as a new template version.')
 }

 const app = await applicationRecord(c,p.applicationId), property = await journalProperty(c,app.property_id)
 insist(app.portfolio_id === property.portfolio_id && (!p.propertyId || p.propertyId === property.id),
  'not_found','Application not found at this property.',404)
 const [previous, templates, units, roster, source] = await Promise.all([
  latestDraft(c,app.id),propertyTemplates(c,property.id),draftUnits(c,property.id),submittedLeaseRoster(c,app),sourceFor(c,property)
 ])
 const requirements = leaseRequirements(source)
 const prior = previous ? showDraft(previous).snapshot : null
 insist(roster,'application_not_ready','Every adult needs a current submitted application before preparing or issuing a draft.',409)
 const revision = previous?.revision ?? 0
 const guards = [draftVersionGuard(c,app.id,revision),...leaseRosterGuards(c,app,roster),...ruleSourceGuards(c,source)]
 if (command === 'lease.draft.prepare') {
  insist(Number(p.baseRevision) === revision && p.rosterRevision === roster.revision,'stale_source','Reload and review the current submitted roster and draft revision.',409)
  insist(p.consent === 'REVIEWED APPLICATION','review_required','Confirm you reviewed all submitted adults and their signer names.')
  const template = templates.find(t => t.id === (p.templateId || previous?.template_id))
  insist(template,'not_found','Choose a reviewed template for this property.',404)
  insist(template.jurisdiction === leaseJurisdiction(source),'template_jurisdiction','Choose reviewed wording for the current property jurisdiction.',409)
  const unit = selectUnit(units,p.unitId), terms = leaseTerms(p,unit)
  const document = composeLease(template,terms,property.address,roster.roster.map(a => a.name),requirements)
  const approved = previous ? await latestApprovedDraft(c,app.id) : null
  const baseline = approved ?? previous
  const redline = leaseRedline(baseline ? showDraft(baseline).snapshot.terms : null,terms)
  const templateChange = baseline && baseline.template_id !== template.id ? {before:baseline.template_version,after:template.version} : null
  const snapshot = {
   terms,template:{id:template.id,version:template.version,title:template.title,reviewer:template.reviewer,reference:template.review_reference},
   roster,applicationReview:text(p.reference,'Application review reference',1000),source:sourceKey(source),sourceDay:source.on,
   propertyAddress:property.address,unitVersion:unit.version,document,redline,baselineRevision:baseline?.revision ?? null,templateChange
  }
  const key = id(), saved = JSON.stringify(snapshot), digest = await fingerprint(saved)
  await commit(c,[...guards,draftApprovalGuard(c,app.id,approved?.id ?? null),draftUnitGuard(c,unit,property.id),saveLeaseDraft(c,key,app.id,template.id,revision+1,saved,digest),
   touchDraftApplication(c,app.id)],command,key)
  return result(property,app,{id:key,revision:revision+1,templateVersion:template.version,fingerprint:digest,gaps:document.gaps},
   document.gaps.length ? 'Draft held. Resolve the missing reviewed material and prepare a revision.' : 'Draft prepared for approval.')
 }

 insist(previous && previous.id === p.draftId && previous.fingerprint === p.fingerprint && previous.fingerprint === await fingerprint(previous.snapshot),
  'stale_draft','Reload and review the exact latest draft before proceeding.',409)
 insist(!requirements.gaps.length && !prior.document.gaps.length,'draft_held',
  [...new Set([...requirements.gaps,...prior.document.gaps])].join(' '),409)
 const unit = units.find(unit => unit.id === prior.terms.unitId)
 insist(unit && !changedSource(prior,property,source,roster,unit),'stale_source',
  'The application, property, unit or governing rules changed. Prepare a new revision for review.',409)
 guards.push(draftUnitGuard(c,unit,property.id))
 if (command === 'lease.draft.approve') {
  insist(!previous.approved_at,'already_approved','This revision is already approved.',409)
  insist(p.consent === 'APPROVE DRAFT','review_required','Confirm the exact lease terms, wording, disclosures and redline.')
  const reference = text(p.reference,'Approval reference',1000)
  const approval = await independence(c,command,[previous.prepared_by],app.portfolio_id)
  await commit(c,[...guards,...approval.guards,approveLeaseDraft(c,previous.id,reference,approval.label,await approvalInstallation(c)),
   touchDraftApplication(c,app.id)],command,previous.id)
  return result(property,app,{id:previous.id,revision,approvalLabel:approval.label},'Exact draft revision approved for issue.')
 }
 insist(previous.approved_at && !previous.issued_at,'issue_state','Only an approved, unissued revision can be issued.',409)
 insist(previous.approval_installation === await approvalInstallation(c),'historical_approval',
  'This approval is historical. Prepare and approve a revision in this installation before issuing.',409)
 insist(p.consent === 'ISSUE DRAFT','review_required','Confirm issue of this private unsigned copy.')
 await commit(c,[...guards,issueLeaseDraft(c,previous.id),touchDraftApplication(c,app.id)],command,previous.id)
 return result(property,app,{id:previous.id,revision},'Unsigned draft issued. Download the private copy below.')
}

export async function leaseDraftData(c:Context, query:Row) {
 applicationReviewer(c)
 allow(c,'lease.draft.read')
 const app = query.applicationId ? await applicationRecord(c,query.applicationId) : null
 const property = (query.propertyId || app) ? await journalProperty(c,query.propertyId || app?.property_id) : null
 insist(!app || (app.property_id === property?.id && app.portfolio_id === property?.portfolio_id),
  'not_found','Application not found at this property.',404)
 const properties = (await draftProperties(c)).filter(p => reachesPortfolio(c,p.portfolio_id))
 const owner = c.actor.role === 'owner'
 if (!property) return {properties,owner}
 const [applications, templates, units, source, roster, drafts] = await Promise.all([
  draftApplications(c,property),propertyTemplates(c,property.id),draftUnits(c,property.id),sourceFor(c,property),
  app ? submittedLeaseRoster(c,app) : null, app ? draftRevisions(c,app.id) : []
 ])
 if (applications.length) await readLeaseDraft(c,app?.id ?? property.id)
 const requirements = leaseRequirements(source), jurisdiction = leaseJurisdiction(source)
 const latest = owner ? templates.find(t => t.jurisdiction === jurisdiction) : null
 const latestWording = latest && {title:latest.title,body:latest.body,addenda:JSON.parse(latest.addenda)}
 const history = drafts.map(showDraft), active = history[0]?.snapshot
 const sourceChanged = active && changedSource(active,property,source,roster,units.find(unit => unit.id === active.terms.unitId))
 const historicalApproval = Boolean(drafts[0]?.approved_at && !drafts[0].issued_at &&
  drafts[0].approval_installation !== await approvalInstallation(c))
 return {properties,property,applications,latestWording,app:app && {id:app.id},units,roster,drafts:history,sourceChanged,historicalApproval,owner,
  jurisdiction,requiredAddenda:requirements.addenda,gaps:requirements.gaps,
  templates:templates.map(t => ({id:t.id,version:t.version,title:t.title,reviewer:t.reviewer,reference:t.review_reference,applicable:t.jurisdiction === jurisdiction}))}
}

export async function leaseDraftDownload(c:Context, query:Row) {
 applicationReviewer(c)
 allow(c,'lease.draft.read')
 const app = await applicationRecord(c,query.applicationId)
 const property = await journalProperty(c,app.property_id)
 insist(app.portfolio_id === property.portfolio_id,'not_found','Application not found at this property.',404)
 const row = await exactDraft(c,app.id,text(query.draftId,'Draft',100))
 insist(row?.issued_at,'not_found','Issued draft not found.',404)
 insist(row.fingerprint === await fingerprint(row.snapshot),'draft_integrity','The issued draft failed its integrity check.',409)
 const {snapshot:{document,template}} = showDraft(row)
 const content = [
  'Unsigned lease draft', `Template: ${template.title} v${template.version} · Draft revision ${row.revision}`, document.body,
  ...document.disclosures.map((d:Row) => `${d.code} disclosure · Pack v${d.version} · ${d.citation}\n${d.text}`),
  ...document.addenda.map((a:Row) => `${a.key} addendum\n${a.text}`)
 ].join('\n\n')
 await recordRead(c,'export:lease-draft',row.id)
 return new Response(content,{headers:{'content-type':'text/plain; charset=utf-8','cache-control':'private, no-store',
  'content-disposition':`attachment; filename="terrace-unsigned-lease-v${row.revision}.txt"`,'x-content-type-options':'nosniff'}})
}
