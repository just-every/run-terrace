import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {generateSwitchChecklist} from './switch-checklists.mjs'
import {parseContract} from '../src/base/seed-contract.mjs'

// Preserve the legacy acceptance document while migrating one clause projection at a time.
const ids=['LEASE-009','LEASE-007','MOVE-001','MOVE-002','MOVE-010','MOVE-011','PORTAL-001','OPS-004','BOUND-002','SAFE-003','SAFE-006','SAFE-008','PORTAL-009','MOVE-008','PORTAL-008','PAY-011','ACCT-003','ACCT-010','PORTAL-010','AGENT-009','LEASE-001','WORK-003','AGENT-002','AGENT-003','LEASE-010','LEASE-006','WORK-009','PORTAL-003','ACCT-012','PORTAL-002'],mode=process.argv[2]
if(!['write','check'].includes(mode))throw Error('Use contract-docs.mjs write or check')
ids.push('MOVE-003','TER-012')
let source=await readFile('CONTRACT.md','utf8')
const original=source
const statusRows=source.split('\n').filter(line=>/^\| `[A-Z][A-Z0-9-]*-\d+` \|/.test(line)).map(line=>line.split('|').slice(1,-1).map(cell=>cell.trim()))
source=source.replace(/^\| (Published|Target and push further|All) \|.*$/gm,(_,label)=>{
 const rows=statusRows.filter(row=>label==='All'||(label==='Published'?row[2]==='published':row[2]!=='published'))
 return '| '+label+' | '+['done','partial','missing'].map(state=>rows.filter(row=>row[3]===state).length).concat(rows.length).join(' | ')+' |'
})
const contract=parseContract(source),states=new Map(contract.clauses.map(c=>[c.id,c.status]))
source=source.split('\n').map(line=>{
 if(!/^\| \d+ \|/.test(line)||!ids.some(id=>line.includes('`'+id+'`')))return line
 const cells=line.split('|'),claimIds=[...cells[3].matchAll(/`([^`]+)`/g)].map(m=>m[1]),values=claimIds.map(id=>states.get(id))
 if(values.some(v=>!v))throw Error('Claim maps an unknown clause')
 const achExecutionMissing=cells[1].trim()==='42'&&states.get('ACCT-018')==='missing'
 cells[4]=' '+(values.every(v=>v==='done')?'done':achExecutionMissing||values.every(v=>v==='missing')?'missing':'partial')+' '
 return cells.join('|')
}).join('\n')
const claimRows=source.split('\n').filter(l=>/^\| (?:[1-9]|[1-4][0-9]|50) \|/.test(l))
const tally=status=>claimRows.filter(l=>l.split('|')[4].trim()===status).length
source=source.replace(/Claims 1–50: \d+ done, \d+ partial, \d+ missing\./,`Claims 1–50: ${tally('done')} done, ${tally('partial')} partial, ${tally('missing')} missing.`)
source=source.replace(/raw clause statuses agree id for id in both documents: \d+ done, \d+ partial, \d+ missing \(\d+ clauses\)\./,`raw clause statuses agree id for id in both documents: ${contract.counts.done} done, ${contract.counts.partial} partial, ${contract.counts.missing} missing (${contract.counts.total} clauses).`)
if(mode==='write')await writeFile('CONTRACT.md',source)
else if(source!==original)throw Error('Stale homepage claim statuses in CONTRACT.md')
let acceptance=await readFile('ACCEPTANCE.md','utf8')
if(states.get('LEASE-001')!=='missing')acceptance=acceptance.replace('listing status is “listing not recorded (LEASE-001); freshness unknown”;','units without a dated publication report unknown freshness. Own-site publication, changes and withdrawals are dated sources tested under LEASE-001;')
for(const id of ids){
 const clause=contract.clauses.find(c=>c.id===id)
 if(!clause)throw Error('Missing contract clause '+id)
 const sentence=clause.text.split('**Acceptance evidence:**')[1]?.trim()
 if(!sentence)throw Error('Missing acceptance evidence for '+id)
 const lines=acceptance.split('\n'),index=lines.findIndex(line=>line.includes('**'+id+' —'))
 if(index<0)throw Error('Missing legacy acceptance entry '+id)
 const prefix=lines[index].match(/^\d+\./)?.[0]
 if(!prefix)throw Error('Missing acceptance numbering for '+id)
 lines[index]=`${prefix} **${id} — ${clause.title}.** **Status: ${clause.status}.** ${sentence} **Current evidence:** ${source.split('\n')[clause.row-1].split('|')[5].trim()||'No executed proof yet.'}${clause.gap?' **Remaining:** '+clause.gap:''}`
 acceptance=lines.join('\n')
}
acceptance=acceptance.replace(
 'The returned-ACH case is carried by PAY-008, active-plan case by PAY-011 and unpaid-HAP case by PAY-013 before each ships (ct current-capability ruling, 20 October); each is explicitly not recorded today, never zero or resolved.',
 'PAY-008 carries the returned-ACH case and PAY-013 covers the separate unpaid-HAP case. PAY-011 covers the active-plan case with dated approval, agreement and receipt sources. A catch-up receipt updates the balance and preserves the missed deadline.'
)
// Heading-form native clauses have no legacy numbered entry; preserve their acceptance sentences explicitly.
const inventoryClause=contract.clauses.find(clause=>clause.id==='MOVE-012')
if(!inventoryClause)throw Error('Missing contract clause MOVE-012')
const inventoryAcceptance=inventoryClause.text.split('**Acceptance.**')[1]?.trim()
if(!inventoryAcceptance)throw Error('Missing heading-form acceptance for MOVE-012')
const inventoryRow=source.split('\n')[inventoryClause.row-1].split('|')
const inventoryHeading='### Official-source switch inventory'
const inventorySection=inventoryHeading+'\n\n'+'1. **MOVE-012 — '+inventoryClause.title+'.** **Status: '+inventoryClause.status+'.**\n\n'+inventoryAcceptance.replace(/ ([1-8])\. /g,'\n$1. ')+'\n\n**Current evidence:** '+(inventoryRow[5].trim()||'No executed proof yet.')+(inventoryClause.gap?' **Remaining:** '+inventoryClause.gap:'')+'\n'
const inventoryStart=acceptance.indexOf(inventoryHeading),inventoryEnd=inventoryStart<0?-1:acceptance.indexOf('\n### ',inventoryStart+inventoryHeading.length)
acceptance=inventoryStart<0?acceptance.trimEnd()+'\n\n'+inventorySection:acceptance.slice(0,inventoryStart)+inventorySection+(inventoryEnd<0?'':acceptance.slice(inventoryEnd))
// Shared agent duties are an additive projection; legacy native journeys stay intact.
const agentClauses=contract.clauses.filter(clause=>clause.id.startsWith('BASE-AGENT-'))
if(agentClauses.length){
 const heading='### Agent surface (Base-delivered)'
 const section=heading+'\n\n'+agentClauses.map((clause,index)=>{
  const row=source.split('\n')[clause.row-1].split('|')
  const evidence=row[5].trim()||'No executed proof yet.'
  const acceptanceText=clause.text.split('**Acceptance.**')[1]?.trim()
  if(!acceptanceText)throw Error('Missing shared acceptance for '+clause.id)
  return `${index+1}. **${clause.id} — ${clause.title}.** **Status: ${clause.status}.**\n\n${acceptanceText}\n\n**Current evidence:** ${evidence}${clause.gap?' **Remaining:** '+clause.gap:''}`
 }).join('\n\n')+'\n'
 const start=acceptance.indexOf(heading),end=start<0?-1:acceptance.indexOf('\n### ',start+heading.length)
 acceptance=start<0?acceptance.trimEnd()+'\n\n'+section:acceptance.slice(0,start)+section+(end<0?'':acceptance.slice(end))
}
acceptance=acceptance.replace(/raw clause statuses agree id for id in both documents: \d+ done, \d+ partial, \d+ missing \(\d+ clauses\)\./,`raw clause statuses agree id for id in both documents: ${contract.counts.done} done, ${contract.counts.partial} partial, ${contract.counts.missing} missing (${contract.counts.total} clauses).`)
const claimStart=source.indexOf('## Homepage claims'),claimEnd=source.indexOf('\n## ',claimStart+1)
if(claimStart<0)throw Error('Homepage claims source missing')
const claims='# Terrace capability claims\n\nGenerated from CONTRACT.md. Edit its claim mapping and Status rows, then run `node scripts/contract-docs.mjs write`.\n\n'+source.slice(claimStart,claimEnd<0?undefined:claimEnd).split('\n').filter(line=>line.startsWith('|')).join('\n')+'\n'
const outputs=[['ACCEPTANCE.md',acceptance],['docs/CLAIMS.md',claims]]
for(const[path,bytes]of outputs){
 if(mode==='write'){await mkdir('docs',{recursive:true});await writeFile(path,bytes)}
 else{let current;try{current=await readFile(path,'utf8')}catch{};if(current!==bytes)throw Error('Stale contract projection: '+path)}
}
console.log('Contract projections '+(mode==='write'?'written':'match their source')+'; all '+contract.clauses.length+' Status rows retained.')

// The public checklist is a product guide; unlike landing-only acceptance views, its generated Markdown ships with its source corpus.
generateSwitchChecklist(mode)
