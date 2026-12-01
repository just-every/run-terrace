// AGENT-007 operating observations and human-approved preventive maintenance.
import {allow,cents,date,id,insist,sha256,text,type Context,type Row} from './core'
import {noCredential} from './credentials'
import {serviceReport} from './service-report'
import {leasingReport} from './leasing-report'
import {dayDistance,percent,shiftDay} from './leasing-metrics'
import {dayStart,localDate} from './zones'
import {approvedPreventivePlan,callbackSources,preventivePlanRows,repairEvidence,riskAssets,riskProperties,savePreventivePlan,
 type CallbackScope,type CallbackSource} from './operating-risk-repository'

export const PREVENTIVE_APPROVAL='preventive.approve'
export const hvacKind=(kind:string)=>/\b(hvac|heating|cooling|air condition(?:er|ing))\b/i.test(kind)
const PLAN_TASK='Inspect the HVAC equipment and review the repeat-repair cases. Document what needs preventive servicing.'

type PreventiveTask = {
 propertyId:string,assetId:string,timeZone:string,task:string,
 baseline:{from:string,to:string,callbacks:number,sources:CallbackSource[]},
 followUp:{from:string,to:string},
}
type Forecast = PreventiveTask & {
 expectedCallbacks:number,
 assumptions:{asOf:string,reference:string,currency:string,preventiveCostCents:number,callbackCostCents:number,
  avoidedCallbacks:number,grossBenefitCents:number,netBenefitCents:number}
}

const beforeDay=(day:string,zone:string)=>new Date(dayStart(day,zone)).toISOString()
const fingerprint=(forecast:Forecast)=>sha256(new TextEncoder().encode(JSON.stringify(forecast)))

async function preventiveProposal(c:Context,property:Row,asset:Row,from:string,to:string,assumptions:Forecast['assumptions']|null) {
 if(asset.state!=='in_service'||await approvedPreventivePlan(c,asset.id,from,to))return null
 const today=localDate(c.now,property.time_zone)
 const baseline:CallbackScope=[property.id,asset.id,from,to,beforeDay(shiftDay(to,1),property.time_zone)]
 const sources=await callbackSources(c,baseline,'')
 if(sources.length<2)return null
 const followUp={from:shiftDay(today,1),to:shiftDay(today,dayDistance(from,to)+1)}
 const task:PreventiveTask={propertyId:property.id,assetId:asset.id,timeZone:property.time_zone,task:PLAN_TASK,
  baseline:{from,to,callbacks:sources.length,sources},followUp}
 if(!assumptions||assumptions.avoidedCallbacks>sources.length)return {task,forecast:null,fingerprint:null,baseline}
 const forecast:Forecast={...task,expectedCallbacks:sources.length-assumptions.avoidedCallbacks,assumptions}
 return {task,forecast,baseline,fingerprint:await fingerprint(forecast)}
}

export async function preventiveCommand(c:Context,name:string,p:Row) {
 if(name!==PREVENTIVE_APPROVAL)return
 riskOwner(c)
 const propertyId=text(p.propertyId,'Property',100),assetId=text(p.assetIds,'Equipment',100)
 const {properties,assets}=await riskChoices(c,propertyId)
 const property=properties.find(row=>row.id===propertyId)!,asset=assets.find(row=>row.id===assetId)
 insist(asset&&hvacKind(asset.kind),'not_found','Recorded HVAC equipment not found for this property.',404)
 const {from,to}=riskWindow(c,p,property)
 const assumptions=riskAssumptions(c,p,property)
 const proposal=assumptions&&await preventiveProposal(c,property,asset,from,to,assumptions)
 insist(proposal?.forecast&&proposal.fingerprint&&p.fingerprint===proposal.fingerprint,'review_changed','The preventive forecast is unavailable or has changed. Reopen Operating risks and review the proposal again.',409)
 const planId=id()
 await savePreventivePlan(c,name,planId,proposal.baseline,property.time_zone,proposal.forecast.baseline.sources,
  JSON.stringify(proposal.forecast),proposal.fingerprint)
 return {id:planId,propertyId,tab:'operating-risks',notice:'Preventive maintenance plan approved. The forecast is saved for follow-up.'}
}

