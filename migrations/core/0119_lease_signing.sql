CREATE TABLE tt_lease_signing (
 id TEXT PRIMARY KEY,
 tenancy_id TEXT NOT NULL REFERENCES tt_tenancies(id) ON DELETE CASCADE,
 effective TEXT NOT NULL,
 payload TEXT NOT NULL,
 payload_sha256 TEXT NOT NULL,
 source_sha256 TEXT NOT NULL,
 source_name TEXT NOT NULL,
 source_size INTEGER NOT NULL,
 base_version INTEGER NOT NULL,
 prior_id TEXT,
 renewal_id TEXT REFERENCES tt_renewals(id),
 routing TEXT NOT NULL,
 title TEXT NOT NULL,
 prepared_by TEXT NOT NULL,
 prepared_at TEXT NOT NULL,
 approved_by TEXT,
 approved_at TEXT,
 approval_label TEXT,
 approval_month TEXT,
 approval_fingerprint TEXT,
 origin TEXT NOT NULL,
 installation TEXT NOT NULL,
 envelope_id TEXT,
 transfer_started_at TEXT,
 signed_count INTEGER NOT NULL DEFAULT 0 CHECK(signed_count>=0),
 outcome TEXT CHECK(outcome IN ('declined','voided','expired','completed')),
 closed_at TEXT,
 CHECK((outcome IS NULL)=(closed_at IS NULL)),
 UNIQUE(origin,envelope_id)
);
CREATE UNIQUE INDEX tt_lease_signing_open ON tt_lease_signing(tenancy_id,installation) WHERE outcome IS NULL;
CREATE TABLE tt_lease_signing_originals (
 id TEXT PRIMARY KEY REFERENCES tt_lease_signing(id) ON DELETE CASCADE,
 media_type TEXT NOT NULL CHECK(media_type='application/pdf'),
 bytes BLOB NOT NULL,
 sha256 TEXT NOT NULL
);
CREATE TABLE tt_lease_certificates (
 lease_version_id TEXT PRIMARY KEY REFERENCES tt_lease_versions(id) ON DELETE CASCADE,
 name TEXT NOT NULL,
 media_type TEXT NOT NULL CHECK(media_type='application/pdf'),
 bytes BLOB NOT NULL,
 sha256 TEXT NOT NULL
);
CREATE TRIGGER tt_lease_certificate_kept BEFORE UPDATE ON tt_lease_certificates
 BEGIN SELECT RAISE(ABORT,'A lease completion certificate is immutable'); END;
INSERT INTO tt_role_actions(role,action) VALUES
 ('portfolio_manager','lease.sign.prepare'),('portfolio_manager','lease.sign.preview'),
 ('portfolio_manager','lease.sign.approve'),('portfolio_manager','lease.sign.send'),
 ('portfolio_manager','lease.sign.progress'),('portfolio_manager','lease.sign.complete');
