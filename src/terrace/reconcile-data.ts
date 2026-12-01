import {all,allow,can,guard,insist,one,reachesPortfolio,sha256,sql,text,type Context,type Row} from './core'
export const epoch=async(c:Context)=>(await one(c,'SELECT version FROM tt_reconcile_clock WHERE id=1'))!.version as number
export const epochGuard=(c:Context,version:number)=>guard(c,'(SELECT version FROM tt_reconcile_clock WHERE id=1)=?',version)
export async function banks(c:Context){
 allow(c,'reconcile.read')
 const rows=await all(c,'SELECT id,name,purpose FROM tt_operating_accounts ORDER BY name,id'),maps=await all(c,'SELECT m.bank_id,p.portfolio_id FROM tt_trust_mappings m JOIN tt_properties p ON p.id=m.property_id')
 return rows.filter(b=>maps.some(m=>m.bank_id===b.id)&&maps.filter(m=>m.bank_id===b.id).every(m=>reachesPortfolio(c,m.portfolio_id)))
}
export async function bank(c:Context,value:unknown){const b=(await banks(c)).find(b=>b.id===text(value,'Bank account',100));insist(b,'not_found','Bank account not found.',404);return b}
export async function statement(c:Context,value:unknown){const s=await one(c,'SELECT id,bank_id,from_day,to_day,opening_cents,closing_cents,format,reference,fingerprint,lines,created_by,created_at FROM tt_reconcile_statements WHERE id=?',text(value,'Statement',100));insist(s,'not_found','Statement not found.',404);await bank(c,s.bank_id);return s}

export type PayoutSource = {key:string,kind:'receipt'|'refund'|'fee',amountCents:number}
type PayoutLink = {bankKey:string,bankCents:number,matchId:string|null,reference:string,linkedBy:string,linkedAt:string}
type PayoutWithdrawal = {reason:string,withdrawnBy:string,withdrawnAt:string}
export type Payout = {
 id:string,statementId:string,processor:string,reference:string,recordedBy:string,recordedAt:string,sources:PayoutSource[],link:PayoutLink|null,withdrawal:PayoutWithdrawal|null,
 grossCents:number,refundCents:number,feeCents:number,netCents:number,differenceCents:number|null
}
export const payoutIdentity=(c:Context,bankId:string,processor:string,reference:string)=>one(c,`
 SELECT p.id FROM tt_reconcile_all_payouts p LEFT JOIN tt_reconcile_payout_withdrawals w ON w.id=p.id
 WHERE p.bank_id=? AND p.processor=? AND p.payout_reference=? AND w.id IS NULL`,bankId,processor,reference)

async function processorPayouts(c:Context,bankId:string){
 const rows=await all(c,`SELECT p.*,s.to_day,x.source_key,x.kind,x.amount_cents,l.bank_key,l.bank_cents,l.match_id,
 l.reference AS link_reference,l.linked_by,l.linked_at,w.reason,w.withdrawn_by,w.withdrawn_at
 FROM tt_reconcile_all_payouts p JOIN tt_reconcile_statements s ON s.id=p.statement_id
 JOIN tt_reconcile_all_payout_sources x ON x.payout_id=p.id AND x.bank_id=p.bank_id
 LEFT JOIN tt_reconcile_all_payout_links l ON l.payout_id=p.id AND l.statement_id=p.statement_id
 LEFT JOIN tt_reconcile_payout_withdrawals w ON w.id=p.id
 WHERE p.bank_id=? ORDER BY s.to_day,p.recorded_at,p.id,x.source_key`,bankId)
 const payouts=new Map<string,Payout & {toDay:string}>()
 const sourceKeys=new Set<string>()
 for(const r of rows){
  const payout:Payout & {toDay:string}=payouts.get(r.id)??{
   id:r.id,statementId:r.statement_id,toDay:r.to_day,processor:r.processor,reference:r.payout_reference,recordedBy:r.recorded_by,recordedAt:r.recorded_at,
   sources:[],link:r.bank_key===null?null:{bankKey:r.bank_key,bankCents:r.bank_cents,matchId:r.match_id,reference:r.link_reference,linkedBy:r.linked_by,linkedAt:r.linked_at},
   withdrawal:r.reason===null?null:{reason:r.reason,withdrawnBy:r.withdrawn_by,withdrawnAt:r.withdrawn_at},
   grossCents:0,refundCents:0,feeCents:0,netCents:0,differenceCents:null
  }
  payout.sources.push({key:r.source_key,kind:r.kind,amountCents:r.amount_cents})
  if(!payout.withdrawal)sourceKeys.add(r.source_key)
  if(r.kind==='receipt')payout.grossCents+=r.amount_cents
  if(r.kind==='refund')payout.refundCents-=r.amount_cents
  if(r.kind==='fee')payout.feeCents-=r.amount_cents
  payout.netCents+=r.amount_cents
  payout.differenceCents=payout.link?payout.link.bankCents-payout.netCents:null
  payouts.set(r.id,payout)
 }
 return{payouts:[...payouts.values()],sourceKeys}
}

