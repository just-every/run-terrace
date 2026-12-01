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
 const history=d.receipts.map((r:Row)=>`<li>${usDate(r.date)} · ${dollars(r.amountCents)} · ${e(r.reference)} · ${e(r.bankName)} ···${e(r.last4)}${r.sourceClause?' · '+e(r.sourceClause):''}</li>`).join('')
 return `<section><h2>Security deposit</h2>
  <p>Remaining on signed lease <strong>${due}</strong> · Recorded deposit liability <strong>${dollars(d.liabilityCents)}</strong></p>
  ${bank?`<p>Primary deposit account ${e(bank.name)} · ${e(bank.bank_name)} ···${e(bank.last4)}. <a href="/app?tab=trust&amp;propertyId=${encodeURIComponent(d.propertyId)}">View recorded bank balances</a>.</p>`:'<p>Designate a primary deposit account in Trust accounts before recording installments.</p>'}
  ${d.unlinkedCents?'<p>Review prior deposit journal activity before applying new installments.</p>':''}
  ${history?`<h3>Issued receipts</h3><ul>${history}</ul>`:''}
  ${form?`<p>Record money already received outside Terrace. The resident portal provides an acknowledgment of the recorded installment. Use the property’s reviewed process for any required receipt delivery or bank disclosures.</p>${form}`:''}
 </section>`
}
