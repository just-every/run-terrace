-- LEASE-001: drafts and own-site publication decisions are versioned per unit.
CREATE TABLE tt_vacancy_photos (
 id TEXT PRIMARY KEY,
 unit_id TEXT NOT NULL REFERENCES tt_units(id),
 media_type TEXT NOT NULL CHECK(media_type IN ('image/png','image/jpeg')),
 bytes BLOB NOT NULL
);
CREATE TABLE tt_vacancy_revisions (
 id TEXT PRIMARY KEY,
 unit_id TEXT NOT NULL REFERENCES tt_units(id),
 revision INTEGER NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('draft','published','withdrawn')),
 snapshot TEXT,
 reason TEXT,
 recorded_by TEXT NOT NULL,
 recorded_at TEXT NOT NULL,
 UNIQUE(unit_id,revision),
 CHECK((kind='withdrawn' AND reason IS NOT NULL AND snapshot IS NULL) OR
       (kind<>'withdrawn' AND snapshot IS NOT NULL AND reason IS NULL))
);
CREATE INDEX tt_vacancy_publication ON tt_vacancy_revisions(unit_id,revision DESC) WHERE kind<>'draft';
INSERT INTO tt_role_actions(role,action) VALUES
 ('portfolio_manager','vacancy.manage'),('portfolio_manager','vacancy.draft'),
 ('portfolio_manager','vacancy.publish'),('portfolio_manager','vacancy.withdraw');
