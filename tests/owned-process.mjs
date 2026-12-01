// SAFE-007 process ownership: capture credentials privately, interrupt only the
// foreground command group we started, and never call the machine-wide stop door.
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

const environment=names=>Object.fromEntries(names.filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
export const commandEnv=environment(['PATH','HOME','USER','SHELL','TMPDIR','CI','PLAYWRIGHT_BROWSERS_PATH','PLAYWRIGHT_SKIP_BROWSER_GC'])
Object.assign(commandEnv,{WRANGLER_SEND_METRICS:'false',DO_NOT_TRACK:'1'})
const rerEnv={
 ...commandEnv,
 ...environment([
  'HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY','http_proxy','https_proxy','all_proxy','no_proxy',
  'NODE_EXTRA_CA_CERTS','SSL_CERT_FILE','SSL_CERT_DIR',
  // A journey inside rer verify must share its caller's queue admission.
  'RER_JOBS_DIR','RER_JOB_MEMBERSHIP','RER_JOB_POLICY',
 ]),
}
export const git=(cwd,...args)=>execFileSync('git',args,{cwd,env:commandEnv,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
// This is the reviewer's explicit resolution of the fixture's known owner-note
// edit, preserving the upstream document and their note. Any other conflict
// needs a separate review and fails this journey.
export async function reviewedMerge(cwd,target,upstreamReadme,ownerNote){
 try {git(cwd,'merge','--no-edit',target)}catch(error){
  if(error.status!==1)throw error
  assert.equal(git(cwd,'diff','--name-only','--diff-filter=U'),'README.md','only the known owner-note conflict is reviewed here')
  assert.ok((await readFile(join(cwd,'README.md'),'utf8')).includes(ownerNote))
  await writeFile(join(cwd,'README.md'),upstreamReadme+'\n'+ownerNote)
  git(cwd,'add','README.md');git(cwd,'commit','--no-edit')
  console.log('SAFE-007: owner reviewed the README conflict and retained upstream instructions plus their own note')
 }
}
const redact=s=>s.replace(/(RER_OPEN\s+)\S+/g,'$1[private]').replace(/([#?&](?:rer-dev|token|key)=)[^\s&"<>]+/gi,'$1[private]')
export async function command(cwd,exe,args,{status=0,env=rerEnv}={}){
 const p=spawn(exe,args,{cwd,env,stdio:['ignore','pipe','pipe']});let output=''
 p.stdout.on('data',b=>output+=b);p.stderr.on('data',b=>output+=b)
 const code=await new Promise((resolve,reject)=>{p.on('error',reject);p.on('exit',resolve)})
 assert.equal(code,status,redact(output).slice(-6000));return output
}
export async function launch(cwd,rer){
 return start(cwd,process.execPath,[rer,'dev','--foreground'])
}
export async function launchPublished(cwd){
 return start(cwd,'npx',['-y','@runeditrun/rer','dev','just-every/run-terrace','--foreground'])
}
async function start(cwd,exe,args){
 const p=spawn(exe,args,{cwd,env:rerEnv,detached:true,stdio:['ignore','pipe','pipe']});let output='',error,didClose=false
 const closed=new Promise(resolve=>p.once('close',()=>{didClose=true;resolve()}))
 p.stdout.on('data',b=>output+=b);p.stderr.on('data',b=>output+=b);p.on('error',e=>error=e)
 const stop=async()=>{
  // npm can interpose a shell that does not forward an interrupt on Linux.
  // The detached spawn owns this group; signal it as a terminal would and wait
  // for inherited pipes to close even if the immediate wrapper already exited.
  if(didClose)return
  if(p.pid)try {process.kill(-p.pid,'SIGINT')}catch(e){if(e.code!=='ESRCH')throw e}
  let timeout
  try {await Promise.race([closed,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('SAFE-007: foreground rer did not stop after interruption')),30000)})])}
  finally {clearTimeout(timeout)}
 }
 try {
  for(let i=0;i<1800;i++){
   if(error)throw error
   const open=output.match(/RER_OPEN\s+(https?:\/\/\S+)/)?.[1]
   const site=output.match(/RER_SITE\s+(https?:\/\/\S+)/)?.[1]
   if(open&&site)return {open,origin:new URL(open).origin,site,stop}
   assert.equal(p.exitCode,null,redact(output).slice(-6000));await delay(500)
  }
  throw Error('SAFE-007: rer dev did not become ready in 15 minutes: '+redact(output).slice(-6000))
 }catch(e){await stop();throw e}
}
