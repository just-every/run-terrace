CREATE TABLE tt_owner_statement_publications (
 owner_id TEXT NOT NULL REFERENCES tt_owners(id),
 month TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 fingerprint TEXT NOT NULL,
 snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
 published_at TEXT NOT NULL,
 PRIMARY KEY(owner_id,month,version)
);
CREATE TRIGGER tt_owner_statement_publications_update BEFORE UPDATE ON tt_owner_statement_publications
 BEGIN SELECT RAISE(ABORT,'Owner statement publications are immutable'); END;
CREATE TRIGGER tt_owner_statement_publications_delete BEFORE DELETE ON tt_owner_statement_publications
 BEGIN SELECT RAISE(ABORT,'Owner statement publications are immutable'); END;

-- Fence publication against changes to allocations, reserves and invoice approval
-- or custody, in addition to the journal and bank evidence covered by this clock.
CREATE TRIGGER tt_ownership_publication_clock AFTER INSERT ON tt_ownership_sets
 BEGIN UPDATE tt_reconcile_clock SET version=version+1 WHERE id=1; END;
CREATE TRIGGER tt_agreement_publication_clock AFTER INSERT ON tt_management_agreements
 BEGIN UPDATE tt_reconcile_clock SET version=version+1 WHERE id=1; END;
CREATE TRIGGER tt_bill_publication_clock AFTER UPDATE ON tt_bills
 BEGIN UPDATE tt_reconcile_clock SET version=version+1 WHERE id=1; END;
CREATE TRIGGER tt_bill_file_publication_clock AFTER DELETE ON tt_bill_attachments
 BEGIN UPDATE tt_reconcile_clock SET version=version+1 WHERE id=1; END;
