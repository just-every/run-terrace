import {rentAction} from './rent-action'
import {escape as e,money,type Row} from './core'
import {form,hidden,input} from './view'
export function residentDeliveryView(tenancyId:string,d:Row){
 const f=(name:string,body:string)=>form(name,body,tenancyId,'ledger')
 const prepare=f('resident.delivery.prepare',
  `<label>Resident recipient<select name="grantId" aria-label="Resident recipient" required>${d.recipients.map((r:Row)=>`<option value="${e(r.id)}">${e(r.display_name)} · ${e(r.email)}</option>`).join('')}</select></label>`+
  `<label>Document kind<select name="kind" aria-label="Document kind"><option value="statement">Monthly statement</option><option value="receipt">Payment receipt</option></select></label>`+
  input('Statement month','month','month')+
  `<label>Payment source for receipt<select name="transactionId" aria-label="Payment source for receipt"><option value="">Choose a recorded payment</option>${d.receipts.map((r:Row)=>`<option value="receipt:${e(r.id)}">${e(r.received_date)} · ${money(r.amount_cents,'USD')} · ${e(r.description)}</option>`).join('')}</select></label>`+
  hidden('consentVersion',d.consentVersion)+input('Resident request source','reference')+
  input('Type RESIDENT REQUESTED EMAIL','consent')+'<button>Prepare resident document</button>')
 return `<section><h2>Resident statements and receipts</h2><p>Review a private document, record the resident's request for email and explicitly send its sign-in link. Provider acceptance is distinct from delivery. Failed or uncertain sends stay in the follow-up queue.</p>
  ${rentAction('renewal','Prepare resident document',prepare)}
  <h3>Delivery and follow-up queue</h3>
  ${d.deliveries.map((r:Row)=>`<article><h4>${e(r.kind)} · ${e(r.month)} · ${e(r.recipient)}</h4><p>${e(r.state)}${r.task_open?' · Open delivery task':''}</p><p>${e(r.next_action)}</p><p><a href="/api/resident-document?id=${e(r.id)}">Review frozen document</a> · <a href="/api/resident-document?id=${e(r.id)}&amp;format=pdf">Download PDF</a></p>${r.state==='prepared'?f('resident.delivery.send',hidden('deliveryId',r.id)+hidden('fingerprint',r.fingerprint)+input('Send authorization source','reference')+input('Type SEND PRIVATE LINK','consent')+'<button>Send resident document link</button>'):''}${['accepted','delivered'].includes(r.state)?f('resident.delivery.outcome',hidden('deliveryId',r.id)+`<label>Provider evidence outcome<select name="outcome" aria-label="Provider evidence outcome"><option value="delivered">Delivered</option><option value="bounced">Bounced</option></select></label>`+input('Provider evidence reference','reference')+'<button>Record provider evidence</button>'):''}${r.task_open&&!['uncertain','accepted','delivered'].includes(r.state)?f('resident.delivery.followup',hidden('deliveryId',r.id)+input('Follow-up action source','reference')+'<button>Complete delivery follow-up</button>'):''}</article>`).join('')||'<p>No resident documents prepared.</p>'}</section>`
}
