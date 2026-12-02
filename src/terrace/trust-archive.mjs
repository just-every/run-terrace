import {ArchiveValidationError} from './archive-validation.mjs'
// Validate staged custody before Base installs any archive rows; source amounts stay authoritative.
export async function validateTrustArchive(db,tables){
 const names=['tt_trust_mappings','tt_trust_allocations','tt_trust_transfers','tt_trust_approvals','tt_trust_recordings','tt_operating_accounts','tt_journal'];
 if(!names.every(n=>tables[n]))return;
 const [m,a,t,p,r,b,j]=names.map(n=>'"'+tables[n]+'"');
 const receipts=tables.tt_deposit_receipts;
 if(receipts)await validateDepositReceipts(db,'"'+receipts+'"',j,a,
  '"'+tables.tt_tenancies+'"','"'+tables.tt_lease_versions+'"',b,tables.tt_deposit_receipt_reversals?'"'+tables.tt_deposit_receipt_reversals+'"':null);
 else if(await db.prepare(`SELECT 1 FROM ${j} WHERE source_kind IN ('deposit_receipt','deposit_receipt_reversal') LIMIT 1`).first())
  throw new ArchiveValidationError('Archive deposit journal is missing its receipts.');
 const invalid=async sql=>!!await db.prepare(sql+' LIMIT 1').first();
 if(await invalid(`SELECT 1 FROM ${m} m LEFT JOIN ${b} b ON b.id=m.bank_id WHERE b.id IS NULL OR NOT((m.fund='deposit' AND b.purpose='deposit') OR (m.fund='operating' AND b.purpose IN ('operating','rent_trust'))) OR EXISTS(SELECT 1 FROM ${m} x JOIN ${b} y ON y.id=x.bank_id WHERE x.property_id=m.property_id AND y.entity_id<>b.entity_id)`))throw new ArchiveValidationError('Archive bank mapping violates designated fund or legal entity.');
 if(await invalid(`SELECT 1 FROM ${a} a LEFT JOIN ${j} j ON j.id=a.journal_id WHERE j.id IS NULL OR NOT EXISTS(SELECT 1 FROM ${m} m WHERE m.property_id=j.property_id AND m.bank_id=a.bank_id AND m.fund=j.fund)`))throw new ArchiveValidationError('Archive custody allocation has no authorized journal source.');
 if(await invalid(`SELECT 1 FROM ${t} t LEFT JOIN ${b} f ON f.id=t.from_bank LEFT JOIN ${b} z ON z.id=t.to_bank WHERE f.id IS NULL OR z.id IS NULL OR f.purpose<>z.purpose OR t.from_bank=t.to_bank OR t.amount_cents<=0 OR NOT EXISTS(SELECT 1 FROM ${m} m WHERE m.property_id=t.property_id AND m.bank_id=t.from_bank AND m.fund=t.fund) OR NOT EXISTS(SELECT 1 FROM ${m} m WHERE m.property_id=t.property_id AND m.bank_id=t.to_bank AND m.fund=t.fund)`))throw new ArchiveValidationError('Archive transfer crosses a designated bank boundary.');
 if(await invalid(`SELECT 1 FROM ${r} r WHERE NOT EXISTS(SELECT 1 FROM ${p} p JOIN ${t} t ON t.id=p.transfer_id WHERE p.transfer_id=r.transfer_id)`))throw new ArchiveValidationError('Archive transfer recording has no human approval.');
 if(await invalid(`SELECT 1 FROM (
 SELECT a.bank_id,j.property_id,j.owner_key,j.fund,SUM(json_extract(l.value,'$.debit')-json_extract(l.value,'$.credit')) AS n FROM ${a} a JOIN ${j} j ON j.id=a.journal_id,json_each(j.lines) l WHERE json_extract(l.value,'$.account')='cash' GROUP BY a.bank_id,j.property_id,j.owner_key,j.fund
 UNION ALL SELECT t.from_bank,t.property_id,t.owner_id,t.fund,-t.amount_cents FROM ${r} r JOIN ${t} t ON t.id=r.transfer_id
 UNION ALL SELECT t.to_bank,t.property_id,t.owner_id,t.fund,t.amount_cents FROM ${r} r JOIN ${t} t ON t.id=r.transfer_id
 ) GROUP BY bank_id,property_id,owner_key,fund HAVING SUM(n)<0`))throw new ArchiveValidationError('Archive overdraws a bank beneficiary balance.');
}

