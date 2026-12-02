import {all,allow,can,cents,commit,date,guard,id,insist,one,sha256,shown,sql,tenancy,tenancyGuard,text,type Context,type Row} from './core'
import {depositReceiptPosting,journalProperty} from './journal'
import {signedDeposit,signedDepositGuard} from './lease-versions'
import {split} from './owners'
import {ruleSource} from './rule-sources'
import {primaryDepositBank} from './trust'
import {localDate} from './zones'

export const DEPOSIT_RECORD = 'deposit.record'
export const DEPOSIT_REVERSE = 'deposit.reverse'
// A reversed receipt no longer counts towards the signed obligation; its row and journal stay as recorded.
const live = (alias:string)=>`NOT EXISTS(SELECT 1 FROM tt_deposit_receipt_reversals x WHERE x.receipt_id=${alias}.id)`
const datedOwners = 'SELECT id FROM tt_ownership_sets WHERE property_id=? AND effective_from<=? ORDER BY effective_from DESC LIMIT 1'
const applied = `SELECT COALESCE(SUM(amount_cents),0) FROM tt_deposit_receipts r WHERE r.tenancy_id=? AND r.received_on<=? AND ${live('r')}`
// A backdated receipt counts towards every later receipt's recorded obligation as well.
const overLaterObligation = `SELECT 1 FROM tt_deposit_receipts later
 WHERE later.tenancy_id=? AND later.received_on>=? AND ${live('later')} AND later.obligation_cents < ? + (
  SELECT SUM(amount_cents) FROM tt_deposit_receipts earlier
  WHERE earlier.tenancy_id=later.tenancy_id AND earlier.received_on<=later.received_on AND ${live('earlier')}
 )`
const unlinked = `SELECT COALESCE(SUM(l.credit_cents-l.debit_cents),0) FROM tt_journal_lines l
 WHERE l.tenancy_id=? AND l.fund='deposit' AND l.account='deposit_liability' AND l.source_kind NOT IN ('deposit_receipt','deposit_receipt_reversal')`

export async function recordDeposit(c:Context,p:Row) {
 allow(c,DEPOSIT_RECORD)
 insist(!c.actor.credential&&!c.agentDoor,'forbidden','A signed-in staff member records the external receipt.',403)
 const t=await tenancy(c,p.tenancyId)
 const bankId=text(p.bankId,'Deposit account',100), reference=text(p.reference,'External receipt reference',500)
 const receivedOn=date(p.receivedOn,'Date received'), amountCents=cents(p.amount)
 const referenceHash=await sha256(new TextEncoder().encode(reference))
 const replay=async()=>{
  const r=await one(c,`SELECT r.id,r.received_on,r.amount_cents,x.day AS reversed_on FROM tt_deposit_receipts r
   LEFT JOIN tt_deposit_receipt_reversals x ON x.receipt_id=r.id
   WHERE r.bank_id=? AND r.reference_hash=? AND r.tenancy_id=?`,bankId,referenceHash,t.id)
  if(!r)return
  insist(!r.reversed_on,'deposit_reference_reversed','That external reference was recorded and then reversed. Record the corrected receipt with its own reference.',409)
  insist(r.received_on===receivedOn&&r.amount_cents===amountCents,'deposit_reference_used','That deposit account already has this external reference.',409)
  return {id:r.id,tenancyId:t.id,replayed:true,notice:'This deposit receipt was already recorded.'}
 }
 const previous=await replay()
 if(previous)return previous

 try{
  return await postDeposit(c,t,bankId,receivedOn,amountCents,reference,referenceHash)
 }catch(error){
  // A concurrent retry may commit while the balance and signed terms are being read.
  const recorded=await replay()
  if(recorded)return recorded
  throw error
 }
}

