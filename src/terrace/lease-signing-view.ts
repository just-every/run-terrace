import { escape as e, money, shown, type Row } from './core'
import { usDate } from './format'
import { leaseChargeFields, leaseRenewalField } from './lease-view'
import { button, form, hidden, input } from './view'

const labels: Record<string,string> = {
 draft:'Draft', approved:'Approved for transfer', 'in-inkwell':'Draft transferred to Inkwell',
 declined:'Declined (staff recorded)', voided:'Closed (staff recorded)', expired:'Expired (staff recorded)',
 completed:'Completed and active', restored:'Restored for reference'
}

const pdf = (name:string, label:string) => `<label>${e(label)}<input name="${name}" type="file" accept="application/pdf" required></label>`
const multipart = 'enctype="multipart/form-data"'

export function signingSection(t: Row, requests: Row[], origin: string | null, can: (action:string)=>boolean, result: Row, accepted: Row[]) {
 const connected = !!origin
 const cards = requests.map(r=>{
  const fields = hidden('signingId',r.id)
  const preview = connected && r.state==='draft' && can('lease.sign.preview')
   ? form('lease.sign.preview',fields+input('Preview month','month','month',r.effective.slice(0,7))+button('Preview charges for signing'),t.id) : ''
  const transfer = connected && r.state==='approved' && can('lease.sign.send')
   ? form('lease.sign.send',fields+button(r.transferStarted?'Retry transfer to Inkwell':'Send approved PDF to Inkwell'),t.id) : ''
  const retire = !r.transferStarted && ['draft','approved'].includes(r.state) && can('lease.sign.progress')
   ? form('lease.sign.progress',fields+hidden('outcome','voided')+button('Close unused request'),t.id) : ''
  const progress = r.state==='in-inkwell' && can('lease.sign.progress') ? `<details><summary>Record progress from Inkwell</summary>${form('lease.sign.progress',
   fields+`<label>Recipients signed in order<input type="number" name="signedCount" min="${r.signers.filter((s:Row)=>s.signed).length}" max="${r.signers.length}" value="${r.signers.filter((s:Row)=>s.signed).length}" required></label>
   <label>Outcome observed in Inkwell<select name="outcome"><option value="">Still open</option><option value="declined">Declined</option><option value="voided">Voided</option><option value="expired">Expired</option></select></label>`+
   button('Save progress'),t.id)}</details>` : ''
  const complete = connected && r.state==='in-inkwell' && can('lease.sign.complete') ? `<details><summary>Verify and retain completed lease</summary><p>Download the executed PDF and certificate from this envelope in Inkwell. Upload both to activate the reviewed charges.</p>${form('lease.sign.complete',
   fields+pdf('executed','Executed PDF')+pdf('certificate','Completion certificate')+button('Verify completion'),t.id,'tenancy',multipart)}</details>` : ''
  const link = r.envelopeId && origin && r.origin===origin ? `<p><a href="${e(origin+'/app')}" target="_blank" rel="noreferrer">Open Inkwell to release or check signers</a></p><p>Find <strong>${e(r.title)}</strong>. Envelope ID <code>${e(r.envelopeId)}</code>.</p>` : ''
  return `<article><h3>${e(r.reference)} · ${labels[r.state]}</h3><p>Effective ${usDate(r.effective)}</p>
  <ol>${r.signers.map((s:Row)=>`<li>${e(s.name)} · ${e(s.email)} · ${r.state==='completed'?'Signed':s.signed?'Signed (staff recorded)':r.state==='in-inkwell'?'Signature not yet recorded':'Awaiting execution'}</li>`).join('')}</ol>
  <p><a href="/api/lease-signing-original?id=${e(r.id)}">Download source PDF</a> · SHA-256 <span class="file-hash">${e(r.sourceSha256)}</span></p>${link}${preview}${transfer}${retire}${progress}${complete}</article>`
 }).join('')
 const run = result.signingPreview
 const approval = run && can('lease.sign.approve') ? `<article><h3>Review future charges · ${e(run.month)}</h3>
 <p>Check the source PDF and required signers above. These charges take effect only after Inkwell verifies both completion files.</p>
 <ul>${run.lines.map((l:Row)=>`<li>${e(l.description)} · ${l.kind==='concession'?'−':''}${money(l.amountCents,shown(t))} · ${e(l.sourceClause??'')}</li>`).join('')}</ul>
 ${run.missing.length?`<p role="alert">${run.missing.map((x:Row)=>e(x.reason)).join('. ')}</p>`:form('lease.sign.approve',
 hidden('signingId',result.signingId)+hidden('month',run.month)+hidden('fingerprint',run.fingerprint)+button('Approve PDF, signers and charges'),t.id)}</article>` : ''
 const pending = requests.some(r=>['draft','approved','in-inkwell'].includes(r.state))
 const start = (connected && !pending) ? `<details><summary>Prepare electronic signing</summary>
 <p>Use a fixed PDF with Inkwell signature tags for every required signer. Their order below determines the signing order.</p>${form('lease.sign.prepare',
 leaseRenewalField(accepted)+input('Effective date','effective','date',t.start_date)+input('Lease reference','reference')+
 pdf('source','PDF with signature tags (up to 1.9 MB)')+
 '<label>Required signers in order, one full name | email per line<textarea name="routing" rows="4" required></textarea></label>'+
 leaseChargeFields()+button('Prepare for review'),t.id,'tenancy',multipart)}</details>` : ''
 return `<section id="lease-signing"><h2>Electronic signing with Inkwell</h2>
 ${connected?'':'<p>Ask the installation owner to configure the company’s Inkwell connection.</p>'}${cards}${approval}${start}</section>`
}
