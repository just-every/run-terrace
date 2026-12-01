import {escape as e,money,type Row} from './core'
import {usDate} from './format'
import {button,form,hidden,input} from './view'

const usd=(cents:number)=>money(cents,'USD')
const cashColumns=['Property','Fund','Opening cash','Cash in','Cash out','Closing cash','Reconciled cash','Liabilities','Reserve requirement','Available before distributions']
const cashAmounts=(r:Row)=>[r.openingCents,r.inflowCents,r.outflowCents,r.closingCents,r.bankClosingCents,r.liabilitiesCents,r.reserveCents,r.availableBeforeDistributionCents]
const table=(label:string,head:string[],rows:(string|number)[][])=>rows.length
 ? `<div class="scroll table-scroll" tabindex="0" role="region" aria-label="${e(label)}"><table><thead><tr>${head.map(h=>`<th scope="col">${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(v=>`<td>${e(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
 : '<p>No entries for this month.</p>'

export function monthlyStatementDetails(s:Row,invoices:Row[],portal=false){
 const filesByBill=new Map(invoices.map(i=>[i.billId,(i.files as Row[]).map(f=>f.name).join(', ')]))
 const files=invoices.map(i=>`<li>Invoice ${e(i.invoiceNumber)} · ${usDate(i.day)}<ul>${(i.files as Row[]).map(f=>
  `<li>${portal?`<a href="${e(f.url)}">Download ${e(f.name)}</a>`:e(f.name)}</li>`).join('')}</ul></li>`).join('')
 return `<section><h2>Cash reconciliation</h2><p>${e(s.owner.name)} · ${usDate(s.from)} to ${usDate(s.to)} · USD</p>
 ${table('Cash reconciliation',cashColumns,s.rows.map((r:Row)=>[r.property,r.fund,...cashAmounts(r).map(v=>v===null?'—':usd(v))]))}
 <p>Closing cash equals opening cash plus cash in less cash out. Available cash reflects recorded liabilities and the reserve requirement. Deposit cash stays separate.</p></section>
 <section><h2>Cash activity</h2>${table('Cash activity',['Date','Property','Fund','Category','Cash in','Cash out'],s.rows.flatMap((r:Row)=>(r.movements as Row[]).map(m=>[usDate(m.day),r.property,r.fund,m.category,usd(m.cashInCents),usd(m.cashOutCents)])))}</section>
 <section><h2>Recorded management fees</h2>${table('Management fees',['Date','Property','Fee','Amount','Tax'],s.fees.map((f:Row)=>[usDate(f.date),f.property,f.kind,usd(f.amountCents),usd(f.taxCents)]))}</section>
 <section><h2>Approved repairs and other expenses</h2>${table('Approved expenses',['Invoice date','Property','Category','Owner share','Source invoice'],s.expenses.map((x:Row)=>[usDate(x.day),x.property,x.category,usd(x.amountCents),filesByBill.get(x.billId)??'—']))}
 <p>Approved expenses show your share of the recorded bill. Cash activity reflects posted cash movements.</p><h3>Source invoices</h3>${files?`<ul>${files}</ul>`:'<p>No source originals available.</p>'}</section>
 <section><h2>Reserve requirements</h2>${table('Reserve requirements',['Property','From','Through','Your reserve requirement'],s.reserves.map((r:Row)=>[r.property,usDate(r.from),usDate(r.to),usd(r.ownerReserveCents)]))}</section>`
}

export function reviewOwnerStatementView(owners:Row[],month:string,review?:Row){
 const options=owners.map(o=>`<option value="${e(o.id)}"${o.id===review?.statement.owner.id?' selected':''}>${e(o.legal_name)}</option>`).join('')
 const choose=options?`<form method="get" action="/app">${hidden('tab','owner-statements')}
 <label>Owner<select aria-label="Owner" name="ownerId" required>${options}</select></label>${input('Statement month','month','month',month)}
 ${button('Review monthly statement')}</form>`:'<p>Add an owner in Properties to review a monthly statement.</p>'
 if(!review)return `<section><h2>Choose an owner and month</h2>${choose}</section>`
 const {statement,history,holds,invoices,signoffs,priorVersion,fingerprint,unchanged}=review
 const publish=holds.length?`<ul>${holds.map((h:string)=>`<li>${e(h)}</li>`).join('')}</ul>`:
  unchanged?'<p>The current publication matches this review.</p>':
  form('owner-statement.publish',hidden('ownerId',statement.owner.id)+hidden('month',month)+hidden('priorVersion',priorVersion)
   +hidden('fingerprint',fingerprint)+(priorVersion?input('Correction reason','reason','text','','maxlength="500"'):'')
   +button(priorVersion?'Publish corrected version':'Publish to owner portal'),'','owner-statements')
 const evidence=signoffs.length?`<ul>${signoffs.map((b:Row)=>`<li><a href="/app?tab=reconcile&amp;statementId=${encodeURIComponent(b.statementId)}">Review signed bank reconciliation</a></li>`).join('')}</ul>`:''
 return `<section><h2>Choose an owner and month</h2>${choose}</section>${monthlyStatementDetails(statement,invoices)}
 <section><h2>Publication</h2>${evidence}
 ${history.length?`<ul>${history.map((v:Row)=>`<li>Version ${v.version} published ${usDate(v.published_at)}</li>`).join('')}</ul>`:''}
 ${publish}</section>`
}

export function monthlyStatementCsv(s:Row):(string|number)[][]{
 const amount=(cents:number)=>(cents/100).toFixed(2)
 return [
  ['Terrace monthly owner statement',s.owner.name],['Month',s.month],['Version',s.version],['Published',s.publishedAt],
  cashColumns,...s.rows.map((r:Row)=>[r.property,r.fund,...cashAmounts(r).map(v=>v===null?'':amount(v))]),
  ['Cash activity date','Property','Fund','Category','Cash in','Cash out'],
  ...s.rows.flatMap((r:Row)=>(r.movements as Row[]).map(m=>[m.day,r.property,r.fund,m.category,amount(m.cashInCents),amount(m.cashOutCents)])),
  ['Fee date','Property','Fee','Amount','Tax'],...s.fees.map((f:Row)=>[f.date,f.property,f.kind,amount(f.amountCents),amount(f.taxCents)]),
  ['Invoice date','Property','Category','Owner share'],...s.expenses.map((x:Row)=>[x.day,x.property,x.category,amount(x.amountCents)]),
  ['Property','From','Through','Reserve requirement'],...s.reserves.map((r:Row)=>[r.property,r.from,r.to,amount(r.ownerReserveCents)]),
 ]
}

export function publicationVersions(rows:Row[],current?:number){
 return `<ul>${rows.map(r=>`<li><a href="/portal/owner-statement?month=${encodeURIComponent(r.month)}&amp;version=${r.version}"${r.version===current?' aria-current="page"':''}>${e(r.month)} · Version ${r.version}</a></li>`).join('')}</ul>`
}
