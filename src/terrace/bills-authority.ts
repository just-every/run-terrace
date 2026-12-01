import {budgetAuthority,budgetGuard} from './work-budgets'
import { all, guard, id, insist, one, sql, type Context, type Row } from './core'
import { agreementOn, fee, ownershipData, sharesOn, split } from './owners'
import { independence } from './dual-control'

const words = (s:string) => s.toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
function describes(scope:string, description:string) {
 const item=words(description)
 return !!item&&` ${words(scope)} `.includes(` ${item} `)
}

async function workEvidence(c:Context,j:Row) {
 const approval=await one(c,'SELECT id,sha256,snapshot FROM tt_maintenance_approvals WHERE job_id=? ORDER BY job_version DESC LIMIT 1',j.id)
 const snapshot=approval&&JSON.parse(approval.snapshot)
 const quote=snapshot?.quoteId&&await one(c,'SELECT id,scope FROM tt_job_quotes WHERE id=? AND job_id=? AND vendor_id=?',snapshot.quoteId,j.id,j.vendor_id)
 const completion=await one(c,'SELECT id,completed_date,callback,field_evidence FROM tt_completion_attempts WHERE job_id=? ORDER BY attempt DESC LIMIT 1',j.id)
 const field=completion?.field_evidence&&JSON.parse(completion.field_evidence)
 const resolved=j.state==='sent'&&['resolved','closed'].includes(j.resolution)&&!!completion
 const actual=resolved&&completion.callback!=='warranty'&&field?.approvalId===approval?.id&&field?.approvalSha256===approval?.sha256&&field?.accessOutcome!=='no_access' ? field : null
 return {approval,quote,scope:snapshot?.scope??'',completion,resolved,actual}
}

function lineProblem(line:Row, original:Row|null, evidence:Awaited<ReturnType<typeof workEvidence>>, laborLeft:number) {
 const match=line.match
 if(!match?.invoiceLocation||!original)return 'cite a location in the original invoice'
 if(!match.source)return 'choose an approved quote or recorded labor or materials'
 if(!evidence.resolved)return 'linked work needs a recorded completion and resolution or staff closure'
 if(match.source==='quote'&&evidence.quote&&describes(evidence.quote.scope,line.description)&&describes(evidence.scope,line.description))return null
 if(match.source==='materials'&&evidence.actual&&words(evidence.actual.materials)!=='none'&&describes(evidence.actual.materials,line.description))return null
 if(match.source==='labor'&&evidence.actual&&/\blabou?r\b/.test(words(line.description))&&match.minutes>0) {
  return match.minutes<=laborLeft ? null : 'billed labor exceeds the remaining recorded minutes'
 }
 return 'charge is unsupported by the selected work source'
}

