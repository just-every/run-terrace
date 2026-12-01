import { canonicalJson, sha256 } from '../modules/import-kit/src/d1/index.ts'
import type { ImportMapping, SourceBundle } from '../modules/import-kit/src/d1/index.ts'
import { Fault, cents, date, email, insist, text, type Row } from './core'
import { RESIDENTIAL_ONLY, TENANCY_KIND, readTenancyCsv, tenancyImportId } from './imports-source'

export const APPFOLIO_KIT = 'AppFolio Tenant Directory CSV'
export const APPFOLIO_VERSION = 'appfolio-tenant-directory-v1'

const requiredColumns = ['Tenant Name', 'Rent', 'Lease From', 'Lease To', 'Property Address', 'Email'] as const
const mappedColumns = [...requiredColumns, 'Unit', 'Property Type'] as const
const tenancyColumns = new Set<string>([...requiredColumns, 'Unit'])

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
    const address = payload['Property Address'].normalize('NFC').replace(/\s+/g, ' ').toLowerCase()
    const unit = payload.Unit.normalize('NFC').replace(/\s+/g, ' ').toLowerCase()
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

export function appfolioMapping(zone: string, owner: ReturnType<typeof appfolioOwner>): ImportMapping {
  return {
    version: APPFOLIO_VERSION,
    map(record) {
      const row = record.payload as Record<(typeof mappedColumns)[number], string>
      try {
        const propertyType = row['Property Type'].toLowerCase()
        insist(!propertyType || ['residential', 'single-family', 'single family', 'multi-family', 'multifamily', 'multi family'].includes(propertyType),
          'invalid_property_type', `Property Type is outside the supported residential types. ${RESIDENTIAL_ONLY}`)
        const property = text(row['Property Address'], 'Property Address')
        const address = text(row.Unit ? `${property}, Unit ${row.Unit}` : property, 'Property address with unit')
        const tenant_name = text(row['Tenant Name'], 'Tenant Name', 200)
        insist(row.Email, 'invalid_email', 'The primary resident’s Email is required.')
        const tenant_email = email(row.Email)
        const start_date = date(isoDate(row['Lease From']), 'Lease From')
        const end_date = date(isoDate(row['Lease To']), 'Lease To')
        insist(end_date >= start_date, 'invalid_date', 'Lease To must be on or after Lease From.')
        const rent = row.Rent
        insist(/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(rent), 'invalid_money', 'Rent must be a positive USD amount with up to two decimal places.')
        const rent_cents = cents(rent.replace(/[$,]/g, ''))
        const value = {
          address, tenant_name, tenant_email, start_date, end_date, rent_cents,
          owner_name: owner.name, owner_email: owner.email, cadence: 'monthly', currency: 'USD',
          time_zone: zone, version: 1, created_at: `${start_date}T00:00:00.000Z`,
        }
        return { effects: [{ targetKind: TENANCY_KIND, targetId: tenancyImportId(record.namespace, record.sourceId), value }] }
      } catch (error) {
        if (!(error instanceof Fault)) throw error
        return { effects: [], rejection: error.message }
      }
    },
  }
}
