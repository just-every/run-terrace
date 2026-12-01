-- PAY-012: reviewed processor batches reference existing trust-cash journal entries.
CREATE TABLE tt_reconcile_payouts(
 id TEXT PRIMARY KEY,
 statement_id TEXT NOT NULL REFERENCES tt_reconcile_statements(id),
 bank_id TEXT NOT NULL REFERENCES tt_operating_accounts(id),
 processor TEXT NOT NULL,
 payout_reference TEXT NOT NULL,
 recorded_by TEXT NOT NULL,
 recorded_at TEXT NOT NULL,
 UNIQUE(bank_id,processor,payout_reference),
 UNIQUE(id,bank_id),
 UNIQUE(id,statement_id)
);
CREATE TABLE tt_reconcile_payout_sources(
 payout_id TEXT NOT NULL,
 bank_id TEXT NOT NULL,
 source_key TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('receipt','refund','fee')),
 amount_cents INTEGER NOT NULL CHECK((kind='receipt' AND amount_cents>0) OR (kind<>'receipt' AND amount_cents<0)),
 PRIMARY KEY(bank_id,source_key),
 FOREIGN KEY(payout_id,bank_id) REFERENCES tt_reconcile_payouts(id,bank_id)
);
CREATE TABLE tt_reconcile_payout_links(
 payout_id TEXT PRIMARY KEY,
 statement_id TEXT NOT NULL,
 bank_key TEXT NOT NULL,
 bank_cents INTEGER NOT NULL CHECK(bank_cents>0),
 match_id TEXT UNIQUE REFERENCES tt_reconcile_matches(id),
 reference TEXT NOT NULL,
 linked_by TEXT NOT NULL,
 linked_at TEXT NOT NULL,
 UNIQUE(statement_id,bank_key),
 FOREIGN KEY(payout_id,statement_id) REFERENCES tt_reconcile_payouts(id,statement_id)
);
CREATE INDEX tt_reconcile_payouts_statement ON tt_reconcile_payouts(statement_id);
CREATE INDEX tt_reconcile_payout_sources_payout ON tt_reconcile_payout_sources(payout_id);
INSERT INTO tt_role_actions(role,action) SELECT role,'reconcile.payout.record' FROM tt_role_actions WHERE action='reconcile.match';
INSERT INTO tt_role_actions(role,action) SELECT role,'reconcile.payout.match' FROM tt_role_actions WHERE action='reconcile.match';
CREATE TRIGGER tt_reconcile_payouts_update BEFORE UPDATE ON tt_reconcile_payouts BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
CREATE TRIGGER tt_reconcile_payouts_delete BEFORE DELETE ON tt_reconcile_payouts BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
CREATE TRIGGER tt_reconcile_payout_sources_update BEFORE UPDATE ON tt_reconcile_payout_sources BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
CREATE TRIGGER tt_reconcile_payout_sources_delete BEFORE DELETE ON tt_reconcile_payout_sources BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
CREATE TRIGGER tt_reconcile_payout_links_update BEFORE UPDATE ON tt_reconcile_payout_links BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
CREATE TRIGGER tt_reconcile_payout_links_delete BEFORE DELETE ON tt_reconcile_payout_links BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
CREATE TRIGGER tt_reconcile_payouts_clock AFTER INSERT ON tt_reconcile_payouts BEGIN UPDATE tt_reconcile_clock SET version=version+1 WHERE id=1; END;
CREATE TRIGGER tt_reconcile_payout_links_clock AFTER INSERT ON tt_reconcile_payout_links BEGIN UPDATE tt_reconcile_clock SET version=version+1 WHERE id=1; END;
