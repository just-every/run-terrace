import { icon } from './icons'
import {migrationEvents} from './migration-history'
import { escape as e,money,type Row } from './core'
import { usDate } from './format'
import { button,form,hidden,input } from './view'
export function ledgerView(t:Row,data:Row,manage:boolean,statements:boolean) {
 const k=data.currency as string,m=(n:number)=>money(n,k),label=k==='unconfirmed'?'currency unconfirmed':k
 const unpaid=data.charges.filter((r:Row)=>r.balance_cents>0),options=unpaid.map((q:Row)=>`<option value="${e(q.id)}">${usDate(q.due_date)} · ${e(q.description)} · ${m(q.balance_cents)}</option>`).join('')
 const chargeSelect=`<label>Charge<select name="chargeId">${options}</select></label>`
 const action=(symbol:string,title:string,content:string)=>`
  <details name="rent-action">
   <summary>${icon(symbol)}${title}</summary>
   ${content}
  </details>`
 const receipt=manage?action('dollar','Record external receipt',`<p>Confirm the money has already arrived in your existing system. No funds move here.</p>${unpaid.length?form('rent.receipt',chargeSelect+input(`Amount (${label})`,'amount','number','','min="0.01" step="0.01"')+input('Received date','receivedDate','date')+'<label>Method<select name="method"><option value="ach">ACH</option><option value="card">Card</option><option value="cash">Cash</option><option value="check">Check</option><option value="other">Other</option></select></label>'+input('Unique external receipt reference','reference')+button('Record receipt'),t.id,'ledger'):'<p>No unpaid charge to allocate a receipt to.</p>'}`):''
 const statement=statements?action('download','Owner statement',`<p>Download a CSV with the opening balance, period entries and closing receivable in ${label}. The period runs from the start of its first day to the end of its last day in ${e(data.timeZone)}. It is not a trust or disbursement statement.</p><form method="get" action="/api/statement">${hidden('tenancyId',t.id)}${input('Period start','from','date')}${input('Period end','to','date')}${button('Download owner statement')}</form>`):''
 const historical=migrationEvents(data)
 const history=historical.length?`<section><h2>Migrated resident history</h2><p>Read-only source lines. Opening charges carry the unpaid balance; these lines never post new cash.</p><div class="scroll"><table><thead><tr><th>Date</th><th>Kind</th><th>Source reference</th><th>Amount</th><th>Receivable change</th></tr></thead><tbody>${historical.map((r:Row)=>`<tr><td>${e(r.date)}</td><td>${e(r.kind)}</td><td>${e(r.reference)}</td><td>${m(r.amountCents)}</td><td>${m(r.receivableDeltaCents)}</td></tr>`).join('')}</tbody></table></div></section>`:''
 const table=`<section class="ledger-table"><h2>Rent charges${unpaid.length?`<span class="pill">${unpaid.length} unpaid</span>`:''}</h2><div class="scroll"><table><thead><tr><th>Due</th><th>Charge</th><th>Reference</th><th>${label}</th><th>Unpaid</th></tr></thead><tbody>${data.charges.map((r:Row)=>`<tr><td data-label="Due">${usDate(r.due_date)}</td><td data-label="Charge">${e(r.description)}</td><td data-label="Reference">${e(r.reference)}</td><td data-label="${label}">${m(r.amount_cents)}</td><td data-label="Unpaid">${m(r.balance_cents)}</td></tr>`).join('')||'<tr><td colspan="5">No rent charges yet.</td></tr>'}</tbody></table></div></section>`
 const hap=data.hapCharges?.length?`<section><h2>Housing authority receivables</h2><p>Resident balance excludes ${m(data.hapBalanceCents)} due from the housing authority. No receipt or bank settlement is inferred.</p><div class="scroll" tabindex="0" aria-label="Housing authority receivables; scroll for every amount"><table class="financial-effects"><thead><tr><th>Due</th><th>Housing authority</th><th>Contract and source</th><th>Unpaid</th></tr></thead><tbody>${data.hapCharges.map((q:Row)=>`<tr><td>${usDate(q.due_date)}</td><td>${e(q.payer)}</td><td>${e(q.contract_reference)} · ${e(q.source_clause)} · <a href="/api/lease-source?id=${e(q.lease_version_id)}">Signed source</a></td><td>${m(q.balance_cents)}</td></tr>`).join('')}</tbody></table></div></section>`:''
 const receipts=`<section><h2>Recorded receipts</h2><div class="recorded-rows">${data.receipts.map((r:Row)=>`<p id="receipt-${e(r.id)}">${usDate(r.received_date)} · ${m(r.amount_cents)} · ${e(r.reference)}</p>`).join('')||'<p>No receipts recorded.</p>'}</div>${data.adjustments.length?'<h3>Charge reductions</h3>'+data.adjustments.map((r:Row)=>`<p>${m(r.amount_cents)} · ${e(r.reason)}</p>`).join(''):''}</section>`
 const charge=manage?action('plus','Add rent charge',form('rent.charge',input('Due date','dueDate','date')+input(`Amount (${label})`,'amount','number',(t.rent_cents/100).toFixed(2),'min="0.01" step="0.01"')+input('Description','description','text',`${t.cadence[0].toUpperCase()+t.cadence.slice(1)} rent`)+input('Unique charge reference','reference')+button('Record charge'),t.id,'ledger')):''
 const reduction=manage&&unpaid.length?action('renewal','Reduce an incorrect charge',form('rent.adjust',chargeSelect+input(`Reduction (${label})`,'amount','number','','min="0.01" step="0.01"')+input('Reason','reason')+button('Record charge reduction'),t.id,'ledger')):''
 const followUp=action('calendar','Prepare arrears follow-up',`<p>Prepare a message and date for a manager to approve on the Tenancies page. This records follow-up; no message is sent.</p>${form('arrears.prepare',`<label>Message<textarea name="message" required></textarea></label>`+input('Follow-up date','followUpDate','date')+button('Prepare follow-up'),t.id,'ledger')}`)
 return `<div class="ledger-heading">
  <h2 class="selected-address">${e(t.address)}</h2>
  ${statements?'<a href="/app?tab=journal">Open balanced property ledger</a>':''}
 </div>
 <div class="ledger-layout">
  <div class="metrics">
   <div><p>Outstanding</p><strong>${m(data.balanceCents)}</strong></div>
   <div><p>Overdue as of today</p><strong${data.arrearsCents>0?' class="in-arrears"':''}>${m(data.arrearsCents)}</strong></div>
  </div>
  <section class="rent-actions">
   <h2>Rent actions</h2>
   ${receipt}${charge}${reduction}${followUp}${statement}
  </section>
  <div>${table}${history}${hap}${receipts}</div>
 </div>`
}
