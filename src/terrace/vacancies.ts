import { all, allow, cents, commit, date, guard, id, insist, one, sql, text, type Context, type Row } from './core'
import { marketableUnit, propertyUnit } from './properties'
import { submitListingEnquiry } from './prospects'
import { vacancyRevisionGuard, withdrawVacancy } from './vacancy-store'
import { localDate } from './zones'

export const VACANCY_COMMANDS = ['vacancy.draft', 'vacancy.publish', 'vacancy.withdraw']
export const vacancyPath = (unitId: string) => '/vacancies/' + encodeURIComponent(unitId)
export const vacancyStaffPath = (unitId: string) => '/app?tab=vacancies&unitId=' + encodeURIComponent(unitId)

type Photo = { id: string; alt: string }
type Fee = { label: string; cents: number }
export type Vacancy = {
 property: string; address: string; identifier: string; bedrooms: number; bathrooms: number; amenities: string[]
 description: string; rentCents: number; depositCents: number; fees: Fee[]; availableOn: string; photos: Photo[]
 unitVersion: number; draftId: string
}

const vacancyFacts = `u.rentable,(SELECT MAX(COALESCE(ended_on,end_date)) FROM tt_tenancies WHERE unit_id=u.id) AS leased_through,
 EXISTS(SELECT 1 FROM tt_turnovers WHERE unit_id=u.id AND state='open') AS make_ready`
const unavailable = (u: Row, day: string) => {
 if (u.rentable !== 1) return 'This unit is not rentable.'
 if (u.leased_through && u.leased_through >= day) return 'This unit has a current or scheduled lease.'
 if (u.make_ready) return 'Complete the open make-ready board before publishing.'
 return null
}
const unitFacts = (c: Context, unitId: string) => one(c, `SELECT ${vacancyFacts} FROM tt_units u WHERE u.id=?`, unitId)
const managerRevisions = (c: Context, unitId: string) => all(c, `SELECT * FROM tt_vacancy_revisions WHERE id IN (
 (SELECT id FROM tt_vacancy_revisions WHERE unit_id=? AND kind='draft' ORDER BY revision DESC LIMIT 1),
 (SELECT id FROM tt_vacancy_revisions WHERE unit_id=? AND kind<>'draft' ORDER BY revision DESC LIMIT 1)
 ) ORDER BY revision DESC`, unitId, unitId)
const snapshotOf = (row?: Row | null): Vacancy | null => row?.snapshot ? JSON.parse(row.snapshot) : null

export async function vacancyManagerData(c: Context, unitId: unknown) {
 allow(c, 'vacancy.manage')
 insist(!c.actor.credential, 'credential_scope', 'Sign in as a manager to review vacancies.', 403)
 const unit = await propertyUnit(c, unitId)
 const [facts, revisions] = await Promise.all([unitFacts(c, unit.id), managerRevisions(c, unit.id)])
 const preview = snapshotOf(revisions.find(row => row.kind === 'draft'))
 const decision = revisions.find(row => row.kind !== 'draft')
 const published = snapshotOf(decision)
 const today = localDate(c.now, unit.time_zone)
 return {
  unit, preview, decision, version: Number(revisions[0]?.revision ?? 0), today,
  blocked: unavailable(facts!, today) ??
   (preview && (preview.unitVersion !== unit.version || (unit.available_on && preview.availableOn < unit.available_on)) ? 'Unit details changed. Save a new preview.' : null),
  alreadyPublished: !!published && published.draftId === preview?.draftId,
 }
}

const amount = (raw: unknown) => /^0+(?:\.0{1,2})?$/.test(String(raw)) ? 0 : cents(raw)
function feesOf(raw: unknown) {
 const lines = typeof raw === 'string' ? raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean) : []
 insist(lines.length <= 10, 'invalid_fees', 'Enter up to 10 fees.')
 return lines.map(line => {
  const [label, value, ...extra] = line.split('|')
  insist(value && !extra.length, 'invalid_fees', 'Enter each fee as name | amount in USD.')
  return { label: text(label, 'Fee name', 120), cents: cents(value) }
 })
}

async function listingPhotos(c: Context, p: Row, unitId: string, previous: Photo[]) {
 const photos: Photo[] = [], writes: D1PreparedStatement[] = []
 for (const n of [1, 2, 3]) {
  const file = p['photo' + n], old = previous[n - 1], alt = p['alt' + n]
  if (file instanceof File && file.size > 0) {
   insist(file.size <= 750_000, 'invalid_photo', 'Use JPEG or PNG photos up to 750 KB each.', 413)
   const bytes = new Uint8Array(await file.arrayBuffer())
   const png = [137,80,78,71,13,10,26,10].every((byte, i) => bytes[i] === byte)
   insist(png || (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255), 'invalid_photo', 'Choose a JPEG or PNG file.')
   const key = id()
   photos.push({ id: key, alt: text(alt, 'Photo description', 200) })
   writes.push(sql(c, 'INSERT INTO tt_vacancy_photos(id,unit_id,media_type,bytes) VALUES(?,?,?,?)', key, unitId, png ? 'image/png' : 'image/jpeg', bytes))
  } else if (old && p['remove' + n] !== 'yes') {
   photos.push({ id: old.id, alt: text(alt ?? old.alt, 'Photo description', 200) })
  }
 }
 insist(photos.length, 'invalid_photo', 'Add at least one photo with a description.')
 return { photos, writes }
}

