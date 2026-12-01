CREATE TABLE tt_chargeback_notices (
 chargeback_id TEXT PRIMARY KEY REFERENCES tt_work_chargeback_approvals(chargeback_id),
 grant_id TEXT NOT NULL,
 identity_id TEXT NOT NULL,
 recipient_key TEXT NOT NULL,
 items TEXT NOT NULL CHECK(json_valid(items) AND json_type(items)='array' AND json_array_length(items)>0),
 published_by TEXT NOT NULL,
 published_at TEXT NOT NULL
);
CREATE INDEX tt_chargeback_notices_recipient ON tt_chargeback_notices(identity_id);
CREATE TABLE tt_chargeback_notice_events (
 id TEXT PRIMARY KEY,
 chargeback_id TEXT NOT NULL REFERENCES tt_chargeback_notices(chargeback_id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('dispute','decision','followup')),
 outcome TEXT CHECK((kind='decision' AND outcome IS NOT NULL AND outcome IN ('upheld','closed')) OR (kind<>'decision' AND outcome IS NULL)),
 body TEXT NOT NULL,
 actor TEXT NOT NULL,
 at TEXT NOT NULL
);
CREATE UNIQUE INDEX tt_chargeback_notice_turn ON tt_chargeback_notice_events(chargeback_id,kind) WHERE kind IN ('dispute','decision');
CREATE INDEX tt_chargeback_notice_event_history ON tt_chargeback_notice_events(chargeback_id,at);
INSERT INTO tt_role_actions(role,action) SELECT role,'chargeback.publish' FROM tt_role_actions WHERE action='chargeback.prepare';
INSERT INTO tt_role_actions(role,action) SELECT role,'chargeback.followup' FROM tt_role_actions WHERE action='chargeback.prepare';
INSERT INTO tt_role_actions(role,action) SELECT role,'chargeback.decide' FROM tt_role_actions WHERE action='chargeback.approve';
