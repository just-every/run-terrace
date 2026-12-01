import { canonicalJson, sha256 } from '../modules/import-kit/src/d1/index.ts'
import type { ImportMapping, SourceBundle } from '../modules/import-kit/src/d1/index.ts'
import { Fault, cents, date, email, insist, text, type Row } from './core'
import { RESIDENTIAL_ONLY, TENANCY_KIND, readTenancyCsv, tenancyImportId } from './imports-source'
import { unitAddress } from './properties'
import { isUsZone } from './zones'

export const APPFOLIO_KIT = 'AppFolio Tenant Directory CSV'
export const APPFOLIO_VERSION = 'appfolio-tenant-directory-v1'

const requiredColumns = ['Tenant Name', 'Rent', 'Lease From', 'Lease To', 'Property Address', 'Email'] as const
const mappedColumns = [...requiredColumns, 'Unit', 'Property Type'] as const
const tenancyColumns = new Set<string>([...requiredColumns, 'Unit'])
const normalizePlace = (value: string) => value.trim().normalize('NFC').replace(/\s+/g, ' ').toLowerCase()
const placeKey = (address: string, unit: string) => canonicalJson([normalizePlace(address), normalizePlace(unit)])
type DirectoryRow = Record<(typeof mappedColumns)[number], string>
export type AppfolioUnit = { id: string; identifier: string; property_address: string; time_zone: string; rentable: number }
export type AppfolioOccupancy = { id: string; unit_id: string; start_date: string; occupied_to: string }

export function appfolioOwner(input: Row) {
  insist(input.residential === 'yes', 'invalid_input', 'Confirm that the report contains only residential leases for this property owner.')
  return { name: text(input.ownerName, 'Property owner name', 200), email: email(input.ownerEmail) }
}

function isoDate(value: string) {
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)
  return parts ? `${parts[3]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}` : value
}

export function appfolioSource(input: unknown, namespace: string): SourceBundle {
  const { headers, rows, artifact } = readTenancyCsv(input, 'appfolio-tenant-directory.csv')
  insist(headers && requiredColumns.every(column => headers.includes(column)) && new Set(headers).size === headers.length && headers.every(header => header.trim()),
    'invalid_csv', `Export the ungrouped AppFolio Tenant Directory CSV with these columns: ${requiredColumns.join(', ')}. Column names must be nonempty and unique.`)
  const indexedRows = rows.map((cells, index) => ({ cells, row: index + 2 })).filter(({ cells }) => cells.some(value => value.trim()))
  insist(indexedRows.length > 0 && indexedRows.length <= 100, 'invalid_csv', 'Import between 1 and 100 Tenant Directory rows at a time.')
  const indexes = mappedColumns.map(column => headers.indexOf(column))
  const seen = new Map<string, { payloadHash: string; row: number }>()

  const records = indexedRows.map(({ cells, row }) => {
    insist(cells.length === headers.length, 'invalid_csv', `AppFolio CSV record ${row} has ${cells.length} columns; expected ${headers.length}.`)
    const payload = Object.fromEntries(mappedColumns.map((column, index) => [column, cells[indexes[index]]?.trim() ?? '']))
    const address = normalizePlace(payload['Property Address'])
    const unit = normalizePlace(payload.Unit)
    const sourceId = 'appfolio-' + sha256(canonicalJson([address, unit, isoDate(payload['Lease From'])]))
    const payloadHash = sha256(canonicalJson(payload))
    const fullRowHash = sha256(canonicalJson(cells))
    const prior = seen.get(sourceId)
    insist(!prior || prior.payloadHash === fullRowHash, 'invalid_csv',
      `AppFolio CSV records ${prior?.row} and ${row} disagree for the same property, unit and lease start. Include the Unit column for multi-unit properties and keep one primary resident per lease.`)
    if (!prior) seen.set(sourceId, { payloadHash: fullRowHash, row })
    return { namespace, kind: TENANCY_KIND, sourceId, payload, payloadHash, artifactHash: artifact.sha256, location: { artifact: artifact.name, row } }
  })
  const diagnostics = headers.flatMap((field, index) => {
    if (tenancyColumns.has(field)) return []
    const populated = indexedRows.reduce((count, { cells }) => count + Number(Boolean(cells[index].trim())), 0)
    const use = field === 'Property Type' ? 'used to check residential scope' : 'retained in the original CSV only'
    return [{ severity: 'warning' as const, code: 'APPFOLIO_SOURCE_ONLY', field,
      message: `${field}: ${populated} of ${records.length} source records populated. This field is ${use} and has no tenancy field.` }]
  })
  return { diagnostics, artifacts: [artifact], records }
}

