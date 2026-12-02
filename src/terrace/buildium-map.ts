import { sha256 } from '../modules/import-kit/src/d1/index.ts'
import { ROLES } from './roles'
import { scan } from './document-scan'
import { date, email, cents, Fault, insist, text, type Row } from './core'
import { localDate, usZone } from './zones'
import { migrationId } from './migration-source'
import { endpoints as ep, object, sourceId, transactions, type Capture, type SourceRow } from './buildium-capture'

type Target = { id: string; row: SourceRow; values: Row }
function need(value: unknown, reason: string): asserts value { insist(value, "buildium_mapping", reason) }
const names = (r: Row) => text(r.IsCompany ? r.CompanyName : [r.FirstName, r.LastName].filter(Boolean).join(' '), 'Name', 200)
const array = (value: unknown): Row[] => Array.isArray(value) ? value : []
const unique = (values: Row[], key: string) => new Set(values.map(r => r[key])).size === values.length
const fields = (row: SourceRow, mapped: string) => {
 const handled = new Set(['Id', ...mapped.split(' ')])
 row.receipt.omitted = Object.keys(row.data).filter(key => !handled.has(key) && row.data[key] != null &&
  row.data[key] !== '' && !(Array.isArray(row.data[key]) && !row.data[key].length)).sort()
}
const types = new Map([['SingleFamily', 'single_family'], ['MultiFamily', 'multifamily']])
const bedrooms = ['Studio', 'OneBed', 'TwoBed', 'ThreeBed', 'FourBed', 'FiveBed', 'SixBed', 'SevenBed', 'EightBed']
const bathrooms = new Map([['OneBath',1],['OnePointFiveBath',1.5],['TwoBath',2],['TwoPointFiveBath',2.5],['ThreeBath',3],['ThreePointFiveBath',3.5],['FourBath',4],['FourPointFiveBath',4.5],['FiveBath',5]])
const cadences = new Map([['Monthly','monthly'],['Weekly','weekly'],['Every2Weeks','fortnightly']])
function address(raw: unknown, us = true) {
 const p = object(raw, 'Buildium address')
 need(!us || p.Country === 'UnitedStates', 'Property or unit address is outside the US residential scope or has no country.')
 return text([p.AddressLine1, p.AddressLine2, p.AddressLine3, p.City, p.State, p.PostalCode, !us && p.Country].filter(Boolean).join(', '), 'Address')
}

function attempt(row: SourceRow, action: () => void) {
 if (row.receipt.reason) return
 try { action() } catch (error) {
  if (!(error instanceof Fault)) throw error
  row.receipt.reason = error.message
 }
}