async function validateDepositReceipts(db,receipts,journal,allocations,tenancies,versions,banks,reversalTable){
 // An archive from before deposit reversals existed carries none.
 const reversals=reversalTable??'(SELECT NULL AS id,NULL AS receipt_id,NULL AS day WHERE 0)';
 const orphan=await db.prepare(`SELECT 1 FROM ${journal} j
  WHERE j.source_kind='deposit_receipt' AND NOT EXISTS(SELECT 1 FROM ${receipts} r WHERE r.id=j.source_id) LIMIT 1`).first();
 // Each reversal points at a receipt it does not predate and posts the exact inverse of every owner's receipt entry, and nothing else.
 const badReversal=await db.prepare(`SELECT 1 FROM ${reversals} x LEFT JOIN ${receipts} r ON r.id=x.receipt_id
  WHERE r.id IS NULL OR x.day<r.received_on
   OR (SELECT COUNT(*) FROM ${journal} o WHERE o.source_kind='deposit_receipt' AND o.source_id=r.id)
    <>(SELECT COUNT(*) FROM ${journal} v JOIN ${journal} o ON o.id=v.reversal_of AND o.source_kind='deposit_receipt' AND o.source_id=r.id
     WHERE v.source_kind='deposit_receipt_reversal' AND v.source_id=x.id AND v.day=x.day AND v.fund=o.fund
      AND v.property_id IS o.property_id AND v.owner_key=o.owner_key AND v.tenancy_id IS o.tenancy_id
      AND (SELECT bank_id FROM ${allocations} WHERE journal_id=v.id) IS (SELECT bank_id FROM ${allocations} WHERE journal_id=o.id)
      AND v.lines=(SELECT json_group_array(json_object('account',json_extract(value,'$.account'),'debit',json_extract(value,'$.credit'),'credit',json_extract(value,'$.debit'))) FROM json_each(o.lines)))
  UNION ALL SELECT 1 FROM ${journal} v WHERE v.source_kind='deposit_receipt_reversal'
   AND NOT EXISTS(SELECT 1 FROM ${reversals} x JOIN ${journal} o ON o.id=v.reversal_of AND o.source_kind='deposit_receipt' AND o.source_id=x.receipt_id WHERE x.id=v.source_id)
  LIMIT 1`).first();
 if(badReversal)throw new ArchiveValidationError('Archive deposit reversals do not exactly reverse their receipts.');
 const mismatch=await db.prepare(`WITH postings AS (
  SELECT j.source_id, SUM(json_extract(j.lines,'$[0].debit')) AS cents,
   MAX(CASE WHEN j.tenancy_id IS NOT r.tenancy_id OR j.property_id IS NOT r.property_id
    OR a.bank_id IS NOT r.bank_id OR j.fund<>'deposit' OR j.day<>r.received_on OR j.reversal_of IS NOT NULL
    OR EXISTS(SELECT 1 FROM ${journal} x WHERE x.reversal_of=j.id AND (x.source_kind<>'deposit_receipt_reversal'
     OR NOT EXISTS(SELECT 1 FROM ${reversals} v WHERE v.id=x.source_id AND v.receipt_id=r.id)))
    OR json_array_length(j.lines)<>2 OR json_extract(j.lines,'$[0].account') IS NOT 'cash'
    OR json_extract(j.lines,'$[1].account') IS NOT 'deposit_liability'
    OR json_extract(j.lines,'$[0].credit') IS NOT 0 OR json_extract(j.lines,'$[1].debit') IS NOT 0
    THEN 1 ELSE 0 END) AS invalid
  FROM ${receipts} r JOIN ${journal} j ON j.source_kind='deposit_receipt' AND j.source_id=r.id
  LEFT JOIN ${allocations} a ON a.journal_id=j.id GROUP BY j.source_id
 )
 SELECT 1 FROM ${receipts} r LEFT JOIN postings p ON p.source_id=r.id
 WHERE p.cents IS NOT r.amount_cents OR p.invalid<>0 LIMIT 1`).first();
 if(orphan||mismatch)throw new ArchiveValidationError('Archive deposit receipts and designated journal custody do not agree.');

 const invalidSource=await db.prepare(`WITH sources AS (
  SELECT r.*,t.currency,t.currency_confirmed,t.erased_at,t.id AS found_tenancy,b.purpose,b.currency AS bank_currency,
   v.tenancy_id AS signed_tenancy,v.approved_at,v.signed_date,v.effective,
   MAX(r.received_on,t.start_date) AS term_day,
   json_extract(v.payload,'$.obligations['||r.obligation_index||']') AS term,
   EXISTS(SELECT 1 FROM ${reversals} x WHERE x.receipt_id=r.id) AS reversed,
   SUM(CASE WHEN EXISTS(SELECT 1 FROM ${reversals} x WHERE x.receipt_id=r.id) THEN 0 ELSE r.amount_cents END)
    OVER (PARTITION BY r.tenancy_id ORDER BY r.received_on) AS received_cents
  FROM ${receipts} r LEFT JOIN ${tenancies} t ON t.id=r.tenancy_id
  LEFT JOIN ${versions} v ON v.id=r.lease_version_id LEFT JOIN ${banks} b ON b.id=r.bank_id
 )
 SELECT 1 FROM sources WHERE found_tenancy IS NULL OR currency IS NOT 'USD' OR currency_confirmed IS NOT 1
  OR purpose IS NOT 'deposit' OR bank_currency IS NOT 'USD' OR (reversed=0 AND received_cents>obligation_cents)
  OR json_extract(rule_snapshot,'$.propertyId') IS NOT property_id OR json_extract(rule_snapshot,'$.on') IS NOT received_on
  OR (erased_at IS NULL AND (signed_tenancy IS NOT tenancy_id OR approved_at IS NULL
   OR signed_date>received_on OR effective>term_day OR json_extract(term,'$.kind') IS NOT 'deposit'
   OR json_extract(term,'$.amountCents') IS NOT obligation_cents OR json_extract(term,'$.starts')>term_day
   OR json_extract(term,'$.ends')<term_day)) LIMIT 1`).first();
 if(invalidSource)throw new ArchiveValidationError('Archive deposit receipt does not match its signed deposit or recorded account.');
}
