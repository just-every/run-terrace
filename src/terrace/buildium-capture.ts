import { canonicalJson, sha256 } from '../modules/import-kit/src/d1/index.ts'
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

export function readCapture(input: unknown) {
 insist(typeof input === 'string', 'buildium_shape', 'Supply the Buildium capture file as UTF-8 JSON text.')
 const bytes = new TextEncoder().encode(input)
 insist(bytes.length <= CAPTURE_LIMIT, 'buildium_size', 'The Buildium capture is limited to 4 MB per reviewed move-in.', 413)
 let payload: unknown
 try { payload = JSON.parse(input) } catch { throw new Fault('buildium_shape', 'The Buildium capture is invalid JSON.') }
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
 for (const row of records.get(endpoints.leases) ?? []) {
  if (row.receipt.sourceId !== null && !records.has(transactions(row.receipt.sourceId))) issues.push('Missing transaction capture for lease ' + row.receipt.sourceId + '.')
 }
 insist([...records.values()].reduce((sum, rows) => sum + rows.length, 0) <= 2500, 'buildium_size', 'The Buildium capture is limited to 2,500 source rows per reviewed move-in.', 413)
 return { namespace, asOf, digest: sha256(bytes), records, properties, primaryResidents, access, staffRoles, downloads, rentAccountIds: new Set<number>(rentAccountIds), issues }
}

export function sourceId(value: unknown): value is number {
 return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}
