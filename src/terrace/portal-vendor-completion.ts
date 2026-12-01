import {all,audit,can,Fault,guard,insist,one,sql,tenancy,tenancyGuard,text,type Context,type Row} from './core'
import {digest} from './bills-input'
import {MEDIA_DOCUMENT_LIMIT,prepareCompletionPhoto,VENDOR_COMPLETION_REVIEW} from './field-evidence-media'
import {hash,type Portal} from './portal-session'
import {hold,vendorGuard} from './vendors'
import {localDate} from './zones'

export const COMPLETION_PHOTO_DECLARATION='I submit these original photos for staff review of this work order.'
const consentVersion=1
const eligibility="j.state IN ('approved','sent') AND t.erased_at IS NULL"
const photoColumns='p.id,p.job_id,p.job_version,p.approval_sha256,p.recorded_at,p.vendor_id,b.id AS before_id,b.name AS before_name,a.id AS after_id,a.name AS after_name'
const photoJoins="JOIN tt_record_media b ON b.id=p.before_media_id AND b.state='ready' JOIN tt_record_media a ON a.id=p.after_media_id AND a.state='ready'"

export async function completionPhotoForm(request:Request) {
 const limit=2*MEDIA_DOCUMENT_LIMIT+64*1024
 const message='The photo submission is too large. Each original may be up to 5 MB.'
 insist(Number(request.headers.get('content-length')??0)<=limit,'body_limit',message,413)
 const type=request.headers.get('content-type')??''
 insist(request.body&&/^multipart\/form-data;/i.test(type),'photo_form','Upload the two original photos in a multipart form.')
 let size=0,tooLarge=false
 const bounded=request.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({transform(chunk,controller){
  size+=chunk.byteLength
  if(size>limit){tooLarge=true;controller.error(new Error('Photo form exceeded its size limit'));return}
  controller.enqueue(chunk)
 }}))
 try{return await new Response(bounded,{headers:{'content-type':type}}).formData()}
 catch{throw tooLarge?new Fault('body_limit',message,413):new Fault('photo_form','Choose both original photos and submit the form again.')}
}

const portalPhoto=(row:Row)=>({id:row.id,jobId:row.job_id,recordedAt:row.recorded_at,
 before:{name:row.before_name,url:'/portal/record-media?file='+encodeURIComponent(row.before_id)},
 after:{name:row.after_name,url:'/portal/record-media?file='+encodeURIComponent(row.after_id)},
})