export function payoutRecordWrites(c:Context,s:Row,key:string,processor:string,reference:string,sources:PayoutSource[]){
 return [
  sql(c,'INSERT INTO tt_reconcile_payout_reviews(id,statement_id,bank_id,processor,payout_reference,recorded_by,recorded_at) VALUES(?,?,?,?,?,?,?)',key,s.id,s.bank_id,processor,reference,c.actor.id,c.now),
  sql(c,`INSERT INTO tt_reconcile_payout_review_sources(payout_id,bank_id,source_key,kind,amount_cents)
   SELECT ?,?,json_extract(value,'$.key'),json_extract(value,'$.kind'),json_extract(value,'$.amountCents') FROM json_each(?)`,key,s.bank_id,JSON.stringify(sources))
 ]
}
export function payoutLinkWrite(c:Context,s:Row,payoutId:string,line:Row,matchId:string|null,reference:string){
 return sql(c,`INSERT INTO tt_reconcile_payout_review_links(payout_id,legacy_payout_id,review_id,statement_id,bank_key,bank_cents,match_id,reference,linked_by,linked_at)
  SELECT id,CASE WHEN legacy=1 THEN id END,CASE WHEN legacy=0 THEN id END,statement_id,?,?,?,?,?,?
  FROM tt_reconcile_all_payouts WHERE id=? AND statement_id=?`,line.key,line.amountCents,matchId,reference,c.actor.id,c.now,payoutId,s.id)
}
export function payoutWithdrawalWrite(c:Context,payoutId:string,reason:string){
 return sql(c,`INSERT INTO tt_reconcile_payout_withdrawals(id,legacy_payout_id,review_id,reason,withdrawn_by,withdrawn_at)
  SELECT id,CASE WHEN legacy=1 THEN id END,CASE WHEN legacy=0 THEN id END,?,?,?
  FROM tt_reconcile_all_payouts WHERE id=?`,reason,c.actor.id,c.now,payoutId)
}
export function bankMatchWrites(c:Context,s:Row,line:Row,matchId:string,method:string,reference:string,keys:string[]){
 return [
  sql(c,'INSERT INTO tt_reconcile_matches(id,statement_id,bank_id,bank_key,method,reference,recorded_by,recorded_at) VALUES(?,?,?,?,?,?,?,?)',matchId,s.id,s.bank_id,line.key,method,reference,c.actor.id,c.now),
  sql(c,'INSERT INTO tt_reconcile_sources(match_id,bank_id,source_key) SELECT ?,?,value FROM json_each(?)',matchId,s.bank_id,JSON.stringify(keys))
 ]
}

