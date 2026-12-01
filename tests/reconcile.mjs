import assert from 'node:assert/strict'
import {installation} from './api/harness.mjs'

async function processorPayoutJourney(h,{entity,property,owner,portfolio,scoped,member,otherBankSource,otherStatementId}){
 const bank=await h.command('trust.account.add',{entityId:entity.id,name:'Alder deposit trust',purpose:'deposit',bankName:'Synthetic Bank',last4:'1021'})
 await h.command('trust.map',{propertyId:property.id,bankId:bank.id,fund:'deposit',primary:true,reference:'synthetic deposit trust mapping'})
 await h.command('operator.invite',{displayName:'Alder bookkeeper',email:'alder-books@example.test',role:'bookkeeper',portfolioIds:[portfolio.id]})
 const as=await h.accept('alder-books@example.test')
 const post=async(day,n,reference)=>{
  const entry=await h.command('journal.post',{propertyId:property.id,ownerId:owner.id,fund:'deposit',kind:'journal',day,reference,lines:[
   {account:'cash',debit:Math.max(n,0),credit:Math.max(-n,0)},
   {account:'deposit_liability',debit:Math.max(-n,0),credit:Math.max(n,0)}
  ]})
  return 'journal:'+entry.id
 }
 const importDeposit=async(day,key,amount,opening,closing)=>{
  const csv=`id,date,amount,description\n${key},${day},${amount},Processor deposit\n`
  return (await h.formCommand('reconcile.import',{bankId:bank.id,from:day,to:day,opening,closing,format:'csv',reviewed:'on',reference:key,file:new File([csv],'processor-bank.csv')},{as})).statementId
 }
 const read=async (id,actor=as)=>{
  const response=await h.request('/api/reconcile?statementId='+id,{as:actor})
  assert.equal(response.status,200)
  const data=await response.json()
  assert.equal(data.selected.bank_id,bank.id)
  return data.selected
 }
 const pageCommand=async(command,fields,notice)=>{
  const response=await h.request('/app/command',{as,method:'POST',form:new URLSearchParams({command,tab:'reconcile',...fields})})
  assert.equal(response.status,303,await response.clone().text())
  const next=new URL(response.headers.get('location'),h.origin)
  assert.equal(next.searchParams.get('statementId'),fields.statementId)
  assert.equal(next.searchParams.get('notice'),notice)
 }

 const day='2026-10-07'
 const receiptA=await post(day,15000,'synthetic processor receipt A')
 const receiptB=await post(day,7500,'synthetic processor receipt B')
 const refund=await post(day,-1800,'synthetic processor refund')
 const fee=await post(day,-700,'synthetic processor fee')
 const statementId=await importDeposit(day,'batch-deposit','200.00','0','200.00')
 const record={statementId,processor:'Synthetic processor',payoutReference:'synthetic-batch-1',receiptSources:[receiptA,receiptB],refundSources:[refund],feeSources:[fee]}
 await h.command('reconcile.payout.record',record,{as:member,status:403})
 await h.command('reconcile.payout.record',record,{as:scoped,status:404})
 await h.command('reconcile.payout.record',{...record,receiptSources:[otherBankSource]},{as,status:409})
 await h.command('reconcile.payout.record',{...record,feeSources:[receiptA]},{as,status:400})
 await h.command('reconcile.payout.record',{...record,receiptSources:[refund],refundSources:[]},{as,status:409})
 const before=await read(statementId)
 await pageCommand('reconcile.payout.record',{...record,receiptSources:[receiptA,receiptB].join('\n')},'Reviewed processor payout recorded. Choose its bank deposit to compare.')
 const recorded=await read(statementId),payoutId=recorded.payouts[0].id
 assert.equal(recorded.openPayoutCount,1)
 assert.equal(recorded.bookCents,before.bookCents)
 assert.equal(recorded.beneficiaryCents,before.beneficiaryCents)
 assert.equal(recorded.clean,false)
 assert.equal(recorded.payouts[0].link,null)
 await h.command('reconcile.signoff',{statementId},{status:409})
 const recordReplay=await h.command('reconcile.payout.record',{...record,receiptSources:[receiptB,receiptA]},{as})
 assert.equal(recordReplay.replayed,true)
 assert.equal(recordReplay.payoutId,payoutId)
 await h.command('reconcile.payout.record',{...record,refundSources:[]},{as,status:409})
 await h.command('reconcile.payout.record',{...record,payoutReference:'duplicate-sources'},{as,status:409})
 await h.command('reconcile.match',{statementId,bankKey:'batch-deposit',sources:[receiptA,receiptB,refund,fee],reference:'Do not consume payout journal sources'},{as,status:409})
 const match={statementId,payoutId,bankKey:'batch-deposit',reference:'synthetic bank payout review'}
 await h.command('reconcile.payout.match',match,{as:scoped,status:404})
 await h.command('reconcile.payout.match',{...match,statementId:otherStatementId},{status:404})
 const awaitingPage=await h.request('/app?tab=reconcile&statementId='+statementId,{as})
 assert.equal(awaitingPage.status,200)
 const awaitingHtml=await awaitingPage.text()
 assert.ok(awaitingHtml.includes('Awaiting bank deposit'))
 assert.ok(awaitingHtml.includes('<option value="">Choose a bank deposit</option>'))
 await h.command('reconcile.payout.match',{...match,bankKey:''},{as,status:409})
 await pageCommand('reconcile.payout.match',match,'Processor payout matched.')
 const matched=await read(statementId),[payout]=matched.payouts
 assert.deepEqual([payout.grossCents,payout.refundCents,payout.feeCents,payout.netCents,payout.differenceCents],[22500,1800,700,20000,0])
 assert.equal(payout.link.matchId,matched.lines[0].match.id)
 assert.equal(payout.link.bankKey,'batch-deposit')
 assert.equal(matched.lines[0].match.method,'processor_payout')
 assert.equal(matched.sources.filter(source=>source.matched).length,4)
 assert.equal(matched.openPayoutCount,0)
 assert.equal(matched.clean,true)
 const replay=await h.command('reconcile.payout.match',match,{as})
 assert.equal(replay.matchId,payout.link.matchId)
 assert.equal(replay.replayed,true)
 assert.deepEqual(await read(statementId),matched)
 await h.command('reconcile.payout.match',{...match,reference:'changed evidence'},{as,status:409})
 await h.command('reconcile.payout.withdraw',{statementId,payoutId,reason:'Already matched'},{as,status:409})
 await h.command('reconcile.signoff',{statementId})

 const shortDay='2026-10-08'
 const shortReceipt=await post(shortDay,10000,'synthetic short-batch receipt')
 const shortFee=await post(shortDay,-500,'synthetic short-batch fee')
 const shortStatementId=await importDeposit(shortDay,'short-deposit','92.50','200.00','292.50')
 const shortRecord={...record,statementId:shortStatementId,payoutReference:'synthetic-batch-short',receiptSources:[shortReceipt],refundSources:[],feeSources:[shortFee]}
 await h.command('reconcile.payout.record',{...shortRecord,statementId},{as,status:409})
 const mistaken=await h.command('reconcile.payout.record',{...shortRecord,feeSources:[]},{as})
 const mistakenMatch={...match,statementId:shortStatementId,payoutId:mistaken.payoutId,bankKey:'short-deposit'}
 assert.equal((await h.command('reconcile.payout.match',mistakenMatch,{as})).differenceCents,-750)
 const withdrawal={statementId:shortStatementId,payoutId:mistaken.payoutId,reason:'The original review omitted the processing fee'}
 await h.command('reconcile.payout.withdraw',withdrawal,{as:scoped,status:404})
 await h.command('reconcile.payout.withdraw',withdrawal,{as:member,status:403})
 await pageCommand('reconcile.payout.withdraw',withdrawal,'Payout review withdrawn. Its original evidence remains in history.')
 assert.equal((await h.command('reconcile.payout.withdraw',withdrawal,{as})).replayed,true)
 await h.command('reconcile.payout.withdraw',{...withdrawal,reason:'Different reason'},{as,status:409})
 await h.command('reconcile.payout.match',mistakenMatch,{as,status:409})
 await h.command('reconcile.signoff',{statementId:shortStatementId},{status:409})
 const shortPayout=await h.command('reconcile.payout.record',shortRecord,{as})
 assert.notEqual(shortPayout.payoutId,mistaken.payoutId)
 const shortMatch={...match,statementId:shortStatementId,payoutId:shortPayout.payoutId,bankKey:'short-deposit'}
 const short=await h.command('reconcile.payout.match',shortMatch,{as})
 assert.equal(short.differenceCents,-250)
 assert.equal(short.matchId,null)
 assert.equal((await h.command('reconcile.payout.match',shortMatch,{as})).replayed,true)
 await h.command('reconcile.match',{...shortMatch,sources:[shortReceipt,shortFee]},{as,status:409})
 await h.command('reconcile.outstanding',{statementId:shortStatementId,sourceKey:shortReceipt,kind:'deposit',reference:'An open payout is not a deposit in transit'},{as,status:409})
 const open=await read(shortStatementId)
 assert.equal(open.payouts.length,2)
 const superseded=open.payouts.find(p=>p.id===mistaken.payoutId)
 assert.equal(superseded.withdrawal.reason,withdrawal.reason)
 assert.equal(superseded.link.bankKey,'short-deposit')
 assert.equal(superseded.differenceCents,-750)
 const active=open.payouts.find(p=>p.id===shortPayout.payoutId)
 assert.equal(active.withdrawal,null)
 assert.equal(active.link.bankKey,'short-deposit')
 assert.equal(active.netCents,9500)
 assert.equal(active.differenceCents,-250)
 assert.equal(open.bookCents,29500)
 assert.equal(open.bankCents,29250)
 assert.equal(open.lines[0].match,null)
 assert.equal(open.openPayoutCount,1)
 assert.equal(open.clean,false)
 await h.command('reconcile.signoff',{statementId:shortStatementId},{status:409})
 assert.ok((await read(statementId)).currentSignoff)
 const page=await h.request('/app?tab=reconcile&statementId='+shortStatementId,{as})
 assert.equal(page.status,200)
 const html=await page.text()
 for(const copy of ['Processor payouts','Alder deposit trust','Withdrawn',withdrawal.reason,'Open exception','Gross receipts $100.00','processing fees $5.00','expected net $95.00','-$2.50','Exceptions prevent sign-off'])assert.ok(html.includes(copy),copy)
 assert.ok(!html.includes('Sign balanced reconciliation'))
 return [{statementId,expected:await read(statementId)},{statementId:shortStatementId,expected:open}]
}

