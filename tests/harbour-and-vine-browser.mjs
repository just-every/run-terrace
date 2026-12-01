import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from '@playwright/test'
import {installation,tenancyInput} from './api/harness.mjs'

const example=new URL('../examples/harbour-and-vine/',import.meta.url)
const fixture=name=>readFile(new URL(name,example),'utf8')
// Melbourne is already on 20 October while both UTC and the stock office are on 19 October.
const now='2026-10-19T14:30:00.000Z'
const h=await installation({assets:true,now,workspaceFile:new URL('workspace.json',example)})
let browser
try {
 browser=await chromium.launch({headless:true})
 const context=await browser.newContext()
 await context.addCookies(h.cookie.split('; ').map(pair=>{
  const split=pair.indexOf('=')
  return {name:pair.slice(0,split),value:pair.slice(split+1),url:h.origin}
 }))
 const page=await context.newPage()
 const portfolio=await h.command('portfolio.add',{name:'Staff accommodation'})
 const properties='/app?tab=properties'
 await page.goto(h.origin+properties)
 await page.getByText('Add a property',{exact:true}).click()
 const propertyForm=page.locator('form:has(input[value="property.add"])')
 await propertyForm.getByLabel('Property name').fill('Carlton staff flat')
 await propertyForm.getByLabel('Address').fill('8 Example Lane, Carlton VIC 3053')
 await propertyForm.getByLabel('Kind').selectOption('condo')
 await propertyForm.getByLabel('Time zone').selectOption('Australia/Melbourne')
 await propertyForm.getByRole('button',{name:'Add property',exact:true}).click()
 const flat=page.locator('article').filter({has:page.getByRole('heading',{name:/Carlton staff flat/})})
 await flat.getByText('Add a unit',{exact:true}).click()
 const unitForm=flat.locator('form:has(input[value="unit.add"])')
 await unitForm.getByLabel('Unit identifier').fill('1')
 await unitForm.getByLabel('Bedrooms').fill('1')
 await unitForm.getByLabel('Bathrooms').fill('1')
 assert.equal(await unitForm.getByLabel('Rentable').inputValue(),'no')
 await unitForm.getByRole('button',{name:'Add unit',exact:true}).click()
 await flat.getByText('No leases on this unit.').waitFor()
 const checkOut=flat.getByLabel('Check-out date')
 assert.equal(await checkOut.inputValue(),'')
 await checkOut.fill('2026-10-19')
 await flat.getByRole('button',{name:'Open make-ready board'}).click()
 await flat.getByRole('heading',{name:/Make-ready from move-out/}).waitFor()
 assert.equal(await flat.getByRole('button',{name:'Open make-ready board'}).count(),0)

 const property=(await h.state()).portfolios[0].properties[0]
 assert.deepEqual([property.time_zone,property.today,property.units[0].rentable],['Australia/Melbourne','2026-10-20',0])
 const unitId=property.units[0].id
 const lease=await h.command('tenancy.create',tenancyInput)
 await h.command('unit.update',{unitId,bedrooms:1,bathrooms:1,rentable:true})
 assert.equal((await h.command('tenancy.create',{...tenancyInput,unitId},{status:400})).error,'invalid_time_zone')
 assert.equal((await h.command('tenancy.transfer',{tenancyId:lease.id,unitId,moveIn:'2026-10-21'},{status:400})).error,'invalid_time_zone')

 const workflows=async instance=>(await instance.request('/api/workflows')).json()
 const {escalationPeople}=await workflows(h)
 await h.command('workflow.template',{kind:'unit_turn',name:'Staff flat handover',escalateTo:escalationPeople[0].id,steps:await fixture('turnover-steps.txt'),reference:'Accommodation handover procedure'})
 await page.getByRole('link',{name:'Open workflows'}).click()
 await page.getByRole('button',{name:'Run now',exact:true}).click()
 await page.getByText(/Sweep: 1 started/).first().waitFor()
 const handover=page.locator('article').filter({has:page.getByRole('heading',{name:/Unit turn · Carlton staff flat/})})
 await handover.getByText('Complete this step',{exact:true}).click()
 const [first]=(await workflows(h)).runs
 assert.deepEqual([first.zone,first.step_due_on],['Australia/Melbourne','2026-10-20'])
 await handover.getByLabel('Evidence reference').fill('Carlton key register')
 await handover.getByRole('button',{name:'Record step'}).click()
 await handover.getByText(/Confirm the cleaner/).first().waitFor()
 const [second]=(await workflows(h)).runs
 assert.equal(second.step_due_on,'2026-10-21')

 const fitzroy=await h.command('property.add',{portfolioId:portfolio.id,name:'Fitzroy staff flat',address:'12 Sample Lane, Fitzroy VIC 3065',kind:'condo',timeZone:'Australia/Melbourne'})
 const roles=['portfolio_manager','maintenance_coordinator']
 const field=await h.command('custom.field.define',{portfolioId:portfolio.id,entity:'property',key:'venue_served',label:'Venue served',type:'select',options:['Fitzroy','Carlton'],required:true,readRoles:roles,reason:'Route handovers to the venue lead'})
 await h.command('custom.value.set',{fieldId:field.id,entityId:fitzroy.id,value:'Fitzroy',version:0,source:'Staff housing register'})
 await page.goto(h.origin+'/app?tab=custom')
 const fieldCard=page.locator('article').filter({has:page.getByRole('heading',{name:/Venue served/})})
 await fieldCard.getByText('Record a value',{exact:true}).click()
 const venue=fieldCard.getByLabel('Value',{exact:true})
 assert.equal(await venue.inputValue(),'')
 await venue.selectOption('Carlton')
 await fieldCard.getByLabel('Source reference').fill('Staff housing register')
 await fieldCard.getByRole('button',{name:'Record validated value'}).click()
 await fieldCard.getByText(/Carlton staff flat: Carlton/).waitFor()
 const report=await h.command('custom.report.save',{portfolioId:portfolio.id,entity:'property',name:'Staff flats by venue',readRoles:roles,spec:await fixture('venue-report.json'),reason:'Find flats by venue'})
 await page.goto(h.origin+`/app?tab=custom&reportId=${report.id}`)
 await page.getByRole('cell',{name:'Fitzroy staff flat',exact:true}).waitFor()
 await page.getByRole('searchbox',{name:'Search report'}).fill('carlton')
 await page.getByRole('button',{name:'Search',exact:true}).click()
 await page.getByText('1 matching record').waitFor()
 assert.equal(await page.getByRole('cell',{name:'Fitzroy staff flat',exact:true}).count(),0)
 const csvPath=await page.getByRole('link',{name:'Export these results as CSV'}).getAttribute('href')
 const csvResponse=await context.request.get(new URL(csvPath,h.origin).href)
 assert.equal(csvResponse.status(),200)
 const csv=await csvResponse.text()
 assert.match(csv,/Carlton staff flat/)
 assert.doesNotMatch(csv,/Fitzroy staff flat/)
 const reportPath=`/api/custom-report?id=${report.id}&q=carlton`
 const rendered=async instance=>(await instance.request(reportPath)).json()
 const original=await rendered(h)
 assert.deepEqual(original.rows.map(row=>row.cells),[{venue:'Carlton'}])
 assert.equal(original.rows[0].lineage[0].fieldId,field.id)

 const archive=await(await h.request('/api/backup')).text(),fresh=await installation({now})
 try {
  assert.equal((await fresh.request(reportPath)).status,404)
  assert.equal((await workflows(fresh)).runs.length,0)
  await fresh.formCommand('data.restore',{confirm:'RESTORE',backup:new File([archive],'staff-housing.rer')})
  assert.equal((await fresh.state()).portfolios[0].properties[0].time_zone,'Australia/Melbourne')
  assert.deepEqual(await rendered(fresh),original)
  assert.deepEqual((await workflows(fresh)).runs,[second])
 }finally{await fresh.close()}
}finally{
 await browser?.close()
 await h.close()
}
console.log('Harbour & Vine lease-free checkout, Melbourne workflow, scoped report and archive restore passed')
