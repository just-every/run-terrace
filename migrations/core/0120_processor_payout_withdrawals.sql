-- PAY-012: keep the original batch evidence readable and support append-only reviews.
-- The 0119 tables remain intact so backups made before withdrawal support can be restored.
CREATE TABLE tt_reconcile_payout_reviews(
 id TEXT PRIMARY KEY,
 statement_id TEXT NOT NULL REFERENCES tt_reconcile_statements(id),
 bank_id TEXT NOT NULL REFERENCES tt_operating_accounts(id),
 processor TEXT NOT NULL,
 payout_reference TEXT NOT NULL,
 recorded_by TEXT NOT NULL,
 recorded_at TEXT NOT NULL,
 UNIQUE(id,bank_id),
 UNIQUE(id,statement_id)
);
CREATE TABLE tt_reconcile_payout_review_sources(
 payout_id TEXT NOT NULL,
 bank_id TEXT NOT NULL,
 source_key TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('receipt','refund','fee')),
 amount_cents INTEGER NOT NULL CHECK((kind='receipt' AND amount_cents>0) OR (kind<>'receipt' AND amount_cents<0)),
 PRIMARY KEY(payout_id,source_key),
 FOREIGN KEY(payout_id,bank_id) REFERENCES tt_reconcile_payout_reviews(id,bank_id)
);
CREATE TABLE tt_reconcile_payout_review_links(
 payout_id TEXT PRIMARY KEY,
 legacy_payout_id TEXT,
 review_id TEXT,
 statement_id TEXT NOT NULL,
 bank_key TEXT NOT NULL,
 bank_cents INTEGER NOT NULL CHECK(bank_cents>0),
 match_id TEXT UNIQUE REFERENCES tt_reconcile_matches(id),
 reference TEXT NOT NULL,
 linked_by TEXT NOT NULL,
 linked_at TEXT NOT NULL,
 FOREIGN KEY(legacy_payout_id,statement_id) REFERENCES tt_reconcile_payouts(id,statement_id),
 FOREIGN KEY(review_id,statement_id) REFERENCES tt_reconcile_payout_reviews(id,statement_id),
 CHECK((legacy_payout_id IS NULL) <> (review_id IS NULL)),
 CHECK(payout_id=COALESCE(legacy_payout_id,review_id))
);
CREATE TABLE tt_reconcile_payout_withdrawals(
 id TEXT PRIMARY KEY,
 legacy_payout_id TEXT UNIQUE REFERENCES tt_reconcile_payouts(id),
 review_id TEXT UNIQUE REFERENCES tt_reconcile_payout_reviews(id),
 reason TEXT NOT NULL,
 withdrawn_by TEXT NOT NULL,
 withdrawn_at TEXT NOT NULL,
 CHECK((legacy_payout_id IS NULL) <> (review_id IS NULL)),
 CHECK(id=COALESCE(legacy_payout_id,review_id))
);
CREATE VIEW tt_reconcile_all_payouts AS
 SELECT id,statement_id,bank_id,processor,payout_reference,recorded_by,recorded_at,1 AS legacy FROM tt_reconcile_payouts
 UNION ALL
 SELECT id,statement_id,bank_id,processor,payout_reference,recorded_by,recorded_at,0 AS legacy FROM tt_reconcile_payout_reviews;
CREATE VIEW tt_reconcile_all_payout_sources AS
 SELECT payout_id,bank_id,source_key,kind,amount_cents FROM tt_reconcile_payout_sources
 UNION ALL
 SELECT payout_id,bank_id,source_key,kind,amount_cents FROM tt_reconcile_payout_review_sources;
CREATE VIEW tt_reconcile_all_payout_links AS
 SELECT payout_id,statement_id,bank_key,bank_cents,match_id,reference,linked_by,linked_at FROM tt_reconcile_payout_links
 UNION ALL
 SELECT payout_id,statement_id,bank_key,bank_cents,match_id,reference,linked_by,linked_at FROM tt_reconcile_payout_review_links;
CREATE INDEX tt_reconcile_payout_reviews_identity ON tt_reconcile_payout_reviews(bank_id,processor,payout_reference);
INSERT INTO tt_role_actions(role,action) SELECT role,'reconcile.payout.withdraw' FROM tt_role_actions WHERE action='reconcile.payout.match';
CREATE TRIGGER tt_reconcile_payout_reviews_update BEFORE UPDATE ON tt_reconcile_payout_reviews BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
CREATE TRIGGER tt_reconcile_payout_reviews_delete BEFORE DELETE ON tt_reconcile_payout_reviews BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
CREATE TRIGGER tt_reconcile_payout_review_sources_update BEFORE UPDATE ON tt_reconcile_payout_review_sources BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
CREATE TRIGGER tt_reconcile_payout_review_sources_delete BEFORE DELETE ON tt_reconcile_payout_review_sources BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
CREATE TRIGGER tt_reconcile_payout_review_links_update BEFORE UPDATE ON tt_reconcile_payout_review_links BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
CREATE TRIGGER tt_reconcile_payout_review_links_delete BEFORE DELETE ON tt_reconcile_payout_review_links BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
CREATE TRIGGER tt_reconcile_payout_withdrawals_update BEFORE UPDATE ON tt_reconcile_payout_withdrawals BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
CREATE TRIGGER tt_reconcile_payout_withdrawals_delete BEFORE DELETE ON tt_reconcile_payout_withdrawals BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
CREATE TRIGGER tt_reconcile_payout_reviews_clock AFTER INSERT ON tt_reconcile_payout_reviews BEGIN UPDATE tt_reconcile_clock SET version=version+1 WHERE id=1; END;
CREATE TRIGGER tt_reconcile_payout_review_links_clock AFTER INSERT ON tt_reconcile_payout_review_links BEGIN UPDATE tt_reconcile_clock SET version=version+1 WHERE id=1; END;
CREATE TRIGGER tt_reconcile_payout_withdrawals_clock AFTER INSERT ON tt_reconcile_payout_withdrawals BEGIN UPDATE tt_reconcile_clock SET version=version+1 WHERE id=1; END;
