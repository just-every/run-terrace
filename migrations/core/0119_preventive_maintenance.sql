-- AGENT-007: an approved task and forecast are one immutable record.
CREATE TABLE tt_preventive_plans (
 id TEXT PRIMARY KEY,
 property_id TEXT NOT NULL REFERENCES tt_properties(id),
 asset_id TEXT NOT NULL REFERENCES tt_assets(id) ON DELETE CASCADE,
 baseline_from TEXT NOT NULL,
 baseline_to TEXT NOT NULL CHECK(baseline_to>=baseline_from),
 forecast TEXT NOT NULL CHECK(json_valid(forecast)),
 fingerprint TEXT NOT NULL,
 approved_by TEXT NOT NULL,
 approved_at TEXT NOT NULL,
 UNIQUE(asset_id,baseline_from,baseline_to)
);
CREATE INDEX tt_maintenance_jobs_asset ON tt_maintenance_jobs(asset_id) WHERE asset_id IS NOT NULL;
CREATE INDEX tt_preventive_plans_property ON tt_preventive_plans(property_id,approved_at);
CREATE TRIGGER tt_preventive_plans_immutable BEFORE UPDATE ON tt_preventive_plans
BEGIN SELECT RAISE(ABORT,'An approved preventive forecast is never edited'); END;
