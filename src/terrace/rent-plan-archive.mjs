import {ArchiveValidationError} from './archive-validation.mjs'

// Foreign keys alone do not establish that a plan and its charges share a household.
export async function validateRentPlanArchive(db, tables) {
 const {tt_rent_plans: plans, tt_rent_plan_charges: covered, tt_charges: charges, tt_tenancies: tenancies} = tables
 if (!plans && !covered) return
 if (!plans || !covered || !charges || !tenancies) throw new ArchiveValidationError('Rent payment plan archive is incomplete.')
 const wrongHousehold = await db.prepare(`
  SELECT 1 FROM "${covered}" c
  LEFT JOIN "${plans}" p ON p.id=c.plan_id
  LEFT JOIN "${charges}" q ON q.id=c.charge_id AND q.tenancy_id=p.tenancy_id
  WHERE q.id IS NULL OR q.due_date>p.approved_on
   OR typeof(c.balance_cents)<>'integer' OR c.balance_cents<=0
   OR typeof(c.baseline_receipt_cents)<>'integer' OR c.baseline_receipt_cents<0
  LIMIT 1
 `).first()
 if (wrongHousehold) throw new ArchiveValidationError('Rent payment plan charges must be valid charges due in the same household.')
 const invalidPlans = await db.prepare(`
  SELECT 1 FROM "${plans}" p LEFT JOIN "${tenancies}" t ON t.id=p.tenancy_id
  WHERE t.id IS NULL OR t.erased_at IS NOT NULL OR date(p.approved_on,'+0 days') IS NOT p.approved_on
   OR julianday(p.approved_at) IS NULL OR NOT (length(trim(p.approval_reference)) BETWEEN 1 AND 500)
   OR (p.agreed_on IS NOT NULL AND (
    date(p.agreed_on,'+0 days') IS NOT p.agreed_on OR p.agreed_on<p.approved_on
    OR julianday(p.recorded_at) IS NULL OR julianday(p.recorded_at)<julianday(p.approved_at)
    OR NOT (length(trim(p.agreement_reference)) BETWEEN 1 AND 500)))
   OR CASE
    WHEN NOT json_valid(p.installments) THEN 1
    WHEN json_type(p.installments)<>'array' OR json_array_length(p.installments) NOT BETWEEN 2 AND 60 THEN 1
    WHEN EXISTS(
     SELECT 1 FROM json_each(p.installments) i
     WHERE CASE WHEN i.type<>'object' THEN 1 ELSE
      json_type(i.value,'$.dueDate') IS NOT 'text'
      OR date(i.value->>'dueDate','+0 days') IS NOT (i.value->>'dueDate')
      OR (i.value->>'dueDate')<p.approved_on
      OR (i.value->>'dueDate')<=json_extract(p.installments,'$['||(NULLIF(i.key,0)-1)||'].dueDate')
      OR json_type(i.value,'$.amountCents') IS NOT 'integer'
      OR (i.value->>'amountCents') NOT BETWEEN 1 AND 100000000
     END
    ) THEN 1
    ELSE (SELECT SUM(value->>'amountCents') FROM json_each(p.installments))
     IS NOT (SELECT SUM(c.balance_cents) FROM "${covered}" c WHERE c.plan_id=p.id)
   END
  LIMIT 1
 `).first()
 if (invalidPlans) throw new ArchiveValidationError('Rent payment plan terms must match their dated approval and covered balances.')
}
