import {escape as e,money,type Row} from './core'
import {hvacKind,PREVENTIVE_APPROVAL} from './operating-risks'
import {form as commandForm,hidden} from './view'
import {usDate} from './format'
import {localDate} from './zones'
import type {CallbackSource} from './operating-risk-repository'

const pct=(n:number|null)=>n===null?'Not measurable':`${n}%`
const range=(from:string,to:string)=>from===to?usDate(from):`${usDate(from)} to ${usDate(to)}`
const callbackCount=(n:number)=>`${n} ${n===1?'callback':'callbacks'}`
const callbackLinks=(sources:CallbackSource[])=>sources.length?'<ul>'+sources.map(s=>
 `<li><a href="/app?tab=work&amp;tenancy=${e(s.tenancyId)}#work-heading-${e(s.jobId)}">Repair ${e(s.jobId)}</a>
 · ${e(s.kind)} callback ${e(s.attemptId)} · completed ${e(s.completedOn)} · recorded ${e(s.recordedAt)}</li>`).join('')+'</ul>':''

function taskView(t:Row) {
 return `<p>${e(t.task)}</p><p>Baseline: ${e(range(t.baseline.from,t.baseline.to))} · ${t.baseline.callbacks} recorded callbacks.</p>
 <details><summary>Baseline callback sources</summary>${callbackLinks(t.baseline.sources)}</details>`
}

function forecastView(f:Row) {
 const a=f.assumptions
 return `${taskView(f)}
 <p>Follow-up: ${e(range(f.followUp.from,f.followUp.to))} · ${e(f.timeZone)} · Forecast: ${callbackCount(f.expectedCallbacks)} (${a.avoidedCallbacks} assumed avoided).</p>
 <p>Assumptions dated ${e(usDate(a.asOf))} · Source: ${e(a.reference)}. ${money(a.preventiveCostCents,a.currency)} preventive cost,
 ${money(a.callbackCostCents,a.currency)} per avoided callback, ${money(a.netBenefitCents,a.currency)} forecast net benefit.</p>`
}

function proposalView(p:Row,q:Row,hasAssumptions:boolean) {
 const fields=['propertyId','assetIds','from','to','assumptionDate','assumptionReference','preventiveCost','callbackCost','avoidedCallbacks']
 const approve=p.canApprove?commandForm(PREVENTIVE_APPROVAL,
  fields.map(key=>hidden(key,q[key])).join('')+hidden('fingerprint',p.fingerprint)+'<button type="submit">Approve preventive plan</button>','','operating-risks')
  :hasAssumptions?'<p>Assumed avoided callbacks must be at most the baseline callback count. Update the scenario to approve the plan.</p>'
   :'<p>Enter dated cost and callback assumptions above to review a forecast and approve the task.</p>'
 return `<article class="card"><h3>Proposed preventive maintenance</h3>${p.forecast?forecastView(p.forecast):taskView(p.task)}
 <p>Both windows count recorded return visits for this equipment by completion date. Approval saves a task for staff to arrange and a forecast for comparison.</p>${approve}</article>`
}

function plansView(plans:Row[]) {
 if(!plans.length)return ''
 return `<section id="preventive-plans"><h3>Approved preventive plans</h3>${plans.map(p=>{
  const a=p.actual
  const actual=a.state==='upcoming'?'Follow-up has yet to begin.':a.state==='in_progress'
   ?`Follow-up in progress through ${e(usDate(a.through))}. Recorded so far: ${callbackCount(a.callbacks)}.`
   :`Follow-up window ended. Recorded: ${callbackCount(a.callbacks)}. Forecast: ${callbackCount(p.forecast.expectedCallbacks)}. Actual minus forecast: ${a.variance}.`
  return `<article class="card"><h4>${e(p.asset.kind)} · ${e(p.asset.location)}</h4>
  <p>Approved ${e(usDate(localDate(p.approvedAt,p.forecast.timeZone)))}</p>${forecastView(p.forecast)}
  <p>${actual}</p>${a.sources.length?`<details><summary>Follow-up callback sources</summary>${callbackLinks(a.sources)}</details>`:''}
  <p>Later reports can update the recorded count. Costs, savings and the effect of the task have not been measured.</p>
  <details><summary>Approval record</summary><p>Plan ${e(p.id)} · approved by ${e(p.approvedBy)} at ${e(p.approvedAt)}</p></details></article>`
 }).join('')}</section>`
}

