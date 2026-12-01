-- PAY-007: one clearing and one return match per instrument, each tied to immutable bank evidence.
CREATE TABLE tt_offline_deposit_outcomes (
 payment_id TEXT NOT NULL REFERENCES tt_offline_deposits(payment_id),
 outcome TEXT NOT NULL CHECK(outcome IN ('cleared','returned')),
 match_id TEXT NOT NULL UNIQUE REFERENCES tt_reconcile_matches(id),
 PRIMARY KEY(payment_id,outcome)
);
CREATE TRIGGER tt_offline_deposit_outcome_kept BEFORE DELETE ON tt_offline_deposit_outcomes
BEGIN SELECT RAISE(ABORT,'Offline deposit outcomes are never deleted'); END;
CREATE TRIGGER tt_offline_deposit_outcome_immutable BEFORE UPDATE ON tt_offline_deposit_outcomes
BEGIN SELECT RAISE(ABORT,'Offline deposit outcomes are never edited'); END;
INSERT INTO tt_role_actions(role,action)
SELECT role,'reconcile.deposit.clear' FROM tt_role_actions WHERE action='reconcile.match'
AND role IN (SELECT role FROM tt_role_actions WHERE action='payment.settle');
INSERT INTO tt_role_actions(role,action)
SELECT role,'reconcile.deposit.return' FROM tt_role_actions WHERE action='reconcile.match'
AND role IN (SELECT role FROM tt_role_actions WHERE action='rent.reverse-receipt');
