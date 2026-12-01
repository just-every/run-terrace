import type { Bindings } from '../auth.server'
import { operatorMail } from '../mail.server.mjs'
import { noCredential } from './credentials'
import { all, allow, commit, escape, guard, insist, money, one, sql, tenancy, text, type Context, type Row } from './core'
import { messageInstallation } from './message-context'
import { repairUpdate } from './portal-data'
import { repairRows, repairSources } from './owner-repair-sources'

const followupAction = 'repair-notice.followup'
const repairMatch = 's.id=n.job_id AND s.owner_id=n.owner_id'
const recipientQuery = `SELECT i.email FROM tt_portal_identities i
 JOIN tt_portal_grants g ON g.identity_id=i.id
 JOIN tt_owners o ON o.id=n.owner_id AND o.email=i.email
 WHERE g.owner_id=n.owner_id AND g.access='owner' AND g.revoked_at IS NULL
 AND i.kind='owner' AND i.status='active'`

export const repairDeliveryFailures = ['uncertain','missing_recipient','unconfigured','development','rate_limited','rejected','bounced','failed','complained']
const nextAction = (state: string) => {
 if (state === 'uncertain') return 'Check the provider outcome before contacting the owner. This notice will not be resent automatically.'
 if (state === 'missing_recipient') return 'Confirm the owner’s recorded email and active portal access. Contact them through an authorized channel.'
 if (state === 'unconfigured' || state === 'development') return 'Mail is unavailable. Contact the owner through an authorized channel.'
 return 'Check the provider’s delivery result and contact the owner through an authorized channel.'
}

export async function deliverOwnerRepairNotices(env: Bindings, now: string) {
 if (env.RER_DEMO) return
 const c: Context = {db:env.DB, now, secret:env.SESSION_SECRET, actor:{id:'scheduler:owner-repair-notices',role:'member',displayName:'Owner repair notice scheduler'}, scheduler:true}
 const pending = await all(c, `SELECT n.*,(${recipientQuery}) AS email
  FROM tt_owner_repair_notices n WHERE n.installation=? AND n.state='queued'
  AND EXISTS(SELECT 1 FROM (${repairSources}) s WHERE ${repairMatch})
  ORDER BY n.queued_at,n.id LIMIT 25`, await messageInstallation(c))
 for (const notice of pending) await deliver(c, env, notice)
}

async function deliver(c: Context, env: Bindings, notice: Row) {
 const rows = await repairRows(c, notice.owner_id, notice.job_id)
 if (!rows.length) return
 const repair = repairUpdate(rows), attemptId = rows[0].attempt_id
 const claim = await sql(c, `UPDATE tt_owner_repair_notices AS n
  SET state='uncertain', attempt_id=?, recipient=?, provider=?, changed_at=?
  WHERE n.id=? AND n.state='queued'
  AND (${recipientQuery}) IS ?
  AND (SELECT json_group_array(expense_id) FROM (
    SELECT s.expense_id FROM (${repairSources}) s WHERE ${repairMatch} AND s.attempt_id=?
    ORDER BY s.period_from,s.expense_id
  ))=?`, attemptId, notice.email, env.MAIL_PROVIDER ?? null, c.now, notice.id, notice.email,
  attemptId, JSON.stringify(rows.map(r => r.expense_id))).run()
 if (claim.meta.changes !== 1) return

 let state = 'missing_recipient', providerId: string | null = null
 if (notice.email) {
  const mail = env.REPAIR_MAIL_WEBHOOK_KEY && env.MAIL_PROVIDER === 'resend' && env.MAIL_FROM && env.MAIL_API_KEY ? operatorMail(env) : undefined
  state = mail ? 'uncertain' : 'unconfigured'
  if (mail) {
   const link = env.AUTH_ORIGIN + repair.url
   const subject = 'Your Terrace repair update'
   const summary = `Unit ${repair.unit} · ${repair.title}\n\n${repair.summary}\n\nApproved invoice cost: ${money(repair.approvedCostCents,'USD')}`
   const links = [
    {label:'Open the repair update',url:link},
    ...repair.photos.map(photo => ({label:photo.label,url:env.AUTH_ORIGIN+photo.url})),
    ...repair.statements.map(period => ({label:`Statement ${period.from} to ${period.to}`,url:env.AUTH_ORIGIN+period.url})),
   ]
   const instruction = 'Sign in to your owner portal, then open these private links.'
   try {
    const result = await mail.send({deliveryId:notice.id,from:env.MAIL_FROM!,to:[notice.email],subject,
     text:[summary,instruction,...links.map(item => `${item.label}: ${item.url}`)].join('\n\n'),
     html:`<p>${escape(summary).replace(/\n/g,'<br>')}</p><p>${instruction}</p><ul>${links.map(item => `<li><a href="${escape(item.url)}">${escape(item.label)}</a></li>`).join('')}</ul>`,headers:{}})
    state = result.status === 'accepted' && !result.providerMessageId ? 'uncertain' : result.status
    providerId = result.providerMessageId
   } catch { state = 'uncertain' }
  }
 }
 await sql(c, "UPDATE tt_owner_repair_notices SET state=?,provider_id=?,changed_at=? WHERE id=? AND state='uncertain'",
  state, providerId, c.now, notice.id).run()
}

