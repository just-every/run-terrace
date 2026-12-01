import {all,guard,id,one,sha256,sql,type Context,type Row} from './core'
import {localDate} from './zones'

const noticeRows=`SELECT n.*,c.day,c.amount_cents,c.tenancy_id,c.terms,
 d.body AS dispute_reason,d.at AS disputed_at,m.body AS decision_reason,m.at AS decided_at,
 m.actor AS decided_by,m.outcome
 FROM tt_chargeback_notices n JOIN tt_work_chargebacks c ON c.id=n.chargeback_id
 LEFT JOIN tt_chargeback_notice_events d ON d.chargeback_id=n.chargeback_id AND d.kind='dispute'
 LEFT JOIN tt_chargeback_notice_events m ON m.chargeback_id=n.chargeback_id AND m.kind='decision'`

export const chargebackNotices=(c:Context,tenancyId:string)=>all(c,noticeRows+' WHERE c.tenancy_id=?',tenancyId)
export const chargebackNotice=(c:Context,key:string)=>one(c,noticeRows+' WHERE n.chargeback_id=?',key)
export const portalNoticeRows=(c:Context,identityId:string,key?:string)=>all(c,noticeRows+
 (key!==undefined?' WHERE n.identity_id=? AND n.chargeback_id=?':' WHERE n.identity_id=? ORDER BY n.published_at DESC,n.chargeback_id'),
 ...(key!==undefined?[identityId,key]:[identityId]))
export const chargebackAllocation=(c:Context,key:string)=>one(c,`SELECT c.*,a.approved_at FROM tt_work_chargebacks c
 LEFT JOIN tt_work_chargeback_approvals a ON a.chargeback_id=c.id WHERE c.id=?`,key)
export const noticeTenancy=(c:Context,key:string)=>one(c,
 'SELECT * FROM tt_tenancies WHERE id=? AND erased_at IS NULL AND custody_retired_at IS NULL',key)
export const noticeTenancyGuard=(c:Context,t:Row)=>guard(c,
 'EXISTS(SELECT 1 FROM tt_tenancies WHERE id=? AND version=? AND erased_at IS NULL AND custody_retired_at IS NULL)',t.id,t.version)
export const noticeFollowups=(c:Context,tenancyId:string)=>all(c,`SELECT e.* FROM tt_chargeback_notice_events e
 JOIN tt_work_chargebacks c ON c.id=e.chargeback_id WHERE c.tenancy_id=? AND e.kind='followup' ORDER BY e.at,e.id`,tenancyId)

// Match the frozen recipient, not merely a resident grant for the same lease.
function residentGrant(t:Row,recipientId:string,now:string){
 const day=localDate(now,t.time_zone)
 return {
  query:`SELECT g.id,g.identity_id,i.email FROM tt_portal_grants g
   JOIN tt_portal_identities i ON i.id=g.identity_id JOIN tt_tenancies t ON t.id=g.tenancy_id
   WHERE t.id=? AND g.access='resident' AND g.revoked_at IS NULL AND i.kind='resident' AND i.status='active'
   AND t.erased_at IS NULL AND t.custody_retired_at IS NULL AND ? BETWEEN t.start_date AND COALESCE(t.ended_on,t.end_date)
   AND ((?='resident:'||t.id AND i.email=t.tenant_email) OR (i.email<>t.tenant_email AND EXISTS(
    SELECT 1 FROM tt_household_members h WHERE h.id=? AND h.tenancy_id=t.id AND h.email=i.email
    AND h.role IN ('resident','co_tenant','guarantor') AND h.joined<=? AND (h.left_on IS NULL OR h.left_on>=?))))
   AND NOT EXISTS(SELECT 1 FROM tt_household_members h WHERE h.tenancy_id=t.id AND h.email=i.email
    AND h.id<>? AND h.joined<=? AND (h.left_on IS NULL OR h.left_on>=?))
   AND NOT EXISTS(SELECT 1 FROM tt_portal_grants other WHERE other.identity_id=i.id
    AND other.tenancy_id<>t.id AND other.revoked_at IS NULL)`,
  args:[t.id,day,recipientId,recipientId,day,day,recipientId,day,day]
 }
}

