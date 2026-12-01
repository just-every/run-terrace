import {cents,sql,type Context,type Row} from './core'

export const quoteTax = (value: unknown) => value === undefined || value === '' || /^0+(\.0{1,2})?$/.test(String(value)) ? 0 : cents(value)

export function quoteInsert(c: Context, key: string, job: Row, vendor: Row, scope: string, available: string, amount: number, tax: number) {
 return sql(c, 'INSERT INTO tt_job_quotes(id,job_id,vendor_id,vendor_name,vendor_email,scope,available_date,amount_cents,tax_cents,currency,recorded_by,recorded_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',key,job.id,vendor.id,vendor.name,vendor.email,scope,available,amount,tax,job.currency,c.actor.id,c.now)
}