export function appfolioMapping(zone: string, owner: ReturnType<typeof appfolioOwner>, recordedAt: string,
  source: SourceBundle, units: AppfolioUnit[], occupancies: AppfolioOccupancy[]): ImportMapping {
  const unitsByPlace = new Map<string, AppfolioUnit[]>()
  for (const unit of units) {
    const key = placeKey(unit.property_address, unit.identifier)
    const matches = unitsByPlace.get(key) ?? []
    matches.push(unit)
    unitsByPlace.set(key, matches)
  }
  const reported = source.records.map(record => {
    const row = record.payload as DirectoryRow
    return { id: record.sourceId, place: placeKey(row['Property Address'], row.Unit),
      start: isoDate(row['Lease From']), end: isoDate(row['Lease To']), row: record.location.row }
  })

  return {
    version: APPFOLIO_VERSION,
    map(record) {
      const row = record.payload as DirectoryRow
      try {
        const propertyType = row['Property Type'].toLowerCase()
        insist(!propertyType || ['residential', 'single-family', 'single family', 'single_family', 'multi-family', 'multifamily', 'multi family', 'duplex', 'townhouse', 'condo'].includes(propertyType),
          'invalid_property_type', `Property Type is outside the supported residential types. ${RESIDENTIAL_ONLY}`)
        const property = text(row['Property Address'], 'Property Address')
        const tenant_name = text(row['Tenant Name'], 'Tenant Name', 200)
        insist(row.Email, 'invalid_email', 'The primary resident’s Email is required.')
        const tenant_email = email(row.Email)
        const start_date = date(isoDate(row['Lease From']), 'Lease From')
        const end_date = date(isoDate(row['Lease To']), 'Lease To')
        insist(end_date >= start_date, 'invalid_date', 'Lease To must be on or after Lease From.')
        const rent = row.Rent
        insist(/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(rent), 'invalid_money', 'Rent must be a positive USD amount with up to two decimal places.')
        const rent_cents = cents(rent.replace(/[$,]/g, ''))
        const targetId = tenancyImportId(record.namespace, record.sourceId)
        const place = placeKey(property, row.Unit)
        const overlap = reported.find(other => other.id !== record.sourceId && other.place === place &&
          other.start <= end_date && other.end >= start_date)
        insist(!overlap, 'unit_overlap', `Lease dates overlap with CSV record ${overlap?.row} at this property and unit.`)
        const matches = row.Unit ? unitsByPlace.get(place) ?? [] : []
        insist(matches.length <= 1, 'ambiguous_unit', 'More than one Terrace unit matches this property address and unit identifier.')
        const unit = matches[0]
        if (unit) {
          insist(isUsZone(unit.time_zone), 'invalid_time_zone', 'The matching Terrace unit is in an operations-only property time zone and cannot take a lease.')
          insist(unit.rentable === 1, 'unit_offline', 'The matching Terrace unit is not rentable.')
          insist(!occupancies.some(other => other.id !== targetId && other.unit_id === unit.id &&
            other.start_date <= end_date && other.occupied_to >= start_date),
          'unit_overlap', 'The matching Terrace unit already has a lease that overlaps these dates.')
        }
        const address = unit ? unitAddress(unit) : text(row.Unit ? `${property}, Unit ${row.Unit}` : property, 'Property address with unit')
        const value = {
          address, tenant_name, tenant_email, start_date, end_date, rent_cents,
          owner_name: owner.name, owner_email: owner.email, cadence: 'monthly', currency: 'USD',
          time_zone: unit?.time_zone ?? zone, version: 1, created_at: recordedAt,
          ...(unit ? { unit_id: unit.id } : {}),
        }
        return { effects: [{ targetKind: TENANCY_KIND, targetId, value }],
          ...(!unit && row.Unit ? { unmapped: [{ field: 'Unit', reason: 'No matching Terrace unit. The identifier is kept in the tenancy address.' }] } : {}) }
      } catch (error) {
        if (!(error instanceof Fault)) throw error
        return { effects: [], rejection: error.message }
      }
    },
  }
}
