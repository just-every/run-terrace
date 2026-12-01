// PORT-009 uses ROLE-002's existing live vendor grant; it adds no grant or submission authority.
import {all,escape as e,one,type Context,type Row} from './core'
import type {Portal} from './portal-session'
import {mediaOriginal,vendorCompletionMedia} from './field-evidence-media'
import {shell} from './portal-view'
export async function portalMedia(c:Context,p:Portal,url:URL) {
 const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'strict-origin','content-security-policy':"default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; frame-ancestors 'none'"}
 const missing=()=>Response.json({error:'not_found'},{status:404,headers})
 if(p.identity.kind!=='vendor')return missing()
 const vendors=p.grants.filter(g=>g.access==='vendor').map(g=>g.vendor_id)
 const visible=async(r:Row)=>{
  if(r.job_id){
   const j=await one(c,`SELECT j.vendor_id,j.tenancy_id FROM tt_maintenance_jobs j JOIN tt_tenancies t ON t.id=j.tenancy_id WHERE j.id=? AND j.state IN ('approved','sent') AND t.erased_at IS NULL AND NOT EXISTS(SELECT 1 FROM tt_vendor_completion_photos p WHERE ${vendorCompletionMedia('?')} AND p.vendor_id<>j.vendor_id)`,r.job_id,r.id,r.id)
   if(!j||!vendors.includes(j.vendor_id))return false
   if(url.searchParams.has('file'))c.tenancyId=j.tenancy_id
   return true
  }
  if(r.bill_id){
   // Supplemental media has no supplier provenance. Keep it staff-only after a payee change.
   const b=await one(c,`SELECT b.vendor_id FROM tt_bills b WHERE b.id=? AND NOT EXISTS (
    SELECT 1 FROM tt_bill_revisions r WHERE r.bill_id=b.id AND json_extract(r.terms,'$.vendorId') IS NOT b.vendor_id
   )`,r.bill_id)
   return b&&vendors.includes(b.vendor_id)
  }
  return false
 }
 if(url.searchParams.has('file')){
  const r=await one(c,"SELECT * FROM tt_record_media WHERE id=? AND state='ready'",url.searchParams.get('file'))
  if(!r||!await visible(r))return missing()
  return mediaOriginal(c,r,headers)
 }
 const files=[]
 for(const r of await all(c,"SELECT id,job_id,bill_id,name,version,size,sha256 FROM tt_record_media WHERE state='ready' ORDER BY uploaded_at,id"))if(await visible(r))files.push(r)
 return new Response(shell('Your work and invoice attachments',`<section><h2>Original attachments</h2><p>Only work currently assigned to your vendor and your vendor’s invoices appear here.</p><ul>${files.map(r=>`<li><a href="/portal/record-media?file=${e(r.id)}">${e(r.name)}</a> · version ${r.version} · ${r.size} bytes · SHA-256 <code>${e(r.sha256)}</code></li>`).join('')}</ul><a href="/portal">Back to your portal</a></section>`),{headers:{...headers,'content-type':'text/html;charset=utf-8'}})
}
