-- SAFE-004: source locations can contain resident text. Erasure preserves every other match field.
DROP TRIGGER tt_bill_revision_kept;
CREATE TRIGGER tt_bill_revision_kept BEFORE UPDATE ON tt_bill_revisions WHEN NOT (
 EXISTS(SELECT 1 FROM tt_bill_subjects s JOIN tt_erasure_work w ON w.tenancy_id=s.tenancy_id WHERE s.kind='bill' AND s.entity_id=OLD.bill_id)
 AND NEW.bill_id=OLD.bill_id AND NEW.version=OLD.version AND NEW.prepared_by=OLD.prepared_by AND NEW.prepared_at=OLD.prepared_at AND NEW.sha256=OLD.sha256
 AND json_remove(NEW.terms,'$.invoiceNumber','$.purpose','$.lines')=json_remove(OLD.terms,'$.invoiceNumber','$.purpose','$.lines')
 AND json_extract(NEW.terms,'$.invoiceNumber')=OLD.bill_id AND json_array_length(NEW.terms,'$.lines')=json_array_length(OLD.terms,'$.lines')
 AND NOT EXISTS(SELECT 1 FROM json_each(OLD.terms,'$.lines') o LEFT JOIN json_each(NEW.terms,'$.lines') n ON n.key=o.key
  WHERE n.key IS NULL OR json_remove(o.value,'$.description','$.code','$.match.invoiceLocation')<>json_remove(n.value,'$.description','$.code','$.match.invoiceLocation')
  OR json_extract(n.value,'$.description')<>'Retained accounting record' OR json_extract(n.value,'$.code')<>'retained-expense' OR json_extract(n.value,'$.match.invoiceLocation') IS NOT NULL)
) BEGIN SELECT RAISE(ABORT,'Bill evidence is immutable'); END;

DROP TRIGGER tt_bill_approval_kept;
CREATE TRIGGER tt_bill_approval_kept BEFORE UPDATE ON tt_bill_approvals WHEN NOT (
 EXISTS(SELECT 1 FROM tt_bill_subjects s JOIN tt_erasure_work w ON w.tenancy_id=s.tenancy_id WHERE s.kind='bill' AND s.entity_id=OLD.bill_id)
 AND NEW.id=OLD.id AND NEW.bill_id=OLD.bill_id AND NEW.version=OLD.version AND NEW.sha256=OLD.sha256 AND NEW.approved_by=OLD.approved_by AND NEW.approved_at=OLD.approved_at AND NEW.label IS OLD.label
 AND json_remove(NEW.snapshot,'$.terms','$.decision.reference')=json_remove(OLD.snapshot,'$.terms','$.decision.reference')
 AND json_remove(NEW.snapshot,'$.terms.invoiceNumber','$.terms.purpose','$.terms.lines','$.decision.reference')=json_remove(OLD.snapshot,'$.terms.invoiceNumber','$.terms.purpose','$.terms.lines','$.decision.reference')
 AND json_array_length(NEW.snapshot,'$.terms.lines')=json_array_length(OLD.snapshot,'$.terms.lines')
 AND NOT EXISTS(SELECT 1 FROM json_each(OLD.snapshot,'$.terms.lines') o LEFT JOIN json_each(NEW.snapshot,'$.terms.lines') n ON n.key=o.key
  WHERE n.key IS NULL OR json_remove(o.value,'$.description','$.code','$.match.invoiceLocation')<>json_remove(n.value,'$.description','$.code','$.match.invoiceLocation')
  OR json_extract(n.value,'$.match.invoiceLocation') IS NOT NULL)
) BEGIN SELECT RAISE(ABORT,'Bill approval is immutable'); END;
