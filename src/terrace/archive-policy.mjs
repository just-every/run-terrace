import {validateShadowArchive} from './shadow-run-archive.mjs'
import {ArchiveValidationError} from './archive-validation.mjs'
import {validateHapArchive} from './hap-archive.mjs'
import {validatePaymentArchive} from './payment-archive.mjs'
import {validateTrustArchive} from './trust-archive.mjs'
import {validateRentPlanArchive} from './rent-plan-archive.mjs'

async function validateVacancyPlans(db, tables) {
 const plans = tables.tt_vacancy_plans
 if (!plans) return
 const amounts = ['rentCents','renewalRentCents','collectionBp','vacancyDays','makeReadyDays','openingCashCents',
  'concessionCents','payableCents','capitalCents','reserveRequirementCents','distributionsCents',
  'depositsHeldCents','newDepositsCents','depositRefundsCents','afterDistributionsCents','vacantDaysInHorizon']
 const invalidAmounts = amounts.map(field => `json_type(p.snapshot,'$.plan.${field}') IS NOT 'integer'`).join(' OR ')
 const invalid = await db.prepare(`SELECT 1 FROM "${plans}" p
  LEFT JOIN "${tables.tt_turnovers}" b ON b.id=p.turnover_id
  LEFT JOIN "${tables.tt_tenancies}" t ON t.id=p.tenancy_id
  WHERE b.id IS NULL OR t.id IS NULL OR t.unit_id IS NOT b.unit_id OR t.erased_at IS NOT NULL OR t.custody_retired_at IS NOT NULL
  OR date(b.move_out,'+1 day') IS NOT json_extract(p.snapshot,'$.from')
  OR COALESCE(julianday(json_extract(p.snapshot,'$.to'))-julianday(json_extract(p.snapshot,'$.from')),-1) NOT BETWEEN 0 AND 3659
  OR COALESCE(json_extract(p.snapshot,'$.currency'),'')<>'USD'
  OR COALESCE(json_extract(p.snapshot,'$.cadence'),'') NOT IN ('weekly','fortnightly','monthly')
  OR COALESCE(json_extract(p.snapshot,'$.plan.key'),'') NOT IN ('repair','market')
  OR json_type(p.snapshot,'$.assumptions') IS NOT 'object' OR json_type(p.snapshot,'$.agreement') IS NOT 'object'
  OR json_type(p.snapshot,'$.payables') IS NOT 'array' OR json_type(p.snapshot,'$.tasks') IS NOT 'array'
  OR EXISTS(SELECT 1 FROM json_each(p.snapshot,'$.payables') WHERE type<>'object')
  OR EXISTS(SELECT 1 FROM json_each(p.snapshot,'$.tasks') WHERE type<>'object')
  OR ${invalidAmounts} LIMIT 1`).first()
 if (invalid) throw new ArchiveValidationError('A vacancy plan is missing its board, tenancy or reviewed forecast values.')
}

