import {residentDepositReceipt} from './deposits'
import branding from '../branding.json'
import {residentPreference,saveResidentPreference,residentOriginal,residentReceipt} from './resident-account'
import {residentSettings} from './resident-settings-view'
import {externalThreads,externalThreadPost,threadFile} from './portal-threads'
import {externalThreadView} from './portal-thread-view'
import {ownerInvoiceFile,ownerInvoices} from './owner-invoices'
import {ownerPublicationHistory} from './owner-publication-records'
import {publishedOwnerStatement} from './owner-publications'
import {monthlyStatementCsv} from './owner-publication-view'
import {deliveryDocument} from './resident-deliveries'
import {residentDocumentResponse} from './resident-delivery-http'
import {residentPdf} from './resident-pdf'
import {vendorInvoice} from './portal-vendor-invoices'
import {vendorAppointmentProposal} from './portal-vendor-proposals'
import {submitRequestedQuote,vendorQuoteRequests} from './quote-requests'
import {completionPhotoForm,submitCompletionPhotos} from './portal-vendor-completion'
import {portalMedia} from './field-evidence-media-portal'
import {portalCard} from './card-http'
import {vendorAppointment,vendorEstimate,respondToWork} from './portal-vendor'
import {externalRequest,completeRequest} from './action-requests'
import {actionPage} from './action-request-view'
import {portalReport} from './report-deliveries'
import { answerRequest, requestData, requestPhoto, residentRequests, submitRequest } from './portal-requests'
import { requestDetail, requestList } from './portal-request-view'
import {residentDeliveryList,residentMonthlyStatement,residentMonthlyCsv,residentMonthlyPage,residentTransaction,residentTransactionPage} from './resident-statements'
// ROLE-002: the /portal door. It is separate from /app and /api: a portal cookie reaches nothing there, and a staff cookie reaches
// nothing here. Every request reads the live session, person and grants, then answers for the one record a grant names.
// An unknown or unshared record is always a plain 404, never a hint that it exists.
import { Fault, audit, guard, insist, recordRead, sql, type Context, type Row } from './core'
import type { Bindings } from '../auth.server'
import { csv } from './exports'
import { ownerStatementTable } from './owners'
import { invoiceFile, ownerData, ownerOccupancy, ownerPeriodStatement, ownerRepairPhoto, ownerRepairUpdates, residentCsv, residentData, vendorData } from './portal-data'
import { COOKIE, current, portalContext, redeem, hash, linkExpiry, secret, type Portal } from './portal-session'
import { acceptPage, depositReceiptPage, failurePage, homePage, leasePage, monthlyOwnerStatementPage, ownerPage, ownerRepairPage, shell, signinPage, statementPage, workPage } from './portal-view'

const headers = (extra: Record<string, string> = {}) => ({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; form-action 'self'; frame-ancestors 'none'", ...extra })
// A native POST needs its Origin header. no-referrer makes browsers send Origin: null on form navigation; strict-origin
// keeps that same-origin proof without putting a portal path, invitation token or tenancy id in a Referer header.
const html = (body: string, status = 200, extra: Record<string, string> = {}) => new Response(body, { status, headers: headers({ 'content-type': 'text/html;charset=utf-8', 'referrer-policy': 'strict-origin', ...extra }) })
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: headers() })
const missing = (api: boolean) => api ? json({ error: 'not_found', message: 'Not found.' }, 404) : html(shell('Not found', '<section><p>That page is not available to you.</p><p><a href="/portal">Back to your portal</a></p></section>'), 404)
const cookie = (env: Bindings, value: string, age: number) => `${COOKIE}=${value}; Path=/portal; HttpOnly; SameSite=Lax; Max-Age=${age}${env.AUTH_ORIGIN.startsWith('https') ? '; Secure' : ''}`