async function approvedPlans(c:Context,propertyId:string,assets:Row[]) {
 const available=new Map(assets.map(a=>[a.id,a]))
 const plans=(await preventivePlanRows(c,propertyId)).filter(p=>available.has(p.asset_id))
 return Promise.all(plans.map(async p=>{
  const forecast:Forecast=JSON.parse(p.forecast),asset=available.get(p.asset_id)!
  const {from,to}=forecast.followUp,today=localDate(c.now,forecast.timeZone)
  const through=today<to?today:to
  const sources=today<from?[]:await callbackSources(c,[propertyId,asset.id,from,through,
   new Date(Date.parse(c.now)+1).toISOString()],p.approved_at)
  return {id:p.id,asset:{id:asset.id,kind:asset.kind,location:asset.location},forecast,
   approvedAt:p.approved_at,approvedBy:p.approved_by,actual:{
    state:today<from?'upcoming':today<=to?'in_progress':'window_ended',
    through:today<from?null:through,callbacks:today<from?null:sources.length,sources,
    variance:today<=to?null:sources.length-forecast.expectedCallbacks,
   }}
 }))
}

export function riskOwner(c:Context){
 noCredential(c,'analyze operating risks')
 insist(c.actor.role==='owner','forbidden','Only the installation owner can analyze operating risks.',403)
 for(const action of ['reports.read','maintenance.report','work.read','prospect.read'])allow(c,action)
}
export async function riskChoices(c:Context,propertyId?:string){
 riskOwner(c)
 const properties=await riskProperties(c)
 insist(!propertyId||properties.some(p=>p.id===propertyId),'not_found','Property not found.',404)
 const assets=propertyId?await riskAssets(c,propertyId):[]
 return {properties,assets}
}

export async function preventivePlans(c:Context,propertyId:string) {
 const {assets}=await riskChoices(c,propertyId)
 return approvedPlans(c,propertyId,assets)
}

function riskWindow(c:Context,q:Row,property:Row) {
 const from=date(q.from,'From'),to=date(q.to,'To')
 insist(to>=from&&dayDistance(from,to)<732,'invalid_window','Choose an inclusive window of 1 to 732 days, with To on or after From.')
 insist(to<=localDate(c.now,property.time_zone),'invalid_window','To cannot be after today in the property’s time zone.')
 return {from,to}
}

function riskAssumptions(c:Context,q:Row,property:Row):Forecast['assumptions']|null {
 const keys=['assumptionDate','assumptionReference','preventiveCost','callbackCost','avoidedCallbacks']
 if(!keys.some(k=>q[k]!==undefined&&q[k]!==''))return null
 const asOf=date(q.assumptionDate,'Assumption date')
 insist(asOf<=localDate(c.now,property.time_zone),'invalid_date','Assumptions cannot be future dated.')
 const count=Number(q.avoidedCallbacks)
 insist(/^\d+$/.test(String(q.avoidedCallbacks))&&Number.isSafeInteger(count)&&count>=0&&count<=1000,'invalid_input','Assumed avoided callbacks must be a whole count from 0 to 1000.')
 const cost=cents(q.preventiveCost),callbackCost=cents(q.callbackCost)
 return {asOf,reference:text(q.assumptionReference,'Assumption source',500),currency:'USD',preventiveCostCents:cost,callbackCostCents:callbackCost,avoidedCallbacks:count,
  grossBenefitCents:count*callbackCost,netBenefitCents:count*callbackCost-cost}
}

