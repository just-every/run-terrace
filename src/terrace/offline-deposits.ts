import {all,can,guard,id,insist,one,sql,tenancy,tenancyGuard,text,type Context,type Row} from './core'
import {event,receipt} from './payment-admission'
import {redactSensitive} from './sensitive-metadata'
import {localDate} from './zones'

const deposits = `
 SELECT p.id,p.tenancy_id,p.version,p.state,p.method,p.amount_cents,p.received_date,p.reference,
        d.instrument_number,cleared.bank_id AS cleared_bank,settled.on_day AS cleared_on,
        returned.match_id AS returned_match
 FROM tt_offline_deposits d JOIN tt_payments p ON p.id=d.payment_id
 JOIN tt_tenancies t ON t.id=p.tenancy_id JOIN tt_units u ON u.id=t.unit_id
 LEFT JOIN tt_offline_deposit_outcomes co ON co.payment_id=p.id AND co.outcome='cleared'
 LEFT JOIN tt_reconcile_matches cleared ON cleared.id=co.match_id
 LEFT JOIN tt_payment_events settled ON settled.payment_id=p.id AND settled.state='settled'
 LEFT JOIN tt_offline_deposit_outcomes returned ON returned.payment_id=p.id AND returned.outcome='returned'
 WHERE t.erased_at IS NULL`
const mapped = `EXISTS(
 SELECT 1 FROM tt_trust_mappings m JOIN tt_operating_accounts b ON b.id=m.bank_id
 WHERE m.property_id=u.property_id AND m.fund='operating' AND m.is_primary=1 AND b.purpose='rent_trust' AND m.bank_id=?
)`
const outcomeOf = (p:Row) => p.state==='pending'?'cleared':p.state==='settled'&&p.cleared_bank&&!p.returned_match?'returned':null
const commandFor = (outcome:string) => outcome==='cleared'?'reconcile.deposit.clear':'reconcile.deposit.return'
const earliest = (p:Row) => p.cleared_on??p.received_date
const lineFits = (p:Row,line:Row,outcome:string) =>
 (line.checkNumber||line.traceNumber)===p.instrument_number &&
 line.amountCents===(outcome==='cleared'?p.amount_cents:-p.amount_cents) && line.day>=earliest(p)

export async function depositCandidates(c:Context,s:Row,lines:Row[]){
 if(c.actor.credential||(!can(c,'reconcile.deposit.clear')&&!can(c,'reconcile.deposit.return')))return {}
 const rows=await all(c,`${deposits} AND p.received_date<=? AND (
   (p.state='pending' AND ${mapped}) OR (cleared.bank_id=? AND returned.match_id IS NULL)
 ) ORDER BY p.received_date,p.id`,s.to_day,s.bank_id,s.bank_id)
 const eligible:Row[]=rows.flatMap(p=>{
  const outcome=outcomeOf(p)
  return outcome&&can(c,commandFor(outcome))?[{...p,outcome}]:[]
 })
 return Object.fromEntries(lines.filter(l=>!l.match).flatMap(line=>{
  const candidates=eligible.filter(p=>lineFits(p,line,p.outcome))
  return candidates.length?[[line.key,candidates.map(p=>({
   id:p.id,version:p.version,reference:p.reference,instrumentNumber:p.instrument_number,method:p.method,outcome:p.outcome,
  }))]]:[]
 }))
}

