import {all,allow,can,commit,guard,id,insist,one,reachesPortfolio,sha256,sql,text,type Context,type Row} from './core'
import {noCredential} from './credentials'
import {journalProperty} from './journal'
import {agreementOn,ownershipData,sharesOn,split} from './owners'
import {banks,distributionBankCash,epoch,epochGuard} from './reconcile-data'
import {distributionBook} from './statement-draft'
import {localDate} from './zones'

export const DISTRIBUTION_COMMANDS=['distribution.prepare','distribution.approve']

type Snapshot=Awaited<ReturnType<typeof currentReview>>['snapshot']

function access(c:Context,action:string){
 noCredential(c,'review owner distributions')
 allow(c,action)
}

async function batch(c:Context,value:unknown,visibleBanks:Row[]){
 const row=await one(c,`SELECT b.*,a.approved_by,a.approved_at FROM tt_distribution_batches b
  LEFT JOIN tt_distribution_approvals a ON a.batch_id=b.id WHERE b.id=?`,text(value,'Distribution batch',100))
 insist(row&&visibleBanks.some(b=>b.id===row.bank_id),'not_found','Distribution batch not found.',404)
 const property=await journalProperty(c,row.property_id)
 return {row,property}
}

async function currentReview(c:Context,property:Row,visibleBanks?:Row[]){
 const [reconcileVersion,reviewVersion]=await Promise.all([
  epoch(c),one<{version:number}>(c,'SELECT version FROM tt_distribution_clock WHERE id=1')
 ])
 const day=localDate(c.now,property.time_zone)
 const accounts=visibleBanks??await banks(c)
 const [bank,book,ownership,pending,approved]=await Promise.all([
  distributionBankCash(c,property.id,day,accounts),distributionBook(c,property.id,day),ownershipData(c),
  all<{paymentId:string;day:string;method:string;currency:string;amountCents:number}>(c,`SELECT p.id AS paymentId,p.received_date AS day,p.method,
   CASE WHEN t.currency_confirmed=1 THEN t.currency ELSE 'unconfirmed' END AS currency,p.amount_cents AS amountCents
   FROM tt_payments p JOIN tt_tenancies t ON t.id=p.tenancy_id JOIN tt_units u ON u.id=t.unit_id
   WHERE u.property_id=? AND p.state='pending' AND p.received_date<=? ORDER BY p.received_date,p.id`,property.id,day),
  all(c,`SELECT b.id,b.snapshot FROM tt_distribution_batches b JOIN tt_distribution_approvals a ON a.batch_id=b.id
   WHERE b.property_id=? ORDER BY b.id`,property.id)
 ])
 const terms=ownership.byProperty[property.id],set=sharesOn(terms,day),agreement=agreementOn(terms,day)
 const reserves=new Map(set&&agreement?split(agreement.reserve_cents,set.shares).map(s=>[s.ownerId,s.cents]):[])
 const blockers:string[]=[]
 if(!bank.account)blockers.push('A primary rent-trust account visible within your portfolio scope is required.')
 else if(!bank.signoff)blockers.push('Sign the latest bank reconciliation before preparing a batch.')
 if(!set)blockers.push('Record the current ownership shares.')
 if(!agreement)blockers.push('Record the current management agreement and reserve requirement.')
 const knownOwners=new Map(book.owners.map(o=>[o.id,o.legal_name]))
 for(const s of (set?.shares??[]) as Row[])knownOwners.set(s.owner_id,s.legal_name)
 if(book.unassignedCash.some(r=>r.amountCents<0))blockers.push('Assign operating cash debits to their bank account before preparing a batch.')
 if(book.obligations.some(r=>!knownOwners.has(r.ownerId))||bank.movements.some(r=>r.amountCents<0&&!knownOwners.has(r.ownerId)))blockers.push('Resolve operating debits and obligations without an identified beneficiary.')
 const reservations=bank.account?approved.flatMap(b=>{
  const snapshot=JSON.parse(b.snapshot) as {owners:{ownerId:string;amountCents:number}[]}
  return snapshot.owners.filter(o=>o.amountCents>0).map(o=>({batchId:b.id,ownerId:o.ownerId,amountCents:o.amountCents}))
 }):[]
 const shares=new Map<string,number>((set?.shares??[]).map((s:Row)=>[s.owner_id,s.share_bp]))
 const owners=[...knownOwners].map(([ownerId,name])=>{
  const movements=bank.movements.filter(r=>r.ownerId===ownerId)
  const clearedCents=movements.filter(r=>r.cleared).reduce((n,r)=>n+r.amountCents,0)
  const unclearedDebits=movements.filter(r=>!r.cleared&&r.amountCents<0)
  const unclearedDebitsCents=-unclearedDebits.reduce((n,r)=>n+r.amountCents,0)
  const obligations=book.obligations.filter(r=>r.ownerId===ownerId)
  const obligationsCents=obligations.reduce((n,r)=>n+r.amountCents,0)
  const heldReceipts=movements.filter(r=>!r.cleared&&r.amountCents>0)
  const reserveCents=reserves.get(ownerId)??0
  const reserved=reservations.filter(r=>r.ownerId===ownerId)
  const reservedCents=reserved.reduce((n,r)=>n+r.amountCents,0)
  const amountCents=blockers.length?0:Math.max(0,clearedCents-unclearedDebitsCents-obligationsCents-reserveCents-reservedCents)
  return {ownerId,name,shareBasisPoints:shares.get(ownerId)??null,clearedCents,unclearedDebits,unclearedDebitsCents,obligations,obligationsCents,heldReceipts,reserveCents,reserved,reservedCents,amountCents}
 }).sort((a,b)=>a.ownerId.localeCompare(b.ownerId))
 const review={
  property:{id:property.id as string,name:property.name as string},currency:'USD' as const,
  bank:bank.account,signoff:bank.signoff,ownershipSetId:set?.id??null,ownershipEffectiveFrom:set?.effective_from??null,
  agreement:agreement?{id:agreement.id,reference:agreement.reference}:null,
  blockers,owners,pending,unassignedCash:book.unassignedCash,totalCents:owners.reduce((n,o)=>n+o.amountCents,0)
 }
 const fingerprint=await sha256(new TextEncoder().encode(JSON.stringify({review,movements:bank.movements})))
 const versionGuard=()=>[
  epochGuard(c,reconcileVersion),
  guard(c,'(SELECT version FROM tt_distribution_clock WHERE id=1)=?',reviewVersion!.version)
 ]
 return {snapshot:{...review,day},fingerprint,versionGuard}
}

