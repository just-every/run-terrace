-- AGENT-004: append-only, human-recorded arrears evidence. No contact or payment authority.
CREATE TABLE tt_arrears_followup_events (
 tenancy_id TEXT NOT NULL REFERENCES tt_tenancies(id) ON DELETE CASCADE,
 version INTEGER NOT NULL CHECK(version > 0),
 kind TEXT NOT NULL CHECK(kind IN ('attempt','reply','promise','dispute','dispute_resolved')),
 recorded_at TEXT NOT NULL,
 recorded_by TEXT NOT NULL,
 reference TEXT NOT NULL,
 channel TEXT CHECK(channel IN ('email','phone','text','letter','in_person')),
 consent_reference TEXT,
 promised_on TEXT,
 PRIMARY KEY(tenancy_id,version),
 CHECK((kind='attempt') = (channel IS NOT NULL AND consent_reference IS NOT NULL)),
 CHECK((kind='promise') = (promised_on IS NOT NULL))
);
CREATE TRIGGER tt_arrears_followup_event_immutable BEFORE UPDATE ON tt_arrears_followup_events
 BEGIN SELECT RAISE(ABORT,'Arrears evidence is never edited'); END;
INSERT INTO tt_role_actions(role,action) VALUES('portfolio_manager','delinquency.record');
