import { sql, type Context, type Row } from './core'
import { tier } from './roles'
import type { BuildiumPlan } from './buildium-map'

/** One statement per native table, bounded by the capture and receipt size limits. */
export function putBuildium(c: Context, plan: BuildiumPlan, migration: string, asOf: string, namespace: string) {
 const writes: D1PreparedStatement[] = []
 function insert(table: string, columns: string[], rows: unknown[][]) {
  if (!rows.length) return
  const values = columns.map((_, i) => "json_extract(value,'$[" + i + "]')").join(',')
  writes.push(sql(c, 'INSERT INTO ' + table + '(' + columns.join(',') + ') SELECT ' + values + ' FROM json_each(?)', JSON.stringify(rows)))
 }
 const created = [c.actor.id, c.now]
 const portfolio = plan.id('portfolio', 'rentals')
 if (plan.properties.size) insert('tt_portfolios', ['id','name','created_by','created_at'], [[portfolio, 'Buildium ' + namespace, ...created]])
 insert('tt_owners', ['id','kind','legal_name','email','mailing_address','created_by','created_at'],
  [...plan.owners.values()].map(({ id, values: v }) => [id,v.kind,v.name,v.email,v.address,...created]))
 const properties = [...plan.properties.values()]
 insert('tt_properties', ['id','portfolio_id','name','address','kind','time_zone','created_by','created_at'],
  properties.map(({ id, values: v }) => [id,portfolio,v.name,v.address,v.kind,v.zone,...created]))
 insert('tt_ownership_sets', ['id','property_id','effective_from','reason','created_by','created_at'],
  properties.map(({ id, values: v }) => [plan.id('ownership',id),id,v.effective,'Reviewed Buildium ownership · ' + migration,...created]))
 insert('tt_ownership_shares', ['set_id','owner_id','share_bp','position'],
  properties.map(({ id, values: v }) => [plan.id('ownership',id),v.owner.id,10000,0]))
 insert('tt_units', ['id','property_id','identifier','bedrooms','bathrooms','amenities','rentable','created_by','created_at'],
  [...plan.units.values()].map(({ id, values: v }) => [id,v.property.id,v.identifier,v.beds,v.baths,'[]',v.rentable ? 1 : 0,...created]))
 const leases = [...plan.leases.values()]
 insert('tt_tenancies', ['id','unit_id','address','owner_name','owner_email','tenant_name','tenant_email','start_date','end_date','rent_cents','cadence','currency','time_zone','ended_on','created_at'],
  leases.map(({ id, values: v }) => {
   const unit = v.unit.values, property = unit.property.values, owner = property.owner.values
   return [id,v.unit.id,unit.address,owner.name,owner.email,v.main.name,v.main.email,v.starts,v.ends,v.rentCents,v.cadence,'USD',property.zone,v.ended,c.now]
  }))
 insert('tt_household_members', ['id','tenancy_id','role','name','email','phone','contact_by','joined','left_on','created_by','created_at'],
  leases.flatMap(({ id, values: v }) => v.members.filter((m: Row) => m !== v.main).map((m: Row) =>
   [m.targetId,id,'co_tenant',m.name,m.email,m.phone,'none',m.joined,m.left,...created])))
 insert('tt_migration_records', ['migration_id','kind','ref','target_id','tenancy_id','disposition'],
  leases.map(({ id, row }) => [migration,'lease',String(row.data.Id),id,id,'imported']))
 insert('tt_migration_lease_openings', ['tenancy_id','migration_id','history_from','opening_cents','cutover_day'],
  plan.history.map(({ lease }) => [lease.id,migration,lease.values.starts,0,asOf]))
 insert('tt_migration_history', ['id','migration_id','tenancy_id','day','kind','amount_cents','delta_cents','reference','source_ref'],
  plan.history.flatMap(({ lease, rows }) => rows.map(({ id, row, values: v }) =>
   [id,migration,lease.id,v.day,v.kind,v.amount,v.delta,v.ref,lease.row.data.Id + '-' + row.data.Id])))
 insert('tt_vendors', ['id','name','email','phone','specialties','service_areas','w9','insurance_expires','availability','currency','standing','updated_by','updated_at'],
  [...plan.vendors.values()].map(({ id, values: v }) => [id,v.name,v.email,v.phone,'[]','[]','missing',v.expires,'Imported from Buildium','USD','blocked',...created]))
 const work = [...plan.work.values()]
 insert('tt_proposals', ['id','tenancy_id','kind','payload','tenancy_version','prepared_by','prepared_at'],
  work.map(({ id, values: v }) => [plan.id('work-review',id),v.lease.id,'maintenance',JSON.stringify({
   jobId: id,title: v.title,tradeName: v.vendor.values.name,tradeEmail: v.vendor.values.email,dueDate: v.due,estimateCents: v.amount,
  }),1,...created]))
 insert('tt_maintenance_jobs', ['id','tenancy_id','proposal_id','title','scope','trade_name','trade_email','due_date','estimate_cents','vendor_id','currency','prepared_by','prepared_at'],
  work.map(({ id, values: v }) => [id,v.lease.id,plan.id('work-review',id),v.title,v.scope,v.vendor.values.name,v.vendor.values.email,v.due,v.amount,v.vendor.id,'USD',...created]))
 insert('tt_documents', ['id','tenancy_id','kind','title','retention_class','version','created_by','created_at'],
  plan.files.map(file => [file.id,file.lease.id,file.kind,file.title,'lease',1,...created]))
 for (const file of plan.files) writes.push(sql(c,
  'INSERT INTO tt_document_versions(id,document_id,version,name,media_type,size,sha256,bytes,content_text,note,scan,uploaded_by,uploaded_at) VALUES(?,?,1,?,?,?,?,?,?,?,?,?,?)',
  plan.id('file-original',file.id),file.id,file.name,file.type,file.bytes.length,file.digest,file.bytes,file.content,'Buildium downloaded original',
  JSON.stringify({ check: file.scan, text: file.content ? 'indexed' : 'metadata only' }),...created))
 const staff = [...plan.staff.values()]
 insert('oa_operators', ['id','email','display_name','role','status','created_at'],
  staff.map(({ id, values: v }) => [id,v.email,v.name,tier(v.role),'active',Date.parse(c.now)]))
 insert('tt_staff_roles', ['operator_id','role','all_portfolios','set_by','set_at'],
  staff.map(({ id, values: v }) => [id,v.role,0,...created]))
 insert('tt_role_portfolios', ['operator_id','portfolio_id'], staff.map(({ id }) => [id,portfolio]))
 insert('tt_role_changes', ['id','operator_id','role','all_portfolios','portfolios','changed_by','changed_at'],
  staff.map(({ id, values: v }) => [plan.id('staff-review',id),id,v.role,0,JSON.stringify([portfolio]),...created]))
 const people = new Map(plan.grants.map(g => [g.email,g.name]))
 insert('tt_portal_identities', ['id','kind','email','display_name','status','invited_by','invited_at','activated_at'],
  [...people].map(([email,name]) => [plan.id('resident',email),'resident',email,name,'active',...created,c.now]))
 insert('tt_portal_grants', ['id','identity_id','access','tenancy_id','source','granted_by','granted_at'],
  plan.grants.map(g => [g.id,plan.id('resident',g.email),'resident',g.lease.id,g.source,...created]))
 return writes
}
