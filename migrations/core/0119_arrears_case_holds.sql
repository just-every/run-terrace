-- AGENT-009: staff-recorded case holds stay in force until explicitly cleared.
CREATE TABLE tt_arrears_case_events (
 tenancy_id TEXT NOT NULL REFERENCES tt_tenancies(id) ON DELETE CASCADE,
 version INTEGER NOT NULL CHECK(version>0),
 state TEXT NOT NULL CHECK(state IN ('disputed','accommodation','contact_limit','cleared')),
 reference TEXT NOT NULL, recorded_at TEXT NOT NULL,
 PRIMARY KEY(tenancy_id,version)
);
CREATE TRIGGER tt_arrears_case_event_immutable BEFORE UPDATE ON tt_arrears_case_events
 BEGIN SELECT RAISE(ABORT,'Arrears case history is never edited'); END;
INSERT INTO tt_role_actions(role,action)
 SELECT role,'delinquency.hold' FROM tt_role_actions WHERE action='delinquency.assign';