export async function reconciliation(c:Context,s:Row){
 const [cash,matches,outstanding,unassigned,signoffs,processor]=await Promise.all([
  all(c,"SELECT t.*,COALESCE(j.reference,r.bank_reference,'') AS reference FROM tt_trust_cash t LEFT JOIN tt_journal j ON t.source_kind='journal' AND j.id=t.source_id LEFT JOIN tt_trust_recordings r ON t.source_kind='transfer' AND r.transfer_id=t.source_id WHERE t.bank_id=? AND t.day<=? ORDER BY t.day,t.source_kind,t.source_id,t.property_id,t.owner_key",s.bank_id,s.to_day),
  all(c,'SELECT m.*,x.source_key,s.to_day FROM tt_reconcile_matches m JOIN tt_reconcile_sources x ON x.match_id=m.id JOIN tt_reconcile_statements s ON s.id=m.statement_id WHERE m.bank_id=? ORDER BY m.id,x.source_key',s.bank_id),
  all(c,'SELECT * FROM tt_reconcile_outstanding WHERE statement_id=? ORDER BY source_key',s.id),
  all(c,"SELECT j.id FROM tt_journal j WHERE j.day<=? AND EXISTS(SELECT 1 FROM tt_trust_mappings m WHERE m.bank_id=? AND m.property_id=j.property_id AND m.fund=j.fund) AND EXISTS(SELECT 1 FROM tt_journal_lines l JOIN tt_gl_chart g ON g.code=l.account WHERE l.id=j.id AND g.cash=1) AND NOT EXISTS(SELECT 1 FROM tt_trust_allocations a WHERE a.journal_id=j.id) ORDER BY j.id",s.to_day,s.bank_id),
  all(c,'SELECT id,fingerprint,signed_by,signed_at FROM tt_reconcile_signoffs WHERE statement_id=? ORDER BY signed_at,id',s.id),
  processorPayouts(c,s.bank_id)
 ])
 const grouped=new Map<string,Row>(),beneficiaries=new Map<string,Row>()
 for(const r of cash){const key=r.source_kind+':'+r.source_id,g=grouped.get(key)??{key,day:r.day,reference:r.reference,amountCents:0};g.amountCents+=r.amount_cents;grouped.set(key,g);const k=[r.property_id,r.owner_key,r.fund].join(':');const b=beneficiaries.get(k)??{propertyId:r.property_id,ownerId:r.owner_key,fund:r.fund,cents:0};b.cents+=r.amount_cents;beneficiaries.set(k,b)}
 const matchedSourceKeys=new Set(matches.filter(m=>m.to_day<=s.to_day).map(m=>m.source_key))
 const sources:Row[]=[...grouped.values()].map(x=>({...x,matched:matchedSourceKeys.has(x.key),outstanding:outstanding.find(o=>o.source_key===x.key)??null}))
 const lines:Row[]=JSON.parse(s.lines).map((l:Row)=>({...l,match:matches.find(m=>m.bank_key===l.key&&m.statement_id===s.id)??null}))
 const pending=sources.filter(x=>!x.matched),unresolved=pending.filter(x=>!x.outstanding),unmatched=lines.filter(l=>!l.match)
 const bookCents=cash.reduce((n,r)=>n+r.amount_cents,0),outstandingCents=pending.filter(x=>x.outstanding).reduce((n,r)=>n+r.amountCents,0),adjustedBookCents=bookCents-outstandingCents,beneficiaryCents=[...beneficiaries.values()].reduce((n,r)=>n+r.cents,0)
 const differenceCents=s.closing_cents-adjustedBookCents,statementDifferenceCents=s.closing_cents-s.opening_cents-lines.reduce((n,l)=>n+l.amountCents,0)
 const isOpen=(p:Payout)=>!p.withdrawal&&!p.link?.matchId
 const payouts=processor.payouts.filter(p=>p.statementId===s.id||(p.toDay<=s.to_day&&isOpen(p)))
 const openPayoutCount=payouts.filter(isOpen).length
 // Preserve the fingerprint of previously signed statements without payout evidence.
 // Preserve the fingerprint of a matched payout signed before withdrawal support.
 const payoutEvidence=payouts.map(({withdrawal,...evidence})=>withdrawal?{...evidence,withdrawal}:evidence)
 const snapshot={statementId:s.id,statementFingerprint:s.fingerprint,lines,sources,beneficiaries:[...beneficiaries.values()],unassigned,bookCents,outstandingCents,adjustedBookCents,beneficiaryCents,bankCents:s.closing_cents,adjustedBankCents:s.closing_cents+outstandingCents,differenceCents,statementDifferenceCents,...(payoutEvidence.length?{payouts:payoutEvidence}:{})}
 const fingerprint=await sha256(new TextEncoder().encode(JSON.stringify(snapshot))),clean=!differenceCents&&!statementDifferenceCents&&bookCents===beneficiaryCents&&!unmatched.length&&!unresolved.length&&!unassigned.length&&!openPayoutCount
 return{...snapshot,payouts,openPayoutCount,payoutSourceKeys:[...processor.sourceKeys],bankMatchedSourceKeys:[...new Set(matches.map(m=>m.source_key))],fingerprint,clean,unmatchedCount:unmatched.length,unresolvedCount:unresolved.length,signoffs,currentSignoff:clean?signoffs.find(x=>x.fingerprint===fingerprint)??null:null}
}
export async function reconcileData(c:Context,p:Row={}){
 const accounts=await banks(c),ids=new Set(accounts.map(b=>b.id)),statements=(await all(c,'SELECT id,bank_id,from_day,to_day,reference FROM tt_reconcile_statements ORDER BY to_day DESC,id')).filter(s=>ids.has(s.bank_id))
 const selected=p.statementId?await statement(c,p.statementId):null
 return{accounts,statements,selected: selected?{...selected,...await reconciliation(c,selected)}:null,mayImport:can(c,'reconcile.import'),mayMatch:can(c,'reconcile.match'),mayRecordPayout:can(c,'reconcile.payout.record'),mayMatchPayout:can(c,'reconcile.payout.match'),mayWithdrawPayout:can(c,'reconcile.payout.withdraw'),maySignoff:can(c,'reconcile.signoff')}
}
export async function requireBankSignoffs(c:Context,month:string){
 const version=await epoch(c),accounts=await banks(c),to=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10)
 for(const a of accounts){const s=await one(c,'SELECT * FROM tt_reconcile_statements WHERE bank_id=? AND from_day=? AND to_day=?',a.id,month+'-01',to);insist(s,'bank_reconciliation','Every designated account needs a complete monthly bank reconciliation.',409);insist((await reconciliation(c,s)).currentSignoff,'bank_reconciliation','Bank exceptions or changed books require a fresh balanced sign-off.',409)}
 return epochGuard(c,version)
}
