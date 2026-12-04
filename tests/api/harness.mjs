import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import {unstable_splitSqlQuery} from 'wrangler'
import {build} from 'esbuild'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {bufferedHttp} from './buffered-http.mjs'
/** legacy(db): writes rows as an older release would, before migration 0018 (PORT-001) runs. */
export async function installation({legacy,beforeMigration,assets=false,demo=false,mailResponse,mailProvider='resend',mailKey='synthetic-terrace-1',mailFrom='auth@localhost.test',mailWebhookKey,repairMailWebhookKey,stripeKey,stripeRequest,twilio,twilioRequest,now,workspaceFile,companyFiles,bufferedTransport=false,asyncDatabase=process.env.TERRACE_ASYNC_SQL==='1'}={}){
 const plugins=[]
 if(workspaceFile)plugins.push({name:'journey-workspace',setup(build){build.onLoad({filter:/[/\\]src[/\\]workspace\.json$/},async()=>({contents:await readFile(workspaceFile,'utf8'),loader:'json'}))}})
 if(now)plugins.push({name:'journey-clock',setup(build){build.onLoad({filter:/[/\\]terrace[/\\](?:api|portal-http|field-evidence-media-portal|card-http|resident-delivery-http|repair-mail-events|message-http|application-http|showing-http|renewals|stripe-provider)\.ts$/},async({path})=>({contents:(await readFile(path,'utf8')).replaceAll('new Date().toISOString()',`String((globalThis as any).__terraceJourneyNow ?? ${JSON.stringify(now)})`),loader:'ts'}))}})
 if(companyFiles)plugins.push({
  name:'configured-company-worker',
  setup(build){
   build.onLoad({filter:/[/\\]src[/\\](branding|first-run)\.json$/},({path})=>({
    contents:JSON.stringify(companyFiles[path.endsWith('branding.json')?'branding':'firstRun']),loader:'json',
   }))
   // The routes under test dispatch in the production entry before TanStack Start.
   build.onResolve({filter:/^@tanstack\/react-start\/server-entry$/},()=>({path:'start',namespace:'test-start'}))
   build.onLoad({filter:/^start$/,namespace:'test-start'},()=>({contents:`export default { fetch() { throw Error('Unexpected Start dispatch') } }`}))
  },
 })
 const entry=companyFiles?{stdin:{
  contents:"import worker from './src/server'; import {withTestRoutes} from './tests/api/worker'; export default withTestRoutes(worker)",
  resolveDir:process.cwd(),
 }}:{entryPoints:[demo?'tests/api/demo-worker.ts':'tests/api/worker.ts']}
 const buildWorker=()=>build({plugins,...entry,bundle:true,write:false,format:'esm',platform:'neutral',target:'es2022',external:['node:*','cloudflare:*'],loader:{'.css':'text','.svg':'text','.txt':'text'}})
 let bundle=await buildWorker()
 const root=await mkdtemp(join(tmpdir(),'terrace-api-'))
 const secret=()=>randomBytes(32).toString('hex'),setup=secret(),devKey=secret(),sessionSecret=secret()
 const messages=[]
 let origin='http://localhost'
 const options=port=>({...convertV4MiniflareOptions({host:'127.0.0.1',port,...(bufferedTransport?{upstream:origin}:{}),modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-09-08',compatibilityFlags:['nodejs_compat'],d1Databases:['DB'],bindings:{...(now?{HARNESS_NOW:now}:{}),...(twilio?{TWILIO_ACCOUNT_SID:twilio.accountSid,TWILIO_AUTH_TOKEN:twilio.authToken,TWILIO_FROM_NUMBER:twilio.from,TWILIO_MODE:twilio.mode??'test'}:{}),...(mailWebhookKey?{RESIDENT_MAIL_WEBHOOK_KEY:mailWebhookKey}:{}),...(repairMailWebhookKey?{REPAIR_MAIL_WEBHOOK_KEY:repairMailWebhookKey}:{}),...(stripeKey?{STRIPE_SECRET_KEY:stripeKey}:{}),AUTH_LOCAL:demo?'false':'true',...(demo?{RER_DEMO:'1'}:{}),AUTH_ORIGIN:origin,OWNER_EMAIL:'owner@example.test',SESSION_SECRET:sessionSecret,SETUP_TOKEN:setup,MAIL_PROVIDER:mailProvider,MAIL_API_KEY:mailKey,MAIL_FROM:mailFrom,RER_DEV_KEY:devKey,...(asyncDatabase?{HARNESS_SQL_KEY:devKey}:{})},...(assets?{assets:{directory:resolve('public'),routerConfig:{has_user_worker:true}}}:{}),outboundService:async request=>{if(new URL(request.url).hostname==='api.twilio.com'&&twilioRequest)return twilioRequest(request);if(new URL(request.url).hostname==='api.stripe.com'&&stripeRequest)return stripeRequest(request);assert.equal(new URL(request.url).hostname,mailProvider==='sendgrid'?'api.sendgrid.com':'api.resend.com');const wire=await request.json(),message=mailProvider==='sendgrid'?{to:wire.personalizations.flatMap(p=>p.to.map(r=>r.email)),subject:wire.subject,html:wire.content.find(c=>c.type==='text/html')?.value,text:wire.content.find(c=>c.type==='text/plain')?.value,deliveryId:wire.custom_args.rer_delivery_id}:wire;messages.push(message);return mailResponse?mailResponse(message,wire):mailProvider==='sendgrid'?new Response(null,{status:202,headers:{'x-message-id':crypto.randomUUID()}}):Response.json({id:crypto.randomUUID()})}}),resourcePersistencePath:root})
 let mf=new Miniflare(options(0)),port=0,front;let cookie=''
 try {
  const address=await mf.ready;if(bufferedTransport)front=await bufferedHttp((...args)=>mf.dispatchFetch(...args));origin=front?.origin??(demo?address.origin.replace('http:','https:'):address.origin);port=Number(address.port);await mf.setOptions(options(port))
  const rpc=async statements=>{const r=await (demo?mf.dispatchFetch.bind(mf):fetch)(origin+'/__test/sql',{method:'POST',headers:{'content-type':'application/json','x-terrace-harness-key':devKey},body:JSON.stringify(statements)});if(!r.ok)throw Error(await r.text());return r.json()}
  let db=asyncDatabase?{prepare(query){let values=[];const statement={bind(...args){values=args;return statement},async all(){return rpc([{query,values}]).then(r=>r[0])},async first(){return statement.all().then(r=>r.results[0]??null)},async run(){return statement.all()}};return Object.defineProperties(statement,{query:{value:query},values:{get:()=>values}})},async batch(statements){return rpc(statements.map(s=>({query:s.query,values:s.values})))}}:await mf.getD1Database('DB')
  for(const f of (await readdir('migrations/core')).filter(f=>f.endsWith('.sql')).sort()){if(beforeMigration)await beforeMigration(f,db);if(legacy&&f.startsWith('0018'))await legacy(db);await db.batch(unstable_splitSqlQuery(await readFile('migrations/core/'+f,'utf8')).map(q=>db.prepare(q)))}
  // The direct Miniflare socket can reset a pooled connection after a multipart request.
  const transportHeaders=demo||bufferedTransport?{}:{connection:'close'}
  const request=(path,{method='GET',body,as=cookie,originHeader=origin,form,headers={}}={})=>{
   const send=demo?mf.dispatchFetch.bind(mf):fetch
   return send(origin+path,{
    method,redirect:'manual',
    headers:{...transportHeaders,origin:originHeader,...(!form?{'content-type':'application/json'}:{}),...(as?{cookie:as}:{}),...headers},
    body:form??(body===undefined?undefined:JSON.stringify(body))
   })
  }
  const boot=await request('/auth/bootstrap',{method:'POST',body:{token:setup,displayName:'Terrace owner'}});assert.equal(boot.status,303,await boot.text());cookie=boot.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ')
  const first=await request('/setup',{method:'POST',form:new URLSearchParams({confirm:'yes'})});assert.equal(first.status,303)
  const command=async(command,p={},opts={})=>{const r=await request('/api/commands',{method:'POST',body:{command,...p},...opts});const b=await r.json();if(opts.status){assert.equal(r.status,opts.status,JSON.stringify(b));return b}assert.equal(r.status,200,JSON.stringify(b));return b.result}
  const formCommand=async(command,p={},opts={})=>{const form=new FormData();form.set('command',command);for(const [k,v]of Object.entries(p))form.set(k,v);const r=await request('/api/commands',{method:'POST',form,...opts});const b=await r.json();assert.equal(r.status,opts.status??200,JSON.stringify(b));return b.result??b}
  const state=async id=>{const r=await request('/api/state'+(id?'?tenancy='+id:''));assert.equal(r.status,200);return r.json()}
  const invite=async(role,email)=>{
   const r=await request('/auth/invite',{method:'POST',body:{email,displayName:role+' person',role}});assert.equal(r.status,202,await r.text())
   return accept(email)
  }
  /** Follows the newest invitation link sent to email and returns the new operator's session cookie. */
  const accept=async(email,as='')=>{
   const message=messages.findLast(message=>message.to.includes(email));assert.ok(message,'Invitation reached the provider edge')
   const match=(message.html??message.text).match(/(?:href=")?([^"\s<>]*\/auth\/confirm\?token=[^"\s<>]+)/);assert.ok(match,'Invitation includes a confirmation link')
   const token=new URL(match[1].replaceAll('&amp;','&'),origin).searchParams.get('token');const confirm=await request('/auth/confirm',{method:'POST',as,body:{token}});assert.equal(confirm.status,303,await confirm.text());return confirm.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ')
  }
  /** The one-time /portal/accept token in the newest message to email (ROLE-002), or undefined when nothing was sent. */
  const portalToken=email=>{const m=messages.findLast(m=>m.to.includes(email)&&/\/portal\/accept/.test(m.html??m.text??''));return (m?.html??m?.text)?.match(/\/portal\/accept\?token=([a-f0-9]+)/)?.[1]}
  /** A portal person's session cookie after following their emailed link. */
  const portalSignIn=async email=>{const token=portalToken(email);assert.ok(token,'A portal link reached the provider edge');const r=await request('/portal/accept',{method:'POST',as:'',form:new URLSearchParams({token})});assert.equal(r.status,303,await r.text());return r.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ')}
  /** A new sign-in by email link: a fresh session cookie for email. */
  const signIn=async email=>{const r=await request('/auth/magic-link',{method:'POST',as:'',body:{email}});assert.equal(r.status,202,await r.text());return accept(email)}
  /** Base's step-up: the email link completes in the session that asked (default the owner's). */
  const stepUp=async(email='owner@example.test',as=cookie)=>{const r=await request('/auth/step-up',{method:'POST',as,body:{action:'credentials:mint'}});assert.equal(r.status,202,await r.text());await accept(email,as)}
  /** Sends requests at once. A staff page keeps the local Worker busy while they arrive, so their reads interleave as
   * concurrent requests can in a deployed Worker; sent one by one, each would finish before the next is read. */
  const atOnce=async requests=>{const busy=request('/app');await new Promise(ok=>setTimeout(ok,5));const answers=await Promise.all(requests.map(([path,opts])=>request(path,opts)));assert.equal((await busy).status,200);return answers}
  /** A new worker process over the same persisted D1: nothing in memory survives. */
  const restart=async()=>{await mf.dispose();if(companyFiles)bundle=await buildWorker();mf=new Miniflare(options(port));await mf.ready;if(!asyncDatabase)db=await mf.getD1Database('DB')}
  return {async setTime(value){assert.match(value,/^\d{4}-\d{2}-\d{2}T/);now=value;await mf.setOptions(options(port));if(!asyncDatabase)db=await mf.getD1Database('DB')},get db(){return db},get mf(){return mf},scheduled:async scheduledTime=>{if(!asyncDatabase)return (await mf.getWorker()).scheduled({scheduledTime,cron:'0 * * * *'});const response=await fetch(origin+'/__test/scheduled',{method:'POST',headers:{'content-type':'application/json','x-terrace-harness-key':devKey},body:JSON.stringify({scheduledTime,cron:'0 * * * *'})});assert.equal(response.status,200,await response.text())},configureMail:async(provider,verificationKey=repairMailWebhookKey)=>{mailProvider=provider;repairMailWebhookKey=verificationKey;await mf.setOptions(options(port))},restart,async repairMailProjectionFailure(){await db.prepare("CREATE TRIGGER synthetic_terrace_mail_projection BEFORE INSERT ON tt_message_events WHEN NEW.id LIKE 'mail:%' BEGIN SELECT RAISE(ABORT,'synthetic_terrace_projection_failure'); END").run();return async()=>db.prepare('DROP TRIGGER synthetic_terrace_mail_projection').run()},async cardDatabaseFailure(kind){const table=kind==='acknowledgment'?'tt_card_payments':kind==='event'?'tt_card_events':kind==='settlement'?'tt_audit':null;assert.ok(table,'Known card failure boundary');const name='synthetic_terrace_card_failure';await db.prepare(`CREATE TRIGGER ${name} BEFORE ${kind==='acknowledgment'?'UPDATE OF checkout_id':'INSERT'} ON ${table} ${kind==='settlement'?"WHEN NEW.action='card.event'":''} BEGIN SELECT RAISE(ABORT,'synthetic_terrace_database_failure'); END`).run();return async()=>db.prepare(`DROP TRIGGER ${name}`).run()},origin,request,atOnce,portalToken,portalSignIn,messages,command,formCommand,state,invite,accept,signIn,stepUp,cookie,messages,async close(){await front?.close();await mf.dispose();await rm(root,{recursive:true,force:true})}}
 }catch(e){await front?.close();await mf.dispose();await rm(root,{recursive:true,force:true});throw e}
}
export const tenancyInput={address:'Unit 1C, 1840 Alder Street, Oakland, CA',ownerName:'Rowan Ellis',ownerEmail:'rowan@example.test',tenantName:'Alex Chen',tenantEmail:'alex@example.test',startDate:'2025-01-01',endDate:'2026-12-31',rent:'620.00',cadence:'weekly'}