export async function prepareDepositOutcome(c:Context,command:string,p:Row,s:Row,line:Row){
 insist(!c.actor.credential,'forbidden','Only signed-in staff can record bank outcomes.',403)
 const deposit=await one(c,`${deposits} AND p.id=?`,text(p.paymentId,'Paper deposit',100))
 insist(deposit,'not_found','Paper deposit not found.',404)
 const t=await tenancy(c,deposit.tenancy_id)
 const outcome=outcomeOf(deposit)
 insist(outcome&&commandFor(outcome)===command&&Number(p.version)===deposit.version,'payment_state','Reload the deposit and review its current outcome.',409)
 const clearing=outcome==='cleared',day=line.day
 const accountFits=clearing
  ? await one(c,`SELECT 1 FROM tt_units u WHERE u.id=? AND ${mapped}`,t.unit_id,s.bank_id)
  : deposit.cleared_bank===s.bank_id
 insist(accountFits,'deposit_bank','Use the designated rent bank account for this deposit and its return.',409)
 insist(lineFits(deposit,line,outcome)&&day<=localDate(c.now,t.time_zone),'deposit_evidence','The bank line must match the instrument number, signed amount and eligible posting date.',409)
 const reference=text(p.reference,'Reviewed bank evidence reference',500),matchId=id()
 const allocations=await all(c,'SELECT charge_id AS chargeId,amount_cents AS amountCents,receipt_id AS receiptId FROM tt_payment_allocations WHERE payment_id=?',deposit.id)
 // The original settlement remains posted. Only the deposit outcome marks a return.
 const writes=[
  tenancyGuard(c,t),
  guard(c,'EXISTS(SELECT 1 FROM tt_payments WHERE id=? AND version=? AND state=?)',deposit.id,deposit.version,deposit.state),
  sql(c,"UPDATE tt_payments SET state='settled',version=version+1 WHERE id=?",deposit.id),
  sql(c,'INSERT INTO tt_reconcile_matches(id,statement_id,bank_id,bank_key,method,reference,recorded_by,recorded_at) VALUES(?,?,?,?,?,?,?,?)',
   matchId,s.id,s.bank_id,line.key,clearing?'deposit_clear':'deposit_return',reference,c.actor.id,c.now),
  sql(c,'INSERT INTO tt_offline_deposit_outcomes(payment_id,outcome,match_id) VALUES(?,?,?)',deposit.id,outcome,matchId),
  event(c,deposit.id,clearing?'settled':'returned',reference,day),
 ]
 for(const a of allocations){
  // The legacy receipt column groups money orders under other. The deposit retains the exact instrument.
  if(clearing)writes.push(receipt(c,{id:deposit.id,method:deposit.method==='money_order'?'other':deposit.method},a,day,t.currency))
  else writes.push(sql(c,'INSERT INTO tt_receipt_reversals(id,receipt_id,day,reference,reason,recorded_by,recorded_at) VALUES(?,?,?,?,?,?,?)',
   id(),a.receiptId,day,reference,'Bank returned paper rent deposit',c.actor.id,c.now))
 }
 // The native ledger and trust triggers post the cash sources before they are matched.
 const sourceId=clearing?'a.receipt_id':'(SELECT r.id FROM tt_receipt_reversals r WHERE r.receipt_id=a.receipt_id)'
 writes.push(
  sql(c,`INSERT INTO tt_reconcile_sources(match_id,bank_id,source_key)
   SELECT ?,?,'journal:'||j.id FROM tt_payment_allocations a JOIN tt_journal j ON j.source_id=${sourceId}
   JOIN tt_trust_allocations tr ON tr.journal_id=j.id AND tr.bank_id=?
   WHERE a.payment_id=? AND j.source_kind=?`,matchId,s.bank_id,s.bank_id,deposit.id,clearing?'receipt':'receipt_reversal'),
  guard(c,`(SELECT COALESCE(SUM(t.amount_cents),0) FROM tt_reconcile_sources r JOIN tt_trust_cash t
   ON t.bank_id=r.bank_id AND t.source_kind||':'||t.source_id=r.source_key WHERE r.match_id=?)=?`,matchId,line.amountCents),
 )
 c.source=redactSensitive(reference)
 return {writes,id:deposit.id,tenancyId:t.id,state:outcome,notice:clearing
  ?'Bank clearance matched. Rent receipts posted.'
  :'Bank return matched. The original receipts and the restored rent balance are recorded.'}
}

export const paperReceipt=(c:Context,receiptId:string)=>one(c,
 'SELECT 1 FROM tt_payment_allocations a JOIN tt_offline_deposits d ON d.payment_id=a.payment_id WHERE a.receipt_id=?',receiptId)
