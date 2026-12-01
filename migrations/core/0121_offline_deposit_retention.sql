-- SAFE-004: redact paper-deposit review references when accounting identity expires.
CREATE VIEW tt_erasing_deposit_matches AS
 SELECT o.match_id,p.tenancy_id FROM tt_offline_deposit_outcomes o
 JOIN tt_payments p ON p.id=o.payment_id JOIN tt_erasure_work w ON w.tenancy_id=p.tenancy_id;

CREATE VIEW tt_erasing_deposit_sources AS
 SELECT s.source_key,j.id AS journal_id FROM tt_erasing_deposit_matches m
 JOIN tt_reconcile_sources s ON s.match_id=m.match_id
 JOIN tt_journal j ON j.id=substr(s.source_key,9) AND j.tenancy_id=m.tenancy_id
 WHERE substr(s.source_key,1,8)='journal:';

CREATE VIEW tt_erasing_deposit_signoffs AS
 SELECT s.id,json_set(s.snapshot,
  '$.lines',json((SELECT json_group_array(json(line)) FROM (
   SELECT CASE WHEN m.match_id IS NULL THEN l.value
    ELSE json_set(l.value,'$.match.reference',m.match_id) END AS line
   FROM json_each(s.snapshot,'$.lines') l
   LEFT JOIN tt_erasing_deposit_matches m ON m.match_id=json_extract(l.value,'$.match.id')
   ORDER BY l.key
  ))),
  '$.sources',json((SELECT json_group_array(json(source)) FROM (
   SELECT CASE WHEN e.journal_id IS NULL THEN l.value
    ELSE json_set(l.value,'$.reference',e.journal_id) END AS source
   FROM json_each(s.snapshot,'$.sources') l
   LEFT JOIN tt_erasing_deposit_sources e ON e.source_key=json_extract(l.value,'$.key')
   ORDER BY l.key
  )))
 ) AS snapshot
 FROM tt_reconcile_signoffs s
 WHERE EXISTS(SELECT 1 FROM json_each(s.snapshot,'$.lines') l
   JOIN tt_erasing_deposit_matches m ON m.match_id=json_extract(l.value,'$.match.id'))
 OR EXISTS(SELECT 1 FROM json_each(s.snapshot,'$.sources') l
   JOIN tt_erasing_deposit_sources e ON e.source_key=json_extract(l.value,'$.key'));

DROP TRIGGER tt_reconcile_matches_update;
CREATE TRIGGER tt_reconcile_matches_update BEFORE UPDATE ON tt_reconcile_matches
WHEN NOT (NEW.id=OLD.id AND NEW.statement_id=OLD.statement_id AND NEW.bank_id=OLD.bank_id
 AND NEW.bank_key=OLD.bank_key AND NEW.method=OLD.method AND NEW.recorded_by=OLD.recorded_by
 AND NEW.recorded_at=OLD.recorded_at AND NEW.reference=OLD.id
 AND EXISTS(SELECT 1 FROM tt_erasing_deposit_matches WHERE match_id=OLD.id))
BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;

DROP TRIGGER tt_reconcile_signoffs_update;
CREATE TRIGGER tt_reconcile_signoffs_update BEFORE UPDATE ON tt_reconcile_signoffs
WHEN NOT (NEW.id=OLD.id AND NEW.statement_id=OLD.statement_id AND NEW.fingerprint=OLD.fingerprint
 AND NEW.signed_by=OLD.signed_by AND NEW.signed_at=OLD.signed_at
 AND EXISTS(SELECT 1 FROM tt_erasing_deposit_signoffs s WHERE s.id=OLD.id AND s.snapshot=NEW.snapshot))
BEGIN SELECT RAISE(ABORT,'Reconciliation evidence is immutable'); END;
