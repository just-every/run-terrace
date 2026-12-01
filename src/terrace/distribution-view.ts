import {escape as e,money} from './core'
import type {distributionData} from './distributions'
import {button,form,hidden} from './view'

type Data=Awaited<ReturnType<typeof distributionData>>
type Review=NonNullable<Data['preview']>|NonNullable<Data['selected']>['snapshot']
const usd=(n:number)=>money(n,'USD')
const path=(propertyId:string,batchId?:string)=>'/app?tab=distributions&propertyId='+encodeURIComponent(propertyId)+(batchId?'&batchId='+encodeURIComponent(batchId):'')

function amounts(review:Review){
 const owners=review.owners.map(o=>`<article class="card"><h3>${e(o.name)}</h3><dl>
 ${o.shareBasisPoints!=null?`<dt>Current ownership share</dt><dd>${o.shareBasisPoints/100}%</dd>`:''}
 <dt>Cleared cash</dt><dd>${usd(o.clearedCents)}</dd>
 <dt>Uncleared cash debits</dt><dd>${usd(o.unclearedDebitsCents)}</dd>
 <dt>Management agreement reserve</dt><dd>${usd(o.reserveCents)}</dd>
 <dt>Unpaid bills, fees and other liabilities</dt><dd>${usd(o.obligationsCents)}</dd>
 <dt>Reserved by prior approvals</dt><dd>${usd(o.reservedCents)}</dd>
 <dt>Distribution amount</dt><dd><strong>${usd(o.amountCents)}</strong></dd></dl>
 ${o.unclearedDebits?.length?`<h4>Uncleared debits</h4><ul>${o.unclearedDebits.map(l=>`<li>${e(l.day)} · Source ${e(l.sourceId)} · ${usd(-l.amountCents)}</li>`).join('')}</ul>`:''}
 ${o.obligations.length?`<h4>Unpaid obligations</h4><ul>${o.obligations.map(l=>`<li>${e(l.day)} · ${e(l.label)} · ${l.billId?'Bill '+e(l.billId):'Source '+e(l.sourceId)} · ${usd(l.amountCents)}</li>`).join('')}</ul>`:''}
 ${o.heldReceipts.length?`<h4>Uncleared receipts held</h4><ul>${o.heldReceipts.map(l=>`<li>${e(l.day)} · Source ${e(l.sourceId)} · ${usd(l.amountCents)}</li>`).join('')}</ul>`:''}
 </article>`).join('')
 const pending=review.pending.map(p=>`<li>${e(p.day)} · ${e(p.method.toUpperCase())} · Payment ${e(p.paymentId)} · ${e(money(p.amountCents,p.currency))}</li>`).join('')
 const unassigned=review.unassignedCash.map(l=>`<li>${e(l.day)} · Source ${e(l.sourceId)} · ${usd(l.amountCents)}</li>`).join('')
 return `<p>${e(review.property.name)} · ${e(review.day)}${review.bank?' · '+e(review.bank.name):''}</p>
 ${review.signoff?`<p><a href="/app?tab=reconcile&amp;statementId=${e(review.signoff.statementId)}">Signed bank reconciliation through ${e(review.signoff.through)}</a></p>`:''}
 ${review.ownershipEffectiveFrom?`<p>Ownership shares effective ${e(review.ownershipEffectiveFrom)}</p>`:''}
 ${review.agreement?`<p>Management agreement ${e(review.agreement.reference)}</p>`:''}
 ${review.blockers.length?`<ul>${review.blockers.map(b=>`<li>${e(b)}</li>`).join('')}</ul>`:''}
 <p>Total for review <strong>${usd(review.totalCents)}</strong></p><div class="grid">${owners}</div>
 ${pending?`<h3>Pending rent excluded from this batch</h3><ul>${pending}</ul>`:''}
 ${unassigned?`<h3>Cash sources with no bank assignment</h3><ul>${unassigned}</ul>`:''}`
}

export function distributionView(d:Data,names:Record<string,string>){
 const review=d.preview,b=d.selected
 const properties=d.properties.length?`<form method="get" action="/app">${hidden('tab','distributions')}
 <label>Property<select name="propertyId" required><option value="">Choose a property</option>${d.properties.map(p=>`<option value="${e(p.id)}"${p.id===review?.property.id?' selected':''}>${e(p.name)}</option>`).join('')}</select></label>${button('Review property')}</form>`:'<p>No properties in your portfolios.</p>'
 if(!review)return properties
 const propertyPath=path(review.property.id)
 const history=`<section><h2>Distribution batches</h2>${d.batches.length?`<ul>${d.batches.map(b=>`<li><a href="${e(path(review.property.id,b.id))}">${e(b.prepared_at.slice(0,10))} · ${usd(b.total_cents)} · ${b.approved_at?'Approved':'Review batch'}</a></li>`).join('')}</ul>`:'<p>No batches prepared for this property.</p>'}</section>`
 if(!b){
  const prepare=d.mayPrepare&&review.totalCents>0?form('distribution.prepare',hidden('propertyId',review.property.id)+hidden('fingerprint',review.fingerprint)+button('Prepare distribution batch'),'','distributions'):''
  return `<p>Review distributions from cleared beneficiary cash. Funds stay in the bank after approval.</p>${properties}<section><h2>Available for distribution</h2>${amounts(review)}${prepare}</section>${history}`
 }
 const status=b.status==='approved'?`Approved by ${e(names[b.approvedBy]??b.approvedBy)} on ${e(b.approvedAt.slice(0,10))}. Funds remain in the bank.`:
  b.status==='stale'?'Balances or source records changed. Review the current amounts and prepare a new batch.':'Awaiting independent approval.'
 const approve=b.status==='prepared'&&b.mayApprove?`<p>Confirm your sign-in by email, then approve the exact amounts shown.</p>
 <form method="post" action="/auth/step-up">${hidden('action','credentials:mint')}${hidden('returnTo',path(review.property.id,b.id))}${button('Email a confirmation link')}</form>
 ${form('distribution.approve',hidden('propertyId',review.property.id)+hidden('batchId',b.id)+hidden('fingerprint',b.fingerprint)+button('Approve exact amounts'),'','distributions')}`:''
 return `${properties}<p><a href="${e(propertyPath)}">Review current property amounts</a></p><section><h2>Prepared distribution batch</h2>
 <p>Prepared by ${e(names[b.preparedBy]??b.preparedBy)} on ${e(b.preparedAt.slice(0,10))}.</p><p role="status">${status}</p>${amounts(b.snapshot)}${approve}</section>${history}`
}