export async function ownerRepairNoticeData(c: Context, tenancyId: unknown) {
 noCredential(c, 'read owner repair deliveries')
 allow(c, followupAction)
 const t = await tenancy(c, tenancyId)
 const rows = await all(c, `SELECT n.id,CASE WHEN n.state='queued' AND n.installation<>? THEN 'archived' ELSE n.state END AS state,
  n.changed_at,n.followup_at,n.followup_reference,
  j.title,o.legal_name AS owner_name FROM tt_owner_repair_notices n
  JOIN tt_maintenance_jobs j ON j.id=n.job_id JOIN tt_owners o ON o.id=n.owner_id
  WHERE j.tenancy_id=? ORDER BY n.queued_at DESC,n.id`, await messageInstallation(c), t.id)
 return rows.map(row => ({ ...row, next_action: repairDeliveryFailures.includes(row.state) && !row.followup_at ? nextAction(row.state) : null }))
}

export async function ownerRepairNoticeCommand(c: Context, command: string, p: Row) {
 if (command !== followupAction) return
 noCredential(c, 'manage owner repair delivery follow-ups')
 allow(c, command)
 const notice = await one(c, 'SELECT n.*,j.tenancy_id FROM tt_owner_repair_notices n JOIN tt_maintenance_jobs j ON j.id=n.job_id WHERE n.id=?',
  text(p.noticeId,'Repair notice',150))
 insist(notice, 'not_found', 'Repair notice not found.', 404)
 const t = await tenancy(c, notice.tenancy_id)
 insist(repairDeliveryFailures.includes(notice.state) && !notice.followup_at, 'notice_state', 'This notice has no open delivery follow-up.', 409)
 await commit(c, [
  guard(c, 'EXISTS(SELECT 1 FROM tt_owner_repair_notices WHERE id=? AND state=? AND followup_at IS NULL)', notice.id, notice.state),
  sql(c, 'UPDATE tt_owner_repair_notices SET followup_at=?,followup_by=?,followup_reference=? WHERE id=?',
   c.now, c.actor.id, text(p.reference,'Follow-up evidence',500), notice.id),
 ], command, notice.id)
 return {tenancyId:t.id, tab:'work', notice:'Owner repair delivery follow-up recorded.'}
}

export function ownerRepairNoticeView(tenancyId: string, rows: Row[]) {
 if (!rows.length) return ''
 const items = rows.map(row => {
  const action = row.next_action ? `<p>${escape(row.next_action)}</p><form method="post" action="/app/command">
   <input type="hidden" name="command" value="${followupAction}"><input type="hidden" name="noticeId" value="${escape(row.id)}">
   <input type="hidden" name="tenancyId" value="${escape(tenancyId)}"><input type="hidden" name="tab" value="work">
   <label>Follow-up evidence<input name="reference" maxlength="500" required></label><button type="submit">Record follow-up</button></form>` : ''
  return `<li><strong>${escape(row.title)} · ${escape(row.owner_name)}</strong> · ${escape(row.state.replaceAll('_',' '))}
   ${row.followup_at ? `<p>Follow-up recorded. ${escape(row.followup_reference)}</p>` : action}</li>`
 })
 return `<section><h2>Owner repair notices</h2><ul>${items.join('')}</ul></section>`
}
