// ACCT-012 cash draft from authoritative, dated beneficiary postings.
import {all,type Context,type Row} from './core'
import {journalData} from './journal'
import {banks,reconciliation} from './reconcile-data'
export async function statementCash(c:Context,ownerId:string,from:string,to:string,reserves:Row[]){
 const ledger=await journalData(c,{ownerId,to}),groups=new Map<string,Row>(),cashAccounts=new Set(ledger.accounts.filter(a=>a.cash).map(a=>a.code)),liabilityAccounts=new Set(ledger.accounts.filter(a=>a.kind==='liability').map(a=>a.code))
 for(const j of ledger.entries){
  const k=j.property_id+':'+j.fund,g=groups.get(k)??{propertyId:j.property_id,property:ledger.properties.find(p=>p.id===j.property_id)?.name??'Unlinked historical property',fund:j.fund,openingCents:0,inflowCents:0,outflowCents:0,closingCents:0,liabilitiesCents:0,reserveCents:j.fund==='operating'?reserves.find(r=>r.propertyId===j.property_id&&r.to===to)?.ownerReserveCents??0:0,lines:[]}
  const cash=j.lines.filter((l:Row)=>cashAccounts.has(l.account)),debit=cash.reduce((n:number,l:Row)=>n+l.debit,0),credit=cash.reduce((n:number,l:Row)=>n+l.credit,0)
  g.closingCents+=debit-credit;g.liabilitiesCents+=j.lines.filter((l:Row)=>liabilityAccounts.has(l.account)).reduce((n:number,l:Row)=>n+l.credit-l.debit,0)
  if(j.day<from)g.openingCents+=debit-credit
  else{g.inflowCents+=debit;g.outflowCents+=credit;g.lines.push({id:j.id,day:j.day,sourceKind:j.source_kind,sourceId:j.source_id,reference:j.reference,cashCents:debit-credit,cashInCents:debit,cashOutCents:credit,postings:j.lines})}
  groups.set(k,g)
 }
 const permitted=new Set((await banks(c)).map(b=>b.id)),maps=await all(c,'SELECT property_id,bank_id,fund FROM tt_trust_mappings ORDER BY bank_id'),statements=await all(c,'SELECT * FROM tt_reconcile_statements WHERE from_day=? AND to_day=?',from,to)
 const checks=new Map<string,Awaited<ReturnType<typeof reconciliation>>>()
 const rows:Row[]=[]
 for(const g of groups.values()){
  const accounts=maps.filter(m=>m.property_id===g.propertyId&&m.fund===g.fund),bankChecks:Row[]=[]
  for(const m of accounts){
   if(!permitted.has(m.bank_id)){bankChecks.push({status:'unavailable in staff scope'});continue}
   const s=statements.find(s=>s.bank_id===m.bank_id)
   if(s&&!checks.has(s.id))checks.set(s.id,await reconciliation(c,s))
   const d=s?checks.get(s.id):undefined
   bankChecks.push({bankId:m.bank_id,statementId:s?.id??null,status:d?.currentSignoff?'reconciled':'review required',
    signoffId:d?.currentSignoff?.id??null,beneficiaryClosingCents:d?.beneficiaries.find(b=>b.propertyId===g.propertyId&&b.ownerId===ownerId&&b.fund===g.fund)?.cents??0})
  }
  if(!accounts.length)bankChecks.push({status:'no designated bank account'})
  rows.push({...g,availableBeforeDistributionCents:g.fund==='operating'?Math.max(0,g.closingCents-g.reserveCents-Math.max(0,g.liabilitiesCents)):0,bankChecks})
 }
 return{status:'draft',published:false,currency:'USD',rows,boundary:'Staff cash draft. Deposits are separate. Cash movement follows posted journal sources. Reserve requirements reduce available cash.'}
}
export function statementCashTable(d:Awaited<ReturnType<typeof statementCash>>):(string|number)[][]{
 const usd=(n:number)=>(n/100).toFixed(2)
 return[['Owner cash draft',d.boundary],['Property','Fund','Opening cash USD','Cash in USD','Cash out USD','Closing cash USD','Liabilities USD','Reserve requirement USD','Available before distribution USD','Bank review'],...d.rows.map(r=>[r.property,r.fund,usd(r.openingCents),usd(r.inflowCents),usd(r.outflowCents),usd(r.closingCents),usd(r.liabilitiesCents),usd(r.reserveCents),usd(r.availableBeforeDistributionCents),r.bankChecks.map((b:Row)=>b.status).join('; ')]),['Date','Property','Fund','Source kind','Source id','Reference','Cash movement USD'],...d.rows.flatMap(r=>r.lines.map((l:Row)=>[l.day,r.property,r.fund,l.sourceKind,l.sourceId,l.reference,usd(l.cashCents)]))]
}