export async function distributionData(c:Context,p:Row){
 access(c,'distribution.read')
 const visibleBanks=await banks(c)
 const selected=p.batchId?await batch(c,p.batchId,visibleBanks):null
 const property=p.propertyId?await journalProperty(c,p.propertyId):selected?.property
 insist(!selected||selected.property.id===property?.id,'not_found','Distribution batch not found for this property.',404)
 const properties=(await all(c,'SELECT id,name,portfolio_id FROM tt_properties ORDER BY name,id'))
  .filter(r=>reachesPortfolio(c,r.portfolio_id)).map(({id,name})=>({id,name}))
 const batches=property?await all(c,`SELECT b.id,b.bank_id,b.prepared_at,a.approved_at,
  json_extract(b.snapshot,'$.totalCents') AS total_cents FROM tt_distribution_batches b
  LEFT JOIN tt_distribution_approvals a ON a.batch_id=b.id WHERE b.property_id=? ORDER BY b.prepared_at DESC,b.id`,property.id):[]
 const live=property?await currentReview(c,property,visibleBanks):null
 const preview=live?{...live.snapshot,fingerprint:live.fingerprint}:null
 const record=selected?{
  id:selected.row.id,fingerprint:selected.row.fingerprint,snapshot:JSON.parse(selected.row.snapshot) as Snapshot,
  preparedBy:selected.row.prepared_by,preparedAt:selected.row.prepared_at,approvedBy:selected.row.approved_by,approvedAt:selected.row.approved_at,
  status:selected.row.approved_at?'approved':preview?.fingerprint===selected.row.fingerprint?'prepared':'stale',
  mayApprove:can(c,'distribution.approve')&&selected.row.prepared_by!==c.actor.id
 }:null
 const history=batches.filter(b=>visibleBanks.some(bank=>bank.id===b.bank_id))
  .map(({id,prepared_at,approved_at,total_cents})=>({id,prepared_at,approved_at,total_cents}))
 return {properties,batches:history,preview,selected:record,mayPrepare:can(c,'distribution.prepare')}
}

export async function distributionCommand(c:Context,command:string,p:Row):Promise<Row|undefined>{
 if(!DISTRIBUTION_COMMANDS.includes(command))return
 access(c,command)
 const fingerprint=text(p.fingerprint,'Review fingerprint',64)
 if(command==='distribution.prepare'){
  const property=await journalProperty(c,p.propertyId)
  const review=await currentReview(c,property)
  insist(review.fingerprint===fingerprint,'distribution_changed','Distribution inputs changed. Reload the property and review the updated amounts.',409)
  insist(review.snapshot.bank&&review.snapshot.totalCents>0,'distribution_held','The property has no eligible cash for approval. Review the holds before preparing a batch.',409)
  const existing=()=>one(c,'SELECT id FROM tt_distribution_batches WHERE property_id=? AND fingerprint=?',property.id,fingerprint)
  const replay=(batchId:string)=>({batchId,replayed:true,notice:'This exact distribution batch is already prepared.'})
  const prior=await existing()
  if(prior)return replay(prior.id)
  const key=id()
  try{await commit(c,[...review.versionGuard(),sql(c,`INSERT INTO tt_distribution_batches
   (id,property_id,bank_id,fingerprint,snapshot,prepared_by,prepared_at) VALUES(?,?,?,?,?,?,?)`,
  key,property.id,review.snapshot.bank.id,fingerprint,JSON.stringify(review.snapshot),c.actor.id,c.now)],command,key)}
  catch(error){
   if(!String(error).includes('UNIQUE constraint failed: tt_distribution_batches.property_id, tt_distribution_batches.fingerprint'))throw error
   const concurrent=await existing()
   if(!concurrent)throw error
   return replay(concurrent.id)
  }
  return {batchId:key,notice:'Distribution batch prepared for another person to review and approve.'}
 }
 const {row,property}=await batch(c,p.batchId,await banks(c))
 insist(row.prepared_by!==c.actor.id,'preparer_cannot_approve','Another person with approval authority must approve this batch.',403)
 insist(row.fingerprint===fingerprint,'distribution_changed','Review the exact saved batch before approving.',409)
 insist(!row.approved_at,'distribution_approved','This batch was already approved.',409)
 const review=await currentReview(c,property)
 insist(review.fingerprint===row.fingerprint&&review.snapshot.totalCents>0,'distribution_changed','Distribution inputs changed. Prepare a new batch with the current balances.',409)
 await commit(c,[...review.versionGuard(),sql(c,'INSERT INTO tt_distribution_approvals(batch_id,approved_by,approved_at) VALUES(?,?,?)',row.id,c.actor.id,c.now)],command,row.id)
 return {batchId:row.id,notice:'Exact distribution amounts approved for review. Funds remain in the bank.'}
}
