import {all,allow,commit,date,guard,id,insist,one,sha256,sql,text,type Context,type Row} from './core'
import {bank,bankMatchWrites,epoch,epochGuard,payoutIdentity,payoutLinkWrite,payoutRecordWrites,payoutWithdrawalWrite,reconciliation,statement,type PayoutSource} from './reconcile-data'
import {bankLines,signedCents} from './reconcile-import'
const sourceKeys=(value:unknown):unknown[]=>Array.isArray(value)?value:String(value??'').split(/[\n,]+/).map(x=>x.trim()).filter(Boolean)
export const RECONCILE_COMMANDS=['reconcile.import','reconcile.match','reconcile.outstanding','reconcile.signoff','reconcile.payout.record','reconcile.payout.match','reconcile.payout.withdraw']
export async function reconcileCommand(c:Context,command:string,p:Row):Promise<Row|undefined>{
 if(!RECONCILE_COMMANDS.includes(command))return
 allow(c,command)
 const version=await epoch(c)
 if(command==='reconcile.import'){
  const account=await bank(c,p.bankId),from=date(p.from),to=date(p.to),format=String(p.format),opening=signedCents(p.opening),closing=signedCents(p.closing)
  insist(from<=to&&to<c.now.slice(0,10),'statement_dates','Import a completed statement ending before today.')
  insist(p.reviewed===true||p.reviewed==='on','statement_review','Review the account, dates, balances and every extracted line before importing.')
  insist(p.file instanceof File&&p.file.size>0&&p.file.size<=5*1024*1024,'statement_file','Choose a bank file up to 5 MB.')
  const original=new Uint8Array(await p.file.arrayBuffer()),source=new TextDecoder().decode(original)
  if(format==='pdf')insist(source.startsWith('%PDF-')&&!/\/JavaScript|\/JS\b|\/Launch|\/EmbeddedFile/i.test(source),'statement_pdf','Choose a plain PDF without active content. This static check is not a malware verdict.')
  const lines=bankLines(format,source,String(p.lines??''),from,to,closing),fingerprint=await sha256(original),key=id()
  const prior=await one(c,'SELECT id,from_day,to_day,opening_cents,closing_cents,lines FROM tt_reconcile_statements WHERE bank_id=? AND fingerprint=?',account.id,fingerprint)
  if(prior){insist(prior.from_day===from&&prior.to_day===to&&prior.opening_cents===opening&&prior.closing_cents===closing&&prior.lines===JSON.stringify(lines),'statement_changed','These original bytes were already imported with different reviewed terms.',409);return{statementId:prior.id,replayed:true,notice:'Existing reviewed statement. No duplicate imported.'}}
  insist(!await one(c,'SELECT id FROM tt_reconcile_statements WHERE bank_id=? AND from_day<=? AND to_day>=?',account.id,to,from),'statement_overlap','This account already has an overlapping statement. Preserve its evidence and resolve its exceptions.',409)
  const existing=await all(c,'SELECT lines FROM tt_reconcile_statements WHERE bank_id=?',account.id),keys=new Set(existing.flatMap(s=>JSON.parse(s.lines).map((l:Row)=>l.key)))
  insist(lines.every(l=>!keys.has(l.key)),'statement_duplicate','A bank transaction id is already in another statement.',409)
  await commit(c,[epochGuard(c,version),sql(c,'INSERT INTO tt_reconcile_statements(id,bank_id,from_day,to_day,opening_cents,closing_cents,format,reference,fingerprint,original,lines,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',key,account.id,from,to,opening,closing,format,text(p.reference,'Reviewed source reference',500),fingerprint,original,JSON.stringify(lines),c.actor.id,c.now)],command,key)
  return{statementId:key,notice:'Reviewed bank statement imported. Exceptions must be resolved before sign-off.'}
 }
 const s=await statement(c,p.statementId),d=await reconciliation(c,s)
 const closedQuery='SELECT 1 FROM tt_period_closes WHERE month>=? AND month<=? AND reopened_at IS NULL'
 const months=[s.from_day.slice(0,7),s.to_day.slice(0,7)]
 const ensureOpen=async()=>insist(!await one(c,closedQuery,...months),'period_closed','Reopen the accounting month before changing reconciliation.',409)
 const reserved=new Set(d.payoutSourceKeys)
 const alreadyMatched=new Set(d.bankMatchedSourceKeys)
 const linkedLine=(key:string)=>d.payouts.some(payout=>payout.statementId===s.id&&!payout.withdrawal&&payout.link?.bankKey===key)
 const writes=[epochGuard(c,version),guard(c,`NOT EXISTS(${closedQuery})`,...months)]
 if(command==='reconcile.payout.record'){
  const processor=text(p.processor,'Processor name',100).toLowerCase(),reference=text(p.payoutReference,'Processor payout reference',200)
  const selections=[
   ...sourceKeys(p.receiptSources).map(key=>({key,kind:'receipt' as const})),
   ...sourceKeys(p.refundSources).map(key=>({key,kind:'refund' as const})),
   ...sourceKeys(p.feeSources).map(key=>({key,kind:'fee' as const}))
  ]
  insist(selections.some(x=>x.kind==='receipt')&&selections.length<=2000&&new Set(selections.map(x=>x.key)).size===selections.length,
   'payout_sources','Choose at least one receipt and up to 2,000 distinct journal source keys.')
  const requested=new Map(selections.map(x=>[x.key,x.kind]))
  const prior=await payoutIdentity(c,s.bank_id,processor,reference)
  if(prior){
   const payout=d.payouts.find(x=>x.id===prior.id&&x.statementId===s.id)
   insist(payout&&payout.sources.length===requested.size&&payout.sources.every(x=>requested.get(x.key)===x.kind),
    'payout_changed','This payout reference already has different reviewed evidence in this account.',409)
   return{statementId:s.id,payoutId:payout.id,replayed:true,notice:'Existing reviewed processor payout.'}
  }
  await ensureOpen()
  const available=new Map(d.sources.map(x=>[x.key,x]))
  const sources:PayoutSource[]=selections.map(({key,kind})=>{
   const source=available.get(key)
   insist(source&&source.key.startsWith('journal:')&&!alreadyMatched.has(source.key)&&!source.outstanding&&!reserved.has(source.key),
    'payout_sources','Every payout source must be an available journal entry in this account.',409)
   insist(kind==='receipt'?source.amountCents>0:source.amountCents<0,
    'payout_source_sign','Receipts must be credits. Refunds and fees must be debits.',409)
   return{key:source.key,kind,amountCents:source.amountCents}
  })
  const net=sources.reduce((sum,x)=>sum+x.amountCents,0)
  insist(Number.isSafeInteger(net)&&net>0,'payout_total','The payout must have a positive net total in exact cents.',409)
  const payoutId=id()
  await commit(c,[...writes,...payoutRecordWrites(c,s,payoutId,processor,reference,sources)],command,payoutId)
  return{statementId:s.id,payoutId,notice:'Reviewed processor payout recorded. Choose its bank deposit to compare.'}
 }
 if(command==='reconcile.payout.match'||command==='reconcile.payout.withdraw'){
  const payout=d.payouts.find(x=>x.id===p.payoutId&&x.statementId===s.id)
  insist(payout,'not_found','Processor payout not found for this statement.',404)
  if(command==='reconcile.payout.withdraw'){
   const reason=text(p.reason,'Withdrawal reason',500),notice='Payout review withdrawn. Its original evidence remains in history.'
   if(payout.withdrawal){
    insist(payout.withdrawal.reason===reason,'payout_withdrawal_changed','This payout already has a recorded withdrawal reason.',409)
    return{statementId:s.id,payoutId:payout.id,replayed:true,notice}
   }
   insist(!payout.link?.matchId,'payout_matched','An exact bank match cannot be withdrawn through payout review.',409)
   await ensureOpen()
   await commit(c,[...writes,payoutWithdrawalWrite(c,payout.id,reason)],command,payout.id)
   return{statementId:s.id,payoutId:payout.id,notice}
  }
  insist(!payout.withdrawal,'payout_withdrawn','Record a new review to use withdrawn payout evidence.',409)
  const reference=text(p.reference,'Reviewed bank deposit reference',500)
  const result=(matchId:string|null,differenceCents:number,replayed:boolean)=>({
   statementId:s.id,payoutId:payout.id,matchId,differenceCents,replayed,
   notice:matchId?'Processor payout matched.':'Processor payout difference recorded. The exception remains open.'
  })
  if(payout.link){
   insist(payout.link.bankKey===p.bankKey&&payout.link.reference===reference,
    'payout_link_changed','This payout already has a reviewed bank deposit.',409)
   return result(payout.link.matchId,payout.link.bankCents-payout.netCents,true)
  }
  await ensureOpen()
  const line=d.lines.find(l=>l.key===p.bankKey)
  insist(line&&line.amountCents>0&&!line.match&&!linkedLine(line.key),'payout_bank_line','Choose an available bank deposit in this statement.',409)
  const available=new Map(d.sources.map(x=>[x.key,x]))
  insist(payout.sources.every(x=>{
   const source=available.get(x.key)
   return source&&!alreadyMatched.has(source.key)&&!source.outstanding&&source.amountCents===x.amountCents
  }),'payout_sources','The posted sources must still match the reviewed payout evidence.',409)
  const keys=payout.sources.map(x=>x.key),differenceCents=line.amountCents-payout.netCents,matchId=differenceCents===0?id():null
  if(matchId)writes.push(...bankMatchWrites(c,s,line,matchId,'processor_payout',reference,keys))
  writes.push(payoutLinkWrite(c,s,payout.id,line,matchId,reference))
  await commit(c,writes,command,payout.id)
  return result(matchId,differenceCents,false)
 }
 await ensureOpen()
 if(command==='reconcile.match'){
  const line=d.lines.find(l=>l.key===p.bankKey);insist(line&&!line.match&&!linkedLine(line.key),'bank_line','Choose an unmatched bank line outside a reviewed processor payout.',409)
  const keys=sourceKeys(p.sources)
  insist(keys.length>0&&new Set(keys).size===keys.length,'match_sources','Choose distinct book sources.')
  const selected=keys.map(k=>d.sources.find(x=>x.key===k));insist(selected.every(x=>x&&!alreadyMatched.has(x.key)&&!reserved.has(x.key)),'match_sources','Every source must be in this account, unmatched and outside a reviewed processor payout.',409)
  insist(selected.reduce((n,x)=>n+x!.amountCents,0)===line.amountCents,'match_amount','The selected book amounts must equal the bank line exactly.',409)
  const method=String(p.method??'amount'),reference=text(p.reference,'Reviewed matching reference',500)
  insist(['amount','settlement','check','ach_trace','ach_batch'].includes(method),'match_method','Choose a supported matching method.')
  if(method==='check')insist(selected.length===1&&line.amountCents<0&&line.checkNumber&&line.checkNumber===p.identifier&&selected[0]!.reference.split(/[^A-Za-z0-9_-]+/).includes(line.checkNumber),'check_number','A cleared check needs its exact number and amount.',409)
  if(method==='ach_trace')insist(line.traceNumber&&line.traceNumber===p.identifier&&selected.every(x=>x!.reference.split(/[^A-Za-z0-9_-]+/).includes(line.traceNumber)),'ach_trace','The ACH trace must equal the bank reference.',409)
  writes.push(...bankMatchWrites(c,s,line,id(),method,reference,selected.map(x=>x!.key)))
 }else if(command==='reconcile.outstanding'){
  const source=d.sources.find(x=>x.key===p.sourceKey),kind=String(p.kind)
  insist(source&&!source.matched&&!source.outstanding&&!reserved.has(source.key),'outstanding_source','Choose an unmatched book source outside a reviewed processor payout.',409)
  insist(['check','deposit','other'].includes(kind)&&(kind!=='check'||source.amountCents<0)&&(kind!=='deposit'||source.amountCents>0),'outstanding_kind','Checks are outgoing amounts; deposits are incoming amounts.')
  writes.push(sql(c,'INSERT INTO tt_reconcile_outstanding(statement_id,source_key,kind,reference,recorded_by,recorded_at) VALUES(?,?,?,?,?,?)',s.id,source.key,kind,text(p.reference,'Outstanding source and follow-up',500),c.actor.id,c.now))
 }else{
  insist(d.clean,'unbalanced_reconciliation','Unmatched bank lines, unexplained book sources, open processor payouts or a three-way difference prevent sign-off.',409)
  if(d.currentSignoff)return{statementId:s.id,notice:'This exact reconciliation is already signed.',replayed:true}
  writes.push(sql(c,'INSERT INTO tt_reconcile_signoffs(id,statement_id,fingerprint,snapshot,signed_by,signed_at) VALUES(?,?,?,?,?,?)',id(),s.id,d.fingerprint,JSON.stringify(d),c.actor.id,c.now))
 }
 await commit(c,writes,command,s.id)
 return{statementId:s.id,notice:command==='reconcile.signoff'?'Balanced three-way reconciliation signed. Later book changes require fresh review.':'Reviewed reconciliation evidence recorded.'}
}
