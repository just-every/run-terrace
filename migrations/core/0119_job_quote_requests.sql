-- WORK-003: a request is scoped to one portal grant and one pending job revision.
-- Grant ids are evidence only in an archive. Portal grants stay in the installation.
CREATE TABLE tt_job_quote_requests (
 id TEXT PRIMARY KEY,
 job_id TEXT NOT NULL REFERENCES tt_maintenance_jobs(id) ON DELETE CASCADE,
 job_version INTEGER NOT NULL,
 vendor_id TEXT NOT NULL REFERENCES tt_vendors(id),
 grant_id TEXT NOT NULL,
 scope TEXT NOT NULL,
 currency TEXT NOT NULL,
 requested_by TEXT NOT NULL,
 requested_at TEXT NOT NULL,
 quote_id TEXT UNIQUE REFERENCES tt_job_quotes(id) ON DELETE SET NULL,
 UNIQUE(job_id,job_version,vendor_id,grant_id)
);
CREATE INDEX tt_job_quote_requests_grant ON tt_job_quote_requests(grant_id);

INSERT INTO tt_role_actions(role,action) VALUES ('portfolio_manager','quote.request');
