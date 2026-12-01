import {ArchiveValidationError} from './archive-validation.mjs'
// Validate financial custody in staging before any restored product row becomes live.
export async function validatePaymentArchive(db,tables){
 const need=['tt_payments','tt_payment_allocations','tt_receipts','tt_charges','tt_adjustments','tt_receipt_reversals','tt_payment_policies','tt_financial_actions','tt_financial_revisions','tt_financial_approvals','tt_financial_recordings','tt_late_fees','tt_journal'];
 if(!need.every(n=>tables[n]))return;
 const [p,a,r,q,d,x,k,f,v,b,z,l,j]=need.map(n=>'"'+tables[n]+'"');
 const invalid=async sql=>!!await db.prepare(sql+' LIMIT 1').first();
 if(await invalid(`SELECT 1 FROM ${p} p LEFT JOIN ${k} k ON k.id=p.policy_id WHERE k.id IS NULL OR k.tenancy_id<>p.tenancy_id OR json_extract(p.snapshot,'$.policyVersion')<>k.version OR p.amount_cents<>p.credit_cents+COALESCE((SELECT SUM(amount_cents) FROM ${a} WHERE payment_id=p.id),0)`))throw new ArchiveValidationError('Payment allocation totals do not match their approved policy and funds.');
 if(await invalid(`SELECT 1 FROM ${a} a LEFT JOIN ${p} p ON p.id=a.payment_id LEFT JOIN ${q} q ON q.id=a.charge_id LEFT JOIN ${r} r ON r.id=a.receipt_id WHERE p.id IS NULL OR q.id IS NULL OR p.tenancy_id<>q.tenancy_id OR a.amount_cents<=0 OR (p.state='settled' AND (r.id IS NULL OR r.charge_id<>q.id OR r.amount_cents<>a.amount_cents)) OR (p.state<>'settled' AND r.id IS NOT NULL)`))throw new ArchiveValidationError('Payment settlement does not match its reserved receipt allocation.');
 const offline=['tt_offline_deposits','tt_offline_deposit_outcomes','tt_reconcile_matches','tt_reconcile_statements','tt_payment_events','tt_tenancies','tt_reconcile_sources','tt_trust_allocations'];
 if(offline.every(n=>tables[n])){
  const [deposits,outcomes,matches,statements,events,tenancies,sources,trust]=offline.map(n=>'"'+tables[n]+'"');
  if(await invalid(`WITH evidence AS (
   SELECT o.payment_id,o.outcome,m.bank_id,s.bank_id AS statement_bank,m.method,
          json_extract(line.value,'$.day') AS day,json_extract(line.value,'$.amountCents') AS cents,
          COALESCE(NULLIF(json_extract(line.value,'$.checkNumber'),''),json_extract(line.value,'$.traceNumber')) AS instrument
   FROM ${outcomes} o JOIN ${matches} m ON m.id=o.match_id
   JOIN ${statements} s ON s.id=m.statement_id
   LEFT JOIN json_each(s.lines) line ON json_extract(line.value,'$.key')=m.bank_key
  )
  SELECT 1 FROM ${deposits} d JOIN ${p} p ON p.id=d.payment_id JOIN ${tenancies} t ON t.id=p.tenancy_id
  LEFT JOIN evidence c ON c.payment_id=p.id AND c.outcome='cleared'
  LEFT JOIN evidence b ON b.payment_id=p.id AND b.outcome='returned'
  WHERE p.method NOT IN ('check','money_order') OR p.credit_cents<>0 OR (p.state='settled')<>(c.payment_id IS NOT NULL)
   OR (c.payment_id IS NOT NULL AND (
    c.method<>'deposit_clear' OR c.bank_id<>c.statement_bank OR c.cents IS NOT p.amount_cents OR c.day<p.received_date
    OR (t.erased_at IS NULL AND c.instrument IS NOT d.instrument_number)
    OR NOT EXISTS(SELECT 1 FROM ${events} e WHERE e.payment_id=p.id AND e.state='settled' AND e.on_day=c.day)
   ))
   OR (b.payment_id IS NOT NULL AND (
    b.method<>'deposit_return' OR b.bank_id<>b.statement_bank OR b.bank_id IS NOT c.bank_id OR b.cents IS NOT -p.amount_cents OR b.day<c.day
    OR (t.erased_at IS NULL AND b.instrument IS NOT d.instrument_number)
    OR NOT EXISTS(SELECT 1 FROM ${events} e WHERE e.payment_id=p.id AND e.state='returned' AND e.on_day=b.day)
   ))
   OR EXISTS(SELECT 1 FROM ${a} a LEFT JOIN ${r} r ON r.id=a.receipt_id
    LEFT JOIN ${x} x ON x.receipt_id=r.id WHERE a.payment_id=p.id
      AND (r.received_date IS NOT c.day OR x.day IS NOT b.day))`))
   throw new ArchiveValidationError('Paper deposit outcomes do not match the bank lines and retained receipts.');
  if(await invalid(`WITH expected AS (
   SELECT o.match_id,tr.bank_id,'journal:'||j.id AS source_key,
          SUM(json_extract(l.value,'$.debit')-json_extract(l.value,'$.credit')) AS cents
   FROM ${outcomes} o JOIN ${a} a ON a.payment_id=o.payment_id
   LEFT JOIN ${x} x ON x.receipt_id=a.receipt_id
   JOIN ${j} j ON (o.outcome='cleared' AND j.source_kind='receipt' AND j.source_id=a.receipt_id)
                OR (o.outcome='returned' AND j.source_kind='receipt_reversal' AND j.source_id=x.id)
   JOIN ${trust} tr ON tr.journal_id=j.id, json_each(j.lines) l
   WHERE json_extract(l.value,'$.account')='cash'
   GROUP BY o.match_id,tr.bank_id,j.id
  )
  SELECT 1 FROM ${matches} m
  JOIN ${outcomes} o ON o.match_id=m.id JOIN ${p} p ON p.id=o.payment_id
  WHERE (SELECT SUM(e.cents) FROM expected e WHERE e.match_id=m.id) IS NOT
        (CASE o.outcome WHEN 'cleared' THEN p.amount_cents ELSE -p.amount_cents END)
     OR EXISTS(SELECT 1 FROM expected e WHERE e.match_id=m.id AND (e.bank_id<>m.bank_id OR NOT EXISTS(
      SELECT 1 FROM ${sources} s WHERE s.match_id=e.match_id AND s.bank_id=e.bank_id AND s.source_key=e.source_key)))
     OR EXISTS(SELECT 1 FROM ${sources} s WHERE s.match_id=m.id AND NOT EXISTS(
      SELECT 1 FROM expected e WHERE e.match_id=s.match_id AND e.bank_id=s.bank_id AND e.source_key=s.source_key))
  UNION ALL
  SELECT 1 FROM ${matches} m WHERE m.method IN ('deposit_clear','deposit_return')
   AND NOT EXISTS(SELECT 1 FROM ${outcomes} o WHERE o.match_id=m.id)`))
   throw new ArchiveValidationError('Paper deposit bank matches must retain their exact cash journal sources.');
 }
 if(await invalid(`SELECT 1 FROM ${q} q WHERE q.amount_cents-COALESCE((SELECT SUM(amount_cents) FROM ${r} WHERE charge_id=q.id),0)+COALESCE((SELECT SUM(r.amount_cents) FROM ${x} x JOIN ${r} r ON r.id=x.receipt_id WHERE r.charge_id=q.id),0)+COALESCE((SELECT SUM(z.amount_cents) FROM ${z} z JOIN ${r} r ON r.id=z.receipt_id WHERE r.charge_id=q.id),0)-COALESCE((SELECT SUM(amount_cents) FROM ${d} WHERE charge_id=q.id),0)<COALESCE((SELECT SUM(a.amount_cents) FROM ${a} a JOIN ${p} p ON p.id=a.payment_id WHERE a.charge_id=q.id AND p.state='pending'),0)`))throw new ArchiveValidationError('Pending payment reservations exceed the restored unpaid balance.');
 if(await invalid(`SELECT 1 FROM ${z} z LEFT JOIN ${f} f ON f.id=z.action_id LEFT JOIN ${v} v ON v.action_id=f.id AND v.version=z.version LEFT JOIN ${b} b ON b.action_id=f.id AND b.version=z.version WHERE f.id IS NULL OR f.state<>'recorded' OR f.version<>z.version OR v.action_id IS NULL OR b.action_id IS NULL OR b.fingerprint<>v.fingerprint OR z.amount_cents<>json_extract(v.payload,'$.amountCents') OR z.on_day<>json_extract(v.payload,'$.on') OR (f.kind='refund' AND z.receipt_id IS NOT json_extract(v.payload,'$.receiptId')) OR (f.kind<>'refund' AND z.receipt_id IS NOT NULL)`))throw new ArchiveValidationError('Financial recording lacks its exact approved revision.');
 if(await invalid(`SELECT 1 FROM ${z} z JOIN ${v} v ON v.action_id=z.action_id AND v.version=z.version WHERE z.receipt_id IS NOT NULL AND (z.amount_cents<>(SELECT SUM(json_extract(e.value,'$.amountCents')) FROM json_each(v.source_snapshot,'$.ownerEffects') e) OR EXISTS(SELECT 1 FROM json_each(v.source_snapshot,'$.ownerEffects') e WHERE json_extract(e.value,'$.amountCents')<>COALESCE((SELECT SUM(json_extract(l.value,'$.credit')) FROM ${j} j,json_each(j.lines) l WHERE j.source_kind='refund' AND j.source_id=z.id AND j.owner_key=json_extract(e.value,'$.ownerId') AND json_extract(l.value,'$.account')='cash'),0)))`))throw new ArchiveValidationError('Refund owner entries do not match the frozen approval.');
 if(await invalid(`SELECT 1 FROM ${j} refund JOIN ${z} z ON z.id=refund.source_id WHERE refund.source_kind='refund' AND NOT EXISTS(SELECT 1 FROM ${j} original WHERE original.source_kind='receipt' AND original.source_id=z.receipt_id AND original.owner_key=refund.owner_key AND original.property_id IS refund.property_id AND original.tenancy_id IS refund.tenancy_id AND original.fund=refund.fund)`))throw new ArchiveValidationError('Refund changes an original receipt owner or fund.');
 if(await invalid(`SELECT 1 FROM ${j} original WHERE original.source_kind='receipt' AND (SELECT COALESCE(SUM(json_extract(l.value,'$.credit')),0) FROM ${j} refund JOIN ${z} z ON z.id=refund.source_id,json_each(refund.lines) l WHERE refund.source_kind='refund' AND z.receipt_id=original.source_id AND refund.owner_key=original.owner_key AND json_extract(l.value,'$.account')='cash')>(SELECT SUM(json_extract(l.value,'$.debit')) FROM json_each(original.lines) l WHERE json_extract(l.value,'$.account')='cash')`))throw new ArchiveValidationError('Refunds overdraw an original owner allocation.');
 if(tables.tt_financial_cancellations&&await invalid(`SELECT 1 FROM "${tables.tt_financial_cancellations}" c JOIN ${z} z ON z.action_id=c.action_id AND z.version=c.version`))throw new ArchiveValidationError('A cancelled financial revision cannot have an execution record.');
 if(await invalid(`SELECT 1 FROM ${r} r WHERE COALESCE((SELECT SUM(amount_cents) FROM ${z} WHERE receipt_id=r.id),0)>r.amount_cents OR (EXISTS(SELECT 1 FROM ${x} WHERE receipt_id=r.id) AND EXISTS(SELECT 1 FROM ${z} WHERE receipt_id=r.id))`))throw new ArchiveValidationError('Refunds and reversals exceed the original receipt.');
 if(await invalid(`SELECT 1 FROM ${l} l LEFT JOIN ${q} q ON q.id=l.fee_charge_id LEFT JOIN ${q} s ON s.id=l.source_charge_id WHERE q.id IS NULL OR s.id IS NULL OR q.tenancy_id<>s.tenancy_id OR q.amount_cents<>json_extract(l.snapshot,'$.feeCents') OR EXISTS(SELECT 1 FROM ${l} other WHERE other.fee_charge_id=l.source_charge_id)`))throw new ArchiveValidationError('Late-fee source or frozen calculation is inconsistent.');
}
