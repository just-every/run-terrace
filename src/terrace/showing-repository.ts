import { all, audit, Fault, guard, one, reachesPortfolio, sql, type Context, type Row } from './core'

const open = "p.merged_into IS NULL AND p.review<>'possible_duplicate' AND p.stage NOT IN ('leased','lost')"
export const showingProspect = (c: Context, prospectId: string) => one(c, `SELECT p.id,p.property_id,p.portfolio_id,p.stage,p.version,h.name AS property_name,h.address,h.time_zone
 FROM tt_prospects p JOIN tt_properties h ON h.id=p.property_id WHERE p.id=? AND ${open}`, prospectId)

const occupies = (day: string) => `t.start_date<=${day} AND COALESCE(t.ended_on,t.end_date)>=${day}`
const vacant = `NOT EXISTS(SELECT 1 FROM tt_tenancies t WHERE t.unit_id=u.id
 AND ((${occupies('?1')}) OR (${occupies('o.local_day')})))`
const eligible = `u.rentable=1 AND ${vacant}`
// Half-open intervals allow back-to-back tours. Overlapping offers only conflict once booked.
const unclaimed = `NOT EXISTS(SELECT 1 FROM tt_showing_bookings b JOIN tt_showing_offers other ON other.id=b.offer_id
 WHERE b.state='booked' AND b.id<>?3 AND other.unit_id=o.unit_id AND other.starts_at<o.ends_at AND other.ends_at>o.starts_at)`
const offers = 'FROM tt_showing_offers o JOIN tt_units u ON u.id=o.unit_id WHERE o.prospect_id=?2'
export const availableOffers = (c: Context, prospectId: string, day: string, currentId: string) =>
 all(c, `SELECT o.id,o.starts_at,o.ends_at,u.identifier ${offers}
 AND ${eligible} AND ${unclaimed} AND o.starts_at>?4 ORDER BY o.starts_at,u.identifier`, day, prospectId, currentId, c.now)

const liveBooking = `FROM tt_showing_bookings b JOIN tt_showing_offers o ON o.id=b.offer_id
 JOIN tt_units u ON u.id=o.unit_id WHERE o.prospect_id=? AND b.state='booked' AND o.ends_at>?`
export const currentBooking = (c: Context, prospectId: string, day: string) =>
 one(c, `SELECT b.id,o.id AS offer_id,o.starts_at,o.ends_at,u.identifier,(${eligible}) AS eligible ${liveBooking}`, day, prospectId, c.now)

export const offerUnit = (c: Context, unitId: string, propertyId: string) =>
 one(c, 'SELECT id FROM tt_units WHERE id=? AND property_id=? AND rentable=1', unitId, propertyId)
const canOffer = `EXISTS(SELECT 1 FROM tt_units u JOIN (SELECT ?2 AS local_day) o
 WHERE u.id=?3 AND u.property_id=?4 AND ${eligible})`
export const vacantForOffer = async (c: Context, unitId: string, propertyId: string, day: string, slotDay: string) =>
 !!(await one(c, `SELECT ${canOffer} AS vacant`, day, slotDay, unitId, propertyId))?.vacant

export const saveOffer = (c: Context, prospect: Row, offer: Row) => [
 guard(c, `EXISTS(SELECT 1 FROM tt_prospects p WHERE p.id=? AND p.version=? AND ${open})`, prospect.id, prospect.version),
 guard(c, canOffer, offer.today, offer.day, offer.unitId, prospect.property_id),
 guard(c, 'NOT EXISTS(SELECT 1 FROM tt_showing_offers WHERE prospect_id=? AND unit_id=? AND starts_at=? AND ends_at=?)', prospect.id, offer.unitId, offer.start, offer.end),
 sql(c, 'INSERT INTO tt_showing_offers(id,prospect_id,unit_id,starts_at,ends_at,local_day,created_at) VALUES(?,?,?,?,?,?,?)',
  offer.id, prospect.id, offer.unitId, offer.start, offer.end, offer.day, c.now),
 sql(c, 'UPDATE tt_prospects SET last_activity_at=?,version=version+1 WHERE id=?', c.now, prospect.id),
]

export async function staffShowings(c: Context) {
 const rows = await all(c, `SELECT o.*,u.identifier,p.portfolio_id,h.time_zone,b.id AS booking_id,b.state,b.changed_at,
 NOT EXISTS(SELECT 1 FROM tt_tenancies t WHERE t.unit_id=u.id AND ${occupies('o.local_day')}) AS vacant_on_day
 FROM tt_showing_offers o JOIN tt_prospects p ON p.id=o.prospect_id
 JOIN tt_properties h ON h.id=p.property_id JOIN tt_units u ON u.id=o.unit_id
 LEFT JOIN tt_showing_bookings b ON b.offer_id=o.id ORDER BY o.starts_at,b.booked_at`)
 return rows.filter(r => reachesPortfolio(c, r.portfolio_id))
}

export const closeBookings = (c: Context, prospectId: string) => sql(c, `UPDATE tt_showing_bookings SET state='cancelled',changed_at=?
 WHERE state='booked' AND offer_id IN(SELECT id FROM tt_showing_offers WHERE prospect_id=? AND ends_at>?)`, c.now, prospectId, c.now)

export async function saveBooking(c: Context, change: {
 prospect: Row; day: string; currentId: string; offerId: string; bookingId: string;
 action: string; events: D1PreparedStatement[];
}) {
 const { prospect, day, currentId, offerId, bookingId, action, events } = change
 const batch = [
  guard(c, `EXISTS(SELECT 1 FROM tt_prospects p WHERE p.id=? AND p.version=? AND ${open})`, prospect.id, prospect.version),
  // Use the same predicates as the available-times read, inside the atomic booking write.
  guard(c, `COALESCE((SELECT b.id ${liveBooking}), '')=?`, prospect.id, c.now, currentId),
 ]
 if (currentId) batch.push(sql(c, 'UPDATE tt_showing_bookings SET state=?,changed_at=? WHERE id=?', offerId ? 'rescheduled' : 'cancelled', c.now, currentId))
 if (offerId) batch.push(
  guard(c, `EXISTS(SELECT 1 ${offers} AND ${eligible} AND ${unclaimed} AND o.starts_at>?4 AND o.id=?5)`, day, prospect.id, currentId, c.now, offerId),
  sql(c, "INSERT INTO tt_showing_bookings(id,offer_id,state,booked_at,changed_at) VALUES(?,?,'booked',?,?)", bookingId, offerId, c.now, c.now),
 )
 const firstBooking = !!offerId && prospect.stage === 'enquiry'
 batch.push(sql(c, `UPDATE tt_prospects SET last_activity_at=?,version=version+1${firstBooking ? ",stage='showing_scheduled'" : ''} WHERE id=?`, c.now, prospect.id),
  ...events, audit(c, action, prospect.id))
 try { await c.db.batch(batch) }
 catch (error) {
  if (String(error).includes('CHECK constraint')) throw new Fault('conflict', 'The showing changed or this time is no longer available. Choose again.', 409)
  throw error
 }
}