export function operatingRiskView(choices:Row,q:Row,r?:Row,plans:Row[]=[]){
 const selected=String(q.assetIds??'').split(',')
 const form=`<form method="get" action="/app"><input type="hidden" name="tab" value="operating-risks"><label for="risk-property">Property</label><select id="risk-property" name="propertyId" required><option value="">Choose a property</option>${choices.properties.map((p:Row)=>`<option value="${e(p.id)}"${p.id===q.propertyId?' selected':''}>${e(p.name)}</option>`).join('')}</select><button type="submit" name="choose" value="1">Choose equipment</button><label>From<input type="date" name="from" value="${e(q.from)}" required></label><label>To<input type="date" name="to" value="${e(q.to)}" required></label><fieldset><legend>Recorded HVAC assets</legend>${choices.assets.filter((a:Row)=>hvacKind(a.kind)).map((a:Row)=>`<p><label><input type="checkbox" name="asset" value="${e(a.id)}"${selected.includes(a.id)?' checked':''}>${e(a.kind)} · ${e(a.location)} · ${e(a.serial)} · ${e(a.id)}</label></p>`).join('')||'<p>No recorded HVAC assets for this property.</p>'}</fieldset><details${r?.assumptions?' open':''}><summary>Optional dated scenario</summary><p>USD assumptions for the selected equipment. This forecasts a hypothetical benefit only.</p><label>Assumption date<input type="date" name="assumptionDate" value="${e(q.assumptionDate)}"></label><label>Assumption source<input name="assumptionReference" maxlength="500" value="${e(q.assumptionReference)}"></label><label>Preventive cost in USD<input name="preventiveCost" inputmode="decimal" value="${e(q.preventiveCost)}"></label><label>Cost per avoided callback in USD<input name="callbackCost" inputmode="decimal" value="${e(q.callbackCost)}"></label><label>Assumed avoided callbacks<input type="number" name="avoidedCallbacks" min="0" max="1000" step="1" value="${e(q.avoidedCallbacks)}"></label></details><button type="submit">Analyze selected sources</button></form>`
 if(!r)return `<section id="operating-risks"><h2>Operating risks</h2><p>Choose recorded equipment and a property-local preparation cohort. Analysis runs only when requested and reads current authorized sources.</p>${form}${plansView(plans)}</section>`
 const assetCards=r.hvac.map((a:Row)=>`<article class="card" data-asset="${e(a.assetId)}"><h3>${e(a.kind)} · ${e(a.location)}</h3><p>Asset ${e(a.assetId)} · serial ${e(a.serial)}</p><h4>${e(a.finding)}</h4><p>${a.measured.jobs} jobs · ${a.measured.attempts} repair attempts · ${a.measured.callbacks} callbacks (${a.measured.warrantyCallbacks} warranty, ${a.measured.billableCallbacks} billable)</p><p>${a.measured.residentConfirmedChecks} confirmed checks · ${a.measured.unresolvedChecks} unresolved checks · ${a.measured.noResponseChecks} no-response checks, all recorded by staff.</p>${a.hypothesis?`<p><strong>Hypothesis:</strong> ${e(a.hypothesis)}</p>`:''}<p>Settled cost and realized savings: unknown.</p>${a.estimates.map((v:Row)=>`<p>${e(money(v.cents,v.currency))} · ${e(v.basis)}</p>`).join('')}<details open><summary>Repair source cases</summary>${a.jobs.map((j:Row)=>`<h4><a href="/app?tab=work&amp;tenancy=${e(j.tenancyId)}">${e(j.title)}</a></h4><p>Job ${e(j.jobId)} · prepared ${e(j.preparedOn)} · current status ${e(j.currentStatus)} · ${e(j.costBasis)}</p><ul>${j.attempts.map((v:Row)=>`<li>Attempt ${v.attempt} · ${e(v.id)} · completed ${e(v.completed_date)} · ${e(v.callback??'first visit')} · ${e(v.summary)} · source ${e(v.reference)} · recorded ${e(v.recorded_at)}</li>`).join('')}${j.checks.map((v:Row)=>`<li>Check ${e(v.id)} for attempt ${e(v.attempt_id)} · ${e(v.outcome)} · ${e(v.note)} · ${e(v.label)} · recorded ${e(v.recorded_at)}</li>`).join('')}${j.gaps.map((v:string)=>`<li>${e(v)}</li>`).join('')}</ul>`).join('')||'<p>No repair jobs in this preparation cohort.</p>'}</details></article>`).join('')
 const l=r.leasing
 const transitions=[['Showing to application',l.showingToApplication],['Application to lease',l.applicationToLease]].map(([label,t]:any)=>`<article class="card"><h4>${label}</h4><p>${t.dropoff} of ${t.denominator} · ${pct(t.dropoffPercent)}</p><p>${e(t.evidence)}</p><ul>${t.prospectIds.map((id:string)=>`<li>Prospect ${e(id)}</li>`).join('')}</ul></article>`).join('')
 const scenario=r.assumptions?`<p>Assumed preventive cost ${money(r.assumptions.preventiveCostCents,'USD')}; ${r.assumptions.avoidedCallbacks} assumed avoided callbacks × ${money(r.assumptions.callbackCostCents,'USD')} = ${money(r.assumptions.grossBenefitCents,'USD')} gross benefit; ${money(r.assumptions.netBenefitCents,'USD')} net benefit.</p><p>Dated ${e(r.assumptions.asOf)} · source ${e(r.assumptions.reference)}</p><p>${e(r.assumptions.basis)}</p>`:'<p>Unknown: no complete dated cost and benefit scenario supplied.</p>'
 return `<section id="operating-risks"><h2>Operating risks</h2>${form}<p>${e(r.property.name)} · ${e(r.property.timeZone)} · ${e(r.from)} to ${e(r.to)} · recomputed ${e(r.asOf)}</p><h3>HVAC callback observations</h3>${assetCards}<h3>Leasing cohort observations</h3><p>${e(l.formulas.cohort)}</p><p>${e(l.formulas.dropoff)}</p>${transitions}${l.hypothesis?`<p><strong>Hypothesis:</strong> ${e(l.hypothesis)}</p>`:''}<details open><summary>Prospect source cases and exclusions</summary><ul>${l.prospects.map((p:Row)=>`<li>Prospect ${e(p.prospectId)} · ${e(p.source)} · first contact ${e(p.createdOn)}<ul>${p.events.map((v:Row)=>`<li>${e(v.eventId)} · ${e(v.stage)} · effective ${e(v.date)} · recorded ${e(v.recordedOn)} · ${e(v.reference)}</li>`).join('')}</ul></li>`).join('')}${l.excludedProspects.map((p:Row)=>`<li>Excluded prospect ${e(p.prospectId)} · ${e(p.reason)}</li>`).join('')}</ul></details><h3>Hypothetical cost and benefit</h3>${scenario}${r.preventive.proposal?proposalView(r.preventive.proposal,q,!!r.assumptions):'<p>To review a new preventive plan, analyze one in-service HVAC asset with at least two recorded callbacks in the baseline window.</p>'}${plansView(plans)}<h3>Evidence gaps and boundaries</h3><ul>${r.gaps.map((g:string)=>`<li>${e(g)}</li>`).join('')}</ul></section>`
}
