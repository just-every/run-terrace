import { readArchive, type Manifest, type Part, type Closing } from '@runeditrun/rer/modules/portability'
import { allow, sha256, type Context, type Row } from './core'
import { backup } from './data'
import { csv, zip } from './exports'
import { documentExportCell } from './document-redaction'

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'application/pdf': 'pdf', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'text/plain': 'txt', 'text/csv': 'csv', 'message/rfc822': 'eml' }
const bytes = (b64: string) => Uint8Array.from(atob(b64), ch => ch.charCodeAt(0))

const importKey = (row: Row) => JSON.stringify([row.job_id, row.kind, row.original_key])
function groupChunks(rows: Row[], key: (row: Row) => string) {
 const groups = new Map<string, Row[]>()
 for (const row of rows) {
  const id = key(row), group = groups.get(id)
  if (group) group.push(row)
  else groups.set(id, [row])
 }
 return groups
}

async function verifiedOriginal(chunks: Uint8Array[], size: number, expected: string) {
 const data = new Uint8Array(size)
 let offset = 0
 for (const chunk of chunks) {
  data.set(chunk, offset)
  offset += chunk.length
 }
 const digest = await sha256(data)
 if (offset !== size || digest !== expected) throw Error('An original failed its export checksum.')
 return data
}

export const RECONNECT = [
 'Shadow rent: source originals, mappings, differences, next actions and prior reviews are documentary evidence. Restored reviews are inert; capture and review a new comparison with current native statements. No cutover, collection or schedule is authorized.',
 'Stripe diagnostics: set the Stripe test secret privately, review the authorized account and scope, and reconcile existing references. Restored counters and setup metadata are evidence only; no collection is replayed.',
 'Resend mail diagnostics: reconnect the key and verified sender privately; review sending permission. No restored message is sent.',
 'SendGrid mail diagnostics: reconnect the key and verified sender privately; review Mail Send permission. No restored message is sent.',
 'Cloudflare mail diagnostics: reconnect the key, account and verified sender privately; review mail permission. No restored message is sent.',
 'RER mail diagnostics: reconnect the approved relay privately; origin validation remains Base-held. No restored message is sent.',
 'Restricted documents: readable metadata is redacted; private original files and the complete owner backup retain their exact bytes. Download authorization belongs to the current sign-in and must be requested again after restore.',
 'Office prints: frozen PDFs, manifests, approvals and service photographs are retained as evidence. Restored batches grant no printing or service authority; invite recipients again and prepare and approve a new batch.',
 'Applications: answers, originals, revisions and provider outcomes are retained. Applicant sign-in links, sessions and active Checkout destinations are installation-local. Restore never permits another collection; invite each adult again explicitly.',
 'Repair messages: archived content, frozen mail providers and recipients, verified delivery receipts and opt-outs are evidence only. Reconfigure mail verification and Twilio privately, record consent again and prepare new messages; restored callbacks and messages never authorize actions.',
 'Resident document delivery: frozen documents and delivery evidence are retained, but restored deliveries never authorize a send or a recipient. Invite the resident again and prepare a new reviewed document.',
 'Mail delivery: set MAIL_PROVIDER, MAIL_FROM and the provider key on the new installation; invitations and sign-in links use it.',
 'People: operator accounts and sessions are not in the archive. The new owner signs in, invites each person again and sets their role and portfolios (ROLE-001).',
 'Workflows: restore keeps templates and history. Before a sweep, save a reviewed version of each still-active template under the destination owner and assign eligible destination staff. Review unfinished runs individually.',
 'Portal people: residents, owners and vendors with portal access are not in the archive. Invite each person again from Data & access (ROLE-002).',
 'Two-step sign-in: authenticators and recovery codes never leave an installation (SAFE-001). Each person sets up a new authenticator; re-enable the requirement if you used it.',
 'Identity provider: link your organisation’s OIDC provider again under Data & access if you used one.',
 'Card payments: provider references and ledger receipts are portable; Stripe credentials and active Checkout links stay in the originating installation. A restore repeats no collection.',
]

