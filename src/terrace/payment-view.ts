import {rentAction} from './rent-action'
import {usDate} from './format'
import {escape as e,money,type Row} from './core'
import {button,form,hidden,input} from './view'
export function paymentView(t:Row,d:Row,charges:Row[],owner:boolean,record:boolean){
 const m=(n:number)=>money(n,'USD'),latest=d.policies.at(-1)
 const defaults={stages:[{minDaysPastDue:0,allowPartial:false,overpayment:'reject'}],priority:charges.filter(q=>q.balance_cents>0).map(q=>q.id)},terms=latest?.terms??defaults
 const stageRows=[...terms.stages,{}].map((s:Row,i:number)=>`<fieldset><legend>${i<terms.stages.length?'Stage '+(i+1):'Add a stage (optional)'}</legend><label>Days past due<input name="stageMin:${i}" type="number" min="0" max="3660" value="${e(s.minDaysPastDue??'')}" ${i<terms.stages.length?'required':''}></label><label>Partial payments<select name="stagePartial:${i}"><option value="false" ${!s.allowPartial?'selected':''}>Block partial payment</option><option value="true" ${s.allowPartial?'selected':''}>Allow partial payment</option></select></label><label>Overpayment<select name="stageExcess:${i}"><option value="reject" ${s.overpayment!=='credit'?'selected':''}>Reject excess</option><option value="credit" ${s.overpayment==='credit'?'selected':''}>Hold separate credit</option></select></label></fieldset>`).join('')
 const chargeLabel=(q:Row)=>`${e(q.description)} · ${e(usDate(q.due_date))} · ${m(q.balance_cents)} unpaid`
 const priorities=charges.map((q:Row)=>`<label>${chargeLabel(q)} — allocation position<input name="priority:${e(q.id)}" type="number" min="1" max="500" value="${terms.priority.includes(q.id)?terms.priority.indexOf(q.id)+1:''}"></label>`).join('')
 const payerSelect=`<label>Co-tenant (when applicable)<select name="payerId"><option value="">Resident payment</option>${d.coTenants.map((m:Row)=>`<option value="${e(m.id)}">${e(m.name)} · joined ${e(m.joined)}${m.left_on?' · left '+e(m.left_on):''}</option>`).join('')}</select></label>`
 const cards=d.payments.map((p:Row)=>`<article class="card"><h3>${e(p.payer_name)} · ${m(p.amount_cents)} · ${e(p.state)}</h3><p>${e(p.reference)} · ${e(p.method)} · ${e(p.received_date)}</p><p>Policy v${p.snapshot.policyVersion} · ${p.snapshot.daysPastDue} days past due · partial ${p.snapshot.allowPartial?'allowed':'blocked'}</p><p>${p.allocations.map((a:Row)=>`${e(charges.find(q=>q.id===a.charge_id)?.description??a.charge_id)}: ${m(a.amount_cents)}`).join('; ')||'No charge allocation'} · separate ${p.state==='pending'?'pending ':''}credit ${m(p.credit_cents)}</p><details><summary>Reviewed policy and outcomes</summary><pre>${e(JSON.stringify(p.snapshot,null,2))}</pre>${p.events.map((x:Row)=>`<p>${e(x.on_day)} · ${e(x.state)} · ${e(x.reference)}</p>`).join('')}</details>${record&&p.state==='pending'&&!p.provider_owned?['settle','fail'].map(action=>form('payment.'+action,hidden('paymentId',p.id)+hidden('version',p.version)+input('Outcome date','on','date')+input('External outcome reference','reference')+button(action==='settle'?'Record settlement':'Record failure'),t.id,'ledger')).join(''):''}</article>`).join('')
 const split=record?rentAction('dollar','Record split payment',form('payment.record',
  input('Payment amount USD','amount','number','','min="0.01" step="0.01"')+
  input('Initiated or received date','receivedDate','date')+
  '<label>External state<select name="state"><option value="pending">Pending</option><option value="settled">Settled</option></select></label>'+
  '<label>Payer kind<select name="payerKind"><option value="resident">Resident</option><option value="co_tenant">Co-tenant</option></select></label>'+payerSelect+
  '<label>External method<select name="method"><option value="ach">ACH</option><option value="card">Card</option><option value="cash">Cash</option><option value="check">Check</option><option value="other">Other</option></select></label>'+
  input('Unique external payment reference','reference')+button('Record external payment'),t.id,'ledger')):''
 const policy=owner?rentAction('shield','Record lease payment policy',form('payment.policy',
  hidden('version',latest?.version??0)+
  '<p>Order stages by increasing days past due, beginning at zero.</p>'+stageRows+
  '<h3>Charge allocation order</h3><p>Give charges unique allocation positions. Position 1 is paid first. Every unpaid charge must be included.</p>'+priorities+
  input('Approved lease policy reference','reference')+button('Record lease payment policy'),t.id,'ledger')):''
 const current=latest?`
  <h3>Current policy · v${e(latest.version)}</h3>
  ${terms.stages.map((s:Row)=>`<p>From ${e(s.minDaysPastDue)} days past due · partial payments ${s.allowPartial?'allowed':'blocked'} · ${s.overpayment==='credit'?'hold separate credit':'reject excess'}</p>`).join('')}
  <h3>Charge allocation order</h3>
  <ol>${terms.priority.map((id:string)=>{
   const charge=charges.find(q=>q.id===id)
   return `<li>${charge?chargeLabel(charge):e(id)}</li>`
  }).join('')}</ol>`:'<p>No lease payment policy recorded.</p>'
 return `<section><h2>Split payments and pending funds</h2><p>Pending ${m(d.pendingCents)} · settled unapplied credit ${m(d.creditCents)}. Pending funds reserve allocations without reducing the receivable. Credit is separate from charge receipts and owner income.</p><p>These controls record external payments. Online Stripe card payments above require verified provider outcomes. Subsidy reconciliation belongs to PAY-013.</p>
  ${record?'<p>Record only payments initiated or received in your existing payment system. The current delinquency stage and every active pack apply.</p>':''}
  ${cards||'<p>No split payments recorded.</p>'}
  ${split}
 </section>
 ${owner?`<section>
  <h2>Lease payment policy</h2>
  ${current}
  <p>Only the owner can record the approved lease policy. Active property packs can further restrict each stage.</p>
  ${policy}
 </section>`:''}`
}
