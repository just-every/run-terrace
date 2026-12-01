import { cents, date, insist, money, text, type Row } from './core'
import type { ruleSource } from './rule-sources'

export const leaseFields = ['signers', 'propertyAddress', 'unit', 'startDate', 'endDate', 'monthlyRent', 'deposit'] as const
const addendumKey = /^[a-z][a-z0-9_-]{0,39}$/
const marker = /\{\{([A-Za-z]+)\}\}/g

function wording(value: unknown, label: string, required: readonly string[], optional: readonly string[] = []) {
 const body = text(value,label,16000)
 const fields = [...body.matchAll(marker)].map(m => m[1])
 insist(required.every(field => fields.includes(field)) && fields.every(field => [...required,...optional].includes(field))
  && !/\{\{|\}\}/.test(body.replace(marker,'')), 'invalid_template', `${label} needs the listed merge fields and only supported placeholders.`)
 return body
}

export function leaseTemplateInput(p:Row) {
 const addenda = p.addenda ?? Object.fromEntries(Object.entries(p).filter(([key,value]) => key.startsWith('addendum:') && String(value).trim()).map(([key,value]) => [key.slice(9),value]))
 insist(addenda && typeof addenda === 'object' && !Array.isArray(addenda) && Object.keys(addenda).length <= 20, 'invalid_template','Supply up to 20 reviewed addenda.')
 const terms = Object.entries(addenda).map(([key,value]) => {
  insist(addendumKey.test(key), 'invalid_template','Use a valid addendum key from the reviewed rules.')
  return [key,wording(value,`Addendum ${key}`,key === 'pet' ? ['petDetails'] : [],leaseFields)]
 })
 return {
  title:text(p.title,'Template title',200), body:wording(p.body,'Lease wording',leaseFields),
  addenda:Object.fromEntries(terms), reviewer:text(p.reviewer,'Wording reviewer',200),
  reviewReference:text(p.reference,'Review reference',1000)
 }
}

export function leaseTerms(p:Row, unit:Row) {
 const startDate = date(p.startDate,'Lease start'), endDate = date(p.endDate,'Lease end')
 insist(endDate >= startDate,'invalid_date','Lease end must be on or after its start.')
 const deposit = text(p.deposit,'Security deposit',16)
 return {
  unitId:unit.id as string, unit:unit.identifier as string, startDate, endDate, currency:'USD' as const, monthlyRent:cents(p.monthlyRent),
  deposit:/^0+(\.0{1,2})?$/.test(deposit) ? 0 : cents(deposit),
  petDetails:String(p.petDetails ?? '').trim() ? text(p.petDetails,'Pet details',1000) : ''
 }
}
type Terms = ReturnType<typeof leaseTerms>

export function leaseTermLabels(t:Terms) {
 return {
  unit:t.unit, startDate:t.startDate, endDate:t.endDate,
  monthlyRent:money(t.monthlyRent,t.currency ?? 'USD'), deposit:money(t.deposit,t.currency ?? 'USD'), petDetails:t.petDetails || 'None'
 }
}

export function leaseRedline(prior:Terms|null, next:Terms) {
 if (!prior) return []
 const before = leaseTermLabels(prior), after = leaseTermLabels(next)
 return (Object.keys(after) as (keyof typeof after)[]).filter(field => before[field] !== after[field])
  .map(field => ({field,before:before[field],after:after[field]}))
}

export function leaseJurisdiction(source:Awaited<ReturnType<typeof ruleSource>>) {
 return source.jurisdiction ? JSON.stringify([source.jurisdiction.state,...[...source.jurisdiction.overlays].sort()]) : null
}

export function leaseRequirements(source:Awaited<ReturnType<typeof ruleSource>>) {
 const gaps:string[] = [], disclosures: {code:string; packId:string; version:number; citation:string; text:string}[] = []
 const addenda = new Set<string>()
 if (!source.jurisdiction) gaps.push('Assign the property’s reviewed state and local rule packs.')
 for (const [index,pack] of source.packs.entries()) {
  const field = source.fields[index].leaseDisclosures
  if (!pack.id || !pack.version || !pack.activatedAt || !field || field.effectiveDate > source.on) {
   gaps.push(`${pack.code}: activate an effective reviewed lease disclosure.`)
   continue
  }
  const wording = field.value?.text
  if (typeof wording !== 'string' || !wording.trim() || wording.trim().length > 20000) {
   gaps.push(`${pack.code}: required lease disclosure text is missing or too long.`)
  } else {
   disclosures.push({code:pack.code,packId:pack.id,version:pack.version,citation:field.citation,text:wording.trim()})
  }
  const required = field.value?.requiredAddenda
  if (!Array.isArray(required) || required.length > 20 || !required.every(key => typeof key === 'string' && addendumKey.test(key))) {
   gaps.push(`${pack.code}: supply an explicit list of reviewed required addendum keys.`)
  } else {
   for (const key of required) addenda.add(key)
  }
 }
 return {gaps,disclosures,addenda:[...addenda]}
}

export function composeLease(template:Row, terms:Terms, address:string, names:string[], requirements:ReturnType<typeof leaseRequirements>) {
 const values:Row = {...leaseTermLabels(terms), propertyAddress:address, signers:names.join('\n')}
 const merge = (body:string) => body.replace(marker, (_,field) => values[field])
 const gaps = [...requirements.gaps], addenda = []
 const wording:Record<string,string> = JSON.parse(template.addenda)
 const required = new Set(requirements.addenda)
 if (terms.petDetails) required.add('pet')
 for (const key of required) {
  if (!Object.hasOwn(wording,key)) gaps.push(`The reviewed template needs the required ${key} addendum.`)
  else if (key === 'pet' && !terms.petDetails) gaps.push('Pet details are required by the reviewed pet addendum.')
  else addenda.push({key,text:merge(wording[key])})
 }
 const body = merge(template.body)
 return {gaps,body,disclosures:requirements.disclosures,addenda}
}
