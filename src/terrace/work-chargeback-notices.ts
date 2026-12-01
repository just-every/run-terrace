import {audit,cents,commit,Fault,insist,recordRead,tenancy,text,type Context,type Row} from './core'
import type {Portal} from './portal-session'
import {
 chargebackAllocation,chargebackNotice,chargebackNotices,namedResidentGrant,namedResidentGuard,
 noticeEvent,noticeFollowups,noticeStageGuard,noticeTenancy,noticeTenancyGuard,portalNoticeRows,portalSessionGuard,publishNotice
} from './work-chargeback-notice-store'

export const NOTICE_COMMANDS=['chargeback.publish','chargeback.decide','chargeback.followup']
function missing(condition:unknown):asserts condition {
 insist(condition,'not_found','Chargeback notice not found.',404)
}
const openDispute=(notice:Row)=>!!notice.disputed_at&&!notice.decided_at
const status=(notice:Row)=>notice.outcome??(openDispute(notice)?'held':'published')

function noticeItems(value:unknown,amount:number){
 const items=typeof value==='string'?text(value,'Itemized repair costs',4000).split(/\r?\n/).filter(line=>line.trim()).map(line=>{
  const [description,price,...rest]=line.split('|')
  insist(price&&!rest.length,'item_format','Enter one description and amount per line, separated by |.')
  return {description,amount:price.trim()}
 }):value
 insist(Array.isArray(items)&&items.length>0&&items.length<=20,'invalid_items','Enter 1 to 20 repair cost items.')
 const cleaned=items.map(item=>({description:text(item?.description,'Item description',160),amountCents:cents(item?.amount)}))
 insist(cleaned.reduce((sum,item)=>sum+item.amountCents,0)===amount,'item_total','The items must add up to the approved chargeback.')
 return cleaned
}

export async function chargebackNoticeCommand(c:Context,command:string,p:Row):Promise<Row|undefined>{
 if(!NOTICE_COMMANDS.includes(command))return
 insist(!c.actor.credential,'forbidden','A signed-in staff member must record this action.',403)
 const key=text(p.chargebackId,'Chargeback',100),allocation=await chargebackAllocation(c,key)
 missing(allocation)
 const t=await tenancy(c,allocation.tenancy_id)
 missing(!t.custody_retired_at)
 c.source=null
 if(command==='chargeback.publish'){
  const terms=JSON.parse(allocation.terms)
  insist(allocation.approved_at&&terms.kind==='resident','notice_ineligible','Choose an approved resident chargeback.',409)
  insist(p.sha256===allocation.sha256&&p.consent==='yes','notice_approval','Confirm the exact allocation and items for portal publication.',409)
  const items=noticeItems(p.items,allocation.amount_cents),grant=await namedResidentGrant(c,t,terms.recipientId)
  insist(grant,'recipient_unavailable','The named resident needs an active resident portal grant and a mailbox unique to that resident and household.',409)
  await commit(c,[noticeTenancyGuard(c,t),namedResidentGuard(c,t,terms.recipientId,grant),...await publishNotice(c,key,grant,items)],command,key)
  return {id:key,tenancyId:t.id,notice:'Itemized chargeback published in the named resident’s portal.'}
 }

 const notice=await chargebackNotice(c,key)
 missing(notice)
 const guards=[noticeTenancyGuard(c,t),noticeStageGuard(c,notice)]
 if(command==='chargeback.decide'){
  insist(openDispute(notice),'no_open_dispute','There is no open dispute to decide.',409)
  insist(p.outcome==='upheld'||p.outcome==='closed','decision','Choose whether to resume or close follow-up.')
  const reason=text(p.reason,'Decision explanation for the resident',2000)
  await commit(c,[...guards,noticeEvent(c,key,'decision',reason,p.outcome)],command,key)
  return {id:key,tenancyId:t.id,notice:'Dispute decision recorded. The original posting remains intact.'}
 }

 insist(!openDispute(notice)&&notice.outcome!=='closed','followup_held','Follow-up is held for review or has been closed.',409)
 const note=text(p.note,'Internal follow-up note',2000)
 await commit(c,[...guards,noticeEvent(c,key,'followup',note)],command,key)
 return {id:key,tenancyId:t.id,notice:'Internal follow-up recorded.'}
}

export async function staffChargebackNotices(c:Context,tenancyId:string){
 if(c.actor.credential)return {}
 const notices=await chargebackNotices(c,tenancyId),followups=await noticeFollowups(c,tenancyId)
 if(notices.length)await recordRead({...c,tenancyId},'read:chargeback-notices',tenancyId)
 return Object.fromEntries(notices.map(n=>[n.chargeback_id,{
  items:JSON.parse(n.items),publishedBy:n.published_by,publishedAt:n.published_at,status:status(n),
  disputeReason:n.dispute_reason,disputedAt:n.disputed_at,decisionReason:n.decision_reason,decidedAt:n.decided_at,
  decidedBy:n.decided_by,followups:followups.filter(e=>e.chargeback_id===n.chargeback_id)
 }]))
}

async function visibleNotices(c:Context,portal:Portal,key?:string){
 const rows=await portalNoticeRows(c,portal.identity.id,key),visible=[]
 for(const notice of rows){
  if(!portal.grants.some(g=>g.id===notice.grant_id))continue
  const t=await noticeTenancy(c,notice.tenancy_id)
  if(!t)continue
  const terms=JSON.parse(notice.terms)
  const grant=await namedResidentGrant(c,t,terms.recipientId,{id:notice.grant_id,identity_id:portal.identity.id})
  if(grant)visible.push({notice,t,terms,grant})
 }
 if(key!==undefined)missing(visible.length)
 return visible
}

export async function residentChargebackNotices(c:Context,portal:Portal,key?:string){
 missing(portal.grants.some(g=>g.access==='resident'))
 const visible=await visibleNotices(c,portal,key)
 for(const tenancyId of new Set(visible.map(({t})=>t.id)))
  await recordRead({...c,tenancyId},'portal.read:chargebacks',key??tenancyId)
 return visible.map(({notice,t,terms})=>({
  id:notice.chargeback_id,address:t.address,recipient:terms.recipientName,allocationDate:notice.day,
  items:JSON.parse(notice.items),amountCents:notice.amount_cents,publishedAt:notice.published_at,status:status(notice),
  disputeReason:notice.dispute_reason,disputedAt:notice.disputed_at,decisionReason:notice.decision_reason,decidedAt:notice.decided_at
 }))
}

export async function disputeChargeback(c:Context,portal:Portal,p:Row){
 const key=text(p.chargebackId,'Chargeback',100)
 const [{notice,t,terms,grant}]=await visibleNotices(c,portal,key)
 insist(!notice.disputed_at,'dispute_recorded','A dispute has already been recorded for this notice.',409)
 const reason=text(p.reason,'Dispute explanation',2000)
 c.tenancyId=t.id
 try{
  await c.db.batch([
   noticeTenancyGuard(c,t),portalSessionGuard(c,portal.sessionHash,portal.identity.id),namedResidentGuard(c,t,terms.recipientId,grant),
   noticeStageGuard(c,notice),noticeEvent(c,key,'dispute',reason),audit(c,'portal.chargeback.dispute',key)
  ])
 }catch(e){
  if(String(e).includes('CHECK constraint'))throw new Fault('conflict','The notice or your access changed. Reload and review again.',409)
  throw e
 }
 return {id:key,status:'held'}
}
