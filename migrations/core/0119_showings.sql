-- LEASE-006: staff offer vacancy windows to individual prospects. Offers can overlap;
-- a reservation claims its unit and time only once the prospect books.
CREATE TABLE tt_showing_offers (
 id TEXT PRIMARY KEY, prospect_id TEXT NOT NULL REFERENCES tt_prospects(id) ON DELETE CASCADE,
 unit_id TEXT NOT NULL REFERENCES tt_units(id), starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
 local_day TEXT NOT NULL, created_at TEXT NOT NULL, CHECK(starts_at<ends_at),
 UNIQUE(prospect_id,unit_id,starts_at,ends_at)
);
CREATE INDEX tt_showing_offers_unit ON tt_showing_offers(unit_id,starts_at);
CREATE TABLE tt_showing_bookings (
 id TEXT PRIMARY KEY, offer_id TEXT NOT NULL REFERENCES tt_showing_offers(id) ON DELETE CASCADE,
 state TEXT NOT NULL CHECK(state IN ('booked','rescheduled','cancelled')),
 booked_at TEXT NOT NULL, changed_at TEXT NOT NULL
);
CREATE INDEX tt_showing_bookings_offer ON tt_showing_bookings(offer_id,state);
INSERT INTO tt_role_actions(role,action) VALUES
 ('portfolio_manager','prospect.showing.offer'), ('leasing','prospect.showing.offer');
