-- LEASE-009: one private decision per adult's submitted revision.
CREATE TABLE tt_application_decision_reviews (
 adult_id TEXT PRIMARY KEY,
 version INTEGER NOT NULL,
 id TEXT NOT NULL,
 actor TEXT NOT NULL,
 session_hash TEXT NOT NULL,
 reviewed_at TEXT NOT NULL,
 evidence TEXT,
 FOREIGN KEY(adult_id,version) REFERENCES tt_application_revisions(adult_id,version) ON DELETE CASCADE
);
CREATE TABLE tt_application_decisions (
 adult_id TEXT NOT NULL,
 version INTEGER NOT NULL,
 outcome TEXT NOT NULL CHECK(outcome IN ('approved','declined')),
 decided_at TEXT NOT NULL,
 decided_by TEXT NOT NULL,
 reviewed_at TEXT NOT NULL,
 evidence TEXT NOT NULL,
 PRIMARY KEY(adult_id,version),
 FOREIGN KEY(adult_id,version) REFERENCES tt_application_revisions(adult_id,version) ON DELETE CASCADE
);
INSERT INTO tt_role_actions(role,action) VALUES ('portfolio_manager','application.decide');
