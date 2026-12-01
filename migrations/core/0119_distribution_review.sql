-- ACCT-010: immutable review evidence. Approval reserves cash in this workflow only.
CREATE TABLE tt_distribution_batches (
 id TEXT PRIMARY KEY,
 property_id TEXT NOT NULL REFERENCES tt_properties(id),
 bank_id TEXT NOT NULL REFERENCES tt_operating_accounts(id),
 fingerprint TEXT NOT NULL,
 snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
 prepared_by TEXT NOT NULL,
 prepared_at TEXT NOT NULL,
 UNIQUE(property_id,fingerprint)
);
CREATE TABLE tt_distribution_approvals (
 batch_id TEXT PRIMARY KEY REFERENCES tt_distribution_batches(id),
 approved_by TEXT NOT NULL,
 approved_at TEXT NOT NULL
);
CREATE INDEX tt_distribution_property ON tt_distribution_batches(property_id,prepared_at);

INSERT INTO tt_role_actions(role,action) VALUES
 ('bookkeeper','distribution.read'),('bookkeeper','distribution.prepare'),
 ('portfolio_manager','distribution.read'),('portfolio_manager','distribution.prepare'),
 ('portfolio_manager','distribution.approve');

CREATE TRIGGER tt_distribution_batch_update BEFORE UPDATE ON tt_distribution_batches
BEGIN SELECT RAISE(ABORT,'Distribution evidence is immutable'); END;
CREATE TRIGGER tt_distribution_batch_delete BEFORE DELETE ON tt_distribution_batches
BEGIN SELECT RAISE(ABORT,'Distribution evidence is immutable'); END;
CREATE TRIGGER tt_distribution_approval_update BEFORE UPDATE ON tt_distribution_approvals
BEGIN SELECT RAISE(ABORT,'Distribution evidence is immutable'); END;
CREATE TRIGGER tt_distribution_approval_delete BEFORE DELETE ON tt_distribution_approvals
BEGIN SELECT RAISE(ABORT,'Distribution evidence is immutable'); END;
CREATE TRIGGER tt_distribution_approval_independent BEFORE INSERT ON tt_distribution_approvals
WHEN NEW.approved_by=(SELECT prepared_by FROM tt_distribution_batches WHERE id=NEW.batch_id)
BEGIN SELECT RAISE(ABORT,'Distribution approval requires a second person'); END;

-- The reconciliation clock already fences journal, bank allocations, transfers and matches.
-- This clock covers the additional mutable inputs to a distribution review.
CREATE TABLE tt_distribution_clock (id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL);
INSERT INTO tt_distribution_clock VALUES(1,0);
CREATE TRIGGER tt_distribution_signoff_clock AFTER INSERT ON tt_reconcile_signoffs
BEGIN UPDATE tt_distribution_clock SET version=version+1 WHERE id=1; END;
CREATE TRIGGER tt_distribution_shares_clock AFTER INSERT ON tt_ownership_shares
BEGIN UPDATE tt_distribution_clock SET version=version+1 WHERE id=1; END;
CREATE TRIGGER tt_distribution_agreement_clock AFTER INSERT ON tt_management_agreements
BEGIN UPDATE tt_distribution_clock SET version=version+1 WHERE id=1; END;
CREATE TRIGGER tt_distribution_payment_clock AFTER INSERT ON tt_payments
BEGIN UPDATE tt_distribution_clock SET version=version+1 WHERE id=1; END;
CREATE TRIGGER tt_distribution_payment_state_clock AFTER UPDATE OF state ON tt_payments
BEGIN UPDATE tt_distribution_clock SET version=version+1 WHERE id=1; END;
CREATE TRIGGER tt_distribution_payment_scope_clock AFTER UPDATE OF unit_id,currency,currency_confirmed ON tt_tenancies
BEGIN UPDATE tt_distribution_clock SET version=version+1 WHERE id=1; END;
CREATE TRIGGER tt_distribution_approved_clock AFTER INSERT ON tt_distribution_approvals
BEGIN UPDATE tt_distribution_clock SET version=version+1 WHERE id=1; END;
CREATE TRIGGER tt_distribution_journal_redaction_clock AFTER UPDATE OF reference ON tt_journal
BEGIN UPDATE tt_distribution_clock SET version=version+1 WHERE id=1; END;
