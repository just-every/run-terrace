import {date,insist,sha256,text,type Context,type Row} from './core'
import {ownerInvoices} from './owner-invoices'
import {ownerStatement} from './owners'
import {appendOwnerPublication,ownerPublicationHistory,ownerPublicationInvoiceTerms,ownerPublicationProperties,ownerPublicationRecord} from './owner-publication-records'
import {month as accountingMonth} from './periods'
import {epoch} from './reconcile-data'
import {DEFAULT_ZONE,localDate} from './zones'
import {redactSensitive} from './sensitive-metadata'

export const PUBLISH_OWNER_STATEMENT='owner-statement.publish'

export function requireStatementPublisher(c:Context){
 insist(c.actor.role==='owner'&&!c.actor.credential&&!c.agentDoor&&!c.scheduler,
  'forbidden','Only the signed-in installation owner can review and publish monthly statements.',403)
}

const categories:Record<string,string>={
 receivable:'Receivable',lease_income:'Lease income',deposit_liability:'Security deposits',expense:'Property expense',
 payable:'Vendor payable',fee_expense:'Management fee',fee_payable:'Management fee payable',
 tax_payable:'Lease tax payable',contribution:'Owner contribution',opening_equity:'Opening balance',
}
const cashSources:Record<string,string>={
 receipt:'Rent receipt',receipt_reversal:'Rent receipt reversal',hap_receipt:'Housing assistance receipt',
}

export async function reviewOwnerPublication(c:Context,ownerValue:unknown,monthValue:unknown){
 requireStatementPublisher(c)
 const month=accountingMonth(monthValue),from=date(month+'-01'),end=new Date(from+'T00:00:00Z')
 end.setUTCMonth(end.getUTCMonth()+1,0)
 const to=end.toISOString().slice(0,10),source=await ownerStatement(c,ownerValue,from,to),ownerId=source.owner.id
 const holds:string[]=[],signoffs:Row[]=[]
 const rows=source.cashDraft!.rows.map(row=>{
  const {propertyId,property,fund,openingCents,inflowCents,outflowCents,closingCents,liabilitiesCents,reserveCents,availableBeforeDistributionCents}=row
  const hasCash=!!(openingCents||inflowCents||outflowCents)
  const checks:Row[]=row.bankChecks
  const bankClosingCents=hasCash&&checks.every(b=>b.signoffId)?checks.reduce((sum,b)=>sum+b.beneficiaryClosingCents,0):null
  const label=`${property} (${fund})`
  if(openingCents+inflowCents-outflowCents!==closingCents)holds.push(`${label}: the journal cash roll-forward does not balance.`)
  if(hasCash&&bankClosingCents===null)holds.push(`${label}: designate a bank account and obtain current reconciliation sign-off for the month on each designated account.`)
  if(bankClosingCents!==null){
   if(bankClosingCents!==closingCents)holds.push(`${label}: closing journal cash differs from the reconciled beneficiary balance.`)
   signoffs.push(...checks.map(b=>({propertyId,fund,statementId:b.statementId,signoffId:b.signoffId})))
  }
  const movements=(row.lines as Row[]).filter(l=>l.cashInCents||l.cashOutCents).map(l=>({
   day:l.day,cashInCents:l.cashInCents,cashOutCents:l.cashOutCents,
   category:(Object.hasOwn(cashSources,l.sourceKind)?cashSources[l.sourceKind]:undefined)??([...new Set<string>((l.postings as Row[]).filter(p=>p.account!=='cash').map(p=>
    Object.hasOwn(categories,p.account)?categories[p.account]:String(p.account).replaceAll('_',' ')))].join(', ')||'Cash transfer'),
  }))
  return {propertyId,property,fund,openingCents,inflowCents,outflowCents,closingCents,bankClosingCents,
   liabilitiesCents,reserveCents,availableBeforeDistributionCents,movements}
 })
 if(month>=localDate(c.now,c.zone??DEFAULT_ZONE).slice(0,7))holds.push('Choose a month that has ended in the office time zone.')
 const propertyIds=new Set([...rows,...source.reserves].map(r=>r.propertyId))
 for(const property of await ownerPublicationProperties(c)){
  if(propertyIds.has(property.id)&&localDate(c.now,property.time_zone)<=to)holds.push(`${property.name}: the month has not ended in the property time zone.`)
 }
 if(!rows.length&&!source.reserves.length)holds.push('This owner has no dated property activity or reserve requirements for this month.')
 const invoices=(await ownerInvoices(c,ownerId,source.expenses)).filter(i=>i.files.length)
 const statement={
  owner:{id:ownerId,name:source.owner.name},month,from,to,currency:'USD',rows,
  fees:source.fees.map(({date,property,kind,amountCents,taxCents})=>({date,property,kind,amountCents,taxCents})),
  expenses:source.expenses.map(x=>({billId:x.bill_id,billVersion:x.version,property:x.property,day:x.day,category:x.category,amountCents:x.amount_cents})),
  reserves:source.reserves.map(({property,from,to,ownerReserveCents})=>({property,from,to,ownerReserveCents})),
 }
 const invoicePins=invoices.flatMap(i=>(i.files as Row[]).map(f=>({billId:i.billId,id:f.id,sha256:f.sha256})))
 const snapshot={statement,signoffs,invoicePins}
 const fingerprint=await sha256(new TextEncoder().encode(JSON.stringify(snapshot)))
 const [history,prior]=await Promise.all([ownerPublicationHistory(c,ownerId,month),ownerPublicationRecord(c,ownerId,month)])
 return {snapshot,statement,invoices,signoffs,history,priorVersion:prior?.version??0,fingerprint,holds,unchanged:prior?.fingerprint===fingerprint}
}

