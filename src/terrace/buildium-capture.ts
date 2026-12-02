import { canonicalJson, sha256 } from '../modules/import-kit/src/d1/index.ts'
import { parseJson } from '../modules/import-kit/src/readers/json.ts'
import { date, Fault, insist, text, type Row } from './core'

export const BUILDIUM_CAPTURE = 'buildium-open-api-v1'
export const CAPTURE_LIMIT = 4_000_000
export const endpoints = {
 properties: '/v1/rentals',
 units: '/v1/rentals/units',
 owners: '/v1/rentals/owners',
 leases: '/v1/leases',
 residents: '/v1/leases/tenants',
 rent: '/v1/leases/rent',
 balances: '/v1/leases/outstandingbalances',
 vendors: '/v1/vendors',
 work: '/v1/workorders',
 files: '/v1/files',
 users: '/v1/users',
} as const
export const transactions = (lease: number) => '/v1/leases/' + lease + '/transactions'

export type ReceiptRow = {
 endpoint: string
 row: number
 sourceId: number | null
 targetIds: string[]
 reason: string | null
 omitted: string[]
}
export type SourceRow = { data: Row; receipt: ReceiptRow }
export type Capture = ReturnType<typeof readCapture>

export function object(value: unknown, label: string): Row {
 insist(value && typeof value === 'object' && !Array.isArray(value), 'buildium_shape', label + ' must be an object.')
 return value as Row
}

// JSON numbers can round to an integer ID or an exact cent before native validation sees them.
// Keep an unsupported source token as text so the affected row receives its normal disposition.
function sourceNumber(key: string, value: unknown, context?: { source: string }) {
 if (typeof value !== 'number') return value
 const source = context?.source
 insist(source !== undefined, 'buildium_shape', 'Exact source number validation is unavailable.')
 if (source === String(value)) return value
 const integer = /Id$/.test(key) || key === 'total' || key === 'NumberUnits'
 if (!integer && !/Amount$|Balance|^(SecurityDeposit|Rent)$/.test(key)) return value
 const [coefficient, exponent = '0'] = source.toLowerCase().split('e')
 const digits = coefficient.replace(/[-.]/g, '')
 if (!/[1-9]/.test(digits)) return value
 const fraction = coefficient.split('.')[1] ?? ''
 const decimalPlaces = fraction.length - (digits.length - digits.replace(/0+$/, '').length) - Number(exponent)
 return decimalPlaces > (integer ? 0 : 2) || !Number.isFinite(value) ? source : value
}

