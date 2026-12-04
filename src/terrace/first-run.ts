import type { FirstRunContent } from '@runeditrun/rer/modules/first-run'
import firstRun from '../first-run.json'
import { email, text } from './core'
import { DEFAULT_ZONE, isUsZone } from './zones'

export const officeDays = {
 mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday',
 fri: 'Friday', sat: 'Saturday', sun: 'Sunday',
}

type CompanyContent = FirstRunContent & {
 name?: string
 timeZone?: string
 email?: string
 phone?: string
 address?: string
 website?: string
 about?: string
 hours?: Partial<Record<keyof typeof officeDays, string[]>>
}

export const companyContent = (firstRun as { content?: CompanyContent }).content

const companyOfficeZone = (timeZone: string | undefined) =>
 timeZone && isUsZone(timeZone) ? timeZone : DEFAULT_ZONE

const installer = 'installer:first-run'

/** Seed the existing office record and its History entry in the same transaction. */
export async function applyFirstRun({ DB }: { DB: D1Database }, content: CompanyContent) {
 if (!content.name) return
 const name = text(content.name, 'Company name', 200)
 const zone = companyOfficeZone(content.timeZone)
 const officeEmail = content.email ? email(content.email) : ''
 const phone = content.phone ? text(content.phone, 'Office phone', 40) : ''
 const address = content.address ? text(content.address, 'Office address', 300) : ''
 const now = new Date().toISOString()

 await DB.batch([
  DB.prepare(`INSERT INTO tt_audit (id, actor, action, subject, at, role, policy, source, outcome)
   SELECT ?, ?, 'company.first-run', 'company', ?, 'installer', 'initial profile only', 'setup:company', 'recorded'
   WHERE NOT EXISTS (SELECT 1 FROM tt_company WHERE singleton = 1)`)
   .bind(crypto.randomUUID(), installer, now),
  DB.prepare(`INSERT INTO tt_company
   (singleton, name, country, currency, time_zone, office_email, office_phone, office_address, updated_by, updated_at)
   VALUES (1, ?, 'US', 'USD', ?, ?, ?, ?, ?, ?) ON CONFLICT (singleton) DO NOTHING`)
   .bind(name, zone, officeEmail, phone, address, installer, now),
 ])
}