/** Evaluate each property separately; the whole shared bill is private to staff reaching every allocation. */
export async function billAuthority(c: Context, b: Row) {
 const terms=b.parsed, data=await ownershipData(c), reasons:string[]=[], blockers:string[]=[], properties:Row[]=[],guards:D1PreparedStatement[]=[]
 const working=b.state==='pending'&&terms.allocations.some((a:Row)=>a.jobId)
 const invoice=terms.invoiceSource
 const original=!working ? null : invoice
  ? await one(c,'SELECT id,name,sha256 FROM tt_bill_attachments WHERE bill_id=? AND id=? AND sha256=? AND original=1',b.id,invoice.id,invoice.sha256)
  : await one(c,'SELECT id,name,sha256 FROM tt_bill_attachments WHERE bill_id=? AND original=1 AND version<=? ORDER BY version DESC LIMIT 1',b.id,b.version)
 const items:Row[] = working ? terms.lines.map((line:Row,i:number)=>({line,index:i+1,propertyId:line.match?.propertyId??(terms.allocations.length===1?terms.allocations[0].propertyId:null)})) : []
 const matches:Row[]=[],workSources:Row[]=[]
 for(const item of items)if(!terms.allocations.some((a:Row)=>a.propertyId===item.propertyId))blockers.push(`Line ${item.index}: assign the charge to a property allocation`)
 if(original)guards.push(guard(c,'EXISTS(SELECT 1 FROM tt_bill_attachments WHERE bill_id=? AND id=? AND sha256=? AND original=1)',b.id,original.id,original.sha256))
 const count=(await one<{n:number}>(c,'SELECT COUNT(*) AS n FROM tt_bill_expenses'))!.n
 guards.push(guard(c,'(SELECT COUNT(*) FROM tt_bill_expenses)=?',count))
 for(const a of terms.allocations) {
  const allocated=items.filter(item=>item.propertyId===a.propertyId)
  const d=data.byProperty[a.propertyId], set=sharesOn(d,terms.day), agreement=agreementOn(d,terms.day)
  const category=await budgetAuthority(c,'property:'+a.propertyId,undefined,b)
  reasons.push(...category.reasons);guards.push(budgetGuard(c,category.clock))
  const prop=await one(c,'SELECT name FROM tt_properties WHERE id=?',a.propertyId),limit=await one(c,'SELECT * FROM tt_work_limits WHERE scope=?','property:'+a.propertyId)
  if(working&&allocated.reduce((sum,{line})=>sum+line.amountCents+line.taxCents,0)!==a.amountCents)blockers.push(`${prop!.name}: assigned invoice lines must total the property allocation`)
  if(!set) blockers.push(`${prop!.name}: no ownership share set on invoice date`)
  if(!agreement) blockers.push(`${prop!.name}: no management agreement on invoice date`)
  guards.push(guard(c,'COALESCE((SELECT id FROM tt_ownership_sets WHERE property_id=? AND effective_from<=? ORDER BY effective_from DESC LIMIT 1),\'\')=?',a.propertyId,terms.day,set?.id??''),guard(c,'COALESCE((SELECT id FROM tt_management_agreements WHERE property_id=? AND starts<=? ORDER BY starts DESC LIMIT 1),\'\')=?',a.propertyId,terms.day,agreement?.id??''))
  const jobs=await all(c,"SELECT j.id,j.version,j.estimate_cents FROM tt_maintenance_jobs j JOIN tt_tenancies t ON t.id=j.tenancy_id JOIN tt_units u ON u.id=t.unit_id WHERE u.property_id=? AND j.state IN ('approved','sent') AND substr(j.due_date,1,4)=?",a.propertyId,terms.day.slice(0,4))
  // Existing work estimates already reserve the linked work's cost; unpaid bills add only costs not covered by a work order.
  const bills=await all(c,"SELECT r.terms FROM tt_bills b JOIN tt_bill_revisions r ON r.bill_id=b.id AND r.version=b.version WHERE b.state='payable' AND b.id<>? AND substr(b.day,1,4)=? AND NOT EXISTS(SELECT 1 FROM tt_stock_lots l WHERE l.bill_id=b.id AND l.property_id=?)",b.id,terms.day.slice(0,4),a.propertyId)
  const prior=bills.flatMap(r=>JSON.parse(r.terms).allocations).filter((x:Row)=>x.propertyId===a.propertyId)
  const actual=new Map<string,number>()
  for(const x of prior.filter((x:Row)=>x.jobId))actual.set(x.jobId,(actual.get(x.jobId)??0)+x.amountCents)
  for(const u of await all(c,'SELECT u.job_id,u.amount_cents FROM tt_stock_uses u JOIN tt_stock_lots l ON l.id=u.lot_id WHERE l.property_id=?',a.propertyId))actual.set(u.job_id,(actual.get(u.job_id)??0)+u.amount_cents)
  const reservations=new Map<string,number>(jobs.map(j=>[j.id,j.estimate_cents]))
  for(const [key,amount] of actual)reservations.set(key,Math.max(reservations.get(key)??0,amount))
  const spent=prior.filter((x:Row)=>!x.jobId).reduce((n:number,x:Row)=>n+x.amountCents,0)+[...reservations.values()].reduce((n,x)=>n+x,0)
  const projected=a.jobId?spent-(reservations.get(a.jobId)??0)+Math.max(reservations.get(a.jobId)??0,(actual.get(a.jobId)??0)+a.amountCents):spent+a.amountCents
  if(limit) {
   guards.push(guard(c,'EXISTS(SELECT 1 FROM tt_work_limits WHERE scope=? AND version=?)',limit.scope,limit.version))
   if(limit.currency!=='USD') blockers.push(`${prop!.name}: spending authority is not recorded in USD`)
   if(limit.quotes_needed && a.amountCents>limit.quotes_above_cents && !a.jobId) blockers.push(`${prop!.name}: link approved work with the owner’s required quotes`)
   if(a.amountCents>limit.limit_cents) reasons.push(`${prop!.name}: above owner's per-job limit`)
   if(limit.budget_cents && projected>limit.budget_cents) reasons.push(`${prop!.name}: above ${terms.day.slice(0,4)} maintenance budget`)
  } else guards.push(guard(c,'NOT EXISTS(SELECT 1 FROM tt_work_limits WHERE scope=?)','property:'+a.propertyId))
  if(a.jobId) {
   const j=await one(c,'SELECT j.* FROM tt_maintenance_jobs j JOIN tt_tenancies t ON t.id=j.tenancy_id JOIN tt_units u ON u.id=t.unit_id WHERE j.id=? AND u.property_id=? AND t.erased_at IS NULL',a.jobId,a.propertyId)
   if(!j) { blockers.push(`${prop!.name}: linked work evidence has been retired`); properties.push({...a,name:prop!.name,set,agreement,spentCents:spent,projectedCents:projected}); continue }
   if(!['approved','sent'].includes(j.state)) blockers.push(`${prop!.name}: linked work is awaiting approval`)
   if(j.vendor_id!==terms.vendorId) blockers.push(`${prop!.name}: supplier differs from the approved work`)
   if(j.currency!=='USD') blockers.push(`${prop!.name}: linked work currency differs`)
   if(a.amountCents>j.estimate_cents) reasons.push(`${prop!.name}: invoice exceeds approved work amount`)
   guards.push(guard(c,'EXISTS(SELECT 1 FROM tt_maintenance_jobs WHERE id=? AND version=? AND state=?)',j.id,j.version,j.state))
   const others=await all(c,"SELECT r.terms,p.snapshot FROM tt_bills b JOIN tt_bill_revisions r ON r.bill_id=b.id AND r.version=b.version LEFT JOIN tt_bill_approvals p ON p.bill_id=b.id AND p.version=b.version WHERE b.state='payable' AND b.id<>?",b.id)
   const prior=others.reduce((n,r)=>n+JSON.parse(r.terms).allocations.filter((x:Row)=>x.jobId===a.jobId).reduce((s:number,x:Row)=>s+x.amountCents,0),0)
   const parts=(await one(c,'SELECT COALESCE(SUM(amount_cents),0) AS amount FROM tt_stock_uses WHERE job_id=?',j.id))!.amount
   if(prior+parts+a.amountCents>j.estimate_cents) reasons.push(`${prop!.name}: cumulative invoices and parts exceed approved work amount`)
   if(working) {
    const evidence=await workEvidence(c,j)
    const {approval,quote,completion,actual}=evidence
    workSources.push({propertyId:a.propertyId,jobId:j.id,title:j.title,resolved:evidence.resolved,quoteScope:quote?.scope??null,completedDate:completion?.completed_date??null,laborMinutes:actual?.laborMinutes??null,materials:actual?.materials??null})
    if(evidence.resolved)guards.push(guard(c,"EXISTS(SELECT 1 FROM tt_maintenance_jobs WHERE id=? AND resolution=?) AND (SELECT id FROM tt_completion_attempts WHERE job_id=? ORDER BY attempt DESC LIMIT 1)=?",j.id,j.resolution,j.id,completion!.id))
    const used=actual ? others.flatMap(r=>r.snapshot ? JSON.parse(r.snapshot).workMatches??[] : [])
     .filter(m=>m.jobId===j.id&&m.completionId===completion?.id&&m.source==='labor')
     .reduce((sum,m)=>sum+m.minutes,0) : 0
    let laborLeft=(actual?.laborMinutes??0)-used
    const locations=new Set<string>()
    for(const {line,index} of allocated){
     const problem=lineProblem(line,original,evidence,laborLeft)
     if(problem){blockers.push(`Line ${index}: ${problem}`);continue}
     const location=line.match.invoiceLocation.toLowerCase().replace(/\s+/g,' ')
     if(locations.has(location)){blockers.push(`Line ${index}: this invoice location is already matched to another line on this property`);continue}
     locations.add(location)
     const {source,minutes}=line.match
     if(source==='labor')laborLeft-=minutes
     matches.push({line:index,propertyId:a.propertyId,jobId:j.id,approvalId:approval!.id,approvalSha256:approval!.sha256,completionId:completion!.id,source,quoteId:source==='quote'?quote.id:null,minutes,attachmentId:original!.id})
    }
   }
  }
  // A concurrent work approval changes the exact budget basis and must trigger a fresh review.
  guards.push(guard(c,"(SELECT COALESCE(SUM(j.version),0) FROM tt_maintenance_jobs j JOIN tt_tenancies t ON t.id=j.tenancy_id JOIN tt_units u ON u.id=t.unit_id WHERE u.property_id=? AND j.state IN ('approved','sent') AND substr(j.due_date,1,4)=?)=?",a.propertyId,terms.day.slice(0,4),jobs.reduce((s,j)=>s+j.version,0)))
  guards.push(guard(c,"(SELECT COUNT(*) FROM tt_maintenance_jobs j JOIN tt_tenancies t ON t.id=j.tenancy_id JOIN tt_units u ON u.id=t.unit_id WHERE u.property_id=? AND j.state IN ('approved','sent') AND substr(j.due_date,1,4)=?)=?",a.propertyId,terms.day.slice(0,4),jobs.length),...jobs.map(j=>guard(c,"EXISTS(SELECT 1 FROM tt_maintenance_jobs WHERE id=? AND version=? AND state IN ('approved','sent'))",j.id,j.version)))
  properties.push({...a,name:prop!.name,set,agreement,spentCents:spent,projectedCents:projected})
 }
 const decision=await one(c,'SELECT * FROM tt_bill_decisions WHERE bill_id=? AND version=? AND sha256=?',b.id,b.version,b.sha256)
 return {reasons,blockers,needsOwner:reasons.length>0,decision,properties,workReview:working?{original,matches,workSources}:null,guards}
}
export async function approval(c: Context,b: Row) {
 insist(b.state==='pending','bill_state','This revision is already a payable.',409)
 const a=await billAuthority(c,b)
 insist(!a.blockers.length,'bill_held',a.blockers.join('; '),409)
 insist(!a.needsOwner || a.decision?.decision==='approved','owner_approval_required','Held for the owner’s decision on these exact terms: '+a.reasons.join('; '),409)
 const independent=await independence(c,'bill.approve',[b.prepared_by,b.revised_by]),writes:D1PreparedStatement[]=[]
 for(const p of a.properties) for(const s of split(p.amountCents,p.set.shares)) {
  writes.push(sql(c,'INSERT INTO tt_bill_expenses(id,bill_id,version,property_id,owner_id,share_set_id,agreement_id,day,share_bp,property_cents,amount_cents) VALUES(?,?,?,?,?,?,?,?,?,?,?)',id(),b.id,b.version,p.propertyId,s.ownerId,p.set.id,p.agreement.id,b.day,s.bp,p.amountCents,s.cents))
  const amount=fee(s.cents,p.agreement.markup_bp)
  if(amount) writes.push(sql(c,'INSERT INTO tt_fees(id,property_id,owner_id,month,day,kind,source,source_label,base_cents,rate_bp,amount_cents,tax_bp,tax_cents,agreement_id,run_id,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id(),p.propertyId,s.ownerId,b.day.slice(0,7),b.day,'markup',`bill:${b.id}:v${b.version}`,`${b.parsed.supplier} invoice ${b.invoice_number}`,s.cents,p.agreement.markup_bp,amount,p.agreement.fee_tax_bp,fee(amount,p.agreement.fee_tax_bp),p.agreement.id,b.id,c.actor.id,c.now))
 }
 const snapshot={terms:b.parsed,sha256:b.sha256,decision:a.decision,authority:a.properties.map(({set,agreement,...p})=>({...p,shareSetId:set.id,agreementId:agreement.id,agreementReference:agreement.reference})),label:independent.label,...(a.workReview?{workMatches:a.workReview.matches}:{})}
 writes.push(sql(c,'INSERT INTO tt_bill_approvals(id,bill_id,version,sha256,snapshot,approved_by,approved_at,label) VALUES(?,?,?,?,?,?,?,?)',id(),b.id,b.version,b.sha256,JSON.stringify(snapshot),c.actor.id,c.now,independent.label),sql(c,"UPDATE tt_bills SET state='payable' WHERE id=?",b.id))
 return {guards:[...a.guards,...independent.guards],writes}
}
