import {all,can,reaches,reachesPortfolio,type Context,type Row} from './core'
import {split} from './owners'

export type LedgerSource={key:string;day:string;reference:string;amountCents:number;matched:boolean;outstanding:Row|null;offsetBy?:string}
type Receipt={
 id:string;reference:string;day:string;amountCents:number;method:string|null;chargeId:string;tenancyId:string|null;
 entries:{id:string;propertyId:string;propertyName:string;ownerId:string;ownerName:string|null;amountCents:number;matched:boolean;bankKey:string|null;bankStatementId:string|null}[]
}
type BankMatch={bankKey:string;statementId:string}
type OwnerShare={owner_id:string;name:string;share_bp:number}

export async function reconciliationExceptions(c:Context,statement:Row,sources:ReadonlyMap<string,LedgerSource>,bankMatches:ReadonlyMap<string,BankMatch>){
 const [receiptEntries,ownerCharges]=await Promise.all([
  all(c,`SELECT r.id AS receipt_id,r.reference,r.received_date,r.amount_cents,r.method,r.charge_id,
    t.id AS tenancy_id,t.unit_id,t.erased_at,j.id AS journal_id,j.property_id,p.name AS property_name,
    j.owner_key AS owner_id,o.legal_name AS owner_name
   FROM tt_trust_allocations a JOIN tt_journal j ON j.id=a.journal_id AND j.source_kind='receipt'
   JOIN tt_receipts r ON r.id=j.source_id JOIN tt_tenancies t ON t.id=j.tenancy_id
   JOIN tt_properties p ON p.id=j.property_id LEFT JOIN tt_owners o ON o.id=j.owner_key
   WHERE a.bank_id=? AND j.day<=? AND EXISTS (SELECT 1 FROM tt_receipts peer
    WHERE peer.charge_id=r.charge_id AND peer.received_date=r.received_date AND peer.amount_cents=r.amount_cents
     AND peer.method IS r.method AND peer.id<>r.id) AND NOT EXISTS
    (SELECT 1 FROM tt_receipt_reversals x WHERE x.receipt_id=r.id AND x.day<=?)
   ORDER BY r.created_at,r.id,j.id`,statement.bank_id,statement.to_day,statement.to_day),
  all(c,`SELECT j.id,j.day,j.reference,j.source_kind,j.source_id,j.property_id,p.name AS property_name,
    j.owner_key AS owner_id,o.legal_name AS owner_name,s.id AS ownership_id,s.effective_from,
    x.bill_id,x.version AS bill_version,x.property_cents,b.state AS bill_state,
    (SELECT rev.id FROM tt_journal rev WHERE rev.reversal_of=j.id AND rev.day<=?) AS reversal_id,
    (SELECT SUM(l.debit_cents-l.credit_cents) FROM tt_journal_lines l JOIN tt_gl_chart g ON g.code=l.account
      WHERE l.id=j.id AND g.kind='expense') AS amount_cents,
    (SELECT json_group_array(json_object('owner_id',h.owner_id,'name',expected.legal_name,'share_bp',h.share_bp) ORDER BY h.position)
      FROM tt_ownership_shares h JOIN tt_owners expected ON expected.id=h.owner_id
      WHERE h.set_id=s.id) AS owners
   FROM tt_trust_mappings m JOIN tt_properties p ON p.id=m.property_id
   JOIN tt_journal j ON j.property_id=p.id AND j.fund=m.fund
   JOIN tt_ownership_sets s ON s.id=(SELECT latest.id FROM tt_ownership_sets latest
     WHERE latest.property_id=j.property_id AND latest.effective_from<=j.day ORDER BY latest.effective_from DESC LIMIT 1)
   LEFT JOIN tt_owners o ON o.id=j.owner_key LEFT JOIN tt_trust_allocations a ON a.journal_id=j.id
   LEFT JOIN tt_bill_expenses x ON j.source_kind='bill' AND x.id=j.source_id
   LEFT JOIN tt_bills b ON b.id=x.bill_id
   WHERE m.bank_id=? AND j.day<=? AND j.source_kind IN ('vendor_expense','journal','bill')
    AND (a.bank_id=m.bank_id OR (a.bank_id IS NULL AND (m.is_primary=1 OR NOT EXISTS
     (SELECT 1 FROM tt_trust_mappings pm WHERE pm.property_id=m.property_id AND pm.fund=m.fund AND pm.is_primary=1))))
    AND (x.share_set_id<>s.id OR NOT EXISTS
     (SELECT 1 FROM tt_ownership_shares h WHERE h.set_id=s.id AND h.owner_id=j.owner_key))
   ORDER BY j.day,j.id`,statement.to_day,statement.bank_id,statement.to_day)
 ])
 const receipts=new Map<string,Receipt>()
 for(const row of receiptEntries){
  const source=sources.get('journal:'+row.journal_id)
  if(!source)continue
  const receipt:Receipt=receipts.get(row.receipt_id)??{
   id:row.receipt_id,reference:row.reference,day:row.received_date,amountCents:row.amount_cents,method:row.method,
   chargeId:row.charge_id,tenancyId:!row.erased_at&&can(c,'ledger.read')&&reaches(c,row.unit_id)?row.tenancy_id:null,entries:[]
  }
  const match=bankMatches.get(source.key)
  receipt.entries.push({id:row.journal_id,propertyId:row.property_id,propertyName:row.property_name,
   ownerId:row.owner_id,ownerName:row.owner_name,amountCents:source.amountCents,matched:source.matched,
   bankKey:match?.bankKey??null,bankStatementId:match?.statementId??null})
  receipts.set(receipt.id,receipt)
 }
 const groups=new Map<string,Receipt[]>()
 for(const receipt of receipts.values()){
  const key=JSON.stringify([receipt.chargeId,receipt.day,receipt.amountCents,receipt.method])
  const group=groups.get(key)??[]
  group.push(receipt)
  groups.set(key,group)
 }
 const duplicateReceipts=[...groups.values()].filter(group=>group.length>1&&group.some(r=>r.entries.some(e=>!e.matched)))
  .map(receipts=>({receipts,proposedReceiptIds:receipts.filter(r=>r.tenancyId&&r.entries.every(e=>!e.matched)&&
   r.entries.reduce((total,e)=>total+e.amountCents,0)===r.amountCents).map(r=>r.id)}))
 const ownerMisallocations=[]
 const resolvedOwnerCharges=[]
 const visibleBills=new Set<string>()
 const billIds=[...new Set(ownerCharges.flatMap(row=>row.bill_id?[row.bill_id]:[]))]
 if(billIds.length&&can(c,'bills.read')){
  // Bill originals and revisions require access to every historical allocation.
  const allocations=await all(c,`SELECT DISTINCT r.bill_id,p.portfolio_id
   FROM tt_bill_revisions r JOIN json_each(r.terms,'$.allocations') a
   LEFT JOIN tt_properties p ON p.id=json_extract(a.value,'$.propertyId')
   WHERE r.bill_id IN (SELECT value FROM json_each(?))`,JSON.stringify(billIds))
  const restricted=new Set(allocations.filter(a=>!a.portfolio_id||!reachesPortfolio(c,a.portfolio_id)).map(a=>a.bill_id))
  for(const a of allocations)if(!restricted.has(a.bill_id))visibleBills.add(a.bill_id)
 }
 for(const row of ownerCharges){
  if(!(row.amount_cents>0))continue
  const shares:OwnerShare[]=JSON.parse(row.owners)
  const expectedCents=row.bill_id?split(row.property_cents,shares).find(share=>share.ownerId===row.owner_id)?.cents??0:null
  if(expectedCents!==null?row.amount_cents===expectedCents:shares.some(share=>share.owner_id===row.owner_id))continue
  const awaitingBillApproval=!!row.bill_id&&!!row.reversal_id&&row.bill_state!=='payable'
  if(row.reversal_id&&!awaitingBillApproval){
   resolvedOwnerCharges.push({entryId:row.id,ownershipId:row.ownership_id,reversalId:row.reversal_id})
   continue
  }
  const mayOpenBill=visibleBills.has(row.bill_id)
  ownerMisallocations.push({
   entryId:row.id,day:row.day,reference:row.bill_id&&!mayOpenBill?'Restricted vendor bill':row.reference,
   sourceKind:row.source_kind,sourceId:row.source_id,propertyId:row.property_id,propertyName:row.property_name,
   ownerId:row.owner_id,ownerName:row.owner_name,amountCents:row.amount_cents,expectedCents,
   ownershipId:row.ownership_id,effectiveFrom:row.effective_from,
   expectedOwners:shares.map(share=>({id:share.owner_id,name:share.name,shareBp:share.share_bp})),
   billId:mayOpenBill?row.bill_id:null,billVersion:mayOpenBill?row.bill_version:null,awaitingBillApproval
  })
 }
 return{exceptions:{duplicateReceipts,ownerMisallocations},resolvedOwnerCharges}
}
