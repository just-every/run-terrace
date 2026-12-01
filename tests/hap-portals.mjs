import assert from 'node:assert/strict'
export async function hapPortalFlow(h,leases,{inspect}={}){
 const first=leases[0],residentEmail='hap1@example.test',ownerEmail='synthetic-terrace-921@example.test'
 await h.stepUp()
 await h.command('portal.invite',{kind:'resident',tenancyId:first.t.id,email:residentEmail,displayName:'synthetic-terrace-920',source:'synthetic-terrace-922'})
 await h.command('portal.invite',{kind:'owner',ownerId:first.o.id,email:ownerEmail,displayName:'synthetic-terrace-921',source:'synthetic-terrace-923'})
 const residentCookie=await h.portalSignIn(residentEmail),ownerCookie=await h.portalSignIn(ownerEmail),ledger=(await h.state(first.t.id)).ledger
 const r=await h.request('/portal/api/resident?tenancyId='+first.t.id,{as:residentCookie}),resident=await r.json();assert.equal(r.status,200)
 assert.equal(resident.balanceCents,-10000);assert.equal(resident.balanceCents,ledger.balanceCents);assert.equal(resident.housingAuthority.balanceCents,ledger.hapBalanceCents);assert.equal(resident.housingAuthority.creditCents,ledger.hapCreditCents)
 assert.equal(resident.payerCorrections.length,ledger.hapEffects.length);assert.ok(!JSON.stringify(resident).includes(leases[1].t.id),'resident sees no other household remittance detail')
 assert.equal((await h.request('/portal/api/resident?tenancyId='+leases[1].t.id,{as:residentCookie})).status,404)
 const monthly=await h.request('/portal/statement?tenancyId='+first.t.id+'&month=2026-10&format=json',{as:residentCookie}),statement=await monthly.json();assert.equal(monthly.status,200);assert.equal(statement.closingCents,ledger.balanceCents);assert.equal(statement.lines.filter(l=>l.kind==='PHA-notice resident entitlement correction').length,3);assert.ok(!statement.lines.some(l=>l.receivableDeltaCents===-80000),'abatement never enters a resident statement')
 const transactionId=statement.lines.find(l=>l.id.startsWith('hap-correction:')).id;assert.equal((await h.request('/portal/transaction?tenancyId='+first.t.id+'&id='+transactionId+'&format=json',{as:residentCookie})).status,200)
 const o=await h.request('/portal/api/owner',{as:ownerCookie}),owner=await o.json();assert.equal(o.status,200)
 const components=property=>{assert.ok(property?.payerBalances);const {currency,residentCents,phaCents,totalCents}=property.payerBalances;return {currency,residentCents,phaCents,totalCents}}
 const expectedOwner={currency:'USD',residentCents:-10000,phaCents:68898,totalCents:58898}
 assert.deepEqual(owner.properties.map(p=>p.id),[first.p.id],'the original owner sees only the property they held')
 assert.deepEqual(components(owner.properties[0]),expectedOwner,'the former owner retains July resident credit and July PHA receivable only')
 const occupancy=(cookie,propertyId,asOf)=>h.request('/portal/api/owner-occupancy?'+new URLSearchParams({propertyId,asOf}),{as:cookie})
 assert.equal((await occupancy(ownerCookie,first.p.id,'2026-09-03')).status,404,'a historical PHA beneficiary cannot see a later occupancy snapshot')
 const ownerPortals=[{ownerId:first.o.id,propertyId:first.p.id,cookie:ownerCookie,expected:expectedOwner}]
 for(const [ownerId,propertyId,n,expected] of [
  [first.successor.id,first.p.id,924,{currency:'USD',residentCents:0,phaCents:80000,totalCents:80000}],
  [leases[1].o.id,leases[1].p.id,925,{currency:'USD',residentCents:40000,phaCents:217999,totalCents:257999}],
 ]){
  const email='synthetic-terrace-'+n+'@example.test'
  await h.command('portal.invite',{kind:'owner',ownerId,email,displayName:'synthetic-terrace-'+n,source:'synthetic-terrace-'+n})
  const cookie=await h.portalSignIn(email),response=await h.request('/portal/api/owner',{as:cookie}),data=await response.json();assert.equal(response.status,200)
  assert.deepEqual(data.properties.map(p=>p.id),[propertyId])
  assert.deepEqual(components(data.properties[0]),expected,'each dated beneficiary sees exact separate resident and PHA components')
  const snapshot=await occupancy(cookie,propertyId,'2026-09-03');assert.equal(snapshot.status,200)
  assert.deepEqual((await snapshot.json()).units[0].collections,n===924?[]:[{currency:'USD',cents:22004}],'received PHA allocations use their frozen beneficiary, excluding pending funds, unallocated amounts and other properties')
  if(n===925){const earlier=await occupancy(cookie,propertyId,'2026-07-02');assert.equal(earlier.status,200);assert.deepEqual((await earlier.json()).units[0].collections,[{currency:'USD',cents:20000}],'resident collections use the receipt date and exclude later PHA receipts')}
  ownerPortals.push({ownerId,propertyId,cookie,expected})
 }
 const csv=await(await h.request('/portal/statement?tenancyId='+first.t.id,{as:residentCookie})).text();assert.ok(csv.includes('Separate PHA balance'))
 if(inspect)await inspect({h,leases,phase:'payer-portals',residentCookie,ownerCookie,transactionId,ownerPortals,expected:{residentBalanceCents:-10000,phaBalanceCents:148898,phaCreditCents:0,owner:expectedOwner}})
 return {residentCookie,ownerCookie}
}
