import {all,audit,cents,commit,date,Fault,guard,id,insist,one,sql,tenancyGuard,text,type Context,type Row} from './core'
import type {Portal} from './portal-session'
import {quoteInsert,quoteTax} from './quote-records'

export const QUOTE_DECLARATION = 'I submit this quote for staff review only. Work requires separate approval.'

// Use the grant for the directory mailbox, including an invitation awaiting acceptance.
const recipients = `FROM tt_portal_grants g JOIN tt_portal_identities i ON i.id=g.identity_id
 JOIN tt_vendors v ON v.id=g.vendor_id AND v.email=i.email
 WHERE g.access='vendor' AND g.revoked_at IS NULL AND i.kind='vendor'
 AND i.status IN ('invited','active') AND v.standing<>'blocked'`

export async function requestQuote(c: Context, j: Row, t: Row, p: Row) {
 const version = Number(p.version), vendorId = text(p.vendorId, 'Vendor', 100)
 insist(j.state === 'pending' && j.version === version, 'conflict', 'Review the current pending repair before inviting a vendor.', 409)
 insist(t.currency_confirmed, 'currency_unconfirmed', 'Confirm the repair currency before requesting quotes.', 409)
 const recipient = await one(c, `SELECT g.id ${recipients} AND v.id=?`, vendorId)
 insist(recipient, 'vendor_portal_required', 'Choose a directory vendor with portal access at their directory email.', 409)
 const scope = text(p.requestScope, 'Scope to share with the vendor', 2000), key = id()
 await commit(c, [
  tenancyGuard(c,t),
  guard(c, "EXISTS(SELECT 1 FROM tt_maintenance_jobs WHERE id=? AND version=? AND state='pending' AND currency=?)",j.id,version,j.currency),
  guard(c, `EXISTS(SELECT 1 ${recipients} AND g.id=? AND v.id=?)`,recipient.id,vendorId),
  // An unanswered request can be reissued after revocation. A saved quote already represents this vendor.
  guard(c, `NOT EXISTS(SELECT 1 FROM tt_job_quote_requests
   WHERE job_id=? AND job_version=? AND vendor_id=? AND (grant_id=? OR quote_id IS NOT NULL))`,j.id,version,vendorId,recipient.id),
  sql(c, 'INSERT INTO tt_job_quote_requests(id,job_id,job_version,vendor_id,grant_id,scope,currency,requested_by,requested_at) VALUES(?,?,?,?,?,?,?,?,?)',key,j.id,version,vendorId,recipient.id,scope,j.currency,c.actor.id,c.now),
 ], 'quote.request', key)
 return {id:key,tenancyId:t.id,notice:'Quote request added to the vendor’s portal.'}
}

export async function staffQuoteRequests(c: Context, tenancyId: string) {
 const [quoteRequests,quoteRecipients] = await Promise.all([
  all(c, `SELECT r.id,r.job_id,r.job_version,r.vendor_id,r.scope,r.quote_id,v.name AS vendor_name,
   CASE WHEN r.quote_id IS NOT NULL THEN 'Submitted'
    WHEN j.state='pending' AND j.version=r.job_version AND j.currency=r.currency AND EXISTS(SELECT 1 ${recipients} AND g.id=r.grant_id) THEN 'Awaiting quote'
    ELSE 'Closed' END AS status
   FROM tt_job_quote_requests r JOIN tt_maintenance_jobs j ON j.id=r.job_id JOIN tt_vendors v ON v.id=r.vendor_id
   WHERE j.tenancy_id=? ORDER BY r.requested_at,r.id`,tenancyId),
  all(c, `SELECT v.id,v.name ${recipients} ORDER BY v.name,v.id`),
 ])
 return {quoteRequests,quoteRecipients}
}

