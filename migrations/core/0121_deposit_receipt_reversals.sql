-- ACCT-003 inherits ACCT-001: a recorded security-deposit receipt is corrected by a reversing entry, never rewritten.
-- Each reversal is an append-only row pointing at the receipt; the receipt row stays unchanged.
CREATE TABLE tt_deposit_receipt_reversals (
 id TEXT PRIMARY KEY,
 receipt_id TEXT NOT NULL UNIQUE REFERENCES tt_deposit_receipts(id),
 day TEXT NOT NULL,
 reference TEXT NOT NULL,
 reason TEXT NOT NULL,
 recorded_by TEXT NOT NULL,
 recorded_at TEXT NOT NULL
);
CREATE TRIGGER tt_deposit_receipt_reversal_valid BEFORE INSERT ON tt_deposit_receipt_reversals BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM tt_deposit_receipts r WHERE r.id=NEW.receipt_id AND r.received_on<=NEW.day) THEN RAISE(ABORT,'invalid_reversal') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM tt_period_closes WHERE month=substr(NEW.day,1,7) AND reopened_at IS NULL) THEN RAISE(ABORT,'period_closed') END;
END;
-- The inverse of every owner's receipt posting, so each beneficiary, bank and deposit liability nets back exactly.
CREATE TRIGGER tt_deposit_receipt_reverse_journal AFTER INSERT ON tt_deposit_receipt_reversals BEGIN
 INSERT INTO tt_journal(id,day,property_id,owner_key,tenancy_id,vendor_id,fund,source_kind,source_id,reference,lines,reversal_of,recorded_by,recorded_at)
 SELECT NEW.id||':'||j.id,NEW.day,j.property_id,j.owner_key,j.tenancy_id,j.vendor_id,j.fund,'deposit_receipt_reversal',NEW.id,NEW.reference,
  (SELECT json_group_array(json_object('account',json_extract(value,'$.account'),'debit',json_extract(value,'$.credit'),'credit',json_extract(value,'$.debit'))) FROM json_each(j.lines)),
  j.id,NEW.recorded_by,NEW.recorded_at
 FROM tt_journal j WHERE j.source_kind='deposit_receipt' AND j.source_id=NEW.receipt_id;
END;
CREATE TRIGGER tt_deposit_receipt_reversal_kept BEFORE DELETE ON tt_deposit_receipt_reversals
BEGIN SELECT RAISE(ABORT,'Deposit receipt reversals are never deleted'); END;
-- Erasure may only replace the free-text reference and reason; the amount, day and receipt link stay.
CREATE TRIGGER tt_deposit_receipt_reversal_immutable BEFORE UPDATE ON tt_deposit_receipt_reversals
WHEN NOT(EXISTS(SELECT 1 FROM tt_deposit_receipts r JOIN tt_erasure_work w ON w.tenancy_id=r.tenancy_id WHERE r.id=OLD.receipt_id)
 AND NEW.reference=OLD.id AND NEW.reason='Retained accounting record' AND NEW.id=OLD.id AND NEW.receipt_id=OLD.receipt_id
 AND NEW.day=OLD.day AND NEW.recorded_by=OLD.recorded_by AND NEW.recorded_at=OLD.recorded_at)
BEGIN SELECT RAISE(ABORT,'Deposit receipt reversals are never edited'); END;
INSERT INTO tt_role_actions(role,action) VALUES
 ('portfolio_manager','deposit.reverse'),('bookkeeper','deposit.reverse');
