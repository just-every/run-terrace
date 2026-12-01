import {all,commit,guard,one,sql,type Context} from './core'
import {epochGuard} from './reconcile-data'

export const ownerPublicationOwners = (c:Context) => all(c,'SELECT id,legal_name FROM tt_owners ORDER BY legal_name,id')

export const ownerPublicationProperties = (c:Context) => all(c,'SELECT id,name,time_zone FROM tt_properties ORDER BY name,id')

export const ownerPublicationInvoiceTerms = (c:Context,billId:string,version:number) => one(c,`SELECT
 json_extract(terms,'$.invoiceNumber') AS invoiceNumber,json_extract(terms,'$.day') AS day
 FROM tt_bill_revisions WHERE bill_id=? AND version=?`,billId,version)

export const ownerPublicationHistory = (c:Context,ownerId:string,month?:string) => month
 ? all(c,'SELECT month,version,published_at FROM tt_owner_statement_publications WHERE owner_id=? AND month=? ORDER BY version DESC',ownerId,month)
 : all(c,'SELECT month,version,published_at FROM tt_owner_statement_publications WHERE owner_id=? ORDER BY month DESC,version DESC',ownerId)

export const ownerPublicationRecord = (c:Context,ownerId:string,month:string,version:number|null=null) => version === null
 ? one(c,'SELECT * FROM tt_owner_statement_publications WHERE owner_id=? AND month=? ORDER BY version DESC LIMIT 1',ownerId,month)
 : one(c,'SELECT * FROM tt_owner_statement_publications WHERE owner_id=? AND month=? AND version=?',ownerId,month,version)

export async function appendOwnerPublication(c:Context,ownerId:string,month:string,priorVersion:number,fingerprint:string,snapshot:string,clock:Parameters<typeof epochGuard>[1]){
 const version=priorVersion+1
 await commit(c,[
  epochGuard(c,clock),
  guard(c,'COALESCE((SELECT MAX(version) FROM tt_owner_statement_publications WHERE owner_id=? AND month=?),0)=?',ownerId,month,priorVersion),
  sql(c,'INSERT INTO tt_owner_statement_publications(owner_id,month,version,fingerprint,snapshot,published_at) VALUES(?,?,?,?,?,?)',
   ownerId,month,version,fingerprint,snapshot,c.now),
 ],'owner-statement.publish',`${ownerId} ${month} v${version}`)
 return version
}
