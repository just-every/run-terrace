import assert from 'node:assert/strict'
import {installation} from './api/harness.mjs'

export async function journey(){
 const h=await installation()
 try{
  const portfolio=await h.command('portfolio.add',{name:'Vendor payments'})
  const owner=await h.command('owner.add',{kind:'individual',legalName:'Alder Owner',email:'alder-owner@example.test',mailingAddress:'1 Alder Lane'})
  const vendor=await h.command('vendor.add',{name:'Clear Plumbing',email:'plumbing@example.test',phone:'510-555-0101',specialties:'plumbing',serviceAreas:'Oakland',w9:'received',insuranceExpires:'2036-12-31',rate:'100.00',standing:'approved'})
  const properties=[]
  for(const name of ['Alder','Cedar']){
   const property=await h.command('property.add',{portfolioId:portfolio.id,name,address:'1 '+name+' Lane',kind:'duplex',timeZone:'America/Los_Angeles'})
   properties.push(property.id)
   await h.command('ownership.set',{propertyId:property.id,effectiveFrom:'2024-01-01',reason:'Recorded ownership',shares:[{ownerId:owner.id,percent:'100'}]})
   await h.command('agreement.set',{propertyId:property.id,starts:'2024-01-01',feePercent:'0',reserve:'0',reference:'Management agreement'})
   await h.command('journal.post',{propertyId:property.id,ownerId:owner.id,day:'2024-05-01',kind:'contribution',reference:'Bank contribution '+name,lines:[{account:'cash',debit:10000,credit:0},{account:'contribution',debit:0,credit:10000}]})
  }
  const invoice=(label)=>({
   vendorId:vendor.id,invoiceNumber:label,date:'2024-05-02',lines:[{description:'Repair',code:'repairs',amount:'100.00',tax:'0'}],
   allocations:[{propertyId:properties[0],amount:'60.00'},{propertyId:properties[1],amount:'40.00'}],
   original:{name:'invoice.pdf',type:'application/pdf',base64:Buffer.from('%PDF-1.4\n'+label+'\n%%EOF').toString('base64')}
  })
  const first=await h.command('bill.create',{...invoice('Vendor invoice A'),date:'2024-05-01'})
  const second=await h.command('bill.create',invoice('Vendor invoice B'))
  const read=async (as=h.cookie)=>(await (await h.request('/api/bills',{as})).json()).bills
  const postings=async (kind,installation=h)=>(await (await installation.request('/api/journal')).json()).entries.filter(j=>j.source_kind===kind)
  const aging=async (to,installation=h)=>{
   const report=await installation.request('/api/financial-reports?from=2024-05-01&to='+to)
   assert.equal(report.status,200)
   return (await report.json()).payables.filter(row=>row.account==='payable')
  }
  const approved={billId:second.id,version:2}
  const payment={...approved,day:'2024-05-10',bankReference:'OUT-1042',amount:'100.00'}
  await h.command('bill.settle',{...payment,version:1},{status:409})
  await h.command('bill.approve',{billId:first.id,version:1})
  await h.command('bill.revise',{...invoice('Vendor invoice B'),billId:second.id,version:1})
  await h.command('bill.approve',approved)
  assert.equal((await read()).find(b=>b.id===second.id).payable.state,'open')
  await h.command('bill.settle',{...payment,version:1},{status:409})
  await h.command('bill.settle',{...payment,amount:'99.00'},{status:409})
  assert.deepEqual(await postings('bill_settlement'),[])

  await h.stepUp()
  const invite=async(role,portfolioIds)=>{
   const email=role+'-payments@example.test'
   await h.command('operator.invite',{displayName:role,email,role,portfolioIds})
   return h.accept(email)
  }
  const bookkeeper=await invite('bookkeeper',[portfolio.id]),leasing=await invite('leasing',[portfolio.id]),accountant=await invite('accountant',[portfolio.id])
  const outside=await h.command('portfolio.add',{name:'Other portfolio'})
  const manager=await invite('portfolio_manager',[outside.id])
  await h.command('bill.settle',payment,{as:leasing,status:403})
  await h.command('bill.settle',payment,{as:accountant,status:403})
  await h.command('bill.settle',payment,{as:manager,status:404})
  assert.deepEqual(await read(manager),[])

  const native=async(command,fields)=>{
   const response=await h.request('/app/command',{method:'POST',as:bookkeeper,form:new URLSearchParams({command,tab:'bills',...fields})})
   assert.equal(response.status,303,await response.clone().text())
   const page=await h.request(response.headers.get('location'),{as:bookkeeper})
   assert.equal(page.status,200)
   return page.text()
  }
  const page=await native('bill.settle',payment)
  assert.match(page,/Payable status · <strong>Settled<\/strong>/)
  assert.match(page,/Record bank return/)
  assert.match(page,/OUT-1042/)
  const settled=(await read()).find(b=>b.id===second.id)
  assert.equal(settled.paymentEvents.length,1)
  const settlementId=settled.payable.settlementId
  assert.equal((await h.command('bill.settle',payment,{as:bookkeeper})).id,settlementId)
  await h.command('bill.settle',{...payment,bankReference:'OUT-OTHER'},{status:409})
  await h.command('bill.settle',{...payment,billId:first.id,version:1,bankReference:' out-1042 '},{status:409})
  assert.equal((await read()).find(b=>b.id===first.id).payable.state,'open')
  await h.command('bill.revise',{...invoice('Vendor invoice B'),...approved},{status:409})
  const posted=await postings('bill_settlement')
  assert.deepEqual(posted.map(j=>[j.property_id,j.owner_key,j.lines]).sort(),[
   [properties[0],owner.id,[{account:'payable',debit:6000,credit:0},{account:'cash',debit:0,credit:6000}]],
   [properties[1],owner.id,[{account:'payable',debit:4000,credit:0},{account:'cash',debit:0,credit:4000}]]
  ].sort())
  const openAtSettlement=await aging('2024-05-10')
  assert.equal(openAtSettlement.reduce((sum,row)=>sum+row.amountCents,0),10000)
  assert.ok(openAtSettlement.every(row=>row.reference===first.id),'settlement clears the exact bill, even when this vendor has an older open bill')
  await h.command('bill.settle',{...payment,billId:first.id,version:1,bankReference:'OUT-INSUFFICIENT'},{status:409})
  assert.deepEqual(await postings('bill_settlement'),posted,'a ledger refusal rolls back every property posting')
  assert.deepEqual((await read()).find(b=>b.id===first.id).paymentEvents,[])
  await h.command('journal.reverse',{entryId:posted[0].id,day:'2024-05-12',reference:'Use source door'},{status:409})
  const returned={...approved,settlementId,day:'2024-05-12',bankReference:'IN-2631',amount:'100.00'}
  await h.command('bill.return',{...returned,day:'2024-05-09'},{status:400})
  await h.command('bill.return',returned,{as:leasing,status:403})
  assert.match(await native('bill.return',returned),/Payable status · <strong>Returned · open again<\/strong>/)
  assert.equal((await h.command('bill.return',returned)).replayed,true)
  const reversed=await postings('bill_return')
  assert.equal(reversed.length,posted.length)
  for(const reversal of reversed){
   const original=posted.find(j=>j.id===reversal.reversal_of)
   assert.ok(original)
   assert.deepEqual(reversal.lines,original.lines.map(l=>({account:l.account,debit:l.credit,credit:l.debit})))
  }
  assert.equal((await postings('bill')).length,4,'the original payable postings remain in the ledger')
  assert.equal((await read(accountant)).find(b=>b.id===second.id).payable.state,'returned')
  assert.doesNotMatch(await (await h.request('/app?tab=bills',{as:accountant})).text(),/name="command" value="bill\.(settle|return)"/)
  assert.deepEqual((await aging('2024-05-12')).filter(row=>row.reference===second.id).map(row=>[row.day,row.amountCents]).sort(),[['2024-05-02',4000],['2024-05-02',6000]])
  await h.command('bill.settle',{...payment,billId:first.id,version:1},{status:409})

  const replacement={...payment,day:'2024-05-13',bankReference:'OUT-1043'}
  const [one,two]=await Promise.all([h.command('bill.settle',replacement),h.command('bill.settle',replacement)])
  assert.equal(one.id,two.id)
  assert.equal((await postings('bill_settlement')).length,4)
  await h.command('bill.return',{...returned,bankReference:'IN-STALE'},{status:409})
  await h.restart()
  const expected=(await read()).find(b=>b.id===second.id)
  assert.deepEqual(expected.payable,{state:'settled',settlementId:one.id})
  assert.equal(expected.paymentEvents.length,3)
  assert.ok(expected.paymentEvents.every(event=>event.currency==='USD'))

  const readable=await h.request('/api/readable-export')
  assert.equal(readable.status,200)
  const zip=Buffer.from(await readable.arrayBuffer()),files=new Map()
  for(let i=0;zip.readUInt32LE(i)===0x04034b50;){
   const length=zip.readUInt32LE(i+18),nameLength=zip.readUInt16LE(i+26),start=i+30+nameLength+zip.readUInt16LE(i+28)
   files.set(zip.toString('utf8',i+30,i+30+nameLength),zip.toString('utf8',start,start+length))
   i=start+length
  }
  const eventCsv=files.get('tables/tt_bill_payment_events.csv')
  assert.ok(eventCsv)
  assert.match(eventCsv,/"bank_reference","amount_cents","recorded_by","recorded_at","currency"/)
  for(const event of expected.paymentEvents){
   const values=[event.id,event.bill_id,event.version,event.settlement_id??'',event.day,event.bank_reference,event.amount_cents,event.recorded_by,event.recorded_at,event.currency]
   assert.ok(eventCsv.split(/\r?\n/).includes(values.map(value=>`"${value}"`).join(',')),'every payment event field is in the readable export')
  }

  const archive=await (await h.request('/api/backup')).text(),fresh=await installation()
  try{
   await fresh.command('bill.settle',replacement,{status:404})
   await fresh.formCommand('data.restore',{confirm:'RESTORE',backup:new File([archive],'bill-payments.rer')})
   const restored=(await (await fresh.request('/api/bills')).json()).bills.find(b=>b.id===second.id)
   assert.deepEqual(restored.paymentEvents,expected.paymentEvents)
   assert.deepEqual(restored.payable,expected.payable)
   for(const kind of ['bill','bill_settlement','bill_return']){
    const entries=await postings(kind)
    assert.deepEqual(await postings(kind,fresh),entries)
   }
   assert.equal((await fresh.command('bill.settle',replacement)).replayed,true)
   await fresh.command('bill.return',{...returned,settlementId:one.id,day:'2024-05-14',bankReference:'IN-2632'})
   const reopened=(await (await fresh.request('/api/bills')).json()).bills.find(b=>b.id===second.id)
   assert.equal(reopened.payable.state,'returned')
   await fresh.command('bill.revise',{...invoice('Vendor invoice B'),...approved})
   const history=await aging('2024-05-13',fresh)
   assert.equal(history.filter(row=>row.reference===first.id).reduce((sum,row)=>sum+row.amountCents,0),10000)
   assert.equal(history.filter(row=>row.reference===second.id&&row.bucket==='credit').reduce((sum,row)=>sum+row.amountCents,0),-10000)
   await fresh.command('bill.approve',{...approved,version:3})
   const revised={...replacement,version:3,bankReference:'OUT-1044'}
   assert.equal((await fresh.command('bill.settle',revised,{status:400})).error,'invalid_date')
   await fresh.command('bill.settle',{...revised,day:'2024-05-14'})
  }finally{await fresh.close()}
 }finally{await h.close()}
}
