import { canonicalJson, sha256 } from '../modules/import-kit/src/d1/index.ts'
import type { Diagnostic, ImportMapping, ImportPlan, SourceBundle, SourceRecord } from '../modules/import-kit/src/d1/index.ts'
import { email, Fault, insist, text, type Context, type Row } from './core'
import { parseCsv, tenancyMapping, TENANCY_KIND } from './imports-source'
import { tenancyImportClaims } from './imports-target'

export const BUILDIUM_KIT = 'Buildium Tenants CSV'
export const BUILDIUM_VERSION = 'buildium-tenants-csv-v1'
export const BUILDIUM_BYTE_LIMIT = 256_000
const filename = 'buildium-tenants.csv'
const required = ['Unit number', 'First name', 'Last name', 'Lease start date', 'Lease end date', 'Rent',
  'Street Address line 1', 'City/Locality', 'State/Province/Territory', 'Postal code', 'Login email']
const mappedColumns = new Set([...required, 'Street Address line 2', 'Street Address line 3'])
const propertyTypeColumns = new Set(['lease type', 'property type', 'rental type'])

export function buildiumOwner(p: Row) {
  insist(p.residential === 'yes', 'invalid_input', 'Confirm every row is a residential rental with monthly USD rent.')
  return { name: text(p.ownerName, 'Property owner name', 200), email: email(p.ownerEmail) }
}

function leaseDate(value: string, label: string) {
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value.trim())
  insist(parts, 'invalid_date', `${label} must be a US date (MM/DD/YYYY). A fixed lease needs both dates.`)
  const day = `${parts[3]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`
  const timestamp = Date.parse(day)
  insist(Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === day, 'invalid_date', `${label} must be a real US date (MM/DD/YYYY).`)
  return day
}

function rentAmount(value: string) {
  const amount = value.trim()
  insist(/^(?:\$\s*)?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amount), 'invalid_money', 'Rent must be a positive USD amount, for example $1,650.00.')
  return amount.replace(/[$,\s]/g, '')
}

function premises(values: Record<string, string>) {
  return [text(values['Street Address line 1'], 'Street address'), values['Street Address line 2'], values['Street Address line 3'],
    text(values['City/Locality'], 'City'), text(values['State/Province/Territory'], 'State'), text(values['Postal code'], 'Postal code'), values['Unit number']]
    .map(value => (value ?? '').trim())
}

export function buildiumSource(input: unknown, namespace: string): SourceBundle {
  insist(typeof input === 'string', 'invalid_csv', 'Choose a Buildium Tenants CSV file.')
  const bytes = new TextEncoder().encode(input)
  insist(bytes.length > 0 && bytes.length <= BUILDIUM_BYTE_LIMIT, 'invalid_csv', 'CSV must contain between 1 and 256,000 UTF-8 bytes.')
  const [rawHeaders = [], ...rows] = parseCsv(input)
  // RentCheck's published Buildium sample spells the column " Rent ".
  const headers = rawHeaders.map(header => header.trim())
  insist(required.every(header => headers.includes(header)) && headers.every(Boolean) && new Set(headers).size === headers.length,
    'invalid_csv', 'Choose the Buildium Tenants export from Settings → Export Data → Tenants. The CSV is missing required columns or has a blank or repeated header.')
  const originalOnly = headers.filter(header => !mappedColumns.has(header))
  const typeHeaders = originalOnly.filter(header => propertyTypeColumns.has(header.toLowerCase().replaceAll('_', ' ')))
  const sha = sha256(bytes)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  const source: SourceBundle = {
    artifacts: [{ name: filename, sha256: sha, size: bytes.length, original: { status: 'available', base64: btoa(binary) } }],
    records: [], diagnostics: [],
  }
  if (originalOnly.length) {
    source.diagnostics.push({ severity: 'warning', code: 'BUILDIUM_ORIGINAL_ONLY',
      message: `These columns will be retained in the original CSV only: ${originalOnly.join(', ')}.` })
  }
  const seen = new Map<string, SourceRecord>()
  rows.forEach((cells, index) => {
    if (cells.every(cell => cell.trim() === '')) return
    const location = { artifact: filename, row: index + 2 }
    const values = Object.fromEntries(headers.map((header, i) => [header, cells[i] ?? '']))
    const record = (sourceId: string, rejection: string | null): SourceRecord => {
      const payload = { values, rejection }
      return { namespace, kind: TENANCY_KIND, sourceId, payload, payloadHash: sha256(canonicalJson(payload)), artifactHash: sha, location }
    }
    try {
      insist(cells.length === headers.length, 'invalid_csv', `This row has ${cells.length} columns. Expected ${headers.length}.`)
      insist(typeHeaders.every(header => ['', 'residential'].includes(values[header].trim().toLowerCase())),
        'invalid_input', 'Held as an exception: a source lease or property type is outside the supported residential scope.')
      const start = leaseDate(values['Lease start date'], 'Lease start date')
      const address = premises(values).map(value => value.normalize('NFC').toLowerCase().replace(/\s+/g, ' '))
      // The export carries no lease ID. Corrections to rent, contact or end date keep the same target.
      const ref = `buildium-${sha256(canonicalJson([address, start]))}`
      const entry = record(ref, null), earlier = seen.get(ref)
      if (earlier && earlier.payloadHash !== entry.payloadHash) {
        source.records.push(record(`buildium-row-${location.row}`, `Multiple different rows describe the same unit and lease start (first seen in CSV record ${earlier.location.row}). Review the lease and keep only its primary resident in this file.`))
      } else {
        if (!earlier) seen.set(ref, entry)
        source.records.push(entry)
      }
    } catch (error) {
      if (!(error instanceof Fault)) throw error
      source.records.push(record(`buildium-row-${location.row}`, error.message))
    }
  })
  insist(source.records.length > 0 && source.records.length <= 100, 'invalid_csv', 'Import between 1 and 100 Buildium tenant rows at a time.')
  return source
}