export default {
 product: 'residential/terrace',
 // Repair mail receipts and frozen send identities are portable evidence only; installation fences refuse restored callbacks.
 // SAFE-006: payment recovery cases retain references and assignments as evidence; excluded Checkout links keep restored cases inert.
 // OPS-004: diagnostics store only fixed classifications, counters and non-secret setup metadata; all are portable evidence, never execution authority.
 // ROLE-001: the capability table is product configuration each installation's migrations create, never archived data.
 // OPS-001: API credentials, their token hashes and idempotency records stay in the installation; after a restore the owner mints new ones.
 // PORTAL-007: request evidence is portable, but bearer action links never leave the installation.
 // ROLE-002: portal people, their grants, links and sessions stay in the installation; after a restore the owner invites each person again.
 // SAFE-001: authenticator secrets, recovery codes, passed sessions and failed attempts never leave the installation.
 // Business and policy retirement tombstones travel with the archive to preserve erasure.
 includeTables:['bs_retired','agent_door_retired_refs','agent_door_access_revocations'],
 // The first-run receipt and replay aliases belong to this installation. The company profile and audit travel.
 // Business relay sequence and membership belong to their originating installation.
 excludeTables:['rer_first_run','rer_first_run_rows','agent_door_replay_aliases','agent_door_relay','agent_door_installer_grants','tt_resident_document_shares','tt_application_access','tt_application_decision_reviews','tt_application_links','tt_application_sessions','tt_application_fee_links','tt_card_checkout_links','tt_budget_clock','tt_action_links','tt_report_delivery_holds','tt_report_delivery_events','tt_report_deliveries','tt_reconcile_clock','tt_distribution_clock','tt_erasure_work','tt_role_actions','tt_totp','tt_recovery_codes','tt_factor_sessions','tt_factor_failures','tt_api_credentials','tt_api_credential_portfolios','tt_api_idempotency','tt_portal_identities','tt_portal_grants','tt_portal_links','tt_portal_sessions'],
 requiredConfiguration: ['OWNER_EMAIL','SESSION_SECRET','SETUP_TOKEN','AUTH_ORIGIN','MAIL_PROVIDER','MAIL_FROM','REPAIR_MAIL_WEBHOOK_KEY'],
 async validateStaged({db,tables}) {
  await validateShadowArchive(db,tables);
  await validateTrustArchive(db,tables);
  await validateHapArchive(db,tables);
  await validatePaymentArchive(db,tables);
  await validateRentPlanArchive(db,tables);
  await validateVacancyPlans(db,tables);
  const q=tables.tt_charges, r=tables.tt_receipts, a=tables.tt_adjustments, reversals=tables.tt_receipt_reversals, refunds=tables.tt_financial_recordings;
  const refunded=refunds?`COALESCE((SELECT SUM(x.amount_cents) FROM "${refunds}" x JOIN "${r}" r ON r.id=x.receipt_id WHERE r.charge_id=q.id),0)`:"0";
  if(!q || !r || !a) throw new ArchiveValidationError('Terrace rent tables are required.');
  const bad=await db.prepare(`SELECT 1 FROM "${q}" q WHERE q.amount_cents+COALESCE((SELECT SUM(MAX(resident_delta,0)) FROM "${tables.tt_hap_effects}" e WHERE e.resident_charge_id=q.id),0) < -${refunded}-COALESCE((SELECT SUM(r.amount_cents) FROM "${reversals}" x JOIN "${r}" r ON r.id=x.receipt_id WHERE r.charge_id=q.id),0)+COALESCE((SELECT SUM(amount_cents) FROM "${r}" WHERE charge_id=q.id),0)+COALESCE((SELECT SUM(amount_cents) FROM "${a}" WHERE charge_id=q.id),0) LIMIT 1`).first();
  if(bad) throw new ArchiveValidationError('Receipt and adjustment totals exceed the charge.');
  const hap=tables.tt_hap_charges,tenancies=tables.tt_tenancies;
  if(hap&&tenancies){
   const invalid=await db.prepare(`SELECT 1 FROM "${hap}" h LEFT JOIN "${tenancies}" t ON t.id=h.tenancy_id WHERE t.id IS NULL OR h.currency<>'USD' OR t.currency<>'USD' OR h.amount_cents<=0 OR h.amount_cents>100000000 OR h.due_date<h.period_start OR h.due_date>h.period_end OR NOT EXISTS(SELECT 1 FROM "${tables.tt_journal}" j WHERE j.source_kind='hap_charge' AND j.source_id=h.id AND j.tenancy_id=h.tenancy_id) OR h.amount_cents<>(SELECT COALESCE(SUM(json_extract(l.value,'$.debit')),0) FROM "${tables.tt_journal}" j,json_each(j.lines) l WHERE j.source_kind='hap_charge' AND j.source_id=h.id AND json_extract(l.value,'$.account')='receivable') LIMIT 1`).first();
   if(invalid)throw new ArchiveValidationError('HAP receivable archive lacks valid currency, dates, tenancy or journal evidence.');
  }
  const j=tables.tt_journal,chart=tables.tt_gl_accounts;
  const chargebacks=tables.tt_work_chargebacks,approvals=tables.tt_work_chargeback_approvals;
  if(chargebacks&&approvals&&j){
   const bad=await db.prepare(`SELECT 1 FROM "${chargebacks}" c LEFT JOIN "${j}" s ON s.id=c.source_id WHERE s.id IS NULL OR s.source_kind NOT IN ('bill','stock_use') OR c.amount_cents<=0 OR c.amount_cents>(SELECT COALESCE(SUM(json_extract(l.value,'$.debit')),0) FROM json_each(s.lines) l WHERE json_extract(l.value,'$.account')='expense') OR (SELECT SUM(x.amount_cents) FROM "${chargebacks}" x JOIN "${approvals}" a ON a.chargeback_id=x.id WHERE x.source_id=c.source_id)>(SELECT COALESCE(SUM(json_extract(l.value,'$.debit')),0) FROM json_each(s.lines) l WHERE json_extract(l.value,'$.account')='expense') LIMIT 1`).first();
   if(bad)throw new ArchiveValidationError('Chargeback archive exceeds or lacks its recorded source cost.');
   const mismatch=await db.prepare(`SELECT 1 FROM "${approvals}" a LEFT JOIN "${chargebacks}" c ON c.id=a.chargeback_id LEFT JOIN "${j}" s ON s.id=c.source_id LEFT JOIN "${j}" p ON p.source_kind='chargeback' AND p.source_id=c.id WHERE c.id IS NULL OR p.id IS NULL OR p.owner_key<>s.owner_key OR p.property_id IS NOT s.property_id OR p.tenancy_id<>c.tenancy_id OR p.lines<>json_array(json_object('account','receivable','debit',c.amount_cents,'credit',0),json_object('account','expense','debit',0,'credit',c.amount_cents)) LIMIT 1`).first();
   if(mismatch)throw new ArchiveValidationError('Chargeback archive approval and beneficiary posting differ.');
  }

  if(j&&chart){
   const invalid=await db.prepare(`SELECT 1 FROM "${j}" j WHERE currency<>'USD' OR json_type(lines)<>'array' OR json_array_length(lines)<2 OR (SELECT SUM(json_extract(value,'$.debit')-json_extract(value,'$.credit')) FROM json_each(j.lines))<>0 OR EXISTS(SELECT 1 FROM json_each(j.lines) l LEFT JOIN (SELECT * FROM tt_gl_chart WHERE created_by='migration' UNION ALL SELECT * FROM "${chart}") a ON a.code=json_extract(l.value,'$.account') WHERE a.code IS NULL OR (a.fund<>'both' AND a.fund<>j.fund) OR json_type(l.value,'$.debit') IS NOT 'integer' OR json_type(l.value,'$.credit') IS NOT 'integer' OR json_extract(l.value,'$.debit')<0 OR json_extract(l.value,'$.credit')<0 OR (json_extract(l.value,'$.debit')=0)=(json_extract(l.value,'$.credit')=0)) LIMIT 1`).first();
   if(invalid)throw new ArchiveValidationError('Unbalanced or invalid journal in archive.');
   const overridden=await db.prepare(`SELECT 1 FROM "${chart}" WHERE code IN (SELECT code FROM tt_gl_chart WHERE created_by='migration') LIMIT 1`).first();
   if(overridden)throw new ArchiveValidationError('Archive cannot redefine a built-in chart account.');
   const reversal=await db.prepare(`SELECT 1 FROM "${j}" r LEFT JOIN "${j}" o ON o.id=r.reversal_of WHERE r.reversal_of IS NOT NULL AND (o.id IS NULL OR o.reversal_of IS NOT NULL OR r.owner_key<>o.owner_key OR r.property_id IS NOT o.property_id OR r.tenancy_id IS NOT o.tenancy_id OR r.vendor_id IS NOT o.vendor_id OR r.fund<>o.fund OR r.lines<>(SELECT json_group_array(json_object('account',json_extract(value,'$.account'),'debit',json_extract(value,'$.credit'),'credit',json_extract(value,'$.debit'))) FROM json_each(o.lines))) LIMIT 1`).first();
   if(reversal)throw new ArchiveValidationError('Archive reversal does not match its original.');
  }
 }
};