/** Itemize open obligations and unassigned cash from the same property journal as the owner cash draft. */
export async function distributionBook(c:Context,propertyId:string,to:string){
 const [ledger,bills]=await Promise.all([
  journalData(c,{propertyId,to,fund:'operating'}),
  all(c,'SELECT id,bill_id FROM tt_bill_expenses WHERE property_id=?',propertyId)
 ])
 const billIds=new Map(bills.map(b=>[b.id,b.bill_id]))
 const liabilities=new Map(ledger.accounts.filter(a=>a.kind==='liability').map(a=>[a.code,a.name]))
 const cashAccounts=new Set(ledger.accounts.filter(a=>a.cash).map(a=>a.code))
 const reversed=new Set(ledger.entries.map(j=>j.reversal_of).filter(Boolean))
 const groups=new Map<string,{credits:number;items:{entryId:string;sourceId:string;billId:string|null;ownerId:string;day:string;account:string;label:string;amountCents:number}[]}>()
 for(const j of ledger.entries){
  if(j.reversal_of||reversed.has(j.id))continue
  for(const l of j.lines as Row[]){
   const label=liabilities.get(l.account)
   if(!label)continue
   // Imported liability openings carry a beneficiary and account, but no vendor.
   const vendor=j.source_kind==='migration_bill_clearance'?null:j.vendor_id
   const key=JSON.stringify([j.owner_key,l.account,vendor,j.tenancy_id])
   const group=groups.get(key)??{credits:0,items:[]}
   group.credits+=l.debit
   if(l.credit)group.items.push({entryId:j.id,sourceId:j.source_id,billId:j.source_kind==='bill'?billIds.get(j.source_id)??null:null,ownerId:j.owner_key,day:j.day,account:l.account,label,amountCents:l.credit})
   groups.set(key,group)
  }
 }
 // A liability debit offsets the oldest obligation for the same beneficiary/account/vendor/resident.
 const obligations=[...groups.values()].flatMap(({items,credits})=>items.flatMap(item=>{
  const paid=Math.min(item.amountCents,credits)
  credits-=paid
  return paid<item.amountCents?[{...item,amountCents:item.amountCents-paid}]:[]
 }))
 const unassigned=await all<{sourceId:string}>(c,`SELECT j.id AS sourceId
  FROM tt_journal j WHERE j.property_id=? AND j.fund='operating' AND j.day<=?
  AND NOT EXISTS(SELECT 1 FROM tt_trust_allocations a WHERE a.journal_id=j.id)
  ORDER BY j.day,j.id`,propertyId,to)
 const unassignedIds=new Set(unassigned.map(j=>j.sourceId))
 const unassignedCash=ledger.entries.filter(j=>unassignedIds.has(j.id)).flatMap(j=>{
  const amountCents=(j.lines as Row[]).filter(l=>cashAccounts.has(l.account)).reduce((n,l)=>n+l.debit-l.credit,0)
  return amountCents?[{sourceId:j.id,ownerId:j.owner_key as string,day:j.day as string,amountCents}]:[]
 })
 const beneficiaries=new Set(ledger.entries.map(j=>j.owner_key))
 const owners=ledger.owners.filter(o=>beneficiaries.has(o.id)) as {id:string;legal_name:string}[]
 return{obligations,unassignedCash,owners}
}
