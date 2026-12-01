import type { Bindings } from '../auth.server'
import { all, allow, commit, email, Fault, guard, id, insist, one, recordRead, sha256, sql, tenancy, text, type Context, type Row } from './core'
import { independence } from './dual-control'
import { INKWELL_PDF_LIMIT, inkwellOrigin, prepareInkwell, verifyInkwell } from './inkwell'
import { leasePdfResponse, prepareLeaseSource } from './lease-source'
import { electronicVersionWrites, leaseDigest, leaseDraft, reviewLease, rowGuard } from './lease-versions'
import { localDate } from './zones'

export const SIGNING_COMMANDS = [
 'lease.sign.prepare','lease.sign.preview','lease.sign.approve','lease.sign.send','lease.sign.progress','lease.sign.complete'
]

const active = (c: Context, record: Row) => rowGuard(c,'tt_lease_signing',record)
const result = (row: Row, notice: string) => ({signingId:row.id,tenancyId:row.tenancy_id,notice})
const proofRequired = (c: Context) => insist(c.session && !c.actor.credential && !c.agentDoor,
 'forbidden','A signed-in staff member must manage electronic signing.',403)
async function installation(c: Context) {
 insist(c.secret,'inkwell_configuration','Terrace cannot identify this installation.',503)
 return sha256(new TextEncoder().encode('terrace-inkwell:' + c.secret))
}
function routing(value: unknown) {
 const rows = typeof value === 'string' ? value.split(/\r?\n/).filter(x=>x.trim()).map(line => {
  const parts = line.split('|')
  insist(parts.length === 2,'invalid_signers','Enter each signer as full name | email.')
  return {name:parts[0],email:parts[1]}
 }) : value
 insist(Array.isArray(rows) && rows.length >= 1 && rows.length <= 20,'invalid_signers','Supply between 1 and 20 required signers in signing order.')
 const signers = rows.map(s => ({name:text(s?.name,'Signer name',150),email:email(s?.email)}))
 insist(new Set(signers.map(s=>s.email)).size === signers.length,'invalid_signers','Use a different email address for each required signer.')
 return signers
}
async function signingRecord(c: Context, value: unknown) {
 const record = await one(c,'SELECT * FROM tt_lease_signing WHERE id=?',text(value,'Signing request',100))
 insist(record,'not_found','Lease signing request not found.',404)
 const t = await tenancy(c,record.tenancy_id)
 return {record,t}
}
const unsigned = (record: Row) => ({...record,approved_at:null})
async function reviewed(c: Context, record: Row, t: Row) {
 const review = await reviewLease(c,unsigned(record),t,record.approval_month)
 insist(review.run.fingerprint === record.approval_fingerprint,'review_changed','The approved lease or its charge schedule changed. Close this request and review a replacement.',409)
 return review
}
const originalPresent = (c: Context, record: Row) => guard(c,
 'NOT EXISTS(SELECT 1 FROM tt_erased_lease_files WHERE sha256=?)',record.source_sha256)
const open = (c: Context, t: Row) => guard(c,
 'EXISTS(SELECT 1 FROM tt_tenancies WHERE id=? AND custody_retired_at IS NULL AND ended_on IS NULL)',t.id)