export function readCapture(input: unknown) {
 insist(typeof input === 'string', 'buildium_shape', 'Supply the Buildium capture file as UTF-8 JSON text.')
 const bytes = new TextEncoder().encode(input)
 insist(bytes.length <= CAPTURE_LIMIT, 'buildium_size', 'The Buildium capture is limited to 4 MB per reviewed move-in.', 413)
 let payload: unknown
 const json = input.replace(/^\uFEFF/, '')
 try {
  parseJson(json, { artifact: 'Buildium capture' }) // Reject duplicate keys, including escaped spellings.
  payload = JSON.parse(json, sourceNumber)
 } catch (error) {
  if (error instanceof Fault) throw error
  throw new Fault('buildium_shape', 'The Buildium capture must be valid JSON with unique object keys.')
 }
 const source = object(payload, 'Capture'), namespace = text(source.namespace, 'Buildium account namespace', 75)
 insist(source.format === BUILDIUM_CAPTURE && /^[a-z0-9][a-z0-9._-]*$/.test(namespace), 'buildium_shape', 'Use the Buildium Open API capture format and a stable lowercase account namespace.')
 const asOf = date(source.asOf, 'Capture date')
 const responses = object(source.responses, 'Responses')
 const review = object(source.review, 'Reviewed source facts')
 const properties = object(review.properties, 'Reviewed properties')
 const primaryResidents = object(review.primaryResidents ?? {}, 'Reviewed primary residents')
 const access = object(review.activeResidents ?? {}, 'Reviewed active Resident Center grants')
 const staffRoles = object(review.staffRoles ?? {}, 'Reviewed staff roles')
 const downloads = object(source.downloadedFiles ?? {}, 'Downloaded file originals')
 const rentAccountIds = review.rentAccountIds ?? []
 insist(Array.isArray(rentAccountIds) && rentAccountIds.every(sourceId), 'buildium_shape', 'Rent account IDs must be positive Buildium GL account IDs.')
 const issues: string[] = []
 if (review.currency !== 'USD') issues.push('Confirm the source account currency is USD before applying this capture.')
 const records = new Map<string, SourceRow[]>()
 for (const [path, value] of Object.entries(responses)) {
  insist(/^\/v1\/[a-z0-9/]+$/.test(path), 'buildium_shape', 'Each response key must be an Open API v1 resource path without a query string.')
  const response = object(value, 'Capture for ' + path)
  insist(Number.isSafeInteger(response.total) && response.total >= 0 && Array.isArray(response.pages) && response.pages.length > 0 && response.pages.every(Array.isArray), 'buildium_shape', 'Each capture needs an independent X-Total-Count and one or more JSON array pages.')
  const items: unknown[] = response.pages.flat()
  const seen = new Map<number, SourceRow>(), conflicted = new Set<number>()
  const rows = items.map((item, index): SourceRow => {
   const data = item && typeof item === 'object' && !Array.isArray(item) ? item as Row : {}
   const id = path === endpoints.balances ? data.LeaseId : data.Id
   const receipt: ReceiptRow = { endpoint: path, row: index + 1, sourceId: sourceId(id) ? id : null, targetIds: [], reason: null, omitted: [] }
   if (receipt.sourceId === null) receipt.reason = 'Row has no valid Buildium identifier.'
   else {
    const previous = seen.get(id)
    if (!previous) seen.set(id, { data, receipt })
    else if (!conflicted.has(id) && canonicalJson(previous.data) === canonicalJson(data)) receipt.reason = 'Exact duplicate source row.'
    else {
     previous.receipt.reason = 'Conflicting rows share this Buildium identifier.'
     receipt.reason = previous.receipt.reason
     conflicted.add(id)
    }
   }
   return { data, receipt }
  })
  const distinct = seen.size + rows.filter(r => r.receipt.sourceId === null).length
  if (response.total !== distinct) issues.push(path + ' has ' + distinct + ' distinct rows against X-Total-Count ' + response.total + '.')
  records.set(path, rows)
 }
 for (const path of Object.values(endpoints)) if (!records.has(path)) issues.push('Missing capture for ' + path + '.')
 const unitIds = new Map<number, Set<number>>()
 for (const { data, receipt } of records.get(endpoints.units) ?? []) {
  if (receipt.sourceId === null) continue
  const ids = unitIds.get(data.PropertyId) ?? new Set<number>()
  ids.add(receipt.sourceId)
  unitIds.set(data.PropertyId, ids)
 }
 for (const { data, receipt } of records.get(endpoints.properties) ?? []) {
  if (!receipt.reason && data.NumberUnits != null && data.NumberUnits !== (unitIds.get(data.Id)?.size ?? 0))
   issues.push('Property ' + data.Id + ' unit inventory disagrees with its NumberUnits.')
 }
 const transactionLeases = new Map<number, string>()
 for (const [path, items] of records) {
  if (!/^\/v1\/leases\/\d+\/transactions$/.test(path)) continue
  for (const { receipt } of items) {
   if (receipt.sourceId === null) continue
   const earlier = transactionLeases.get(receipt.sourceId)
   if (earlier && earlier !== path) issues.push('Transaction ' + receipt.sourceId + ' appears in different lease ledgers.')
   transactionLeases.set(receipt.sourceId, path)
  }
 }
 for (const row of records.get(endpoints.leases) ?? []) {
  if (row.receipt.sourceId !== null && !records.has(transactions(row.receipt.sourceId))) issues.push('Missing transaction capture for lease ' + row.receipt.sourceId + '.')
 }
 insist([...records.values()].reduce((sum, rows) => sum + rows.length, 0) <= 2500, 'buildium_size', 'The Buildium capture is limited to 2,500 source rows per reviewed move-in.', 413)
 return { namespace, asOf, digest: sha256(bytes), records, properties, primaryResidents, access, staffRoles, downloads, rentAccountIds: new Set<number>(rentAccountIds), issues }
}

export function sourceId(value: unknown): value is number {
 return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}
