// Inkwell's preparation and public artifact verification doors. Release
// remains a native Inkwell action under its account's send policy.
import type { Bindings } from '../auth.server'
import { insist, text, type Row } from './core'

export const INKWELL_PDF_LIMIT = 1_900_000 // Below both Inkwell's 2 MiB preparation ceiling and D1's row limit.

export function inkwellOrigin(env: Bindings) {
 if (env.RER_DEMO || !env.INKWELL_ORIGIN || !env.INKWELL_PREPARE_TOKEN) return null
 try {
  const url = new URL(env.INKWELL_ORIGIN)
  const local = env.AUTH_LOCAL === 'true' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  return (url.protocol === 'https:' || (local && url.protocol === 'http:')) && !url.username &&
   !url.password && url.pathname === '/' && !url.search && !url.hash ? url.origin : null
 } catch { return null }
}

async function exchange(origin: string, path: string, init: RequestInit) {
 const response = await fetch(origin + path, {
  ...init, method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000)
 }).catch(() => null)
 insist(response?.ok, 'inkwell_unavailable', 'Inkwell did not confirm the request. Check its configuration and try again.', 502)
 const result = await response.json<Row>().catch(() => null)
 insist(result && typeof result === 'object', 'inkwell_response', 'Inkwell returned an unreadable result.', 502)
 return result
}

export async function prepareInkwell(origin: string, credential: string, record: Row, bytes: ArrayBuffer) {
 const data = new Uint8Array(bytes)
 let binary = ''
 for (let offset = 0; offset < data.length; offset += 8192) binary += String.fromCharCode(...data.subarray(offset, offset + 8192))
 const result = await exchange(origin, '/api/inkwell/agent/prepare', {
  headers: { 'content-type': 'application/json', authorization: 'Bearer ' + credential },
  body: JSON.stringify({
   commandId: record.id, title: record.title, filename: record.source_name,
   pdfBase64: btoa(binary), signers: JSON.parse(record.routing)
  })
 })
 insist(result.ok === true && typeof result.result?.id === 'string' && /^[\w-]{1,100}$/.test(result.result.id),
  'inkwell_response', 'Inkwell did not return a usable envelope ID.', 502)
 return result.result.id as string
}

type SigningFile = { bytes: Uint8Array; sha: string }
export async function verifyInkwell(origin: string, record: Row, executed: SigningFile, certificate: SigningFile) {
 const documents = [['executed', executed], ['certificate', certificate]] as const
 const results = await Promise.all(documents.map(async ([kind, file]) => {
  const proof = await exchange(origin, '/api/verify', {
   headers: {'content-type':'application/pdf'}, body: new Uint8Array(file.bytes)
  })
  const envelope = proof.envelope
  const signers = JSON.parse(record.routing) as Row[]
  insist(proof.match === true && proof.document === kind && proof.sha256 === file.sha &&
   envelope?.title === record.title && (envelope.id === undefined || envelope.id === record.envelope_id) &&
   (envelope.originalSha256 === undefined || envelope.originalSha256 === record.source_sha256) &&
   Array.isArray(envelope.signers) && envelope.signers.length === signers.length &&
   signers.every((s, index) => {
    const signer = envelope.signers[index]
    return signer?.name === s.name && (signer.email === undefined || signer.email === s.email) &&
     typeof signer.signedAt === 'string' && Number.isFinite(Date.parse(signer.signedAt))
   }), 'inkwell_mismatch', 'Inkwell did not verify this file for the expected completed envelope.', 409)
  const completedAt = text(envelope.completedAt, 'Inkwell completion time', 40)
  insist(Number.isFinite(Date.parse(completedAt)) && envelope.signers.every((s: Row) => Date.parse(s.signedAt) <= Date.parse(completedAt)),
   'inkwell_response', 'Inkwell did not return a valid completion time.', 502)
  return completedAt
 }))
 insist(results[0] === results[1], 'inkwell_mismatch', 'Inkwell reported different completion times for these files.', 409)
 return new Date(results[0]).toISOString()
}
