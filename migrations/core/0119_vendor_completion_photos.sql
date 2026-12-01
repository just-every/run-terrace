-- PORTAL-003: a review submission groups two immutable work-media originals.
CREATE TABLE tt_vendor_completion_photos (
 id TEXT PRIMARY KEY,
 job_id TEXT NOT NULL REFERENCES tt_maintenance_jobs(id) ON DELETE CASCADE,
 vendor_id TEXT NOT NULL REFERENCES tt_vendors(id),
 job_version INTEGER NOT NULL CHECK(job_version>0),
 approval_sha256 TEXT NOT NULL,
 before_media_id TEXT NOT NULL UNIQUE REFERENCES tt_record_media(id) ON DELETE CASCADE,
 after_media_id TEXT NOT NULL UNIQUE REFERENCES tt_record_media(id) ON DELETE CASCADE,
 mailbox_hash TEXT NOT NULL,
 consent_version INTEGER NOT NULL CHECK(consent_version=1),
 declaration TEXT NOT NULL,
 recorded_by TEXT NOT NULL,
 recorded_at TEXT NOT NULL,
 CHECK(before_media_id<>after_media_id)
);
CREATE INDEX tt_vendor_completion_photos_job ON tt_vendor_completion_photos(job_id,recorded_at);
CREATE TRIGGER tt_vendor_completion_photos_kept BEFORE UPDATE ON tt_vendor_completion_photos BEGIN
 SELECT RAISE(ABORT,'Vendor completion evidence is immutable');
END;
