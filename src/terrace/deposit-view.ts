import {escape as e,money,type Row} from './core'
import {usDate} from './format'

const dollars=(cents:number)=>money(cents,'USD')

export function depositSection(tenancy:Row,d:Row) {
 if(!d.supported)return ''
 const bank=d.bank
 const due=d.remainingCents===null?'No effective signed amount today':dollars(d.remainingCents)
 const form=d.mayRecord&&bank?`<form action="/app/command" method="post">
  <input type="hidden" name="command" value="deposit.record">
  <input type="hidden" name="tab" value="tenancy">
  <input type="hidden" name="tenancyId" value="${e(tenancy.id)}">
  <input type="hidden" name="bankId" value="${e(bank.id)}">
  <label>Date received<input type="date" name="receivedOn" value="${e(d.today)}" max="${e(d.today)}" required></label>
  <label>Installment received (USD)<input type="number" name="amount" min="0.01" step="0.01" required></label>
  <label>External receipt reference<input name="reference" maxlength="500" required></label>
  <button>Record deposit installment</button>
 </form>`:''
 const history=d.receipts.map((r:Row)=>`<li>${usDate(r.date)} · ${dollars(r.amountCents)} · ${e(r.reference)} · ${e(r.bankName)} ···${e(r.last4)}${r.sourceClause?' · '+e(r.sourceClause):''}${receiptCorrection(tenancy,d,r)}</li>`).join('')
 return `<section><h2>Security deposit</h2>
  <p>Remaining on signed lease <strong>${due}</strong> · Recorded deposit liability <strong>${dollars(d.liabilityCents)}</strong></p>
  ${bank?`<p>Primary deposit account ${e(bank.name)} · ${e(bank.bank_name)} ···${e(bank.last4)}. <a href="/app?tab=trust&amp;propertyId=${encodeURIComponent(d.propertyId)}">View recorded bank balances</a>.</p>`:'<p>Designate a primary deposit account in Trust accounts before recording installments.</p>'}
  ${d.unlinkedCents?'<p>Review prior deposit journal activity before applying new installments.</p>':''}
  ${history?`<h3>Issued receipts</h3><ul>${history}</ul>`:''}
  ${form?`<p>Record money already received outside Terrace. The resident portal provides an acknowledgment of the recorded installment. Use the property’s reviewed process for any required receipt delivery or bank disclosures.</p>${form}`:''}
 </section>`
}

// ACCT-001: a recorded receipt is corrected by a reversing entry; the original stays in the history.
function receiptCorrection(tenancy:Row,d:Row,r:Row) {
 if(r.reversedOn)return `<p class="reversed"><strong>Reversed ${usDate(r.reversedOn)}</strong> · ${e(r.reversalReference)} · ${e(r.reversalReason)}. Not counted toward the signed deposit.</p>`
 if(!d.mayReverse)return ''
 return `<details><summary>Reverse this receipt</summary><form action="/app/command" method="post">
  <input type="hidden" name="command" value="deposit.reverse">
  <input type="hidden" name="tab" value="tenancy">
  <input type="hidden" name="tenancyId" value="${e(tenancy.id)}">
  <input type="hidden" name="receiptId" value="${e(r.id)}">
  <p>Reversing posts the exact opposite entry for each owner and the deposit account. Use it for a duplicate or mistyped receipt, then record the correct one.</p>
  <label>Reversal date<input type="date" name="day" value="${e(d.today)}" min="${e(r.date)}" max="${e(d.today)}" required></label>
  <label>Reversal reference<input name="reference" maxlength="500" required></label>
  <label>Reason<input name="reason" maxlength="1000" required></label>
  <button>Reverse deposit receipt</button>
 </form></details>`
}