export async function readableExport(c: Context) {
 allow(c, 'data.restore')
 const archive = await backup(c), records: any[] = []
 for await (const line of readArchive(archive.body!)) records.push(line)
 const manifest = records[0] as Manifest, closing = records.at(-1) as Closing
 const rows = new Map<string, Row[]>()
 for (const part of records.filter(r => r.kind === 'part') as Part[]) {
  for (const item of part.items) if (item.kind === 'row') {
   const list = rows.get(item.table)
   if (list) list.push(item.row)
   else rows.set(item.table, [item.row])
  }
 }
 const restricted = new Set((rows.get('tt_documents') ?? []).filter(row => row.restriction).map(row => row.id))
 const files: [string, string | Uint8Array][] = [], inventory: Record<string, unknown>[] = []
 const redactions: { table: string, column: string, cells: number }[] = []
 const importChunks = groupChunks(rows.get('ik_d1_original_chunks') ?? [], importKey)
 const mediaChunks = groupChunks(rows.get('tt_record_media_chunks') ?? [], row => row.media_id)
 for (const table of manifest.tables) {
  const columns = table.columns.map(col => col.name), list = rows.get(table.name) ?? []
  const lines: (string | number)[][] = [columns]
  const changed = new Map<string, number>()
  for (const [index, row] of list.entries()) {
   const line: (string | number)[] = []
   for (const name of columns) {
    const value = documentExportCell(table.name, row, name, row[name], restricted)
    if (value !== row[name]) changed.set(name, (changed.get(name) ?? 0) + 1)
    if (table.name === 'ik_originals' && name === 'bytes') {
     const chunks = importChunks.get(importKey(row)) ?? []
     // Withdrawn originals have metadata but neither inline bytes nor chunks.
     if (value || chunks.length) {
      const pieces = value ? [bytes((value as {blob: string}).blob)] : chunks
       .sort((a, b) => a.ordinal - b.ordinal)
       .map(chunk => bytes(typeof chunk.bytes === 'string' ? chunk.bytes : chunk.bytes.blob))
      const data = await verifiedOriginal(pieces, row.size, row.sha256)
      const ext = String(row.name).toLowerCase().match(/\.([a-z0-9]{1,10})$/)?.[1] ?? 'bin'
      const path = `files/ik_originals/${index}.${ext}`
      files.push([path, data])
      inventory.push({path, table: table.name, column: name, name: row.name, jobId: row.job_id, originalKey: row.original_key, size: data.length, sha256: row.sha256})
      line.push(`file:${path} sha256:${row.sha256}`)
      continue
     }
    }
    if (value && typeof value === 'object' && 'blob' in value) {
     const data = bytes((value as {blob: string}).blob)
     const ext = EXT[String(name === 'pdf_bytes' ? 'application/pdf' : name === 'photo_bytes' ? row.photo_type : row.media_type ?? row.type)] ?? 'bin'
     const path = `files/${table.name}/${row.id ?? index}.${ext}`, digest = await sha256(data)
     files.push([path, data])
     inventory.push({path, table: table.name, column: name, size: data.length, sha256: digest})
     line.push(`file:${path} sha256:${digest}`)
    } else {
     line.push(value == null ? '' : typeof value === 'number' ? value : String(value))
    }
   }
   lines.push(line)
  }
  for (const [column, cells] of changed) redactions.push({ table: table.name, column, cells })
  files.push([`tables/${table.name}.csv`, csv(lines)])
 }
 for (const row of rows.get('tt_record_media') ?? []) if (row.state === 'ready') {
  const chunks = (mediaChunks.get(row.id) ?? []).sort((a, b) => a.position - b.position)
  const data = await verifiedOriginal(chunks.map(chunk => bytes(chunk.bytes.blob)), row.size, row.sha256)
  const path = `files/tt_record_media/${row.id}.${EXT[String(row.media_type)] ?? 'bin'}`
  files.push([path, data])
  inventory.push({path, table: 'tt_record_media', id: row.id, attachmentId: row.attachment_id, version: row.version, size: data.length, sha256: row.sha256})
 }
 const summary = { format: 'terrace-readable-export', version: 1, exportedAt: manifest.exportedAt, sourceIdentity: manifest.sourceIdentity, archiveContentHash: closing.contentHash, tables: manifest.tables.map(t => ({ name: t.name, rows: t.count, columns: t.columns.map(col => col.name), file: `tables/${t.name}.csv` })), files: inventory, excludedTables: manifest.excludedTables, excludedColumns: manifest.excludedColumns, redactions, reconnect: RECONNECT }
 const readme = `# Terrace readable export\n\nRestricted document metadata is redacted in this readable copy. Original files keep their exact bytes and checksums; the private backup retains complete custody for restore.\n\nExported ${manifest.exportedAt}. This is a readable copy of the same records as your Terrace backup (.rer), which is the file to restore from.\n\n- tables/<table>.csv: one CSV per table (RFC 4180, UTF-8, header row). Money columns ending _cents are whole cents in the row's currency column; dates are ISO 8601 (YYYY-MM-DD); timestamps are UTC.\n- files/: original bytes and SHA-256 checksums. Import originals are assembled into complete files with their original names in the manifest. Where a CSV cell references a file, it reads file:<path> sha256:<hex>.\n- manifest.json: tables, row counts, columns, file checksums, and tables or columns left out (secrets and platform bookkeeping).\n\n## Reconnect after a restore\n\n${RECONNECT.map(x => `- ${x}`).join('\n')}\n`
 files.unshift(['README.md', readme], ['manifest.json', JSON.stringify(summary, null, 1)])
 return new Response(zip(files), { headers: { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="terrace-readable-export.zip"', 'cache-control': 'no-store' } })
}
