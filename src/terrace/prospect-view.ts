// LEASE-005 screen: prospects in the viewer's portfolios, duplicate review, stages and the staff-recorded history.
import { escape as e, money, type Row } from './core'
import { showingPanel } from './showing-view'
import { CHANNELS, LOST, RECORDED, SOURCES, STAGES } from './prospects'

const hidden = (name: string, value: unknown) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`
const form = (command: string, body: string, fields: Row = {}) => `<form method="post" action="/app/command">${hidden('command', command)}${hidden('tab', 'prospects')}${Object.entries(fields).map(([k, v]) => hidden(k, v)).join('')}${body}</form>`
const field = (label: string, name: string, extra = 'required') => `<label>${e(label)}<input name="${e(name)}" ${extra}></label>`
const select = (label: string, name: string, options: [string, string][]) => `<label>${e(label)}<select name="${e(name)}" required>${options.map(([v, l]) => `<option value="${e(v)}">${e(l)}</option>`).join('')}</select></label>`
const label = (v: string) => v.replace(/_/g, ' ')
const sourceName = (v: string) => SOURCES.find(x => x[0] === v)?.[1] ?? v
const channels: [string, string][] = CHANNELS.map(c => [c, c])

function preferenceSummary(pr: Row) {
 return [pr.bedrooms != null ? `${pr.bedrooms} bed` : '', pr.occupants != null ? `${pr.occupants} occupants` : '',
  pr.moveIn ? `move-in ${pr.moveIn}` : '', pr.budgetCents != null ? `budget ${money(pr.budgetCents, 'USD')}` : '',
  pr.pets ? `pets: ${pr.pets}` : ''].filter(Boolean).join(' · ')
}

function card(x: Row, d: Row, may: (a: string) => boolean, who: (id: string) => string) {
 const f = { prospectId: x.id, version: x.version }, pr = x.preferences, open = !['leased', 'lost'].includes(x.stage)
 const prefs = preferenceSummary(pr)
 let actions = ''
 if (x.review === 'possible_duplicate' && may('prospect.review')) actions += form('prospect.review', `<p class="state red">Possible duplicate of another open prospect. A person decides.</p>${select('Decision', 'decision', [['merge', 'Merge into the matching prospect'], ['separate', 'Keep separate']])}${field('Review note', 'reference', 'maxlength="500" required')}<button type="submit">Record review</button>`, f)
 else if (open) {
  if (may('prospect.assign')) actions += `<details><summary>Assign</summary>${form('prospect.assign', `${select('Leasing person', 'assignedTo', (d.staff[x.portfolio_id] ?? []).map((s: Row) => [s.id, s.display_name]))}<button type="submit">Assign</button>`, f)}</details>`
  if (may('prospect.email') && x.email && x.consent.email.state === 'granted') actions += `<details><summary>Email ${e(x.email)}</summary>${form('prospect.email', `${field('Subject', 'subject', 'maxlength="200" required')}<label>Message<textarea name="body" maxlength="5000" rows="5" required></textarea></label><p class="muted">Sent through this installation’s mail provider. Replies go to your email.</p><button type="submit">Send email</button>`, f)}</details>`
  if (may('prospect.respond')) actions += `<details><summary>Log a response</summary>${form('prospect.respond', `${select('Channel', 'channel', channels)}${field('What was said and where it is recorded', 'reference', 'maxlength="1000" required')}<p class="muted">${e(RECORDED)}.</p><button type="submit">Log response</button>`, f)}</details>`
  if (may('prospect.stage')) actions += `<details><summary>Move stage</summary>${form('prospect.stage', `${select('Stage', 'stage', [...STAGES.filter(s => STAGES.indexOf(s) > STAGES.indexOf(x.stage)).map(s => [s, label(s)] as [string, string]), ['lost', 'lost']])}${field('Date', 'on', 'type="date" required')}${field('Evidence reference', 'reference', 'maxlength="500" required')}${select('If lost, why', 'lostReason', LOST)}${field('Note (required for other)', 'note', 'maxlength="500"')}<button type="submit">Save stage</button>`, f)}</details>`
 }
 if (may('prospect.consent')) actions += `<details><summary>Record consent</summary>${form('prospect.consent', `${select('Channel', 'channel', channels)}${select('Consent', 'state', [['granted', 'granted'], ['refused', 'refused'], ['unknown', 'unknown']])}${field('Consent source', 'reference', 'maxlength="500" required')}<button type="submit">Save consent</button>`, f)}</details>`
 if(may('application.open')&&open&&x.review!=='possible_duplicate')actions+=`<details><summary>Prepare online application</summary>${form('application.open',`${field('Adult name','adultName','maxlength="200" required')}${field('Adult email','adultEmail','type="email" required')}${field('Co-applicant name (optional)','coName')}${field('Co-applicant email (optional)','coEmail','type="email"')}${field('Household fee in USD','fee','inputmode="decimal" required')}${field('Reviewed invitation and fee authority','reference','maxlength="1000" required')}<label><input type="checkbox" name="consent" value="PREPARE APPLICATION" required> I reviewed the adult roster, disclosure pack and one household fee.</label><button>Prepare application</button>`,f)}</details>`
 if (d.showings?.[x.id]) actions += showingPanel(d.showings[x.id], x)
 const history = x.history.map((h: Row) => {
  const laterPreferences = h.kind === 'source' && h.detail.preferences
  const details = laterPreferences ? [preferenceSummary(laterPreferences), laterPreferences.notes].filter(Boolean) : []
  return `<li>${e(h.recorded_at)} · ${e(h.recorded_by === 'public:vacancy-enquiry' ? 'Own-site visitor' : h.recorded_by === 'prospect:showing' ? 'Prospect' : who(h.recorded_by))} · ${e(label(h.kind))}${h.kind === 'stage' ? ' → ' + e(label(h.detail.to)) : h.kind === 'email' ? ' → ' + e(h.detail.to) + ': ' + e(h.detail.subject) : ''}<br>${e(h.reference)}<br><span class="muted">${e(h.label)}</span>${details.map(value => `<p>${e(value)}</p>`).join('')}</li>`
 }).join('')
 return `<article class="card"><h3>${e(x.name)} <span class="pill${x.review === 'possible_duplicate' ? ' overdue' : x.stage === 'lost' ? '' : ' pending'}">${e(x.review === 'possible_duplicate' ? 'possible duplicate' : label(x.stage))}</span></h3><p>${e(x.property)} · ${e([x.email, x.phone].filter(Boolean).join(' · '))}</p><p>Source: ${x.sources.map((s: string) => e(sourceName(s))).join(', then ')} · Assigned: ${x.assigned_to ? e(who(x.assigned_to)) : 'nobody'}</p>${prefs ? `<p>${e(prefs)}</p>` : ''}${pr.notes ? `<p><strong>Enquiry notes</strong> ${e(pr.notes)}</p>` : ''}<p>Consent: ${CHANNELS.map(ch => `${ch} ${e(x.consent[ch].state)}`).join(' · ')}</p>${x.stage === 'lost' ? `<p>Lost: ${e(label(x.lost_reason))}${x.lost_note ? ' · ' + e(x.lost_note) : ''}</p>` : ''}<p class="muted">Kept through ${e(x.retainedThrough)}.</p>${actions}${history ? `<details><summary>History</summary><ol>${history}</ol></details>` : ''}</article>`
}

export function prospectView(d: Row, may: (a: string) => boolean, who: (id: string) => string) {
 const add = may('prospect.add') && d.properties.length ? `<section><h2>Record a lead</h2><p>Terrace does not message prospects. Record each enquiry and response as it happened.</p>${form('prospect.add', `${select('Property', 'propertyId', d.properties.map((p: Row) => [p.id, p.name]))}${field('Name', 'name', 'maxlength="200" required')}${field('Email', 'email', 'type="email" maxlength="254"')}${field('Phone', 'phone', 'maxlength="40"')}${select('Source', 'source', SOURCES)}${field('Listing, message or call reference', 'reference', 'maxlength="500" required')}${field('Bedrooms', 'bedrooms', 'inputmode="numeric"')}${field('Occupants', 'occupants', 'inputmode="numeric"')}${field('Move-in date', 'moveIn', 'type="date"')}${field('Monthly budget', 'budget', 'inputmode="decimal"')}${field('Pets', 'pets', 'maxlength="200"')}${CHANNELS.map(ch => select(`Consent to ${ch}`, `consent_${ch}`, [['unknown', 'unknown'], ['granted', 'granted'], ['refused', 'refused']])).join('')}<button type="submit">Record lead</button>`)}</section>` : ''
 return `${may('application.read')?'<section><a href="/app?tab=applications">Open online applications</a></section>':''}${add}<section><h2>Prospects</h2>${d.prospects.map((x: Row) => card(x, d, may, who)).join('') || '<p>No prospects yet.</p>'}<p class="muted">${e(d.retention)}</p></section>`
}