export async function portalResponse(request: Request, env: Bindings): Promise<Response> {
 const url = new URL(request.url), now = new Date().toISOString(), path = url.pathname.replace(/\/$/, '') || '/portal', api = path.startsWith('/portal/api/') || ['/portal/receipt', '/portal/deposit-receipt', '/portal/lease-document', '/portal/thread-file', '/portal/resident-document', '/portal/report', '/portal/statement', '/portal/transaction', '/portal/owner-statement', '/portal/owner-invoice', '/portal/owner-repair-photo', '/portal/invoice-file', '/portal/record-media'].includes(path)
 const completionPhotos = path === '/portal/completion-photos' || path === '/portal/api/completion-photos'
 try {
  if (url.origin !== env.AUTH_ORIGIN) return html(shell('Forbidden', '<p>The request origin does not match this installation.</p>'), 403)
  if (request.method === 'POST') insist(request.headers.get('origin') === env.AUTH_ORIGIN && request.headers.get('sec-fetch-site') !== 'cross-site', 'origin', 'Same-origin confirmation is required.', 403)
  else insist(request.method === 'GET', 'method', 'Method not allowed.', 405)
  const form = request.method === 'POST' && !completionPhotos ? await request.formData().catch(() => new FormData()) : new FormData()
  if (path === '/portal/signin') {
   if (request.method === 'GET') return html(signinPage())
   const to = String(form.get('email') ?? '').trim().toLowerCase(), since = new Date(Date.parse(now) - 60000).toISOString()
   // The answer never says whether an address has access. A link is made only for an active person, at most one a minute.
   for (const p of to ? (await env.DB.prepare("SELECT id,email FROM tt_portal_identities WHERE email=? AND status='active' AND NOT EXISTS(SELECT 1 FROM tt_portal_links WHERE identity_id=tt_portal_identities.id AND purpose='signin' AND created_at>?)").bind(to, since).all<Row>()).results : []) {
    const token = secret()
    // Requests made at once can all pass the check above; the insert repeats it, so only the one that claims the minute sends.
    const claimed = await env.DB.prepare("INSERT INTO tt_portal_links(token_hash,identity_id,purpose,created_at,expires_at) SELECT ?,?,'signin',?,? WHERE NOT EXISTS(SELECT 1 FROM tt_portal_links WHERE identity_id=? AND purpose='signin' AND created_at>?) RETURNING token_hash").bind(await hash(token), p.id, now, linkExpiry(now), p.id, since).first()
    if (claimed) await sendSignin(env, p.email, token)
   }
   return html(signinPage('If that address has portal access, a sign-in link has been sent to it.'), 202)
  }
  if (path === '/portal/accept') {
   const token = String(request.method === 'POST' ? form.get('token') ?? '' : url.searchParams.get('token') ?? '')
   if (request.method === 'GET') return token ? html(acceptPage(token)) : html(failurePage('This link is not valid.'), 400)
   const made = token ? await redeem(env.DB, token, now) : null
   if (!made) return html(failurePage('This link is not valid, has expired or was already used.'), 400)
   return new Response(null, { status: 303, headers: headers({ location: '/portal', 'set-cookie': cookie(env, made.session, 43200) }) })
  }
  const portal = await current(env.DB, request.headers.get('cookie'), now)
  if (!portal) return api ? json({ error: 'unauthorized', message: 'Sign in first.' }, 401) : new Response(null, { status: 303, headers: headers({ location: '/portal/signin' }) })
  if (path === '/portal/signout') { await env.DB.prepare('UPDATE tt_portal_sessions SET revoked_at=? WHERE hash=?').bind(now, portal.sessionHash).run(); return new Response(null, { status: 303, headers: headers({ location: '/portal/signin', 'set-cookie': cookie(env, '', 0) }) }) }
  const c = portalContext(env.DB, portal, now, env.SESSION_SECRET), mine = (key: string, value: unknown) => portal.grants.find(g => g[key] === value)
  if(path==='/portal/record-media'){
   insist(request.method==='GET','method','Method not allowed.',405)
   return await portalMedia(c,portal,url)
  }
  if(completionPhotos){
   insist(request.method==='POST','method','Method not allowed.',405)
   if(!portal.grants.some(g=>g.access==='vendor'))return missing(api)
   const submission=await submitCompletionPhotos(c,portal,await completionPhotoForm(request))
   return api?json(submission):new Response(null,{status:303,headers:headers({location:'/portal/work#completion-photos-'+encodeURIComponent(submission.jobId)})})
  }
  if(['/portal/settings','/portal/api/preferences','/portal/lease-document','/portal/receipt','/portal/deposit-receipt'].includes(path)){
   const tenancyId=request.method==='POST'?String(form.get('tenancyId')??''):url.searchParams.get('tenancyId')
   const g=portal.grants.find(g=>g.access==='resident'&&g.tenancy_id===tenancyId)
   if(!g)return missing(api)
   if(path==='/portal/lease-document'){insist(request.method==='GET','method','Use GET.',405);return await residentOriginal(c,g,url.searchParams.get('id')??'',url.searchParams.get('source')??'document')}
   if(path==='/portal/deposit-receipt'){
    insist(request.method==='GET','method','Use GET.',405)
    const receipt=await residentDepositReceipt(c,g,url.searchParams.get('id'))
    await recordRead(c,'portal.read:deposit-receipt',receipt.id)
    return url.searchParams.get('format')==='json'?json(receipt):html(depositReceiptPage(portal.identity,receipt))
   }
   if(path==='/portal/receipt'){
    insist(request.method==='GET','method','Use GET.',405)
    const d=await residentReceipt(c,g,url.searchParams.get('id')??'');await recordRead(c,'portal.read:receipt',d.receipt.id)
    const format=url.searchParams.get('format')??'pdf'
    insist(['pdf','csv','json'].includes(format),'receipt_format','Choose PDF, CSV or JSON.')
    if(format==='json')return json(d)
    return new Response(format==='pdf'?residentPdf(d,true):residentMonthlyCsv(d),{headers:headers({'content-type':format==='pdf'?'application/pdf':'text/csv;charset=utf-8','content-disposition':'attachment; filename="terrace-payment-receipt.'+format+'"'})})
   }
   if(request.method==='POST'){
    const result=await saveResidentPreference(c,portal,g,Object.fromEntries(form))
    return api?json(result):new Response(null,{status:303,headers:headers({location:'/portal/settings?tenancyId='+encodeURIComponent(g.tenancy_id)+'&saved=1'})})
   }
   const data=await residentPreference(c,g)
   return api?json(data):html(residentSettings(portal.identity,g.tenancy_id,data,url.searchParams.has('saved')))
  }
  if(path==='/portal/thread-file')return await threadFile(c,url.searchParams.get('id')??'',portal)
  if(['/portal/threads','/portal/api/threads'].includes(path)){
   if(request.method==='POST'){const result=await externalThreadPost(c,portal,Object.fromEntries(form));return api?json(result):new Response(null,{status:303,headers:headers({location:'/portal/threads'})})}
   const data=await externalThreads(c,portal,Object.fromEntries(url.searchParams));return api?json(data):html(shell('Your conversations',externalThreadView(data),{...portal.identity,can_threads:true}))
  }
  if(['/portal/card','/portal/api/card'].includes(path))return await portalCard(request,env,c,portal,form)
  if(['/portal/api/invoice','/portal/invoice'].includes(path)){
   insist(request.method==='POST','method','Method not allowed.',405)
   insist(Number(request.headers.get('content-length')??0)<=6*1024*1024,'body_limit','Invoice submission is too large.',413)
   const invoice=await vendorInvoice(c,portal,form)
   return path.startsWith('/portal/api/')?json(invoice):new Response(null,{status:303,headers:headers({location:'/portal/work'})})
  }
  if(['/portal/api/estimate','/portal/estimate'].includes(path)){
   insist(request.method==='POST','method','Method not allowed.',405)
   const estimate=await vendorEstimate(c,portal,form)
   return path.startsWith('/portal/api/')?json(estimate):new Response(null,{status:303,headers:headers({location:'/portal/work'})})
  }
  if(['/portal/api/quote','/portal/quote'].includes(path)){
   insist(request.method==='POST','method','Method not allowed.',405)
   const quote=await submitRequestedQuote(c,portal,form)
   return api?json(quote):new Response(null,{status:303,headers:headers({location:'/portal/work#quote-requests'})})
  }
  if(['/portal/api/appointment-proposal','/portal/appointment-proposal'].includes(path)){
   insist(request.method==='POST','method','Method not allowed.',405)
   const proposal=await vendorAppointmentProposal(c,portal,form)
   return path.startsWith('/portal/api/')?json(proposal):new Response(null,{status:303,headers:headers({location:'/portal/work'})})
  }
  if(['/portal/api/appointment-response','/portal/appointment-response'].includes(path)){
   insist(request.method==='POST','method','Method not allowed.',405)
   const response=await vendorAppointment(c,portal,form)
   return path.startsWith('/portal/api/')?json(response):new Response(null,{status:303,headers:headers({location:'/portal/work'})})
  }
  if(['/portal/api/work-response','/portal/work-response'].includes(path)){
   insist(request.method==='POST','method','Method not allowed.',405)
   const response=await respondToWork(c,portal,form)
   return path.startsWith('/portal/api/')?json(response):new Response(null,{status:303,headers:headers({location:'/portal/work'})})
  }
  if(path==='/portal/request') {
   const token=String(request.method==='POST'?form.get('token')??'':url.searchParams.get('token')??'')
   const r=await externalRequest(c,portal,token)
   if(request.method==='GET'&&url.searchParams.get('file')==='1') {
    insist(r.document_version_id,'not_found','Document not found.',404)
    const original=await env.DB.prepare('SELECT bytes,name,media_type,sha256 FROM tt_document_versions WHERE id=? AND sha256=?').bind(r.document_version_id,r.document_sha256).first<Row>()
    insist(original,'not_found','Document not found.',404);await recordRead(c,'portal.request.document',r.id)
    return new Response(new Uint8Array(original.bytes),{headers:headers({'content-type':original.media_type,'content-disposition':'attachment; filename="'+String(original.name).replace(/[^a-zA-Z0-9._-]/g,'_')+'"','content-security-policy':"default-src 'none'; sandbox"})})
   }
   if(request.method==='POST'){const done=await completeRequest(c,portal,r,Object.fromEntries(form));return html(actionPage(done,token,portal.identity,'Your action was recorded.'))}
   return html(actionPage(r,token,portal.identity))
  }
  if (path === '/portal/delegate/revoke') {
   // The resident on a lease ends a delegated contact's access to it: the grant and the contact's open sessions, in history.
   insist(request.method === 'POST', 'method', 'Method not allowed.', 405)
   const grant = await env.DB.prepare("SELECT * FROM tt_portal_grants WHERE id=? AND access='delegate' AND revoked_at IS NULL").bind(String(form.get('grantId') ?? '')).first<Row>()
   if (!grant || !portal.grants.some(g => g.access === 'resident' && g.tenancy_id === grant.tenancy_id)) return missing(false)
   c.tenancyId = grant.tenancy_id
   await env.DB.batch([guard(c, "EXISTS(SELECT 1 FROM tt_portal_grants WHERE identity_id=? AND tenancy_id=? AND access='resident' AND revoked_at IS NULL)", portal.identity.id, grant.tenancy_id),
    sql(c, "UPDATE tt_portal_grants SET revoked_by=?,revoked_at=?,revoke_reason='Revoked by the resident' WHERE id=? AND revoked_at IS NULL", c.actor.id, now, grant.id),
    sql(c, 'UPDATE tt_portal_sessions SET revoked_at=? WHERE identity_id=? AND revoked_at IS NULL', now, grant.identity_id), audit(c, 'portal.revoke', grant.id)])
   return new Response(null, { status: 303, headers: headers({ location: `/portal/lease?tenancy=${encodeURIComponent(grant.tenancy_id)}&revoked=1` }) })
  }
  if (['/portal/repairs','/portal/repair','/portal/repair-file'].includes(path)) {
   if (request.method === 'POST') {
    insist(path !== '/portal/repair-file','method','Method not allowed.',405)
    const key = path === '/portal/repairs' ? await submitRequest(c,portal,form,env) : await answerRequest(c,portal,form)
    return new Response(null,{status:303,headers:headers({location:'/portal/repair?id='+encodeURIComponent(key)})})
   }
   if (path === '/portal/repairs') return html(shell('Repair requests',requestList(await residentRequests(c,portal,url.searchParams.get('tenancy'))),portal.identity))
   if (path === '/portal/repair') return html(shell('Repair tracking',requestDetail(await requestData(c,portal,url.searchParams.get('id'))),portal.identity))
   const f = await requestPhoto(c,portal,String(url.searchParams.get('id') ?? ''))
   return new Response(new Uint8Array(f.bytes),{headers:headers({'content-type':f.media_type,'content-disposition':`attachment; filename="${String(f.name).replace(/[^a-zA-Z0-9._-]/g,'_')}"`,'content-security-policy':"default-src 'none'; sandbox"})})
  }
  insist(request.method === 'GET', 'method', 'Method not allowed.', 405)
  if (path === '/portal') {
   const labelled = await Promise.all(portal.grants.map(async (g): Promise<Row> => ({ ...g, label: g.tenancy_id ? (await env.DB.prepare('SELECT address FROM tt_tenancies WHERE id=? AND erased_at IS NULL').bind(g.tenancy_id).first<Row>())?.address ?? 'Lease' : '' })))
   return html(homePage(portal.identity, labelled.filter(g => g.label || !g.tenancy_id)))
  }
  if(path==='/portal/resident-document'){const d=await deliveryDocument(c,String(url.searchParams.get('id')||''),portal);await recordRead(c,'portal.read:resident-document',d.delivery.id);return residentDocumentResponse(d,url.searchParams.get('format')??'html',portal.identity)}
  if(path==='/portal/report'){const statement=await portalReport(c,portal,String(url.searchParams.get('id')||''));return url.searchParams.get('format')==='json'?json(statement):html(statementPage(portal.identity,statement))}
  if (path === '/portal/api/me') return json({ person: { id: portal.identity.id, kind: portal.identity.kind, name: portal.identity.display_name }, grants: portal.grants.map(g => ({ id: g.id, access: g.access, tenancyId: g.tenancy_id, ownerId: g.owner_id, vendorId: g.vendor_id })) })
  if(path==='/portal/transaction'||(path==='/portal/statement'&&url.searchParams.has('month'))){
   const grant=mine('tenancy_id',url.searchParams.get('tenancyId'));if(!grant||grant.access!=='resident')return missing(true)
   const format=url.searchParams.get('format')??'html';insist(['html','csv','json','pdf'].includes(format),'statement_format','Choose HTML, PDF, CSV or JSON.')
   if(path==='/portal/transaction'){const d=await residentTransaction(c,grant,url.searchParams.get('id'));await recordRead(c,'portal.read:transaction',d.transaction.id);return format==='json'?json(d):html(residentTransactionPage(portal.identity,d))}
   const d=await residentMonthlyStatement(c,grant,url.searchParams.get('month'));await recordRead(c,'portal.read:monthly-statement',d.tenancy.id+':'+d.month)
   if(format==='pdf')return new Response(residentPdf(d),{headers:headers({'content-type':'application/pdf','content-disposition':'attachment; filename="terrace-monthly-statement.pdf"'})})
   if(format==='csv')return new Response(residentMonthlyCsv(d),{headers:headers({'content-type':'text/csv;charset=utf-8','content-disposition':'attachment; filename="terrace-monthly-statement.csv"'})})
   return format==='json'?json(d):html(residentMonthlyPage(portal.identity,{...d,deliveries:await residentDeliveryList(c,grant)}))
  }
  const resident = async () => { const g = mine('tenancy_id', url.searchParams.get(path.startsWith('/portal/api') ? 'tenancyId' : path === '/portal/statement' ? 'tenancyId' : 'tenancy')); return g ? residentData(c, g) : null }
  if (['/portal/lease', '/portal/api/resident', '/portal/statement'].includes(path)) {
   const d = await resident(); if (!d) return missing(api)
   if (path === '/portal/api/resident') return json(d)
   if (path === '/portal/statement') { await recordRead(c, 'portal.read:statement', d.tenancy.id); return new Response(residentCsv(d), { headers: headers({ 'content-type': 'text/csv;charset=utf-8', 'content-disposition': 'attachment; filename="terrace-statement.csv"' }) }) }
   await recordRead(c, 'portal.read:lease', d.tenancy.id); return html(leasePage(portal.identity, d, url.searchParams.has('revoked')))
  }
  const ownerGrant = portal.grants.find(g => g.owner_id), vendorGrant = portal.grants.find(g => g.vendor_id)
  if (path === '/portal/owner-repair' || path === '/portal/owner-repair-photo') {
   insist(request.method === 'GET', 'method', 'Use GET.', 405)
   if (!ownerGrant) return missing(api)
   const jobId = url.searchParams.get('id') ?? ''
   if (path === '/portal/owner-repair-photo') {
    const photoId = url.searchParams.get('photo') ?? ''
    const photo = await ownerRepairPhoto(c, ownerGrant.owner_id, jobId, photoId)
    if (!photo) return missing(true)
    await recordRead(c, 'portal.read:owner-repair-photo', photoId)
    return new Response(photo.bytes, {headers: headers({'content-type': photo.type, 'content-security-policy': "default-src 'none'; sandbox"})})
   }
   const [repair] = await ownerRepairUpdates(c, ownerGrant.owner_id, jobId)
   if (!repair) return missing(false)
   await recordRead(c, 'portal.read:owner-repair', jobId)
   return html(ownerRepairPage(portal.identity, repair))
  }
  if(path==='/portal/owner-invoice'){
   if(!ownerGrant)return missing(true)
   const f=await ownerInvoiceFile(c,ownerGrant.owner_id,String(url.searchParams.get('id')??''));if(!f)return missing(true)
   await recordRead(c,'portal.read:owner-invoice',f.id)
   return new Response(new Uint8Array(f.bytes),{headers:headers({'content-type':f.type,'content-disposition':'attachment; filename="'+String(f.name).replace(/[^a-zA-Z0-9._-]/g,'_')+'"','content-security-policy':"default-src 'none'; sandbox"})})
  }
  if (['/portal/owner', '/portal/api/owner', '/portal/api/owner-occupancy', '/portal/api/owner-invoices', '/portal/owner-statement'].includes(path)) {
   if (!ownerGrant) return missing(api)
   if(path==='/portal/owner-statement'&&url.searchParams.has('month')){
    const statement=await publishedOwnerStatement(c,ownerGrant.owner_id,url.searchParams.get('month'),url.searchParams.get('version'))
    const format=url.searchParams.get('format')??'html'
    await recordRead(c,'portal.read:owner-statement',`${ownerGrant.owner_id} ${statement.month} v${statement.version}`)
    if(format==='csv')return new Response(csv(monthlyStatementCsv(statement)),{headers:headers({
     'content-type':'text/csv;charset=utf-8','content-disposition':`attachment; filename="terrace-owner-${statement.month}-v${statement.version}.csv"`,
    })})
    return format==='json'?json(statement):html(monthlyOwnerStatementPage(portal.identity,statement))
   }
   const propertyId = url.searchParams.get('propertyId'), asOf = url.searchParams.get('asOf')
   let occupancy = null
   if (path === '/portal/api/owner-occupancy' || (path === '/portal/owner' && (propertyId !== null || asOf !== null))) {
    occupancy = await ownerOccupancy(c, ownerGrant.owner_id, propertyId, asOf)
    if (!occupancy) return missing(api)
    await recordRead(c, 'portal.read:owner-occupancy', `${occupancy.propertyId} ${occupancy.asOf}`)
    if (api) return json(occupancy)
   }
   const d = await ownerData(c, ownerGrant.owner_id), today = now.slice(0, 10), first = d.properties.flatMap(p => p.periods.map(x => x.from)).sort()[0] ?? today
   if (path === '/portal/api/owner' || path === '/portal/owner') {
    const data = {...d, repairUpdates: await ownerRepairUpdates(c, ownerGrant.owner_id)}
    return path === '/portal/api/owner' ? json(data) : html(ownerPage(portal.identity, data, first, today, await ownerPublicationHistory(c,ownerGrant.owner_id), occupancy))
   }
   const from = url.searchParams.get('from') ?? first, to = url.searchParams.get('to') ?? today, base = await ownerPeriodStatement(c, ownerGrant.owner_id, from, to), s = {...base,invoices:await ownerInvoices(c,ownerGrant.owner_id,base.expenses)}, format = url.searchParams.get('format') ?? 'html'
   if(path==='/portal/api/owner-invoices'){await recordRead(c,'portal.read:owner-invoices',ownerGrant.owner_id);return json({invoices:s.invoices})}
   await recordRead(c, 'portal.read:owner-statement', `${ownerGrant.owner_id} ${s.from}..${s.to}`)
   if (format === 'csv') return new Response(csv(ownerStatementTable(s)), { headers: headers({ 'content-type': 'text/csv;charset=utf-8', 'content-disposition': 'attachment; filename="terrace-owner-statement.csv"' }) })
   return format === 'json' ? json(base) : html(statementPage(portal.identity, s))
  }
  if (['/portal/work', '/portal/api/vendor', '/portal/invoice-file'].includes(path)) {
   if (!vendorGrant) return missing(api)
   if (path === '/portal/invoice-file') {
    const f = await invoiceFile(c, vendorGrant.vendor_id, String(url.searchParams.get('id') ?? '')); if (!f) return missing(true)
    await recordRead(c, 'portal.read:invoice', String(url.searchParams.get('id')))
    return new Response(new Uint8Array(f.bytes), { headers: headers({ 'content-type': f.type, 'content-disposition': `attachment; filename="${String(f.name).replace(/[^a-zA-Z0-9._-]/g, '_')}"`, 'content-security-policy': "default-src 'none'; sandbox" }) })
   }
   const d = {...await vendorData(c, vendorGrant.vendor_id),quoteRequests:await vendorQuoteRequests(c,portal)}
   return path === '/portal/api/vendor' ? json(d) : html(workPage(portal.identity, d))
  }
  return missing(api)
 } catch (error) {
  const x = error as Fault
  if (!(error instanceof Fault)) throw error
  return api ? json({ error: x.code, message: x.message }, x.status) : html(shell('Not available', `<section><p>${x.message}</p>${completionPhotos?'<p><a href="/portal/work">Back to your work</a></p>':''}</section>`), x.status)
 }
}
async function sendSignin(env: Bindings, to: string, token: string) {
 const { operatorMail } = await import('../mail.server.mjs'), mail = operatorMail(env)
 if (!mail) return
 const link = `${env.AUTH_ORIGIN}/portal/accept?token=${token}`
 try { await mail.send({ deliveryId: crypto.randomUUID(), from: env.MAIL_FROM!, to: [to], subject: `Your ${branding.name} sign-in link`, text: `Open this link to sign in to your Terrace portal. It works once and expires in 7 days:\n${link}\n\nIf you did not ask for it, ignore this message.`, html: `<p>Open this link to sign in to your Terrace portal. It works once and expires in 7 days:<br><a href="${link}">${link}</a></p><p>If you did not ask for it, ignore this message.</p>`, headers: {} } as Parameters<NonNullable<typeof mail>['send']>[0]) } catch {}
}
