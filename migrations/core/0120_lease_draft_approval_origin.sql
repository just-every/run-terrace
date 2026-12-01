-- Keep portable approval evidence without granting issue authority after restore.
ALTER TABLE tt_lease_draft_approvals ADD COLUMN installation TEXT;