async function postDeposit(c:Context,t:Row,bankId:string,receivedOn:string,amountCents:number,reference:string,referenceHash:string) {
 const unit=t.unit_id?await one(c,'SELECT property_id FROM tt_units WHERE id=?',t.unit_id):null
 insist(unit&&shown(t)==='USD','deposit_scope','Choose a property-linked tenancy with confirmed USD.',409)
 const property=await journalProperty(c,unit.property_id)
 insist(receivedOn<=localDate(c.now,property.time_zone)&&receivedOn<=(t.ended_on??t.end_date),'deposit_date','Record a receipt already received by the end of the tenancy.')
 const [bank,obligation,owners,totals,rules]=await Promise.all([
  primaryDepositBank(c,property.id),signedDeposit(c,t.id,receivedOn,t.start_date),one(c,datedOwners,property.id,receivedOn),
  one(c,`SELECT (${applied}) AS applied,(${unlinked}) AS unlinked,EXISTS(${overLaterObligation}) AS over_later`,
   t.id,receivedOn,t.id,t.id,receivedOn,amountCents),
  ruleSource(c,property.id,receivedOn)
 ])
 insist(bank?.id===bankId,'deposit_bank','Use the property’s primary designated deposit account.',409)
 insist(obligation&&obligation.amountCents>0,'deposit_obligation','The receipt date needs one effective, approved signed deposit obligation with an amount.',409)
 insist(totals?.unlinked===0,'deposit_review','Review prior deposit journal activity before applying new installments.',409)
 insist(totals.applied+amountCents<=obligation.amountCents&&!totals.over_later,
  'deposit_limit','The installment exceeds a signed deposit obligation on this or a later receipt date.',409)
 insist(owners,'deposit_beneficiary','Record the property’s ownership on the receipt date first.',409)
 const shares=await all(c,'SELECT owner_id,share_bp FROM tt_ownership_shares WHERE set_id=? ORDER BY position',owners.id)
 insist(shares.reduce((sum,s)=>sum+s.share_bp,0)===10000,'deposit_beneficiary','Record the complete property ownership shares first.',409)

 const receipt={id:id(),tenancy_id:t.id,property_id:property.id,received_on:receivedOn}
 await commit(c,[
   tenancyGuard(c,t),
   guard(c,'EXISTS(SELECT 1 FROM tt_units WHERE id=? AND property_id=?)',t.unit_id,property.id),
   signedDepositGuard(c,t.id,obligation.termDay,obligation.versionId),
   guard(c,`(${datedOwners})=?`,property.id,receivedOn,owners.id),
   guard(c,`(${applied})+?<=? AND (${unlinked})=0 AND NOT EXISTS(${overLaterObligation})
    AND NOT EXISTS(SELECT 1 FROM tt_deposit_receipts WHERE bank_id=? AND reference_hash=?)`,
    t.id,receivedOn,amountCents,obligation.amountCents,t.id,t.id,receivedOn,amountCents,bankId,referenceHash),
   sql(c,`INSERT INTO tt_deposit_receipts(id,tenancy_id,property_id,bank_id,reference_hash,received_on,amount_cents,lease_version_id,obligation_index,obligation_cents,rule_snapshot,rule_revision,recorded_by,recorded_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,receipt.id,t.id,property.id,bankId,referenceHash,receivedOn,amountCents,obligation.versionId,obligation.index,obligation.amountCents,rules.snapshot,rules.revision,c.actor.id,c.now),
   ...split(amountCents,shares).filter(s=>s.cents>0).map(s=>depositReceiptPosting(c,receipt,s.ownerId,s.cents,reference)),
   guard(c,`NOT EXISTS(SELECT 1 FROM tt_journal j LEFT JOIN tt_trust_allocations a ON a.journal_id=j.id
    WHERE j.source_kind='deposit_receipt' AND j.source_id=? AND a.bank_id IS NOT ?)`,receipt.id,bankId),
 ],DEPOSIT_RECORD,receipt.id)
 return {id:receipt.id,tenancyId:t.id,replayed:false,notice:'Security deposit recorded. The receipt is available in the resident portal.'}
}

// No owner's recorded deposit liability for the tenancy may go below zero: a released deposit is corrected at its own source first.
const released=`SELECT 1 FROM tt_journal j WHERE j.source_kind='deposit_receipt' AND j.source_id=?
 AND (SELECT COALESCE(SUM(l.credit_cents-l.debit_cents),0) FROM tt_journal_lines l WHERE l.tenancy_id=j.tenancy_id AND l.owner_key=j.owner_key
  AND l.fund='deposit' AND l.account='deposit_liability') < json_extract(j.lines,'$[1].credit')`

export async function reverseDeposit(c:Context,p:Row) {
 allow(c,DEPOSIT_REVERSE)
 insist(!c.actor.credential&&!c.agentDoor,'forbidden','A signed-in staff member reverses a recorded receipt.',403)
 const r=await one(c,'SELECT * FROM tt_deposit_receipts WHERE id=?',text(p.receiptId,'Deposit receipt',100))
 insist(r,'not_found','Deposit receipt not found.',404)
 const t=await tenancy(c,r.tenancy_id)
 const property=await journalProperty(c,r.property_id)
 const day=date(p.day,'Reversal date'),reference=text(p.reference,'Reversal reference',500),reason=text(p.reason,'Reason for the reversal',1000)
 insist(day>=r.received_on&&day<=localDate(c.now,property.time_zone),'invalid_date','Reverse on or after the date received and no later than today at the property.')
 const replay=async()=>{
  const x=await one(c,'SELECT id,day,reference,reason FROM tt_deposit_receipt_reversals WHERE receipt_id=?',r.id)
  if(!x)return
  insist(x.day===day&&x.reference===reference&&x.reason===reason,'already_reversed','This deposit receipt was already reversed.',409)
  return {id:x.id,receiptId:r.id,tenancyId:t.id,replayed:true,notice:'This deposit receipt was already reversed.'}
 }
 const previous=await replay()
 if(previous)return previous
 insist(!await one(c,released,r.id),'deposit_released','Part of this deposit was already released. Correct that release before reversing the receipt.',409)
 const reversal=id()
 try{
  await commit(c,[
   tenancyGuard(c,t),
   guard(c,`NOT EXISTS(${released})`,r.id),
   sql(c,'INSERT INTO tt_deposit_receipt_reversals(id,receipt_id,day,reference,reason,recorded_by,recorded_at) VALUES(?,?,?,?,?,?,?)',
    reversal,r.id,day,reference,reason,c.actor.id,c.now),
   guard(c,`(SELECT COUNT(*) FROM tt_journal WHERE source_kind='deposit_receipt_reversal' AND source_id=?)
    =(SELECT COUNT(*) FROM tt_journal WHERE source_kind='deposit_receipt' AND source_id=?)`,reversal,r.id),
  ],DEPOSIT_REVERSE,r.id)
 }catch(error){
  // A concurrent identical retry may commit first.
  const recorded=await replay()
  if(recorded)return recorded
  throw error
 }
 return {id:reversal,receiptId:r.id,tenancyId:t.id,replayed:false,notice:'Deposit receipt reversed for each owner, the deposit account and the resident. The original receipt remains unchanged.'}
}

function depositBalance(obligationCents:number|null,receipts:Row[]){
 const appliedCents=receipts.filter(r=>!r.reversedOn).reduce((sum,r)=>sum+r.amountCents,0)
 return {obligationCents,remainingCents:obligationCents===null?null:Math.max(0,obligationCents-appliedCents),appliedCents}
}

export async function residentDepositSummary(c:Context,tenancyId:string,today:string,starts:string,currency:string) {
 const [obligation,rows]=await Promise.all([
  currency==='USD'?signedDeposit(c,tenancyId,today,starts):null,
  all(c,`SELECT r.id,r.received_on AS date,r.amount_cents AS amountCents,x.day AS reversedOn FROM tt_deposit_receipts r
   LEFT JOIN tt_deposit_receipt_reversals x ON x.receipt_id=r.id
   WHERE r.tenancy_id=? ORDER BY r.received_on,r.recorded_at,r.id`,tenancyId)
 ])
 return {
  ...depositBalance(obligation?.amountCents??null,rows),
  receipts:rows.map(r=>({...r,url:'/portal/deposit-receipt?'+new URLSearchParams({tenancyId,id:r.id})}))
 }
}

export async function depositData(c:Context,value:unknown) {
 allow(c,'reports.read')
 insist(!c.actor.credential,'forbidden','A staff session is required to read deposits.',403)
 const t=await tenancy(c,value)
 const unit=t.unit_id?await one(c,'SELECT property_id FROM tt_units WHERE id=?',t.unit_id):null
 const property=unit?await journalProperty(c,unit.property_id):null
 const today=localDate(c.now,property?.time_zone??t.time_zone)
 const supported=shown(t)==='USD'
 const [obligation,bank,totals,receipts]=await Promise.all([
  supported?signedDeposit(c,t.id,today,t.start_date):null,
  property?primaryDepositBank(c,property.id):null,
  one(c,`SELECT (${unlinked}) AS unlinked,
   (SELECT COALESCE(SUM(credit_cents-debit_cents),0) FROM tt_journal_lines
    WHERE tenancy_id=? AND fund='deposit' AND account='deposit_liability') AS held`,t.id,t.id),
  all(c,`SELECT r.id,r.received_on AS date,r.amount_cents AS amountCents,r.lease_version_id AS leaseVersionId,
   r.obligation_cents AS obligationCents,r.rule_snapshot AS ruleSnapshot,r.rule_revision AS ruleRevision,json_extract(v.payload,'$.obligations['||r.obligation_index||'].sourceClause') AS sourceClause,
   a.name AS bankName,a.last4,(SELECT reference FROM tt_journal WHERE source_kind='deposit_receipt' AND source_id=r.id ORDER BY id LIMIT 1) AS reference,
   x.day AS reversedOn,x.reference AS reversalReference,x.reason AS reversalReason
   FROM tt_deposit_receipts r JOIN tt_operating_accounts a ON a.id=r.bank_id
   LEFT JOIN tt_deposit_receipt_reversals x ON x.receipt_id=r.id
   LEFT JOIN tt_lease_versions v ON v.id=r.lease_version_id
   WHERE r.tenancy_id=? ORDER BY r.received_on,r.recorded_at,r.id`,t.id)
 ])
 return {...depositBalance(obligation?.amountCents??null,receipts),
  receipts:receipts.map(({ruleSnapshot,...r})=>({...r,ruleSource:JSON.parse(ruleSnapshot)})),
  bank,propertyId:property?.id??null,today,supported,liabilityCents:totals!.held,unlinkedCents:totals!.unlinked,
  mayRecord:supported&&can(c,DEPOSIT_RECORD)&&totals!.unlinked===0,mayReverse:supported&&can(c,DEPOSIT_REVERSE)}
}

export async function residentDepositReceipt(c:Context,grant:Row,value:unknown) {
 insist(grant.access==='resident','not_found','Deposit receipt not found.',404)
 const receipt=await one(c,`SELECT r.id,r.received_on AS date,r.amount_cents AS amountCents,x.day AS reversedOn,t.address,t.tenant_name AS resident
  FROM tt_deposit_receipts r JOIN tt_tenancies t ON t.id=r.tenancy_id
  LEFT JOIN tt_deposit_receipt_reversals x ON x.receipt_id=r.id
  WHERE r.id=? AND r.tenancy_id=? AND t.erased_at IS NULL`,text(value,'Receipt',100),grant.tenancy_id)
 insist(receipt,'not_found','Deposit receipt not found.',404)
 c.tenancyId=grant.tenancy_id
 return receipt
}
