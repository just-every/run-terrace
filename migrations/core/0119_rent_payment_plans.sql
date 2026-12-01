-- PAY-011: staff-approved terms and separately recorded resident agreement.
CREATE TABLE tt_rent_plans (
 id TEXT PRIMARY KEY,
 tenancy_id TEXT NOT NULL REFERENCES tt_tenancies(id) ON DELETE CASCADE,
 installments TEXT NOT NULL CHECK(json_valid(installments) AND json_type(installments)='array'),
 approved_by TEXT NOT NULL,
 approved_at TEXT NOT NULL,
 approved_on TEXT NOT NULL,
 approval_reference TEXT NOT NULL,
 agreed_on TEXT,
 agreement_reference TEXT,
 recorded_by TEXT,
 recorded_at TEXT,
 CHECK((agreed_on IS NULL AND agreement_reference IS NULL AND recorded_by IS NULL AND recorded_at IS NULL)
   OR (agreed_on IS NOT NULL AND agreed_on>=approved_on AND agreement_reference IS NOT NULL AND recorded_by IS NOT NULL AND recorded_at IS NOT NULL))
);
CREATE INDEX tt_rent_plans_tenancy ON tt_rent_plans(tenancy_id,approved_on);
CREATE TABLE tt_rent_plan_charges (
 plan_id TEXT NOT NULL REFERENCES tt_rent_plans(id) ON DELETE CASCADE,
 charge_id TEXT NOT NULL UNIQUE REFERENCES tt_charges(id) ON DELETE CASCADE,
 balance_cents INTEGER NOT NULL CHECK(balance_cents>0),
 baseline_receipt_cents INTEGER NOT NULL CHECK(baseline_receipt_cents>=0),
 PRIMARY KEY(plan_id,charge_id)
);
CREATE TRIGGER tt_rent_plan_terms_fixed
 BEFORE UPDATE OF id,tenancy_id,installments,approved_by,approved_at,approved_on,approval_reference ON tt_rent_plans
 BEGIN SELECT RAISE(ABORT,'Approved plan terms are never edited'); END;
CREATE TRIGGER tt_rent_plan_agreement_fixed
 BEFORE UPDATE ON tt_rent_plans WHEN OLD.agreed_on IS NOT NULL OR NEW.agreed_on IS NULL
 BEGIN SELECT RAISE(ABORT,'Recorded plan agreements are never edited'); END;
CREATE TRIGGER tt_rent_plan_charge_fixed BEFORE UPDATE ON tt_rent_plan_charges
 BEGIN SELECT RAISE(ABORT,'Approved plan charges are never edited'); END;
INSERT INTO tt_role_actions(role,action)
 SELECT role,'delinquency.plan.approve' FROM tt_role_actions WHERE action='delinquency.assign';
INSERT INTO tt_role_actions(role,action)
 SELECT role,'delinquency.plan.agree' FROM tt_role_actions WHERE action='delinquency.assign';
