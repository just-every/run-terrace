-- ACCT-003: documentary receipts for externally received security deposits.
CREATE TABLE tt_deposit_receipts (
 id TEXT PRIMARY KEY,
 tenancy_id TEXT NOT NULL REFERENCES tt_tenancies(id),
 property_id TEXT NOT NULL REFERENCES tt_properties(id),
 bank_id TEXT NOT NULL REFERENCES tt_operating_accounts(id),
 reference_hash TEXT NOT NULL,
 received_on TEXT NOT NULL,
 amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 1 AND 100000000),
 -- The opaque version ID survives lease evidence erasure. Lease text stays with the signed original.
 lease_version_id TEXT NOT NULL,
 obligation_index INTEGER NOT NULL CHECK(obligation_index>=0),
 obligation_cents INTEGER NOT NULL CHECK(obligation_cents BETWEEN amount_cents AND 100000000),
 rule_snapshot TEXT NOT NULL CHECK(json_valid(rule_snapshot)),
 rule_revision TEXT NOT NULL,
 recorded_by TEXT NOT NULL,
 recorded_at TEXT NOT NULL,
 UNIQUE(bank_id,reference_hash)
);
CREATE INDEX tt_deposit_receipts_tenancy ON tt_deposit_receipts(tenancy_id,received_on);
CREATE TRIGGER tt_deposit_receipts_update BEFORE UPDATE ON tt_deposit_receipts
BEGIN SELECT RAISE(ABORT,'Deposit receipts are immutable'); END;
CREATE TRIGGER tt_deposit_receipts_delete BEFORE DELETE ON tt_deposit_receipts
BEGIN SELECT RAISE(ABORT,'Deposit receipts are never deleted'); END;
INSERT INTO tt_role_actions(role,action) VALUES
 ('portfolio_manager','deposit.record'),('bookkeeper','deposit.record');