export function buildiumMapping(zone: string, owner: ReturnType<typeof buildiumOwner>): ImportMapping {
  const native = tenancyMapping(zone)
  return {
    version: BUILDIUM_VERSION,
    map(record) {
      const { values, rejection } = record.payload as { values: Record<string, string>; rejection: string | null }
      if (rejection) return { effects: [], rejection }
      try {
        const start = leaseDate(values['Lease start date'], 'Lease start date')
        const end = leaseDate(values['Lease end date'], 'Lease end date')
        const [street, line2, line3, city, state, postal, unit] = premises(values)
        const address = [street, line2, line3, unit && `Unit ${unit}`, city, `${state} ${postal}`].filter(Boolean).join(', ')
        const tenant = [values['First name'].trim(), values['Last name'].trim()].filter(Boolean).join(' ')
        return native.map({ ...record, payload: {
          address, owner_name: owner.name, owner_email: owner.email, tenant_name: text(tenant, 'Tenant name', 200),
          tenant_email: email(text(values['Login email'], 'Login email', 254)), start_date: start, end_date: end,
          rent: rentAmount(values.Rent), cadence: 'monthly', currency: 'USD', created_at: `${start}T00:00:00.000Z`,
        } })
      } catch (error) {
        if (!(error instanceof Fault)) throw error
        return { effects: [], rejection: error.message }
      }
    },
  }
}

/** Existing claims are review information. The import kit still fences every write. */
export async function buildiumOverlaps(c: Context, plan: ImportPlan) {
  const mapped = plan.entries.filter(entry => entry.effects.length)
  const claims = await tenancyImportClaims(c, mapped.map(entry => entry.identity))
  const diagnostics = new Map<string, Diagnostic>()
  for (const entry of mapped) {
    const claim = claims.get(entry.identity)
    if (!claim) continue
    const same = claim.mappingVersion === plan.mappingVersion && claim.sourceHash === entry.source.payloadHash
      && claim.effectsHash === sha256(canonicalJson(entry.effects))
    const reusable = same && claim.target && claim.target.revision === claim.appliedRevision
      && sha256(canonicalJson(claim.target.value)) === claim.valueHash
    const message = !same ? 'This lease differs from its earlier import.' : 'The tenancy has changed or acquired later work since its import.'
    diagnostics.set(entry.identity, {
      severity: reusable ? 'warning' : 'error', code: reusable ? 'BUILDIUM_ALREADY_IMPORTED' : 'BUILDIUM_IMPORT_CONFLICT',
      message: reusable ? 'This lease was already imported.' : `${message} Review the existing tenancy and remove this row from the new batch.`,
      location: entry.source.location,
    })
  }
  return diagnostics
}
