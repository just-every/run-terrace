import { all, guard, one, recordRead, sql, type Context, type Row } from './core'

export const draftProperties = (c:Context) =>
 all(c,'SELECT id,name,portfolio_id FROM tt_properties ORDER BY name,id')

export const propertyTemplates = (c:Context, propertyId:string) =>
 all(c,'SELECT * FROM tt_lease_draft_templates WHERE property_id=? ORDER BY version DESC',propertyId)

export const draftApplications = (c:Context, property:Row) =>
 all(c,`SELECT a.id,p.name AS name FROM tt_applications a JOIN tt_prospects p ON p.id=a.prospect_id
 WHERE a.property_id=? AND a.portfolio_id=? AND p.portfolio_id=a.portfolio_id
 ORDER BY a.created_at DESC,a.id`,property.id,property.portfolio_id)

export const draftUnits = (c:Context, propertyId:string) =>
 all(c,'SELECT id,identifier,version FROM tt_units WHERE property_id=? AND rentable=1 ORDER BY identifier',propertyId)

const revisions = `SELECT d.*,t.version AS template_version,t.title AS template_title,
 a.reference AS approval_reference,a.approved_by,a.approved_at,a.label AS approval_label,a.installation AS approval_installation,
 i.issued_by,i.issued_at
 FROM tt_lease_drafts d JOIN tt_lease_draft_templates t ON t.id=d.template_id
 LEFT JOIN tt_lease_draft_approvals a ON a.draft_id=d.id
 LEFT JOIN tt_lease_draft_issues i ON i.draft_id=d.id WHERE d.application_id=?`

export const draftRevisions = (c:Context, applicationId:string) =>
 all(c,revisions+' ORDER BY d.revision DESC',applicationId)

export const latestDraft = (c:Context, applicationId:string) =>
 one(c,revisions+' ORDER BY d.revision DESC LIMIT 1',applicationId)

export const latestApprovedDraft = (c:Context, applicationId:string) =>
 one(c,revisions+' AND a.draft_id IS NOT NULL ORDER BY d.revision DESC LIMIT 1',applicationId)

export const exactDraft = (c:Context, applicationId:string, draftId:string) =>
 one(c,revisions+' AND d.id=?',applicationId,draftId)

export const templateVersionGuard = (c:Context, propertyId:string, version:number) =>
 guard(c,'COALESCE((SELECT MAX(version) FROM tt_lease_draft_templates WHERE property_id=?),0)=?',propertyId,version)

export const draftVersionGuard = (c:Context, applicationId:string, revision:number) =>
 guard(c,'COALESCE((SELECT MAX(revision) FROM tt_lease_drafts WHERE application_id=?),0)=?',applicationId,revision)

export const draftApprovalGuard = (c:Context, applicationId:string, draftId:string|null) =>
 guard(c,`(SELECT d.id FROM tt_lease_drafts d JOIN tt_lease_draft_approvals a ON a.draft_id=d.id
 WHERE d.application_id=? ORDER BY d.revision DESC LIMIT 1) IS ?`,applicationId,draftId)

export const draftUnitGuard = (c:Context, unit:Row, propertyId:string) =>
 guard(c,'EXISTS(SELECT 1 FROM tt_units WHERE id=? AND property_id=? AND version=? AND rentable=1)',unit.id,propertyId,unit.version)

export const saveDraftTemplate = (c:Context, templateId:string, propertyId:string, version:number, jurisdiction:string, t:Row) =>
 sql(c,`INSERT INTO tt_lease_draft_templates(id,property_id,version,jurisdiction,title,body,addenda,reviewer,review_reference,published_by,published_at)
 VALUES(?,?,?,?,?,?,?,?,?,?,?)`,templateId,propertyId,version,jurisdiction,t.title,t.body,JSON.stringify(t.addenda),t.reviewer,t.reviewReference,c.actor.id,c.now)

export const saveLeaseDraft = (c:Context, draftId:string, applicationId:string, templateId:string, revision:number, snapshot:string, fingerprint:string) =>
 sql(c,`INSERT INTO tt_lease_drafts(id,application_id,template_id,revision,snapshot,fingerprint,prepared_by,prepared_at)
 VALUES(?,?,?,?,?,?,?,?)`,draftId,applicationId,templateId,revision,snapshot,fingerprint,c.actor.id,c.now)

export const approveLeaseDraft = (c:Context, draftId:string, reference:string, label:string|null, installation:string) =>
 sql(c,'INSERT INTO tt_lease_draft_approvals(draft_id,reference,approved_by,approved_at,label,installation) VALUES(?,?,?,?,?,?)',
  draftId,reference,c.actor.id,c.now,label,installation)

export const issueLeaseDraft = (c:Context, draftId:string) =>
 sql(c,'INSERT INTO tt_lease_draft_issues(draft_id,issued_by,issued_at) VALUES(?,?,?)',draftId,c.actor.id,c.now)

export const touchDraftApplication = (c:Context, applicationId:string) =>
 sql(c,'UPDATE tt_applications SET last_activity_at=MAX(last_activity_at,?) WHERE id=?',c.now,applicationId)

export const readLeaseDraft = (c:Context, applicationId:string) => recordRead(c,'lease.draft.read',applicationId)
