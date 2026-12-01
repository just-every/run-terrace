-- LEASE-010: private unsigned drafts follow application custody. Review and issue
-- attach to one immutable revision, independently of later template versions.
CREATE TABLE tt_lease_draft_templates (
 id TEXT PRIMARY KEY,
 property_id TEXT NOT NULL REFERENCES tt_properties(id),
 version INTEGER NOT NULL CHECK(version > 0),
 jurisdiction TEXT NOT NULL CHECK(json_valid(jurisdiction)),
 title TEXT NOT NULL,
 body TEXT NOT NULL,
 addenda TEXT NOT NULL CHECK(json_valid(addenda)),
 reviewer TEXT NOT NULL,
 review_reference TEXT NOT NULL,
 published_by TEXT NOT NULL,
 published_at TEXT NOT NULL,
 UNIQUE(property_id,version)
);
CREATE TABLE tt_lease_drafts (
 id TEXT PRIMARY KEY,
 application_id TEXT NOT NULL REFERENCES tt_applications(id) ON DELETE CASCADE,
 template_id TEXT NOT NULL REFERENCES tt_lease_draft_templates(id),
 revision INTEGER NOT NULL CHECK(revision > 0),
 snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
 fingerprint TEXT NOT NULL,
 prepared_by TEXT NOT NULL,
 prepared_at TEXT NOT NULL,
 UNIQUE(application_id,revision)
);
CREATE TABLE tt_lease_draft_approvals (
 draft_id TEXT PRIMARY KEY REFERENCES tt_lease_drafts(id) ON DELETE CASCADE,
 reference TEXT NOT NULL,
 approved_by TEXT NOT NULL,
 approved_at TEXT NOT NULL,
 label TEXT
);
CREATE TABLE tt_lease_draft_issues (
 draft_id TEXT PRIMARY KEY REFERENCES tt_lease_draft_approvals(draft_id) ON DELETE CASCADE,
 issued_by TEXT NOT NULL,
 issued_at TEXT NOT NULL
);
INSERT INTO tt_role_actions(role,action) VALUES
 ('portfolio_manager','lease.draft.read'),
 ('portfolio_manager','lease.draft.prepare'),
 ('portfolio_manager','lease.draft.approve'),
 ('portfolio_manager','lease.draft.issue');