export async function submitCompletionPhotos(c:Context,p:Portal,f:FormData) {
 const jobId=text(f.get('jobId'),'Work order',100)
 const j=await one(c,`SELECT j.* FROM tt_maintenance_jobs j JOIN tt_tenancies t ON t.id=j.tenancy_id WHERE j.id=? AND ${eligibility}`,jobId)
 const grant=p.grants.find(g=>g.access==='vendor'&&g.vendor_id===j?.vendor_id)
 insist(j&&grant,'not_found','Work not found.',404)
 const version=Number(f.get('version'))
 insist(Number.isInteger(version)&&version===j.version,'conflict','Review the current approved work before submitting photos.',409)
 insist(f.get('consent')==='yes','consent_required','Confirm that you are submitting the photos for staff review.')
 const t=await tenancy(c,j.tenancy_id),h=await hold(c,j,t)
 insist(!h.held,'qualification_hold','Your qualification needs staff review before submitting photos.',409)
 const approval=await one(c,'SELECT id,sha256 FROM tt_maintenance_approvals WHERE job_id=? ORDER BY job_version DESC LIMIT 1',j.id)
 insist(approval,'not_found','Approved work not found.',404)
 const recordedDate=localDate(c.now,t.time_zone)
 const [before,after,mailbox]=await Promise.all([
  prepareCompletionPhoto(f.get('before'),c,j.id,'before',recordedDate),
  prepareCompletionPhoto(f.get('after'),c,j.id,'after',recordedDate),
  hash(p.identity.email),
 ])
 insist(before.sha256!==after.sha256,'photo_pair','Choose two distinct originals for the before and after photos.')
 const key='portal-photos:'+await digest([j.id,j.vendor_id,version,approval.sha256,mailbox,consentVersion,before.sha256,after.sha256])
 const saved=()=>one(c,`SELECT ${photoColumns} FROM tt_vendor_completion_photos p ${photoJoins} WHERE p.id=?`,key)
 const guards=()=>[
  tenancyGuard(c,t),
  guard(c,"EXISTS(SELECT 1 FROM tt_portal_sessions s JOIN tt_portal_identities i ON i.id=s.identity_id JOIN tt_portal_grants g ON g.identity_id=i.id WHERE s.hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND i.id=? AND i.email=? AND i.status='active' AND g.id=? AND g.access='vendor' AND g.revoked_at IS NULL AND g.vendor_id=?)",p.sessionHash,c.now,p.identity.id,p.identity.email,grant.id,j.vendor_id),
  guard(c,'EXISTS(SELECT 1 FROM tt_maintenance_jobs WHERE id=? AND tenancy_id=? AND vendor_id=? AND version=? AND state=?)',j.id,t.id,j.vendor_id,version,j.state),
  guard(c,'(SELECT id FROM tt_maintenance_approvals WHERE job_id=? ORDER BY job_version DESC LIMIT 1)=?',j.id,approval.id),
  vendorGuard(c,j,h.vendorVersion),
  ...(h.exception?[guard(c,'EXISTS(SELECT 1 FROM tt_vendor_exceptions WHERE id=? AND job_id=? AND vendor_id=? AND issues=?)',h.exception.id,j.id,j.vendor_id,JSON.stringify(h.issues))]:[]),
 ]
 const conflict=()=>new Fault('conflict','The work, your access or the originals changed. Review the work order again.',409)
 const replay=async(row:Row)=>{
  try{await c.db.batch(guards())}catch(error){if(/CHECK constraint/.test(String(error)))throw conflict();throw error}
  return portalPhoto(row)
 }
 const prior=await saved()
 if(prior)return replay(prior)
 try{
  await c.db.batch([...guards(),...before.statements,...after.statements,
   sql(c,'INSERT INTO tt_vendor_completion_photos(id,job_id,vendor_id,job_version,approval_sha256,before_media_id,after_media_id,mailbox_hash,consent_version,declaration,recorded_by,recorded_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',key,j.id,j.vendor_id,version,approval.sha256,before.id,after.id,mailbox,consentVersion,COMPLETION_PHOTO_DECLARATION,c.actor.id,c.now),
   audit(c,'portal.completion-photos.submit',key,JSON.stringify({jobId:j.id,jobVersion:version,approvalSha256:approval.sha256,beforeSha256:before.sha256,afterSha256:after.sha256,consentVersion})),
  ])
 }catch(error){
  if(/UNIQUE constraint/.test(String(error))){const stored=await saved();if(stored)return replay(stored)}
  if(/CHECK constraint/.test(String(error)))throw conflict()
  throw error
 }
 const stored=await saved()
 insist(stored,'not_found','Completion photos not found.',404)
 return portalPhoto(stored)
}

export async function vendorCompletionPhotos(c:Context,vendorId:string) {
 const rows=await all(c,`SELECT ${photoColumns} FROM tt_vendor_completion_photos p ${photoJoins} JOIN tt_maintenance_jobs j ON j.id=p.job_id JOIN tt_tenancies t ON t.id=j.tenancy_id WHERE p.vendor_id=? AND j.vendor_id=p.vendor_id AND ${eligibility} ORDER BY p.recorded_at DESC,p.id`,vendorId)
 return rows.map(portalPhoto)
}

export async function staffCompletionPhotos(c:Context,tenancyId:string) {
 if(!can(c,VENDOR_COMPLETION_REVIEW))return []
 return all(c,`SELECT ${photoColumns},b.sha256 AS before_sha256,a.sha256 AS after_sha256,v.name AS vendor_name FROM tt_vendor_completion_photos p ${photoJoins} JOIN tt_maintenance_jobs j ON j.id=p.job_id JOIN tt_vendors v ON v.id=p.vendor_id WHERE j.tenancy_id=? ORDER BY p.recorded_at DESC,p.id`,tenancyId)
}
