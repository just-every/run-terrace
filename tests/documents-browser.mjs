// PORT-007 and ROLE-002 native screens at 1440 and 390: the Documents page (search, upload, new version), the staff portal-access section and each portal person's pages.
import assert from 'node:assert/strict'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {createHash} from 'node:crypto'
import {chromium} from '@playwright/test'
import {journey as documents} from './documents.mjs'
import {journey as portal} from './portal.mjs'
const out=resolve(process.env.DOCUMENT_SCREENSHOTS??'.rer/document-screens');await mkdir(out,{recursive:true})
const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH}:{}),args:['--no-sandbox','--use-mock-keychain','--password-store=basic']})
const open=async(origin,cookie,names)=>{const context=await browser.newContext();await context.addCookies(cookie.split('; ').map(pair=>{const i=pair.indexOf('=');return{name:pair.slice(0,i),value:pair.slice(i+1),url:origin}}));return {context,page:await context.newPage()}}
const shoot=async(page,name)=>{for(const [width,height] of [[1440,900],[390,844]]){await page.setViewportSize({width,height});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' fits '+width);await page.screenshot({path:join(out,`${name}-${width}.png`),fullPage:true})}}
try{
 await documents({assets:true,inspect:async({phase,r,north,staff,privateDoc,privateBytes,sentinel})=>{
  if(phase==='restricted'){
   const {context,page}=await open(r.origin,staff.manager)
   await page.setViewportSize({width:1440,height:900})
   await page.goto(r.origin+'/app?tab=documents&q=Private+identity')
   await page.getByRole('heading',{name:'Documents',exact:true,level:2}).waitFor()
   assert.ok(!(await page.content()).includes(sentinel),'native restricted display omits sensitive metadata')
   const pending=page.waitForEvent('download');await page.getByRole('link',{name:'Download original',exact:true}).click()
   const download=await pending,path=join(out,'restricted-original.pdf');await download.saveAs(path)
   assert.equal(createHash('sha256').update(await readFile(path)).digest('hex'),createHash('sha256').update(privateBytes).digest('hex'),'the native action downloads the exact original')
   const people=page.getByRole('link',{name:'Manage people'}),tip=page.getByRole('tooltip',{name:'Manage people'})
   await people.hover();await tip.waitFor({state:'visible'});await page.mouse.move(0,0)
   await people.focus();assert.ok(await tip.isVisible(),'the icon-only people control has a keyboard tooltip')
   await page.getByRole('heading',{name:'Documents',exact:true,level:2}).click()
   assert.equal(await page.locator('body[data-view=documents] .pill').evaluateAll(nodes=>nodes.every(node=>parseFloat(getComputedStyle(node).fontSize)>=13)),true,'restricted status text is readable')
   await shoot(page,'restricted-document-authorized')
   await context.close()
   const denied=await open(r.origin,staff.leasing)
   await denied.page.setViewportSize({width:1440,height:900});await denied.page.goto(r.origin+'/app?tab=documents')
   assert.ok(!(await denied.page.content()).includes(sentinel),'a prohibited reader sees no restricted metadata')
   assert.equal(await denied.page.locator('a[href*="'+privateDoc.versionId+'"]').count(),0,'a prohibited reader has no download action')
   await shoot(denied.page,'restricted-document-withheld');await denied.context.close()
   return
  }
  const {context,page}=await open(r.origin,r.cookie)
  await page.goto(r.origin+'/app?tab=documents&q=4B');await page.getByRole('heading',{name:'Documents',exact:true,level:2}).waitFor()
  assert.ok(await page.getByText('Lease with amendments').count()>0);assert.ok(await page.getByRole('link',{name:'Download original'}).count()>0)
  await shoot(page,'documents-search')
  const upload=page.locator('details:has(summary:text("Upload a document"))');await upload.locator('summary').click()
  await upload.locator('select[name=tenancyId]').selectOption(north.t.id);await upload.locator('select[name=kind]').selectOption('notice')
  await upload.locator('input[name=title]').fill('Pest treatment notice');await upload.locator('input[name=source]').fill('Posted at the door 5 Nov')
  const noteFile=join(out,'pest-notice.txt');await writeFile(noteFile,'Pest treatment on Friday between 9 and 11');await upload.locator('input[name=file]').setInputFiles(noteFile)
  await shoot(page,'documents-upload-open')
  await Promise.all([page.waitForURL(/tab=documents/),upload.getByRole('button',{name:'Store document'}).click()])
  await page.goto(r.origin+'/app?tab=documents&q=pest+treatment');assert.ok(await page.getByText('Pest treatment notice').count()>0,'a native upload is found by its content');assert.ok(await page.getByText(/Found by its details/).count()===0)
  await shoot(page,'documents-content-hit')
  await page.goto(r.origin+'/app?tab=documents&q=4B');const revise=page.locator('article:has-text("Lease with amendments") details:has(summary:text("Upload a new version"))').first();await revise.locator('summary').click()
  await shoot(page,'documents-new-version');await context.close()
  for(const role of ['leasing','accountant']){
   const {context,page}=await open(r.origin,staff[role]);await page.goto(r.origin+'/app?tab=documents')
   assert.equal(await page.getByRole('heading',{name:'Screening report',exact:true}).count(),0)
   if(role==='accountant'){
    await page.getByRole('heading',{name:'Owner 1099 copy',exact:false}).waitFor()
    assert.equal(await page.getByText('Upload a document',{exact:true}).count(),0)
    assert.equal(await page.getByText('Upload a new version',{exact:true}).count(),0)
   }else{
    await page.getByRole('heading',{name:'Rental application',exact:false}).waitFor()
    assert.equal(await page.getByRole('heading',{name:'Owner 1099 copy',exact:false}).count(),0)
   }
   await shoot(page,'documents-'+role);await context.close()
  }
 }})
 await portal({assets:true,revokeDelegate:async({r,north,cookies})=>{
  await r.request('/portal/signin',{method:'POST',as:'',form:new URLSearchParams({email:['northres','example.test'].join('@')})})
  const context=await browser.newContext(),page=await context.newPage();await page.goto(r.origin+'/portal/accept?token='+r.portalToken(['northres','example.test'].join('@')))
  await shoot(page,'portal-open-link');await page.getByRole('button',{name:'Continue',exact:true}).click();await page.waitForURL(r.origin+'/portal')
  await page.goto(r.origin+'/portal/lease?tenancy='+north.id)
  await page.getByRole('button',{name:'Revoke access',exact:true}).click();await page.getByRole('status').waitFor()
  assert.equal(await page.getByRole('button',{name:'Revoke access',exact:true}).count(),0)
  await shoot(page,'portal-delegate-revoked');await context.close()
 },inspect:async({phase,r,north,cookies,photoFiles})=>{
  if(phase==='staff-portal'){const {context,page}=await open(r.origin,r.cookie);await page.goto(r.origin+'/app?tab=settings');await page.getByRole('heading',{name:'Portal access',exact:true,level:2}).waitFor();await page.locator('details:has(summary:text("Invite a resident"))').locator('summary').click();await shoot(page,'portal-staff-access');for(const [width,height] of [[1440,900],[390,844]]){await page.setViewportSize({width,height});await page.locator('details:has(summary:text("Invite a resident"))').screenshot({path:join(out,`portal-staff-invite-form-${width}.png`)})}await context.close()}
  if(phase==='vendor-response'){
   const {context,page}=await open(r.origin,cookies.vendor1)
   await page.goto(r.origin+'/portal/work');await page.getByRole('heading',{name:'Your work',exact:true}).waitFor()
   await page.locator('form[action="/portal/work-response"]').getByRole('checkbox').check();await shoot(page,'vendor-response-review')
   await page.getByRole('button',{name:'Accept work',exact:true}).click()
   await page.getByRole('status').filter({hasText:'Your response: accepted'}).waitFor();await shoot(page,'vendor-response-accepted')
   await context.close()
  }
  if(phase==='vendor-completion-photos'){
   const {context,page}=await open(r.origin,cookies.vendor1)
   await page.setViewportSize({width:390,height:844})
   await page.goto(r.origin+'/portal/work')
   await page.getByText('Completion photos',{exact:true}).click()
   const form=page.locator('form[action="/portal/completion-photos"]')
   await form.getByLabel('Before photo').setInputFiles(photoFiles.before)
   await form.getByLabel('After photo').setInputFiles(photoFiles.after)
   await form.getByRole('checkbox').check();await shoot(page,'vendor-completion-photos-form')
   await page.setViewportSize({width:390,height:844})
   await form.getByRole('button',{name:'Submit photos for review'}).click()
   await page.getByText(/Submitted for staff review ·/).waitFor();await shoot(page,'vendor-completion-photos-submitted')
   await context.close()
  }
  if(phase==='vendor-completion-photos-review'){
   const {context,page}=await open(r.origin,r.cookie)
   await page.goto(r.origin+'/app?tab=work&tenancy='+north.id)
   await page.getByText('Review vendor completion photos (1)',{exact:true}).click()
   await shoot(page,'staff-completion-photos-review')
   const pending=page.waitForEvent('download')
   await page.getByRole('link',{name:'Download before photo',exact:true}).click()
   const download=await pending
   assert.ok((await readFile(await download.path())).equals(photoFiles.before.buffer),'staff downloads the exact before original')
   await context.close()
  }
  if(phase==='vendor-estimate'){
   const {context,page}=await open(r.origin,cookies.vendor1)
   await page.goto(r.origin+'/portal/work')
   await page.getByText('Submit an estimate',{exact:true}).click()
   const f=page.locator('form[action="/portal/estimate"]')
   await f.getByLabel('Estimated scope').fill('Replace the kitchen valve and test the seal')
   await f.getByLabel('Available from').fill('2026-11-01')
   await f.getByLabel('Amount before tax').fill('180.00');await f.getByLabel('Tax',{exact:true}).fill('18.00')
   await f.getByRole('checkbox').check();await shoot(page,'vendor-estimate-review')
   await f.getByRole('button',{name:'Submit estimate',exact:true}).click()
   await page.getByText(/Replace the kitchen valve and test the seal.*submitted for staff review/).waitFor()
   await shoot(page,'vendor-estimate-submitted');await context.close()
  }
  if(phase==='vendor-appointment'||phase==='vendor-appointment-cancelled'||phase==='vendor-appointment-withdraw'){
   const {context,page}=await open(r.origin,cookies.vendor1)
   await page.goto(r.origin+'/portal/work')
   await page.getByRole('heading',{name:'Appointment',exact:true}).waitFor()
   if(phase==='vendor-appointment'){
    await page.getByLabel('Response reason').fill('Available for the displayed window')
    await page.getByLabel('I confirm this response to the displayed appointment.').check()
    assert.equal(await page.getByRole('button',{name:'Confirm appointment',exact:true}).count(),1)
    assert.equal(await page.getByRole('button',{name:'Cancel appointment',exact:true}).count(),1)
   }else if(phase==='vendor-appointment-withdraw'){
    await page.getByLabel('Response reason').fill('River withdrew')
    await page.getByLabel('I confirm this response to the displayed appointment.').check()
    await shoot(page,'vendor-cancellation-review')
    await page.getByRole('button',{name:'Cancel appointment',exact:true}).click()
    await page.getByRole('status').filter({hasText:'Appointment: cancelled'}).waitFor()
   }else{
    await page.getByRole('status').filter({hasText:'Appointment: cancelled'}).waitFor()
    assert.equal(await page.getByRole('button',{name:'Cancel appointment',exact:true}).count(),0)
   }
   assert.ok(!(await page.content()).includes('PRIVATE-KEY-SENTINEL'))
   await shoot(page,phase)
   if(phase==='vendor-appointment'){
    await page.getByRole('button',{name:'Confirm appointment',exact:true}).click()
    await page.getByRole('status').filter({hasText:'vendor confirmed'}).waitFor()
    await shoot(page,'vendor-appointment-confirmed')
   }
   await context.close()
  }
  if(phase==='portal-people'){
   for(const [name,cookie,path] of [['resident',cookies.resident,'/portal/lease?tenancy='+north.id],['delegate',cookies.delegate,'/portal/lease?tenancy='+north.id],['owner',cookies.owner1,'/portal/owner'],['sold-owner',cookies.owner2,'/portal/owner'],['sold-owner-statement',cookies.owner2,'/portal/owner-statement?from=2026-10-01&to=2026-12-31'],['owner-statement',cookies.owner1,'/portal/owner-statement?from=2026-01-01&to=2026-12-31'],['vendor',cookies.vendor2,'/portal/work'],['home',cookies.resident,'/portal']]){const {context,page}=await open(r.origin,cookie);await page.goto(r.origin+path);await page.getByRole('heading',{level:1}).waitFor();if(name==='delegate')assert.equal(await page.getByRole('heading',{name:'Recorded payments'}).count(),0);await shoot(page,'portal-'+name);await context.close()}
   const {context,page}=await open(r.origin,cookies.owner2)
   for(const [width,height] of [[1440,900],[390,844]]){
    await page.setViewportSize({width,height})
    await page.goto(r.origin+'/portal/owner')
    const property=page.getByLabel('Property',{exact:true})
    assert.equal(await property.locator('option').count(),1)
    await property.selectOption({label:'North House · 1 North Road, Oakland, CA 94607'})
    await page.getByLabel('As of date').fill('2026-09-30')
    await page.getByRole('button',{name:'View occupancy and rent'}).click()
    const table=page.getByRole('table').filter({has:page.getByRole('columnheader',{name:'Contracted rent'})})
    await table.getByRole('row').filter({hasText:'4B'}).getByRole('cell',{name:'$500.00',exact:true}).waitFor()
    await table.getByRole('row').filter({hasText:'4C'}).getByRole('cell',{name:'Vacant',exact:true}).waitFor()
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'owner occupancy fits '+width)
   }
   await context.close()
  }
  if(phase==='portal-revoked'){const {context,page}=await open(r.origin,cookies.resident);await page.goto(r.origin+'/portal/lease?tenancy='+north.id);assert.equal(new URL(page.url()).pathname,'/portal/signin');await shoot(page,'portal-access-ended');await context.close()}
 }})
}finally{await browser.close()}