export async function publishOwnerStatement(c:Context,p:Row){
 requireStatementPublisher(c)
 const clock=await epoch(c),review=await reviewOwnerPublication(c,p.ownerId,p.month)
 insist(!review.holds.length,'statement_held',review.holds.join(' '),409)
 insist(p.fingerprint===review.fingerprint&&String(p.priorVersion)===String(review.priorVersion),
  'statement_changed','The draft or latest publication changed. Review the current statement again.',409)
 insist(!review.unchanged,'statement_unchanged','The latest publication already contains this statement.',409)
 if(review.priorVersion)c.source=redactSensitive(text(p.reason,'Correction reason',500))
 const version=await appendOwnerPublication(c,review.statement.owner.id,review.statement.month,review.priorVersion,
  review.fingerprint,JSON.stringify(review.snapshot),clock)
 return {version,ownerId:review.statement.owner.id,month:review.statement.month,notice:`Version ${version} published to the owner portal.`}
}

type Snapshot=Awaited<ReturnType<typeof reviewOwnerPublication>>['snapshot']

export async function publishedOwnerStatement(c:Context,ownerId:string,monthValue:unknown,versionValue:string|null){
 const month=accountingMonth(monthValue),version=versionValue===null?null:Number(versionValue)
 insist(version===null||(Number.isSafeInteger(version)&&version>0&&String(version)===versionValue),'invalid_version','Choose a valid statement version.')
 const record=await ownerPublicationRecord(c,ownerId,month,version)
 insist(record,'not_found','Statement not found.',404)
 const {statement,invoicePins}:Snapshot=JSON.parse(record.snapshot)
 // The snapshot fixes the listed sources. Live authorization still controls every original.
 const eligible=await ownerInvoices(c,ownerId,invoicePins.map(pin=>({bill_id:pin.billId})))
 const invoices=[]
 for(const i of eligible){
  const files=(i.files as Row[]).filter(f=>invoicePins.some(pin=>pin.billId===i.billId&&pin.id===f.id&&pin.sha256===f.sha256))
  const expense=statement.expenses.find(x=>x.billId===i.billId)
  if(!files.length||!expense)continue
  const terms=await ownerPublicationInvoiceTerms(c,i.billId,expense.billVersion)
  if(terms)invoices.push({billId:i.billId,invoiceNumber:terms.invoiceNumber,day:terms.day,files})
 }
 const history=await ownerPublicationHistory(c,ownerId,month)
 return {...statement,version:record.version,publishedAt:record.published_at,latestVersion:history[0].version,history,invoices}
}