export async function vacancyCommand(c: Context, command: string, p: Row): Promise<Row | undefined> {
 if (!VACANCY_COMMANDS.includes(command)) return
 allow(c, command)
 const data = await vacancyManagerData(c, p.unitId), { unit, preview, decision, version, today } = data
 insist(String(p.version) === String(version), 'conflict', 'Reload the vacancy before saving.', 409)
 const writes = [vacancyRevisionGuard(c, unit.id, version)]
 const result = { id: unit.id, vacancyUnitId: unit.id, tab: 'vacancies' }
 if (command === 'vacancy.withdraw') {
  insist(decision?.kind === 'published', 'not_published', 'This vacancy is already off the site.', 409)
  await commit(c, [...writes, withdrawVacancy(c, unit.id, 'manager_withdrawal')], command, unit.id)
  return { ...result, notice: 'Vacancy withdrawn.' }
 }

 const key = id()
 let snapshot: Vacancy
 if (command === 'vacancy.draft') {
  const availableOn = date(p.availableOn, 'Availability date')
  insist(!unit.available_on || availableOn >= unit.available_on, 'invalid_date', 'Availability cannot precede the checked make-ready date.')
  const media = await listingPhotos(c, p, unit.id, preview?.photos ?? [])
  snapshot = {
   property: unit.property_name, address: unit.property_address, identifier: unit.identifier,
   bedrooms: unit.bedrooms, bathrooms: unit.bathrooms, amenities: JSON.parse(unit.amenities),
   description: text(p.description, 'Listing description', 2000), rentCents: cents(p.rent),
   depositCents: amount(p.deposit), fees: feesOf(p.fees), availableOn, photos: media.photos,
   unitVersion: unit.version, draftId: key,
  }
  writes.push(...media.writes)
 } else {
  insist(preview, 'preview_required', 'Save and review a preview before publishing.', 409)
  insist(!data.blocked && !data.alreadyPublished, 'unavailable', data.blocked ?? 'This preview is already published.', 409)
  insist(p.draftId === preview.draftId, 'preview_changed', 'Review the current preview before publishing.', 409)
  snapshot = preview
  writes.push(guard(c, `EXISTS(SELECT 1 FROM tt_units u WHERE u.id=? AND ${marketableUnit})`, unit.id, today))
 }
 writes.push(guard(c, 'EXISTS(SELECT 1 FROM tt_units WHERE id=? AND version=?)', unit.id, unit.version))
 writes.push(sql(c, 'INSERT INTO tt_vacancy_revisions(id,unit_id,revision,kind,snapshot,recorded_by,recorded_at) VALUES(?,?,?,?,?,?,?)',
  key, unit.id, version + 1, command === 'vacancy.draft' ? 'draft' : 'published', JSON.stringify(snapshot), c.actor.id, c.now))
 await commit(c, writes, command, unit.id)
 return { ...result, version: version + 1, notice: command === 'vacancy.draft' ? 'Preview saved for review.' : 'Vacancy published on your site.' }
}

const publicRows = `SELECT v.id,v.unit_id,v.snapshot,u.property_id,p.portfolio_id,p.time_zone,${vacancyFacts}
 FROM tt_vacancy_revisions v JOIN tt_units u ON u.id=v.unit_id JOIN tt_properties p ON p.id=u.property_id
 WHERE v.kind='published' AND v.id=(SELECT id FROM tt_vacancy_revisions
  WHERE unit_id=u.id AND kind<>'draft' ORDER BY revision DESC LIMIT 1)`
const publicProjection = (c: Context, row: Row) => {
 const today = localDate(c.now, row.time_zone)
 return unavailable(row, today) ? null : { row, today, listing: snapshotOf(row)! }
}

export async function publicVacancies(c: Context) {
 return (await all(c, publicRows + ' ORDER BY p.name,u.identifier')).flatMap(row => publicProjection(c, row) ?? [])
}

export async function publicVacancy(c: Context, unitId: string) {
 const row = await one(c, publicRows + ' AND v.unit_id=?', unitId)
 const vacancy = row && publicProjection(c, row)
 insist(vacancy, 'not_found', 'This vacancy is no longer available.', 404)
 return vacancy
}

export async function vacancyEnquiry(c: Context, unitId: string, p: Row) {
 const { row, today } = await publicVacancy(c, unitId)
 insist(p.revision === row.id, 'listing_changed', 'This listing changed. Review its current details before sending your enquiry.', 409)
 const stillPublished = guard(c, `?=(SELECT id FROM tt_vacancy_revisions WHERE unit_id=? AND kind<>'draft' ORDER BY revision DESC LIMIT 1)
  AND EXISTS(SELECT 1 FROM tt_units u WHERE u.id=? AND ${marketableUnit})`, row.id, unitId, unitId, today)
 await submitListingEnquiry(c, row, unitId, vacancyPath(unitId), p, stillPublished)
}

export async function vacancyPhoto(c: Context, unitId: string, photoId: string, listing: Vacancy | null) {
 insist(listing?.photos.some(photo => photo.id === photoId), 'not_found', 'Photo not found.', 404)
 const photo = await one(c, 'SELECT media_type,bytes FROM tt_vacancy_photos WHERE unit_id=? AND id=?', unitId, photoId)
 insist(photo, 'not_found', 'Photo not found.', 404)
 return new Response(new Uint8Array(photo.bytes), { headers: {
  'content-type': photo.media_type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
 } })
}
