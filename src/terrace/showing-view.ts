import { fontHead } from '../base/font-head'
import { escape as e, type Row } from './core'
import type { GuestShowings } from './showings'

function windowLabel(slot: Row, zone: string) {
 const day = new Intl.DateTimeFormat('en-US', { timeZone: zone, dateStyle: 'full' })
 const time = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
 const start = new Date(slot.starts_at), end = new Date(slot.ends_at)
 return `${day.format(start)}, ${time.format(start)} – ${time.format(end)}`
}
const hidden = (name: string, value: unknown) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`

export function showingPanel(d: Row, prospect: Row) {
 const history = d.rows.map((r: Row) => {
  let state = r.state ?? (r.starts_at > d.now ? 'Offered' : 'Offer ended')
  if (r.state === 'booked') {
   if (r.ends_at <= d.now) state = 'Booked window ended'
   else if (!r.eligible) state = 'Booked · unit unavailable. Contact the prospect.'
  } else if (!r.state && r.starts_at > d.now && !r.eligible) state = 'Offer unavailable'
  return `<li>Unit ${e(r.identifier)} · ${e(windowLabel(r, r.time_zone))} · ${e(state)}</li>`
 }).join('')
 const open = !['leased', 'lost'].includes(prospect.stage) && prospect.review !== 'possible_duplicate'
 if (!open && !history) return ''
 const unitOptions = d.units.map((u: Row) => `<option value="${e(u.id)}">Unit ${e(u.identifier)}</option>`).join('')
 const form = open && (unitOptions ? `<form method="post" action="/app/command">
  ${hidden('command', 'prospect.showing.offer')}${hidden('tab', 'prospects')}${hidden('prospectId', prospect.id)}
  <p>Showing times use ${e(d.zone)}.</p>
  <label>Vacant unit<select name="unitId" required><option value="">Choose a unit</option>${unitOptions}</select></label>
  <label>Showing date<input name="day" type="date" min="${e(d.day)}" required></label>
  <label>Start time<input name="start" type="time" required></label>
  <label>End time<input name="end" type="time" required></label>
  <button type="submit">Offer showing slot</button>
 </form>` : '<p>No rentable units are currently vacant on this property.</p>')
 const link = d.link ? `<label>Private showing link<input name="showingLink" type="url" readonly value="${e(d.link)}"></label><p>Copy and share this link privately with the prospect. Anyone with the link can manage their showing.</p>` : ''
 return `<details><summary>Vacancy showings</summary>${history ? `<ul>${history}</ul>` : ''}${link}${form || ''}</details>`
}

export function showingShell(body: string) {
 return `<!doctype html><html lang="en" class="terrace-app"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vacancy showings · Terrace</title>${fontHead}<link rel="stylesheet" href="/rer-theme.css">${['shell','controls','content','pages'].map(n => `<link rel="stylesheet" href="/app/${n}.css">`).join('')}</head><body><a class="skip-link" href="#content">Skip to content</a><header class="app-header"><span class="app-brand"><img src="/brand/mark.svg" width="36" height="24" alt=""><span>Terrace</span></span></header><main id="content"><div class="title-row"><h1>Vacancy showings</h1></div>${body}</main></body></html>`
}

export function showingPage(prospect: Row, data: GuestShowings, path: string, message = '') {
 const { current, options, now } = data
 const canChange = !current || current.starts_at > now
 const form = (action: string, fields: string) => `<form method="post" action="${e(path)}">${hidden('action', action)}${hidden('currentId', current?.id ?? '')}${fields}</form>`
 const card = current ? `<section><h2>Your showing</h2>
  ${current.eligible ? `<p>Booked: Unit ${e(current.identifier)} · ${e(windowLabel(current, prospect.time_zone))}</p>` : '<p>Your booked unit is no longer available for this showing. Choose another time or contact leasing staff.</p>'}
  ${canChange ? form('cancel', '<button type="submit" class="secondary">Cancel showing</button>') : ''}
 </section>` : ''
 const choices = options.map(slot => `<option value="${e(slot.id)}">Unit ${e(slot.identifier)} · ${e(windowLabel(slot, prospect.time_zone))}</option>`).join('')
 return showingShell(`<section><h2>${e(prospect.property_name)}</h2><p>${e(prospect.address)}</p>${message ? `<p role="alert">${e(message)}</p>` : ''}</section>${card}
  ${canChange ? `<section><h2>Available showing times</h2>${choices
   ? form('book', `<label>Showing time<select name="offerId" required><option value="">Choose a time</option>${choices}</select></label><button type="submit">${current ? 'Reschedule showing' : 'Book showing'}</button>`)
   : '<p>No showing times are available right now.</p>'}</section>` : ''}`)
}