export function namedResidentGrant(c:Context,t:Row,recipientId:string,grant?:{id:string;identity_id:string}){
 const {query,args}=residentGrant(t,recipientId,c.now)
 if(grant)return one(c,query+' AND g.id=? AND g.identity_id=?',...args,grant.id,grant.identity_id)
 return one(c,query+' ORDER BY g.granted_at DESC,g.id LIMIT 1',...args)
}

export function namedResidentGuard(c:Context,t:Row,recipientId:string,grant:Row){
 const {query,args}=residentGrant(t,recipientId,c.now)
 return guard(c,`EXISTS(${query} AND g.id=? AND g.identity_id=?)`,...args,grant.id,grant.identity_id)
}

export async function publishNotice(c:Context,key:string,grant:Row,items:unknown){
 const recipientKey=await sha256(new TextEncoder().encode(grant.email))
 return [
  guard(c,'NOT EXISTS(SELECT 1 FROM tt_chargeback_notices WHERE chargeback_id=?)',key),
  sql(c,'INSERT INTO tt_chargeback_notices VALUES(?,?,?,?,?,?,?)',key,grant.id,grant.identity_id,recipientKey,JSON.stringify(items),c.actor.id,c.now)
 ]
}
export function noticeStageGuard(c:Context,notice:Row){
 return guard(c,`EXISTS(SELECT 1 FROM tt_chargeback_notices WHERE chargeback_id=? AND grant_id=?)
  AND EXISTS(SELECT 1 FROM tt_chargeback_notice_events WHERE chargeback_id=? AND kind='dispute')=?
  AND EXISTS(SELECT 1 FROM tt_chargeback_notice_events WHERE chargeback_id=? AND kind='decision')=?`,
 notice.chargeback_id,notice.grant_id,notice.chargeback_id,Number(!!notice.disputed_at),notice.chargeback_id,Number(!!notice.decided_at))
}
export const noticeEvent=(c:Context,key:string,kind:string,body:string,outcome:string|null=null)=>
 sql(c,'INSERT INTO tt_chargeback_notice_events VALUES(?,?,?,?,?,?,?)',id(),key,kind,outcome,body,c.actor.id,c.now)

export const portalSessionGuard=(c:Context,sessionHash:string,identityId:string)=>
 guard(c,'EXISTS(SELECT 1 FROM tt_portal_sessions WHERE hash=? AND identity_id=? AND revoked_at IS NULL AND expires_at>?)',sessionHash,identityId,c.now)

const noticeRetentionDay=`SELECT MAX(at) AS day FROM (
 SELECT n.published_at AS at FROM tt_chargeback_notices n JOIN tt_work_chargebacks c ON c.id=n.chargeback_id WHERE c.tenancy_id=?
 UNION ALL SELECT e.at FROM tt_chargeback_notice_events e JOIN tt_work_chargebacks c ON c.id=e.chargeback_id WHERE c.tenancy_id=?)`
export const chargebackNoticeRetentionDay=(c:Context,tenancyId:string)=>one<{day:string|null}>(c,noticeRetentionDay,tenancyId,tenancyId)
export const chargebackNoticeErasure=(c:Context,tenancyId:string,lastNoticeAt:string|null)=>[
 guard(c,`(${noticeRetentionDay}) IS ?`,tenancyId,tenancyId,lastNoticeAt),
 sql(c,'DELETE FROM tt_chargeback_notices WHERE chargeback_id IN (SELECT id FROM tt_work_chargebacks WHERE tenancy_id=?)',tenancyId)
]
export async function subjectChargebackNotices(c:Context,t:Row){
 const recipientKey=await sha256(new TextEncoder().encode(t.tenant_email))
 const rows=await all(c,noticeRows+" WHERE c.tenancy_id=? AND n.recipient_key=? AND json_extract(c.terms,'$.recipientId')=? ORDER BY n.published_at,n.chargeback_id",t.id,recipientKey,'resident:'+t.id)
 return rows.map(n=>({
  id:n.chargeback_id,items:JSON.parse(n.items),publishedAt:n.published_at,
  disputeReason:n.dispute_reason,disputedAt:n.disputed_at,decisionReason:n.decision_reason,decidedAt:n.decided_at,outcome:n.outcome
 }))
}
