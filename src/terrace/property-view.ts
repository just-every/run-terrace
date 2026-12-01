// PORT-002: the Properties page: portfolios, properties and units with occupancy, rentable status and each unit's
// dated lease history, and the manager's add, end-lease and transfer actions.
import { escape as e, money, shown, type Row } from './core'
import { usDate } from './format'
import { PROPERTY_KINDS } from './properties'
import { zoneSelect } from './tenancy-view'
import { DEFAULT_ZONE, isUsZone, PROPERTY_ZONES } from './zones'
import { turnoverSection } from './turnover-view'
import { vacancyStaffPath } from './vacancies'

const hidden = (name: string, value: unknown) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`
const form = (command: string, body: string) => `<form method="post" action="/app/command">${hidden('command', command)}${hidden('tab', 'properties')}${body}</form>`
const field = (label: string, name: string, type = 'text', extra = '') => `<label>${e(label)}<input name="${e(name)}" type="${type}" required ${extra}></label>`


const rentableSelect = (rentable: boolean) => `<label>Rentable<select name="rentable"><option value="yes"${rentable ? ' selected' : ''}>Yes</option><option value="no"${rentable ? '' : ' selected'}>No</option></select></label>`

function moveOutForBoard(unit: Row, zone: string): string | null | undefined {
 if (unit.occupancy === 'occupied') return undefined
 const lastMoveOut = unit.history.filter((lease: Row) => lease.state === 'past').map((lease: Row) => lease.occupiedTo).sort().at(-1)
 // An operations-only property can record a real check-out without a Terrace lease.
 return lastMoveOut ?? (isUsZone(zone) ? undefined : null)
}

function lease(l: Row, units: Row[], manage: boolean, boards: Row[]) {
 const board = boards.find(b => b.unit_id === l.unit_id && b.move_out === l.ended_on)
 const turnover = board ? ` · <a href="#turnover-${e(board.id)}">Move-out make-ready tasks</a>` : ''
 const span = `${usDate(l.start_date)} to ${usDate(l.occupiedTo)}${l.ended_on ? ` (lease to ${usDate(l.end_date)}; moved out: ${e(l.end_reason)})` : ''}`
 const actions = manage && l.state !== 'past' && !l.ended_on ? `<details><summary>End lease or transfer</summary>${form('tenancy.end', hidden('tenancyId', l.id) + field('Move-out date', 'moveOut', 'date') + field('Reason', 'reason') + '<button type="submit">End lease</button>')}${units.length ? form('tenancy.transfer', hidden('tenancyId', l.id) + `<label>Move to unit<select name="unitId">${units.filter(u => u.id !== l.unit_id).map(u => `<option value="${e(u.id)}">${e(u.property_name)} · ${e(u.identifier)}</option>`).join('')}</select></label>` + field('Move-in date', 'moveIn', 'date') + '<button type="submit">Transfer resident</button>') : ''}</details>` : ''
 return `<li><a href="/app?tab=tenancy&amp;tenancy=${e(l.id)}">${e(l.tenant_name)}</a> · ${span} · ${money(l.rent_cents, shown(l))} ${e(l.cadence)} · <span class="pill${l.state === 'current' ? ' paid' : ''}">${l.state}</span>${l.transferred_from ? ' · transferred in' : ''}${turnover} · <a href="/app?tab=tenancy&amp;tenancy=${e(l.id)}#move-checklists">Handover checklists</a>${actions}</li>`
}

/** owners: PORT-003's block for one property (owner-view.ts). */
export function propertiesView(data: Row, units: Row[], manage: boolean, boards: Row[] = [], owners: (p: Row) => string = () => '', manageVacancies = false, vacancyPlan = { read: false, approve: false }) {
 const portfolios: Row[] = data.portfolios
 const body = portfolios.map(f => `<section><h2>${e(f.name)}</h2>${f.properties.map((p: Row) => `<article class="card"><h3>${e(p.name)} <span class="muted">· ${e(p.kind.replace('_', ' '))}</span></h3><p>${e(p.address)} · ${e(p.time_zone)}</p>${owners(p)}${p.units.map((u: Row) => `<div class="unit"><h4>Unit ${e(u.identifier)} · ${u.bedrooms} bd · ${u.bathrooms} ba${u.amenities.length ? ` · ${e(u.amenities.join(', '))}` : ''}</h4><p>${u.rentable ? 'Rentable' : 'Not rentable'} · ${e(u.occupancy)}${u.nextMoveIn ? ` from ${usDate(u.nextMoveIn)}` : ''} as of ${usDate(p.today)}${u.available_on ? ` · available from ${usDate(u.available_on)}` : ''}</p>${manageVacancies ? `<p><a href="${e(vacancyStaffPath(u.id))}">Manage vacancy for unit ${e(u.identifier)}</a></p>` : ''}${u.history.length ? `<ol class="unit-history">${u.history.map((l: Row) => lease(l, units, manage, boards)).join('')}</ol>` : '<p class="muted">No leases on this unit.</p>'}${turnoverSection(u, boards, manage, moveOutForBoard(u, p.time_zone), vacancyPlan)}${manage ? `<details><summary>Edit unit</summary>${form('unit.update', hidden('unitId', u.id) + hidden('version', u.version) + field('Bedrooms', 'bedrooms', 'number', `min="0" max="20" value="${u.bedrooms}"`) + field('Bathrooms', 'bathrooms', 'number', `min="0" max="20" step="0.5" value="${u.bathrooms}"`) + `<label>Market rent (USD)<input name="marketRent" type="number" min="0.01" step="0.01" value="${u.market_rent_cents ? (u.market_rent_cents / 100).toFixed(2) : ''}"></label><label>Amenities<input name="amenities" value="${e(u.amenities.join(', '))}"></label>` + rentableSelect(Boolean(u.rentable)) + '<button type="submit">Save unit</button>')}</details>` : ''}</div>`).join('')}${manage ? `<details><summary>Add a unit</summary>${form('unit.add', hidden('propertyId', p.id) + field('Unit identifier', 'identifier') + field('Bedrooms', 'bedrooms', 'number', 'min="0" max="20"') + field('Bathrooms', 'bathrooms', 'number', 'min="0" max="20" step="0.5"') + '<label>Market rent (USD)<input name="marketRent" type="number" min="0.01" step="0.01"></label><label>Amenities (comma-separated)<input name="amenities"></label>' + rentableSelect(isUsZone(p.time_zone)) + '<button type="submit">Add unit</button>')}</details>` : ''}</article>`).join('')}${manage ? `<details><summary>Add a property</summary>${form('property.add', hidden('portfolioId', f.id) + field('Property name', 'name') + field('Address', 'address') + `<label>Kind<select name="kind">${PROPERTY_KINDS.map(k => `<option value="${k}">${k.replace('_', ' ')}</option>`).join('')}</select></label>` + zoneSelect('Time zone', DEFAULT_ZONE, PROPERTY_ZONES) + '<button type="submit">Add property</button>')}</details>` : ''}</section>`).join('')
 const add = manage ? `<details><summary>Add a portfolio</summary>${form('portfolio.add', field('Portfolio name', 'name') + '<button type="submit">Add portfolio</button>')}</details>` : ''
 return `${body || '<p class="muted">No portfolios yet. Add one, then its properties and units; tenancies can then be placed on a unit.</p>'}${add}`
}