export async function signingCommand(c: Context, env: Bindings, command: string, p: Row) {
 if (!SIGNING_COMMANDS.includes(command)) return
 allow(c,command)
 proofRequired(c)
 insist(!env.RER_DEMO,'forbidden','Electronic signing is disabled in the demo.',403)
 const origin = inkwellOrigin(env)
 const key = await installation(c)
 if (command === 'lease.sign.prepare') {
  insist(origin,'inkwell_configuration','Configure this installation’s Inkwell connection before preparing a lease.',503)
  const t = await tenancy(c,p.tenancyId)
  insist(!t.custody_retired_at && !t.ended_on,'lease_inactive','This tenancy is closed to new signing requests.',409)
  const signers = routing(p.routing)
  insist(signers.some(s=>s.email===t.tenant_email.toLowerCase()),'invalid_signers','Include the tenancy’s primary resident email in the required signer list.')
  const [{payload,accepted,priorId,guards}, source] = await Promise.all([
   leaseDraft(c,{...p,signers,signedDate:localDate(c.now,t.time_zone)},t),prepareLeaseSource(c,p.source,INKWELL_PDF_LIMIT)
  ])
  const signingId = id(), title = `Terrace lease ${signingId}`
  await commit(c,[
   ...guards, open(c,t), originalPresent(c,{source_sha256:source.sha}),
   guard(c,'NOT EXISTS(SELECT 1 FROM tt_lease_signing WHERE tenancy_id=? AND installation=? AND outcome IS NULL)',t.id,key),
   sql(c,'INSERT INTO tt_lease_signing(id,tenancy_id,effective,payload,payload_sha256,source_sha256,source_name,source_size,base_version,prior_id,renewal_id,routing,title,prepared_by,prepared_at,origin,installation) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    signingId,t.id,payload.effective,JSON.stringify(payload),await leaseDigest(payload),source.sha,source.name,source.size,t.version,priorId,accepted?.r.id??null,JSON.stringify(signers),title,c.actor.id,c.now,origin,key),
   sql(c,'INSERT INTO tt_lease_signing_originals(id,media_type,bytes,sha256) VALUES(?,?,?,?)',signingId,source.media_type,source.bytes,source.sha)
  ],command,signingId)
  return result({id:signingId,tenancy_id:t.id},'PDF and routing saved. Preview and approve the future charges before sending to Inkwell.')
 }
 const {record,t} = await signingRecord(c,p.signingId)
 insist(record.installation === key,'restored_signing','This record was restored for reference. Prepare a new request in this installation.',409)
 if (command === 'lease.sign.complete' && record.outcome === 'completed') {
  return {...result(record,'This envelope already activated the reviewed lease version.'),leaseId:record.id}
 }
 insist(!record.outcome,'signing_closed','This signing request is closed. Prepare a replacement to try again.',409)

 if (command === 'lease.sign.progress') {
  const outcome = p.outcome || null
  insist(outcome === null || ['declined','voided','expired'].includes(outcome),'invalid_outcome','Choose a terminal outcome reported by Inkwell.')
  insist(record.envelope_id || (outcome === 'voided' && !record.transfer_started_at),'signing_not_sent','Transfer the draft to Inkwell before recording its progress.',409)
  const count = p.signedCount === undefined ? record.signed_count : Number(p.signedCount)
  insist(Number.isInteger(count) && count >= record.signed_count && count <= JSON.parse(record.routing).length,
   'invalid_progress','Record how many recipients signed in order since the last check.')
  await commit(c,[active(c,record),sql(c,'UPDATE tt_lease_signing SET signed_count=?,outcome=?,closed_at=? WHERE id=?',
   count,outcome,outcome?c.now:null,record.id)],command,record.id)
  return result(record,outcome ? 'Staff recorded the closed request. This envelope cannot activate lease terms.' : 'Staff recorded the signer progress observed in Inkwell.')
 }

 insist(origin && record.origin === origin,'inkwell_configuration','Reconnect the Inkwell installation that owns this signing request.',503)
 if (command === 'lease.sign.preview' || command === 'lease.sign.approve') {
  insist(!record.approved_at,'signing_approved','This signing request already has reviewed terms.',409)
  const review = await reviewLease(c,unsigned(record),t,p.month)
  if (command === 'lease.sign.preview') {
   await recordRead(c,command,record.id)
   return {...result(record,'Review the future charge schedule and the exact PDF before approval.'),signingPreview:review.run}
  }
  insist(p.fingerprint === review.run.fingerprint,'review_changed','Preview the current schedule before approving it.',409)
  insist(review.run.missing.length === 0,'incomplete_run','Resolve the missing terms shown in the preview before approval.',409)
  const independent = await independence(c,command,[record.prepared_by])
  await commit(c,[active(c,record),rowGuard(c,'tt_tenancies',t),open(c,t),originalPresent(c,record),...independent.guards,
   sql(c,'UPDATE tt_lease_signing SET approved_by=?,approved_at=?,approval_label=?,approval_month=?,approval_fingerprint=? WHERE id=?',
    c.actor.id,c.now,independent.label,review.run.month,review.run.fingerprint,record.id)],command,record.id)
  return result(record,'The PDF, signer order and charges are approved. Send the draft to Inkwell for release.')
 }

 insist(record.approved_at,'signing_unapproved','Approve the PDF, signer order and charge schedule first.',409)
 if (command === 'lease.sign.send') {
  if (record.envelope_id) return {...result(record,'This draft is already in Inkwell.'),envelopeId:record.envelope_id}
  await reviewed(c,record,t)
  const original = await one(c,'SELECT bytes FROM tt_lease_signing_originals WHERE id=?',record.id)
  insist(original && await sha256(new Uint8Array(original.bytes)) === record.source_sha256,
   'invalid_snapshot','The approved original is unavailable or its content changed.',409)
  const attempt = record.transfer_started_at ?? c.now
  if (!record.transfer_started_at) {
   await commit(c,[active(c,record),rowGuard(c,'tt_tenancies',t),open(c,t),originalPresent(c,record),
    sql(c,'UPDATE tt_lease_signing SET transfer_started_at=? WHERE id=?',attempt,record.id)],command,record.id)
  }
  const envelopeId = await prepareInkwell(origin,env.INKWELL_PREPARE_TOKEN!,record,original.bytes)
  await commit(c,[
   guard(c,'EXISTS(SELECT 1 FROM tt_lease_signing WHERE id=? AND outcome IS NULL AND transfer_started_at=? AND (envelope_id IS NULL OR envelope_id=?))',record.id,attempt,envelopeId),
   sql(c,'UPDATE tt_lease_signing SET envelope_id=? WHERE id=?',envelopeId,record.id)
  ],'lease.sign.transferred',record.id)
  return {...result(record,'Draft sent to Inkwell. Open Inkwell to approve release and invite the first signer.'),envelopeId}
 }

 insist(record.envelope_id,'signing_not_sent','Transfer the approved PDF to Inkwell before checking its completion.',409)
 const [executed,certificate] = await Promise.all([
  prepareLeaseSource(c,p.executed,INKWELL_PDF_LIMIT),prepareLeaseSource(c,p.certificate,INKWELL_PDF_LIMIT)
 ])
 const completedAt = await verifyInkwell(origin,record,executed,certificate)
 insist(Date.parse(completedAt) >= Date.parse(record.approved_at) && Date.parse(completedAt) <= Date.parse(c.now) + 300000,
  'inkwell_completion_time','Inkwell’s completion time must be after the Terrace approval and cannot be in the future.',409)
 try {
  const review = await reviewed(c,record,t)
  const writes = await electronicVersionWrites(c,record,t,review,executed,certificate,completedAt)
  await commit(c,[active(c,record),open(c,t),originalPresent(c,record),...writes,
   sql(c,"UPDATE tt_lease_signing SET outcome='completed',closed_at=?,signed_count=? WHERE id=?",c.now,JSON.parse(record.routing).length,record.id)
  ],command,record.id)
 } catch (error) {
  if (!(error instanceof Fault) || !['review_changed','conflict'].includes(error.code) ||
   (await one(c,'SELECT outcome FROM tt_lease_signing WHERE id=?',record.id))?.outcome !== 'completed') throw error
 }
 return {...result(record,'Inkwell verified both files. The reviewed lease version and charge schedule are active.'),leaseId:record.id}
}

export async function signingData(c: Context, tenancyId: string) {
 allow(c,'lease.sign.prepare')
 await tenancy(c,tenancyId)
 const key = await installation(c)
 const rows = await all(c,'SELECT * FROM tt_lease_signing WHERE tenancy_id=? ORDER BY prepared_at DESC,id DESC',tenancyId)
 return rows.map(row=>({
  id:row.id, origin:row.origin, title:row.title, envelopeId:row.envelope_id, sourceSha256:row.source_sha256,
  state:row.outcome ?? (row.installation !== key ? 'restored' : row.envelope_id ? 'in-inkwell' : row.approved_at ? 'approved' : 'draft'),
  transferStarted:!!row.transfer_started_at, effective:row.effective, reference:JSON.parse(row.payload).reference,
  signers:(JSON.parse(row.routing) as Row[]).map((s,index)=>({...s,signed:index<row.signed_count}))
 }))
}

export async function signingOriginal(c: Context, value: unknown) {
 allow(c,'lease.sign.prepare')
 proofRequired(c)
 const {record} = await signingRecord(c,value)
 const source = await one(c,'SELECT bytes FROM tt_lease_signing_originals WHERE id=?',record.id)
 insist(source,'not_found','Lease signing source not found.',404)
 await recordRead(c,'read:lease-signing-original',record.id)
 return leasePdfResponse({...source,name:record.source_name})
}
