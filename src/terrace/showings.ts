// LEASE-006: offer individual vacancy windows, then let the invited prospect reserve a unit.
import { allow, commit, date, id, insist, reachesPortfolio, text, type Context, type Row } from './core'
import { event } from './prospects'
import { propertyData } from './properties'
import { availableOffers, currentBooking, offerUnit, saveBooking, saveOffer, showingProspect, staffShowings, vacantForOffer } from './showing-repository'
import { localDate, localMinute } from './zones'

export const OFFER_SHOWING = 'prospect.showing.offer'
const unavailable = 'This showing link is unavailable. Ask leasing staff for a current link.'

export async function showingCommand(c: Context, command: string, input: Row) {
 if (command !== OFFER_SHOWING) return
 allow(c, command)
 const prospect = await showingProspect(c, text(input.prospectId, 'Prospect', 100))
 insist(prospect && reachesPortfolio(c, prospect.portfolio_id), 'not_found', 'Open prospect not found.', 404)
 const unitId = text(input.unitId, 'Unit', 100)
 insist(await offerUnit(c, unitId, prospect.property_id), 'not_found', 'Rentable unit not found on this prospect’s property.', 404)
 const day = date(input.day, 'Showing date'), today = localDate(c.now, prospect.time_zone)
 const start = localMinute(day, input.start, 'Start time', prospect.time_zone)
 const end = localMinute(day, input.end, 'End time', prospect.time_zone)
 insist(c.now < start && start < end, 'invalid_window', 'Offer a future window with an end time after its start.')
 insist(await vacantForOffer(c, unitId, prospect.property_id, today, day), 'unit_occupied', 'Choose a unit vacant today and on the showing date.', 409)
 const offer = { id: id(), unitId, day, today, start, end }
 await commit(c, [...saveOffer(c, prospect, offer),
  event(c, prospect.id, 'showing_offered', offer, 'Vacancy showing offered', 'offered by leasing staff')], command, prospect.id)
 return { id: offer.id, tab: 'prospects', notice: 'Showing slot offered. Share the private link from the prospect record.' }
}

const encoder = new TextEncoder()
const linkKey = (secret: string) => crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
const linkPayload = (origin: string, claim: string) => encoder.encode(JSON.stringify(['terrace-showing', origin, claim]))
async function showingLink(c: Context, origin: string, prospectId: string, until: string) {
 const claim = `${prospectId}.${Date.parse(until)}`
 const sig = await crypto.subtle.sign('HMAC', await linkKey(c.secret!), linkPayload(origin, claim))
 const signature = Array.from(new Uint8Array(sig), byte => byte.toString(16).padStart(2, '0')).join('')
 return `${origin}/showing?invite=${claim}.${signature}`
}

export async function invitedProspect(c: Context, origin: string, invite: string) {
 const match = /^([a-f0-9-]{36}\.\d{13,15})\.([a-f0-9]{64})$/.exec(invite)
 insist(match && c.secret, 'not_found', unavailable, 404)
 const [prospectId, expiry] = match[1].split('.')
 insist(Number(expiry) > Date.parse(c.now), 'not_found', unavailable, 404)
 const sig = Uint8Array.from(match[2].match(/../g)!, byte => parseInt(byte, 16))
 insist(await crypto.subtle.verify('HMAC', await linkKey(c.secret), sig, linkPayload(origin, match[1])), 'not_found', unavailable, 404)
 const prospect = await showingProspect(c, prospectId)
 insist(prospect, 'not_found', unavailable, 404)
 return { ...prospect, inviteEnds: new Date(Number(expiry)).toISOString() }
}

export async function prospectShowingData(c: Context, origin: string, prospects: Row[]) {
 const [showings, inventory] = await Promise.all([staffShowings(c), propertyData(c)])
 const properties = new Map<string, Row>(inventory.portfolios.flatMap(f => f.properties).map((p: Row) => [p.id, p]))
 return Object.fromEntries(await Promise.all(prospects.map(async p => {
  const property = properties.get(p.property_id)
  const units = property?.units.filter((u: Row) => u.rentable && u.occupancy !== 'occupied') ?? []
  const vacantUnits = new Set(units.map((u: Row) => u.id))
  const rows: Row[] = showings.filter(r => r.prospect_id === p.id)
   .map(r => ({ ...r, eligible: r.vacant_on_day && vacantUnits.has(r.unit_id) }))
  const until = rows.map(r => r.ends_at as string).sort().at(-1)
  const open = !['leased', 'lost'].includes(p.stage) && p.review !== 'possible_duplicate'
  return [p.id, { rows, units, zone: property?.time_zone, day: property?.today, now: c.now,
   link: open && until && until > c.now ? await showingLink(c, origin, p.id, until) : null }]
 })))
}

export async function guestShowings(c: Context, prospect: Row) {
 const day = localDate(c.now, prospect.time_zone)
 const current = await currentBooking(c, prospect.id, day)
 insist(!current || current.ends_at <= prospect.inviteEnds, 'not_found', unavailable, 404)
 const options = await availableOffers(c, prospect.id, day, current?.id ?? '')
 return { day, current, options: options.filter(o => o.id !== current?.offer_id && o.ends_at <= prospect.inviteEnds), now: c.now }
}
export type GuestShowings = Awaited<ReturnType<typeof guestShowings>>

export async function changeShowing(c: Context, prospect: Row, input: URLSearchParams) {
 const action = input.get('action')
 insist(action === 'book' || action === 'cancel', 'invalid_input', 'Choose a showing action.')
 const { day, current, options } = await guestShowings(c, prospect)
 const currentId = current?.id ?? ''
 insist(input.get('currentId') === currentId, 'conflict', 'The booking changed. Review your current showing.', 409)
 insist(!current || current.starts_at > c.now, 'showing_started', 'This showing has already started.', 409)
 const offerId = action === 'book' ? text(input.get('offerId'), 'Showing time', 100) : ''
 const offer = options.find(o => o.id === offerId)
 insist(action === 'book' ? offer : current, 'slot_unavailable', 'This showing time is no longer available. Review your options.', 409)
 const bookingId = offer ? id() : ''
 const kind = action === 'cancel' ? 'showing_cancelled' : current ? 'showing_rescheduled' : 'showing_booked'
 const events = [event(c, prospect.id, kind, { bookingId: bookingId || currentId, previousBookingId: current?.id ?? null, offerId: offer?.id ?? current?.offer_id },
  'Private showing link', 'recorded by the prospect')]
 if (offer && prospect.stage === 'enquiry') events.push(event(c, prospect.id, 'stage', {
  from: prospect.stage, to: 'showing_scheduled', on: day,
 }, 'Showing booked through the private link', 'recorded by the prospect'))
 await saveBooking(c, { prospect, day, currentId, offerId, bookingId, action: kind, events })
}
