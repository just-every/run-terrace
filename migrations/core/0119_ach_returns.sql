-- PAY-008: append a return outcome while keeping the original settlement and allocations.
INSERT INTO tt_role_actions(role,action) SELECT role,'payment.return' FROM tt_role_actions WHERE action='rent.reverse-receipt';
CREATE UNIQUE INDEX tt_payment_return_once ON tt_payment_events(payment_id) WHERE state='returned';
CREATE TRIGGER tt_payment_return_kept BEFORE DELETE ON tt_payment_events WHEN OLD.state='returned' BEGIN
 SELECT RAISE(ABORT,'ACH returns are never deleted');
END;
CREATE TRIGGER tt_payment_return_fixed BEFORE UPDATE ON tt_payment_events WHEN (OLD.state='returned' OR NEW.state='returned') AND NOT (
 EXISTS(SELECT 1 FROM tt_payments p JOIN tt_erasure_work w ON w.tenancy_id=p.tenancy_id WHERE p.id=OLD.payment_id)
 AND NEW.reference=OLD.id AND NEW.id=OLD.id AND NEW.payment_id=OLD.payment_id AND NEW.state=OLD.state
 AND NEW.on_day=OLD.on_day AND NEW.recorded_by=OLD.recorded_by AND NEW.recorded_at=OLD.recorded_at
) BEGIN
 SELECT RAISE(ABORT,'ACH returns are never edited');
END;
