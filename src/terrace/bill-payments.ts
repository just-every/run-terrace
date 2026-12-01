import { all, cents, commit, date, Fault, guard, id, insist, one, sql, text, type Context, type Row } from './core'
import { billGuard } from './bills-input'
import { localDate } from './zones'

export const ACTIVE_BILL_SETTLEMENT = `SELECT 1 FROM tt_bill_payment_events s
 WHERE s.bill_id=b.id AND s.version=b.version AND s.settlement_id IS NULL
 AND NOT EXISTS(SELECT 1 FROM tt_bill_payment_events r WHERE r.settlement_id=s.id)`
const active = `SELECT 1 FROM tt_bills b WHERE b.id=? AND b.version=? AND EXISTS(${ACTIVE_BILL_SETTLEMENT})`

export async function requireOpenPayable(c: Context,b: Row) {
 insist(!await one(c,active,b.id,b.version),'bill_settled','Record a return before revising a settled bill.',409)
 return guard(c,`NOT EXISTS(${active})`,b.id,b.version)
}

export function paymentStatus(events: Row[]) {
 const returned=new Set(events.map(e=>e.settlement_id))
 const settlement=events.find(e=>!e.settlement_id&&!returned.has(e.id))
 const state=settlement?'settled':events.length?'returned':'open'
 return {state,settlementId:settlement?.id??null}
}

const journalColumns='id,day,property_id,owner_key,vendor_id,fund,source_kind,source_id,reference,lines'
// Keep the original owner's exact property allocation, even after an ownership change.
const allocations=`FROM tt_bill_expenses x JOIN tt_journal j ON j.source_kind='bill' AND j.source_id=x.id
 WHERE x.bill_id=? AND x.version=? AND x.amount_cents>0`

export async function recordBillPayment(c: Context,command: string,b: Row,p: Row) {
 insist(b.state==='payable'&&await one(c,'SELECT 1 FROM tt_bill_approvals WHERE bill_id=? AND version=? AND sha256=?',b.id,b.version,b.sha256),
  'bill_state','Approve the current bill revision before recording bank evidence.',409)
 const settlementId=command==='bill.return'?text(p.settlementId,'Original settlement',100):null
 const day=date(p.day,'Bank posting date'),bankReference=text(p.bankReference,'Bank transaction reference',120),amount=cents(p.amount)
 insist(/^[A-Za-z0-9][A-Za-z0-9 ._:/-]*$/.test(bankReference),'bank_reference','Enter the bank’s transaction identifier using letters, digits, spaces, periods, underscores, colons, slashes or hyphens.')
 const properties=await all(c,'SELECT id,time_zone FROM tt_properties')
 insist(day>=b.day&&b.parsed.allocations.every((a:Row)=>day<=localDate(c.now,properties.find(x=>x.id===a.propertyId)!.time_zone)),
  'invalid_date','Use a bank posting date on or after the invoice date and no later than today at any allocated property.')
 insist(amount===b.parsed.totalCents,'bill_payment_amount','The bank amount must match the full approved bill in USD.',409)

 const replay=async()=>{
  const event=await one(c,'SELECT * FROM tt_bill_payment_events WHERE bank_reference=?',bankReference)
  if(!event)return
  insist(event.bill_id===b.id&&event.version===b.version&&event.settlement_id===settlementId&&event.day===day&&event.amount_cents===amount,
   'bank_reference_used','This bank transaction reference is already recorded.',409)
  return {id:event.id,billId:b.id,version:b.version,replayed:true,notice:'This bank evidence is already recorded.'}
 }
 const previous=await replay()
 if(previous)return previous

 const key=id(),writes=[
  billGuard(c,b),
  guard(c,'NOT EXISTS(SELECT 1 FROM tt_bill_payment_events WHERE bank_reference=?)',bankReference),
  sql(c,'INSERT INTO tt_bill_payment_events(id,bill_id,version,settlement_id,day,bank_reference,amount_cents,recorded_by,recorded_at) VALUES(?,?,?,?,?,?,?,?,?)',
   key,b.id,b.version,settlementId,day,bankReference,amount,c.actor.id,c.now)
 ]
 if(settlementId){
  const original=await one(c,'SELECT day FROM tt_bill_payment_events WHERE id=? AND bill_id=? AND version=? AND settlement_id IS NULL',settlementId,b.id,b.version)
  insist(original,'not_found','Settlement not found for this bill revision.',404)
  insist(day>=original.day,'invalid_date','Use a return date on or after the original settlement.')
  if(await one(c,'SELECT 1 FROM tt_bill_payment_events WHERE settlement_id=?',settlementId)){
   const recorded=await replay()
   if(recorded)return recorded
   insist(false,'bill_already_returned','This settlement already has a return.',409)
  }
  writes.unshift(guard(c,'NOT EXISTS(SELECT 1 FROM tt_bill_payment_events WHERE settlement_id=?)',settlementId))
  writes.push(sql(c,`INSERT INTO tt_journal(${journalColumns},reversal_of,recorded_by,recorded_at)
   SELECT ?||':'||x.id,?,j.property_id,j.owner_key,j.vendor_id,j.fund,'bill_return',?||':'||x.id,?,
    (SELECT json_group_array(json_object('account',json_extract(value,'$.account'),'debit',json_extract(value,'$.credit'),'credit',json_extract(value,'$.debit'))) FROM json_each(j.lines)),
    j.id,?,?
   FROM tt_bill_expenses x JOIN tt_journal j ON j.id=?||':'||x.id AND j.source_kind='bill_settlement'
   WHERE x.bill_id=? AND x.version=?`,key,day,key,b.id,c.actor.id,c.now,settlementId,b.id,b.version))
 }else{
  if(await one(c,active,b.id,b.version)){
   const recorded=await replay()
   if(recorded)return recorded
   insist(false,'bill_settled','This bill already has an outstanding settlement.',409)
  }
  const latest=await one(c,'SELECT MAX(day) AS day FROM tt_bill_payment_events WHERE bill_id=? AND version=?',b.id,b.version)
  insist(!latest?.day||day>=latest.day,'invalid_date','Use a settlement date on or after the last return.')
  writes.unshift(guard(c,`NOT EXISTS(${active}) AND NOT EXISTS(SELECT 1 FROM tt_bill_payment_events WHERE bill_id=? AND version=? AND day>?)`,b.id,b.version,b.id,b.version,day))
  writes.push(sql(c,`INSERT INTO tt_journal(${journalColumns},recorded_by,recorded_at)
   SELECT ?||':'||x.id,?,j.property_id,j.owner_key,j.vendor_id,j.fund,'bill_settlement',?||':'||x.id,?,
    json_array(json_object('account','payable','debit',x.amount_cents,'credit',0),json_object('account','cash','debit',0,'credit',x.amount_cents)),?,?
   ${allocations}`,key,day,key,b.id,c.actor.id,c.now,b.id,b.version))
 }
 // Both the evidence and the full set of postings must commit.
 writes.push(guard(c,`(SELECT COALESCE(SUM(debit_cents),0) FROM tt_journal_lines
  WHERE source_id GLOB ? AND source_kind=? AND account=?)=?`,key+':*',settlementId?'bill_return':'bill_settlement',settlementId?'cash':'payable',amount))
 try { await commit(c,writes,command,b.id) }
 catch(error) {
  if(error instanceof Fault&&error.code==='conflict'){
   const recorded=await replay()
   if(recorded)return recorded
  }
  throw error
 }
 return {id:key,billId:b.id,version:b.version,notice:settlementId?'Return recorded. The original payable is open again.':'External settlement recorded. The payable is settled.'}
}
