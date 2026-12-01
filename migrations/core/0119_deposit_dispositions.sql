-- ACCT-004: approval records an internal review. Neither preparation nor approval posts to the journal.
CREATE TABLE tt_deposit_dispositions (
 id TEXT PRIMARY KEY,
 tenancy_id TEXT NOT NULL REFERENCES tt_tenancies(id) ON DELETE CASCADE,
 version INTEGER NOT NULL CHECK(version > 0),
 basis TEXT NOT NULL,
 fingerprint TEXT NOT NULL,
 held_cents INTEGER NOT NULL CHECK(held_cents > 0),
 refund_cents INTEGER NOT NULL CHECK(refund_cents BETWEEN 0 AND held_cents),
 items TEXT NOT NULL CHECK(json_valid(items)),
 prepared_by TEXT NOT NULL,
 prepared_at TEXT NOT NULL,
 approved_by TEXT,
 approved_at TEXT,
 approval_label TEXT,
 UNIQUE(tenancy_id,version)
);
INSERT INTO tt_role_actions(role,action) VALUES
 ('portfolio_manager','deposit.read'),('bookkeeper','deposit.read'),('accountant','deposit.read'),
 ('portfolio_manager','deposit.prepare'),('bookkeeper','deposit.prepare'),
 ('portfolio_manager','deposit.approve');