export async function journey({assets=false,inspect}={}){
 const h=await installation({assets})
 try{
  const portfolio=await h.command('portfolio.add',{name:'Reconciliation portfolio'}),property=await h.command('property.add',{portfolioId:portfolio.id,name:'Alder House',address:'1 Alder Lane, Oakland, CA',kind:'duplex',timeZone:'America/Los_Angeles'}),owner=await h.command('owner.add',{kind:'individual',legalName:'Synthetic Owner',email:'owner-statement@example.test',mailingAddress:'1 Alder Lane'})
  await h.command('ownership.set',{propertyId:property.id,effectiveFrom:'2025-01-01',reason:'synthetic-terrace-1',shares:[{ownerId:owner.id,percent:'100'}]})
  await h.command('agreement.set',{propertyId:property.id,starts:'2025-01-01',feePercent:'0',reserve:'100.00',reference:'synthetic-terrace-2'})
  await h.command('company.save',{name:'Synthetic Terrace',timeZone:'America/Los_Angeles',officeEmail:'office@example.test',officePhone:'510-555-0101',officeAddress:'1 Alder Lane'})
  await h.stepUp()
  const entity=await h.command('entity.add',{legalName:'Synthetic Terrace LLC',ein:'12-3456789'}),bank=await h.command('trust.account.add',{entityId:entity.id,name:'Alder rent trust',purpose:'rent_trust',bankName:'Synthetic Bank',last4:'1020'})
  await h.command('trust.map',{propertyId:property.id,bankId:bank.id,fund:'operating',primary:true,reference:'synthetic-terrace-3'})
  const post=async(n,reference,day='2026-09-10',account='contribution')=>{const r=await h.command('journal.post',{propertyId:property.id,ownerId:owner.id,fund:'operating',kind:'journal',day,reference,lines:[{account:'cash',debit:n>0?n:0,credit:n<0?-n:0},{account,debit:n<0?-n:0,credit:n>0?n:0}]});return'journal:'+r.id}
  const opening=await post(100000,'synthetic-terrace-4 opening'),rent=[await post(60000,'synthetic-terrace-5 rent A','2026-09-10','lease_income'),await post(60000,'synthetic-terrace-6 rent B','2026-09-10','lease_income')],fee=await post(-10000,'synthetic-terrace-7 management fee','2026-09-10','fee_expense'),ach=[await post(-10000,'synthetic-terrace-8 ACH batch owner A'),await post(-10000,'synthetic-terrace-9 ACH batch owner B')],cleared=await post(-4000,'synthetic-terrace-10 check 401'),out=await post(-5000,'synthetic-terrace-11 check 402'),deposit=await post(3000,'synthetic-terrace-12 deposit in transit')
  const csv='id,date,amount,description,checkNumber,traceNumber\nopening,2026-09-10,1000.00,Opening contribution,,\nrent,2026-09-10,1200.00,"Batched rent, two receipts",,\nfee,2026-09-10,-100.00,Management fee,,\nach,2026-09-10,-200.00,Owner ACH batch,,synthetic-terrace-13\ncheck,2026-09-10,-40.00,Cleared check,401,\nmissing,2026-09-10,70.00,Missing book deposit,,\n'
  const input={bankId:bank.id,from:'2026-09-01',to:'2026-09-30',opening:'0',closing:'1930',format:'csv',reviewed:'on',reference:'synthetic-terrace-14 reviewed September',file:new File([csv],'bank.csv')}
  await h.formCommand('reconcile.import',{...input,reviewed:''},{status:400})
  const imported=await h.formCommand('reconcile.import',input),statementId=imported.statementId
  assert.equal((await h.formCommand('reconcile.import',input)).statementId,statementId)
  await h.formCommand('reconcile.import',{...input,closing:'1931'},{status:409})
  await h.formCommand('reconcile.import',{...input,file:new File([csv+'\n'],'overlap.csv')},{status:409})
  const get=async()=>{const r=await h.request('/api/reconcile?statementId='+statementId);assert.equal(r.status,200,await r.clone().text());return(await r.json()).selected}
  const match=(bankKey,sources,method='amount',extra={},opts={})=>h.command('reconcile.match',{statementId,bankKey,sources,method,reference:'synthetic-terrace-15 reviewed sources',...extra},opts)
  await match('opening',[opening]);await match('rent',rent,'settlement')
  await match('ach',[...ach,fee],'ach_batch',{}, {status:409})
  await match('ach',ach,'ach_trace',{identifier:'wrong'},{status:409})
  await match('ach',ach,'ach_batch')
  await match('check',[cleared],'check',{identifier:'402'},{status:409})
  await match('check',[cleared],'check',{identifier:'401'})
  await match('fee',[opening],'amount',{}, {status:409})
  await h.command('reconcile.outstanding',{statementId,sourceKey:out,kind:'deposit',reference:'synthetic-terrace-16'},{status:400})
  await h.command('reconcile.outstanding',{statementId,sourceKey:out,kind:'check',reference:'synthetic-terrace-16 follow up check 402'})
  await h.command('reconcile.outstanding',{statementId,sourceKey:deposit,kind:'deposit',reference:'synthetic-terrace-17 deposit in transit'})
  assert.equal((await get()).differenceCents,7000)
  await h.command('reconcile.signoff',{statementId},{status:409})
  if(inspect)await inspect({phase:'exceptions',h,statementId,fee})
  if(!(await get()).lines.find(l=>l.key==='fee').match)await match('fee',[fee])
  const unresolved=await get();assert.equal(unresolved.unmatchedCount,1);assert.equal(unresolved.differenceCents,7000);assert.equal(unresolved.clean,false)
  await h.command('reconcile.signoff',{statementId},{status:409})
  for(const item of ['receipts','deposits','exceptions'])await h.command('period.signoff',{month:'2026-09',item,note:'synthetic-terrace-18'})
  await h.command('period.close',{month:'2026-09'},{status:409})
  const found=await post(7000,'synthetic-terrace-19 located deposit');await match('missing',[found])
  const balanced=await get();assert.equal(balanced.adjustedBankCents,191000);assert.equal(balanced.bookCents,191000);assert.equal(balanced.beneficiaryCents,191000);assert.equal(balanced.outstandingCents,-2000);assert.equal(balanced.adjustedBookCents,193000);assert.equal(balanced.clean,true)
  if(inspect)await inspect({phase:'balanced',h,statementId})
  await h.command('reconcile.signoff',{statementId});assert.ok((await get()).currentSignoff)
  assert.equal((await h.command('reconcile.signoff',{statementId})).replayed,true)
  const extra=await post(100,'synthetic-terrace-20 later book change');assert.equal((await get()).currentSignoff,null)
  await h.command('period.close',{month:'2026-09'},{status:409})
  await h.command('reconcile.outstanding',{statementId,sourceKey:extra,kind:'deposit',reference:'synthetic-terrace-21 new deposit in transit'})
  await h.command('reconcile.signoff',{statementId});assert.equal((await get()).signoffs.length,2)
  await h.command('period.close',{month:'2026-09'});await post(10,'closed month').then(()=>assert.fail('Closed books cannot change'),e=>assert.match(e.message,/period_closed/))
  const member=await h.invite('member','member@example.test')
  for(const path of ['/api/reconcile','/api/reconcile?statementId='+statementId,'/api/reconcile-original?statementId='+statementId,'/app?tab=reconcile'])assert.equal((await h.request(path,{as:member})).status,403)
  for(const command of ['reconcile.import','reconcile.match','reconcile.outstanding','reconcile.signoff'])await h.command(command,{}, {as:member,status:403})
  const other=await h.command('portfolio.add',{name:'Other portfolio'})
  await h.command('operator.invite',{displayName:'Other books',email:'other-books@example.test',role:'bookkeeper',portfolioIds:[other.id]})
  const scoped=await h.accept('other-books@example.test');assert.equal((await(await h.request('/api/reconcile',{as:scoped})).json()).statements.length,0)
  assert.equal((await h.request('/api/reconcile?statementId='+statementId,{as:scoped})).status,404);assert.equal((await h.request('/api/reconcile-original?statementId='+statementId,{as:scoped})).status,404)
  await h.command('reconcile.match',{statementId},{as:scoped,status:404})
  const original=await h.request('/api/reconcile-original?statementId='+statementId);assert.equal(await original.text(),csv);assert.equal(original.headers.get('cache-control'),'no-store')
  // Import real OFX syntax and QFX syntax with stable bank ids; review a PDF's extracted rows locally.
  for(const [format,start,end]of [['ofx','01','02'],['qfx','03','04']]){
   const body=`OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD<BANKTRANLIST><STMTTRN><DTPOSTED>202610${start}120000<TRNAMT>1.00<FITID>synthetic-terrace-${format}<REFNUM>synthetic-terrace-trace-${format}<NAME>Deposit</STMTTRN></BANKTRANLIST><LEDGERBAL><BALAMT>1.00<DTASOF>202610${end}</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`
   const r=await h.formCommand('reconcile.import',{...input,from:'2026-10-'+start,to:'2026-10-'+end,closing:'1',format,file:new File([body],'bank.'+format)});const d=await(await h.request('/api/reconcile?statementId='+r.statementId)).json();assert.equal(d.selected.lines[0].amountCents,100);const source=await post(100,'synthetic-terrace-trace-'+format,'2026-10-'+start);await h.command('reconcile.match',{statementId:r.statementId,bankKey:'synthetic-terrace-'+format,sources:[source],method:'ach_trace',identifier:'synthetic-terrace-trace-'+format,reference:'synthetic-terrace-24 trace review'})
  }
  const pdf='%PDF-1.4\nsynthetic-terrace-22 reviewed local extraction\n%%EOF',pdfInput={...input,from:'2026-10-05',to:'2026-10-06',format:'pdf',closing:'2',lines:'id,date,amount,description\npdf-1,2026-10-05,2.00,Reviewed deposit',file:new File([pdf],'bank.pdf')}
  const pdfResult=await h.formCommand('reconcile.import',pdfInput);assert.equal((await(await h.request('/api/reconcile?statementId='+pdfResult.statementId)).json()).selected.lines[0].amountCents,200)
  await h.formCommand('reconcile.import',{...pdfInput,lines:pdfInput.lines.replace('2.00','3.00')},{status:409})
  const payoutProof=await processorPayoutJourney(h,{entity,property,owner,portfolio,scoped,member,otherBankSource:deposit,otherStatementId:statementId})
  if(inspect)await inspect({phase:'payout-exception',h,statementId:payoutProof[1].statementId})
  const before=await get();await h.restart();assert.deepEqual(await get(),before)
  const archive=await(await h.request('/api/backup')).text(),fresh=await installation()
  try{await fresh.formCommand('data.restore',{confirm:'RESTORE',backup:new File([archive],'reconcile.rer')});const restored=await(await fresh.request('/api/reconcile?statementId='+statementId)).json();assert.deepEqual(restored.selected,before);assert.equal(await(await fresh.request('/api/reconcile-original?statementId='+statementId)).text(),csv)
   for(const proof of payoutProof){
    const payoutRestored=await(await fresh.request('/api/reconcile?statementId='+proof.statementId)).json()
    assert.deepEqual(payoutRestored.selected,proof.expected)
   }
  }finally{await fresh.close()}
  if(inspect)await inspect({phase:'signed',h,statementId})
 }finally{await h.close()}
}
