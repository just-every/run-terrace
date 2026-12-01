-- PAY-007: a paper instrument is recorded separately from its eventual receipts.
CREATE TABLE tt_offline_deposits (
 payment_id TEXT PRIMARY KEY REFERENCES tt_payments(id),
 instrument_number TEXT NOT NULL
);
CREATE TRIGGER tt_offline_deposit_kept BEFORE DELETE ON tt_offline_deposits
BEGIN SELECT RAISE(ABORT,'Offline deposits are never deleted'); END;
CREATE TRIGGER tt_offline_deposit_immutable BEFORE UPDATE ON tt_offline_deposits
WHEN NOT (NEW.payment_id=OLD.payment_id AND NEW.instrument_number=OLD.payment_id AND EXISTS(
 SELECT 1 FROM tt_payments p JOIN tt_erasure_work w ON w.tenancy_id=p.tenancy_id WHERE p.id=OLD.payment_id
))
BEGIN SELECT RAISE(ABORT,'Offline deposits are never edited'); END;
INSERT INTO tt_role_actions(role,action) SELECT role,'payment.deposit' FROM tt_role_actions WHERE action='payment.record';