// The same predicate serves the inbox and fences the write. The request ID alone carries no authority.
const currentRequests = `FROM tt_job_quote_requests r JOIN tt_maintenance_jobs j ON j.id=r.job_id
 JOIN tt_tenancies t ON t.id=j.tenancy_id
 JOIN tt_portal_grants g ON g.id=r.grant_id AND g.vendor_id=r.vendor_id
 JOIN tt_portal_identities i ON i.id=g.identity_id
 JOIN tt_portal_sessions s ON s.identity_id=i.id
 JOIN tt_vendors v ON v.id=r.vendor_id AND v.email=i.email
 LEFT JOIN tt_job_quotes q ON q.id=r.quote_id
 WHERE s.hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND i.status='active' AND i.kind='vendor'
 AND g.access='vendor' AND g.revoked_at IS NULL AND v.standing<>'blocked'
 AND t.erased_at IS NULL AND j.version=r.job_version AND j.state='pending' AND j.currency=r.currency`

const submittedQuote = (q: Row | null) => q && ({id:q.id,scope:q.scope,availableDate:q.available_date,amountCents:q.amount_cents,taxCents:q.tax_cents,totalCents:q.amount_cents+q.tax_cents,currency:q.currency})

export async function vendorQuoteRequests(c: Context, p: Portal) {
 const requests = await all(c, `SELECT r.id AS request_id,r.scope AS request_scope,r.currency AS request_currency,
  q.id,q.scope,q.available_date,q.amount_cents,q.tax_cents,q.currency ${currentRequests} ORDER BY r.requested_at,r.id`,p.sessionHash,c.now)
 return requests.map(r => ({id:r.request_id,scope:r.request_scope,currency:r.request_currency,quote:submittedQuote(r.id ? r : null)}))
}

export async function submitRequestedQuote(c: Context, p: Portal, f: FormData) {
 const requestId = text(f.get('requestId'), 'Quote request', 100)
 const find = () => one(c, `SELECT r.*,j.tenancy_id,v.name AS vendor_name,v.email AS vendor_email ${currentRequests} AND r.id=?`,p.sessionHash,c.now,requestId)
 const request = await find()
 insist(request,'not_found','Not found.',404)
 insist(f.get('consent') === 'yes','consent_required','Confirm this quote is submitted for staff review.')
 const scope = text(f.get('scope'),'Quoted scope',2000), available = date(f.get('availableDate'),'Available from')
 const amount = cents(f.get('amount')), tax = quoteTax(f.get('tax') ?? '')
 const replay = async (quoteId: string) => {
  const quote = await one(c, `SELECT q.* ${currentRequests} AND r.id=? AND q.id=? AND q.job_id=r.job_id AND q.vendor_id=r.vendor_id`,p.sessionHash,c.now,requestId,quoteId)
  insist(quote,'not_found','Not found.',404)
  insist(quote.scope === scope && quote.available_date === available && quote.amount_cents === amount && quote.tax_cents === tax,
   'quote_already_submitted','A quote has already been submitted for this request.',409)
  return submittedQuote(quote)
 }
 if (request.quote_id) return replay(request.quote_id)
 const key = id()
 c.tenancyId = request.tenancy_id
 try {
  await c.db.batch([
   guard(c, `EXISTS(SELECT 1 ${currentRequests} AND r.id=? AND r.quote_id IS NULL AND v.name=?)`,p.sessionHash,c.now,requestId,request.vendor_name),
   quoteInsert(c,key,{id:request.job_id,currency:request.currency},{id:request.vendor_id,name:request.vendor_name,email:request.vendor_email},scope,available,amount,tax),
   sql(c,'UPDATE tt_job_quote_requests SET quote_id=? WHERE id=?',key,requestId),
   audit(c,'portal.quote.submit',requestId,JSON.stringify({quoteId:key,jobVersion:request.job_version,consentVersion:1,declaration:QUOTE_DECLARATION})),
  ])
 } catch (error) {
  if (!String(error).includes('CHECK constraint')) throw error
  const current = await find()
  if (current?.quote_id) return replay(current.quote_id)
  throw new Fault('conflict','Your quote request or access changed. Open your portal again.',409)
 }
 return {id:key,scope,availableDate:available,amountCents:amount,taxCents:tax,totalCents:amount+tax,currency:request.currency}
}
