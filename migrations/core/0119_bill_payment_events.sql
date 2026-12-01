-- ACCT-008: append-only evidence of full external vendor payments and returns.
CREATE TABLE tt_bill_payment_events (
 id TEXT PRIMARY KEY,
 bill_id TEXT NOT NULL,
 version INTEGER NOT NULL,
 settlement_id TEXT UNIQUE REFERENCES tt_bill_payment_events(id),
 day TEXT NOT NULL,
 bank_reference TEXT NOT NULL COLLATE NOCASE UNIQUE,
 amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
 recorded_by TEXT NOT NULL,
 recorded_at TEXT NOT NULL,
 FOREIGN KEY (bill_id,version) REFERENCES tt_bill_approvals(bill_id,version)
);
CREATE INDEX tt_bill_payment_revision ON tt_bill_payment_events(bill_id,version,day);
CREATE TRIGGER tt_bill_payment_event_immutable BEFORE UPDATE ON tt_bill_payment_events
 BEGIN SELECT RAISE(ABORT,'Bill payment evidence is never edited'); END;
CREATE TRIGGER tt_bill_payment_event_kept BEFORE DELETE ON tt_bill_payment_events
 BEGIN SELECT RAISE(ABORT,'Bill payment evidence is never deleted'); END;

INSERT INTO tt_role_actions(role,action) VALUES
 ('portfolio_manager','bill.settle'),('portfolio_manager','bill.return'),
 ('bookkeeper','bill.settle'),('bookkeeper','bill.return');
