CREATE TABLE tt_owner_repair_notices (
 id TEXT PRIMARY KEY,
 job_id TEXT NOT NULL REFERENCES tt_maintenance_jobs(id) ON DELETE CASCADE,
 owner_id TEXT NOT NULL REFERENCES tt_owners(id),
 installation TEXT NOT NULL,
 queued_at TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'queued',
 attempt_id TEXT REFERENCES tt_completion_attempts(id) ON DELETE SET NULL,
 recipient TEXT,
 provider TEXT,
 provider_id TEXT,
 event_id TEXT,
 changed_at TEXT,
 followup_at TEXT,
 followup_by TEXT,
 followup_reference TEXT,
 UNIQUE(job_id, owner_id)
);
CREATE INDEX tt_owner_repair_notices_queue ON tt_owner_repair_notices(installation,state,queued_at);
CREATE INDEX tt_owner_repair_notices_provider ON tt_owner_repair_notices(provider,provider_id);
INSERT INTO tt_role_actions(role,action)
 SELECT role,'repair-notice.followup' FROM tt_role_actions WHERE action='completion.close';
