-- PORT-001 and SAFE-005: retain the currency beside the amount in archives and exports.
ALTER TABLE tt_bill_payment_events ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD' CHECK(currency='USD');