export async function mapBuildium(capture: Capture, now: string, blockedEmails: Set<string>) {
 const { namespace, asOf, records } = capture
 const id = (kind: string, ref: string | number) => migrationId(namespace, kind, String(ref))
 const rows = (path: string) => records.get(path) ?? []
 const table = (path: string, kind: string, convert: (r: Row, key: number) => Row, mapped: string) => {
  const output = new Map<number, Target>()
  for (const row of rows(path)) attempt(row, () => {
   const key = row.receipt.sourceId!
   const values = convert(row.data, key), targetId = id(kind, key)
   row.receipt.targetIds.push(targetId)
   fields(row, mapped)
   output.set(key, { id: targetId, row, values })
  })
  return output
 }
 const owners = table(ep.owners, 'owner', r => {
  need(r.IsActive === true, 'Archived or unknown-status owner has no equivalent in the native owner directory.')
  return { name: names(r), email: email(r.Email), kind: r.IsCompany ? 'entity' : 'individual', address: address(r.Address, false) }
 }, 'IsActive IsCompany FirstName LastName CompanyName Email Address PropertyIds')
 const properties = table(ep.properties, 'property', (r, key) => {
  need(r.RentalType === 'Residential', 'Property is outside the documented residential scope.')
  need(r.IsActive === true, 'Archived or unknown-status property would appear active in Terrace.')
  const reviewed = object(capture.properties[key], 'Reviewed property ' + key)
  const kind = types.get(r.RentalSubType) ?? (r.RentalSubType === 'CondoTownhome' && ['condo','townhouse'].includes(reviewed.kind) ? reviewed.kind : null)
  need(kind, 'Confirm the native building type for this Buildium property.')
  const candidates = rows(ep.owners).filter(o => o.data.IsActive === true && Array.isArray(o.data.PropertyIds) && o.data.PropertyIds.includes(key))
  need(candidates.length === 1, 'The export does not prove sole ownership or exact joint ownership shares.')
  const owner = owners.get(candidates[0].data.Id)
  need(owner, 'The property owner could not be carried.')
  const effective = date(reviewed.ownershipFrom, 'Reviewed ownership start')
  need(effective <= asOf, 'The reviewed ownership starts after the capture.')
  const zone = usZone(reviewed.timeZone)
  need(asOf <= localDate(now, zone), 'The capture date is in the future at this property.')
  return { name: text(r.Name, 'Property name', 200), address: address(r.Address), kind, zone, owner, effective }
 }, 'RentalType RentalSubType IsActive Name Address NumberUnits')
 const units = table(ep.units, 'unit', r => {
  const property = properties.get(r.PropertyId)
  need(property, 'The parent property could not be carried.')
  const identifier = text(r.UnitNumber, 'Unit identifier', 100)
  const beds = bedrooms.indexOf(r.UnitBedrooms), baths = bathrooms.get(r.UnitBathrooms)
  need(beds >= 0 && baths !== undefined, 'Bedroom or bathroom count was unset or has an open-ended range.')
  const unitAddress = r.Address == null ? property.values.address : address(r.Address)
  return { property, identifier, beds, baths, address: unitAddress }
 }, 'PropertyId UnitNumber UnitBedrooms UnitBathrooms Address')
 const rent = new Map<number, SourceRow[]>()
 for (const row of rows(ep.rent)) if (!row.receipt.reason) {
  const schedules = rent.get(row.data.LeaseId) ?? []
  schedules.push(row)
  rent.set(row.data.LeaseId, schedules)
 }
 const residents = new Map(rows(ep.residents).filter(r => !r.receipt.reason).map(r => [r.data.Id, r]))
 const grants: { id: string; lease: Target; name: string; email: string; source: string; sourceKey: string; residentId: number }[] = []
 const occupied = new Map<number, Row[]>()
 const leases = table(ep.leases, 'lease', (r, key) => {
  const unit = units.get(r.UnitId)
  need(unit && unit.row.data.PropertyId === r.PropertyId, 'The lease has no carried unit at the source property.')
  need(r.LeaseType === 'Fixed' && r.TermType === 'Standard', 'At-will, rollover or non-standard leases need an equivalent native obligation.')
  const starts = date(r.LeaseFromDate, 'Lease start'), ends = date(r.LeaseToDate, 'Lease end')
  need(starts <= ends, 'Lease end predates its start.')
  const memberships = array(r.Tenants), moved = array(r.MoveOutData)
  need(memberships.length && unique(memberships, 'Id') && memberships.every(m => ['Current','Future','MovedOut'].includes(m.Status)), 'The lease lacks an unambiguous membership history.')
  const moveOut = (member: Row) => {
   if (member.Status !== 'MovedOut') return null
   const entries = moved.filter(m => m.TenantId === member.Id)
   need(entries.length === 1, 'A moved-out resident lacks a unique move-out day.')
   return date(entries[0].MoveOutDate, 'Move-out date')
  }
  const members = memberships.map(member => {
   const resident = residents.get(member.Id)
   need(resident, 'A lease member is missing from the tenant export or has a conflicting duplicate.')
   const contact = email(resident.data.Email)
   need(!blockedEmails.has(contact), 'A source member matches a Terrace erasure fence.')
   const joined = date(member.MoveInDate, 'Move-in date'), left = moveOut(member)
   need(joined >= starts && joined <= ends && (!left || (left >= joined && left <= ends)), 'The move-in or move-out day falls outside the fixed lease.')
   const phones = array(resident.data.PhoneNumbers)
   const phone = phones.length === 1 ? text(phones[0].Number, 'Phone', 80) : null
   return { resident, name: names(resident.data), email: contact, joined, left, phone, status: member.Status }
  })
  const allLeft = members.every(m => m.left !== null)
  const lastLeft = allLeft ? members.map(m => m.left!).sort().at(-1)! : null
  const through = lastLeft && lastLeft < ends ? lastLeft : ends
  const state = through < asOf ? 'Past' : starts > asOf ? 'Future' : 'Active'
  need(r.LeaseStatus === state, 'The Buildium status and lease or move-out dates disagree at capture.')
  const eligible = members.filter(m => m.status === (state === 'Past' ? 'MovedOut' : state === 'Future' ? 'Future' : 'Current'))
  const main = eligible.length === 1 ? eligible[0] : eligible.find(m => m.resident.data.Id === capture.primaryResidents[key])
  need(main, 'Confirm the primary resident for this lease in the source review.')
  need(!array(r.Cosigners).length, 'The source cosigner terms require review before carrying this lease.')
  const schedules = rent.get(key) ?? []
  need(schedules.length === 1, 'Missing or multiple rent schedules cannot be represented by one fixed rent.')
  const schedule = schedules[0], cadence = cadences.get(schedule.data.RentCycle)
  const days = array(schedule.data.Charges)
  need(cadence && days.length === 1 && capture.rentAccountIds.has(days[0].GLAccountId) &&
   cents(days[0].Amount) === cents(schedule.data.TotalAmount), 'Rent is not a single supported USD rent charge at a native cadence.')
  need(date(schedule.data.StartDate) === starts && (schedule.data.EndDate == null || date(schedule.data.EndDate) === ends), 'The rent schedule does not cover the fixed lease term.')
  const previous = occupied.get(r.UnitId) ?? []
  need(!previous.some(other => other.starts <= through && starts <= other.through), 'Lease dates overlap another source lease on this unit.')
  previous.push({ starts, through })
  occupied.set(r.UnitId, previous)
  return { unit, starts, ends, ended: through === ends ? null : through, state, main, members, schedule, cadence, rentCents: cents(schedule.data.TotalAmount) }
 }, 'PropertyId UnitId UnitNumber LeaseFromDate LeaseToDate LeaseType TermType LeaseStatus Tenants')
 for (const lease of leases.values()) {
  const { main, members, schedule, state } = lease.values
  schedule.receipt.targetIds.push(lease.id)
  fields(schedule, 'LeaseId StartDate EndDate RentCycle TotalAmount')
  for (const member of members) {
   const resident: SourceRow = member.resident, primary = member === main
   const targetId = primary ? lease.id : id('member', lease.row.data.Id + '-' + resident.data.Id)
   resident.receipt.targetIds.push(targetId)
   fields(resident, 'FirstName LastName Email UserLeaseId UserLeases')
   if (!primary && member.phone) resident.receipt.omitted = resident.receipt.omitted.filter(key => key !== 'PhoneNumbers')
   member.targetId = targetId
   const sourceKey = lease.row.data.Id + ':' + resident.data.Id
   const evidence = capture.access[sourceKey]
   if (evidence === undefined) continue
   const objectEvidence = evidence && typeof evidence === 'object' && !Array.isArray(evidence) ? evidence : {}
   if (typeof objectEvidence.reference !== 'string' || !objectEvidence.reference.trim() || objectEvidence.reference.trim().length > 300 || state !== 'Active' || member.status !== 'Current' || objectEvidence.email !== member.email || Object.keys(objectEvidence).some(k => !['email','reference'].includes(k))) {
    if (!resident.receipt.omitted.includes('Resident Center grant')) resident.receipt.omitted.push('Resident Center grant')
    continue
   }
   grants.push({ id: id('resident-grant', lease.row.data.Id + '-' + resident.data.Id), lease, name: member.name, email: member.email, sourceKey, residentId: resident.data.Id,
    source: 'Buildium Resident Center: ' + text(objectEvidence.reference, 'Existing portal grant reference', 300) })
  }
 }
 const accessSubjects = new Map<string, Set<number>>()
 for (const grant of grants) {
  const ids = accessSubjects.get(grant.email) ?? new Set<number>()
  ids.add(grant.residentId)
  accessSubjects.set(grant.email, ids)
 }
 const safeGrants = grants.filter(grant => accessSubjects.get(grant.email)?.size === 1)
 const vendors = table(ep.vendors, 'vendor', r => {
  need(r.IsActive === true, 'Archived vendor would require a native archived directory state.')
  const phone = array(r.PhoneNumbers).filter(p => p.Type !== 'Fax')[0]?.Number
  const insurance = r.VendorInsurance?.ExpirationDate
  need(typeof insurance === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(insurance), 'The vendor has no recorded insurance expiration day.')
  return { name: names(r), email: email(r.PrimaryEmail), phone: text(phone, 'Vendor phone', 80), expires: date(insurance.slice(0, 10)) }
 }, 'IsActive IsCompany FirstName LastName CompanyName PrimaryEmail')
 const work = table(ep.work, 'work', r => {
  need(r.Status === 'New', 'Buildium work status has no equivalent native approval or completion evidence.')
  const agreement = r.Task?.UnitAgreement
  const lease = agreement?.Type === 'Lease' ? leases.get(agreement.Id) : undefined
  const vendor = vendors.get(r.VendorId)
  need(lease && vendor, 'Work order is missing a carried lease or assigned vendor.')
  return { lease, vendor, title: text(r.Title, 'Work title', 200), scope: text(r.WorkDetails, 'Work details', 2000), due: date(r.DueDate, 'Work due date'), amount: cents(r.Amount) }
 }, 'Status Title WorkDetails DueDate Amount VendorId')
 const unreconciled = new Set<number>()
 const staff = table(ep.users, 'staff', (r, key) => {
  need(array(r.UserTypes).length === 1 && r.UserTypes[0] === 'Staff', 'This user is outside the scoped staff account mapping.')
  need(r.IsActive === true && typeof r.LastLogin === 'string' && Number.isFinite(Date.parse(r.LastLogin)),
   'The source user is inactive or lacks evidence of a previously used staff login.')
  const approval = object(capture.staffRoles[key], 'Reviewed staff role for user ' + key)
  need(properties.size && approval.scope === 'all-captured-properties' && sourceId(r.UserRole?.Id) &&
   r.UserRole.Id === approval.sourceRoleId && ROLES.some(([role]) => role === approval.role),
   'An exact reviewed role and scope over the carried portfolio is required for staff access.')
  need(approval.email === email(r.Email), 'The reviewed staff email does not match the source account.')
  return { name: names(r), email: email(r.Email), role: approval.role }
 }, 'UserTypes IsActive FirstName LastName Email UserRole')
 const history: { lease: Target; rows: Target[] }[] = []
 for (const [key, lease] of leases) {
  const path = transactions(key), source = rows(path), entries: Target[] = []
  const balance = rows(ep.balances).filter(r => r.data.LeaseId === key)
  if (!source.length && !balance.length) continue
  for (const row of source) attempt(row, () => {
   const r = row.data, day = date(r.Date, 'Transaction date')
   need(r.LeaseId === key && day >= lease.values.starts && day <= asOf, 'Transaction is outside the captured lease period.')
   need(['Charge','Payment','UnreversedPayment'].includes(r.TransactionTypeEnum), 'This transaction type needs a reviewed accounting map.')
   const lines = array(r.Journal?.Lines)
   need(lines.length === 1 && capture.rentAccountIds.has(lines[0].GLAccount?.Id), 'Transaction is not exclusively on a reviewed rent account.')
   const amount = cents(Math.abs(lines[0].Amount))
   need(amount === cents(Math.abs(r.TotalAmount)), 'Rent journal and source transaction totals differ.')
   const kind = r.TransactionTypeEnum === 'Charge' ? 'charge' : 'receipt'
   entries.push({ id: id('transaction', key + '-' + r.Id), row, values: { day, amount, kind, delta: kind === 'charge' ? amount : -amount, ref: 'Buildium ' + r.Id } })
  })
  if (source.some(r => r.receipt.reason && r.receipt.reason !== 'Exact duplicate source row.') ||
      balance.some(r => r.data.TotalBalance !== 0) || entries.reduce((sum, r) => sum + r.values.delta, 0) !== 0) {
   unreconciled.add(key)
   lease.row.receipt.omitted.push('Unreconciled rent ledger and opening balance')
   for (const entry of entries) entry.row.receipt.reason = 'Unreconciled or nonzero lease ledger; native opening and independent trial balance are required.'
   continue
  }
  for (const entry of entries) {
   entry.row.receipt.targetIds.push(entry.id)
   fields(entry.row, 'LeaseId Date TotalAmount TransactionTypeEnum')
  }
  if (entries.length) history.push({ lease, rows: entries })
 }
 for (const unit of units.values()) {
  unit.values.rentable = unit.row.data.IsUnitOccupied !== true ||
   [...leases.values()].some(lease => lease.values.unit === unit && lease.values.state === 'Active')
  if (!unit.values.rentable) unit.row.receipt.omitted.push('Source occupancy has no carried active lease; Terrace rental availability is held')
 }
 const files: { id: string; lease: Target; kind: string; title: string; name: string; type: string; bytes: Uint8Array; digest: string; scan: string; content: string | null }[] = []
 const fileIds = new Set(rows(ep.files).map(r => String(r.receipt.sourceId)))
 for (const key of Object.keys(capture.downloads)) {
  if (!fileIds.has(key)) capture.issues.push('A downloaded original has no matching file metadata.')
 }
 for (const row of rows(ep.files)) {
  const r = row.data, download = capture.downloads[r.Id]
  if (row.receipt.reason || download === undefined) continue
  try {
   const source = object(download, 'Downloaded file'), kind = source.kind
   const lease = r.FileEntity?.EntityType === 'Lease' ? leases.get(r.FileEntity.Id) : undefined
   need(lease && ['lease','inspection','other'].includes(kind), 'This original lacks a carried lease association or a reviewed document classification.')
   const type = text(r.ContentType, 'File content type', 100)
   const base64 = text(source.base64, 'Downloaded original bytes', 1_900_000)
   need(/^[A-Za-z0-9+/]+={0,2}$/.test(base64) && base64.length % 4 === 0, 'The downloaded original is not valid base64.')
   const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0))
   need(bytes.length === r.Size && bytes.length <= 1_400_000, 'Downloaded original differs from the source byte count or exceeds the import limit.')
   const result = await scan(bytes, type)
   need(result.ok, result.ok ? '' : result.reason)
   const targetId = id('file', r.Id)
   files.push({ id: targetId, lease, kind, title: text(r.Title, 'File title', 200), name: text(r.PhysicalFileName, 'Physical file name', 200),
    type, bytes, digest: sha256(bytes), scan: result.label, content: result.text })
   row.receipt.targetIds.push(targetId)
   fields(row, 'Title PhysicalFileName ContentType Size')
  } catch (error) {
   if (!(error instanceof Fault)) throw error
   row.receipt.reason = error.message
  }
 }
 for (const [path, captured] of records) for (const row of captured) {
  if (row.receipt.reason || row.receipt.targetIds.length) continue
  row.receipt.reason = path === ep.files ? 'File metadata or source link has no downloaded attachment bytes or verified native association.'
   : path === ep.balances ? 'Source balances require independent property trial balance and reviewed native opening balances.'
   : path === ep.residents || path === ep.rent || /^\/v1\/leases\/\d+\/transactions$/.test(path)
    ? 'No eligible carried lease for this record.'
    : 'This source resource has no supported native mapping.'
 }
 return { id, namespace, owners, properties, units, leases, vendors, work, staff, history, files, unreconciled, grants: safeGrants.filter(grant => !unreconciled.has(grant.lease.row.data.Id)) }
}

export type BuildiumPlan = Awaited<ReturnType<typeof mapBuildium>>
