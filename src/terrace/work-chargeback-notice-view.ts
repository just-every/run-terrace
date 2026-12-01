import {escape as e,money,type Row} from './core'

export const chargebackPortalPath='/portal/chargebacks'
const area=(label:string,name:string,max:number)=>`<label>${e(label)}<textarea name="${e(name)}" maxlength="${max}" required></textarea></label>`
const costs=(items:Row[])=>`<ul>${items.map(item=>`<li>${e(item.description)} · ${money(item.amountCents,'USD')}</li>`).join('')}</ul>`
const stateLabels:Record<string,string>={
 published:'Published to the resident portal',held:'Follow-up on hold · dispute awaiting decision',
 upheld:'Chargeback upheld · follow-up resumed',closed:'Follow-up closed by manager'
}
const status=(n:Row)=>`<p role="status">${e(stateLabels[n.status])}</p>`
const reasons=(n:Row,heading:'h3'|'h4',decisionBy='')=>`
 ${n.disputedAt?`<${heading}>Resident dispute</${heading}><p>${e(n.disputeReason)}</p>`:''}
 ${n.decidedAt?`<${heading}>Manager decision</${heading}><p>${e(n.decisionReason)}</p>${decisionBy?`<p>${e(decisionBy)} · ${e(n.decidedAt)}</p>`:''}`:''}`

export function staffNoticeView(p:Row,d:Row,names:Row,form:(command:string,values:Row,body:string)=>string){
 if(!p.approved_at||p.terms.kind!=='resident')return ''
 const n=d.notices[p.id],fields={chargebackId:p.id}
 if(!n)return d.mayPublish?`<details><summary>Publish itemized chargeback to portal</summary>
  ${form('chargeback.publish',{...fields,sha256:p.sha256},`<p>Enter one repair item per line as description | amount. The total must equal ${money(p.amount_cents,'USD')}.</p>
  ${area('Itemized repair costs','items',4000)}
  <label><input type="checkbox" name="consent" value="yes" required> Publish these exact items to ${e(p.terms.recipientName)}’s portal</label>
  <button>Publish chargeback</button>`)}</details>`:''
 return `${status(n)}${costs(n.items)}${reasons(n,'h4',names[n.decidedBy]??n.decidedBy)}
  ${n.status==='held'&&d.mayDecide?form('chargeback.decide',fields,`
   <label>Decision<select name="outcome" required><option value="">Choose a decision</option>
   <option value="upheld">Uphold chargeback and resume follow-up</option><option value="closed">Close follow-up</option></select></label>
   ${area('Decision explanation for the resident','reason',2000)}
   <p>Recording the decision leaves the posted allocation intact.</p><button>Record dispute decision</button>`):''}
  ${n.followups.length?`<h4>Internal follow-up history</h4><ul>${n.followups.map((f:Row)=>`<li>${e(f.body)} · ${e(names[f.actor]??f.actor)} · ${e(f.at)}</li>`).join('')}</ul>`:''}
  ${['published','upheld'].includes(n.status)&&d.mayFollowup?form('chargeback.followup',fields,
  area('Internal follow-up note','note',2000)+'<button>Record follow-up</button>'):''}`
}

export function residentChargebackView(notices:Row[]){
 if(!notices.length)return '<section><p>No repair chargebacks have been shared with you.</p></section>'
 return notices.map(n=>`<section>
  <h2>${e(n.address)} · ${money(n.amountCents,'USD')}</h2>
  <p>Prepared for ${e(n.recipient)} · Allocation dated ${e(n.allocationDate)}</p>
  ${costs(n.items)}${status(n)}${reasons(n,'h3')}
  ${n.status==='published'?`<form method="post" action="${chargebackPortalPath}">
   <input type="hidden" name="chargebackId" value="${e(n.id)}">
   ${area('Why are you disputing this chargeback?','reason',2000)}<button>Submit dispute</button>
   </form>`:''}</section>`).join('')
}