export async function operatingRisks(c:Context,q:Row){
 riskOwner(c)
 const propertyId=text(q.propertyId,'Property',100)
 const choices=await riskChoices(c,propertyId),property=choices.properties.find(p=>p.id===propertyId)!
 const {from,to}=riskWindow(c,q,property)
 const selected=String(q.assetIds??'').split(',').map(s=>s.trim()).filter(Boolean)
 insist(selected.length>0&&selected.length<=30&&new Set(selected).size===selected.length,'invalid_input','Select 1 to 30 distinct recorded HVAC assets.')
 // Resolve all IDs before reading source details; a wrong property or erased source stays absent.
 insist(selected.every(id=>choices.assets.some(a=>a.id===id)),'not_found','Selected asset not found for this property.',404)
 const assets=selected.map(id=>choices.assets.find(a=>a.id===id)!)
 insist(assets.every(a=>hvacKind(a.kind)),'invalid_input','Select equipment recorded as HVAC, heating, cooling or air conditioning.')
 const [service,leasing]=await Promise.all([serviceReport(c,{propertyId,from,to}),leasingReport(c,{propertyId,from,to})])
 const jobs=service.rows.filter(j=>selected.includes(j.assetId??''))
 const cases=await Promise.all(jobs.map(async j=>{
  const [attempts,checks]=await repairEvidence(c,j.jobId)
  const knownAttempts=attempts.filter(a=>a.completed_date<=to&&localDate(a.recorded_at,property.time_zone)<=to)
  const ids=new Set(knownAttempts.map(a=>a.id))
  const knownChecks=checks.filter(r=>ids.has(r.attempt_id)&&localDate(r.recorded_at,property.time_zone)<=to)
  return {jobId:j.jobId,tenancyId:j.tenancyId,assetId:j.assetId,title:j.title,preparedOn:j.preparedOn,
   currentStatus:j.label,attempts:knownAttempts,checks:knownChecks,
   estimateCents:j.estimateCents,currency:j.currency,approvedTerms:j.approvedTerms,costBasis:j.costBasis,
   gaps:[...(!knownAttempts.length?['No completion evidence known by window end.']:[]),...(!knownChecks.length?['No resident-check evidence known by window end.']:[])]}
 }))
 const hvac=assets.map(a=>{
  const mine=cases.filter(j=>j.assetId===a.id),attempts=mine.flatMap(j=>j.attempts),checks=mine.flatMap(j=>j.checks)
  const callbacks=attempts.filter(r=>r.callback)
  const approved=mine.filter(j=>j.approvedTerms)
  const estimates=[...new Set(approved.map(j=>j.currency))].map(currency=>({currency,cents:approved.filter(j=>j.currency===currency).reduce((n,j)=>n+j.estimateCents,0),basis:'Current approved estimates, not settled costs or callback charges.'}))
  return {assetId:a.id,kind:a.kind,location:a.location,serial:a.serial,state:a.state,jobs:mine,
   measured:{jobs:mine.length,attempts:attempts.length,callbacks:callbacks.length,warrantyCallbacks:callbacks.filter(r=>r.callback==='warranty').length,billableCallbacks:callbacks.filter(r=>r.callback==='billable').length,residentConfirmedChecks:checks.filter(r=>r.outcome==='confirmed').length,unresolvedChecks:checks.filter(r=>r.outcome==='unresolved').length,noResponseChecks:checks.filter(r=>r.outcome==='no_response').length},
   finding:callbacks.length>=2?'Repeated callbacks recorded':callbacks.length?'One callback recorded; insufficient evidence of repeated callbacks':'Insufficient callback evidence',
   hypothesis:callbacks.length?'Possible recurring equipment or repair issue; these records establish no cause. A person must inspect the source cases.':null,
   estimates,settledCostCents:null,realizedSavingsCents:null}
 })
 const prospects=leasing.funnel.flatMap(f=>f.prospects.map(p=>({...p,source:f.source})))
 const shown=prospects.filter(p=>p.showing),applied=prospects.filter(p=>p.applied)
 const showingGaps=shown.filter(p=>!p.applied),applicationGaps=applied.filter(p=>!p.leased)
 const transition=(denominator:number,rows:Row[])=>({denominator,dropoff:rows.length,dropoffPercent:percent(rows.length,denominator),prospectIds:rows.map(p=>p.prospectId),evidence:denominator?'Observed cohort drop-off; later outcomes remain unknown.':'Insufficient evidence: zero denominator.'})
 const inputs=riskAssumptions(c,q,property)
 const assumptions=inputs?{...inputs,basis:'Owner-supplied scenario: assumed avoided callbacks multiplied by assumed cost per callback, less assumed preventive cost. Costs and savings remain forecasts.'}:null
 const [proposal,plans]=await Promise.all([
  assets.length===1?preventiveProposal(c,property,assets[0],from,to,inputs):null,
  approvedPlans(c,propertyId,assets),
 ])
 return {asOf:c.now,property:{id:propertyId,name:property.name,timeZone:property.time_zone},from,to,hvac,
  preventive:{proposal:proposal?{task:proposal.task,forecast:proposal.forecast,fingerprint:proposal.fingerprint,canApprove:!!proposal.forecast}:null,plans},
  leasing:{funnel:leasing.funnel,prospects,excludedProspects:leasing.excludedProspects,reviewedSeparate:leasing.reviewedSeparate,
   showingToApplication:transition(shown.length,showingGaps),applicationToLease:transition(applied.length,applicationGaps),
   hypothesis:showingGaps.length||applicationGaps.length?'Possible leasing bottleneck; recorded drop-off does not establish its cause or a lost lease.':null,
   formulas:{cohort:leasing.formulas.leadConversion,dropoff:leasing.formulas.dropoff}},assumptions,
  gaps:['HVAC cases are jobs prepared in the inclusive property-local window; attempt effective dates and recording dates, and check recording dates, must be on or before To. Earlier jobs are outside this preparation cohort.',
   'Completion and resident outcomes are staff records, not independent confirmation. Current job status and approval terms are snapshots; neither is a historical status at To.',
   'Missing or skipped prospect stages remain unknown. Cohort drop-off is observation, not causation or a forecast of final conversion.',
   'Invoices, settled costs and realized savings are unknown. Approved estimates are grouped by currency and never used as callback costs.',
   ...(assumptions?[]:['No dated cost and benefit scenario supplied; forecast is unknown.']),
   'Approval records an internal preventive task. Work orders, vendor contact and spending require their existing separate actions.']}
}
