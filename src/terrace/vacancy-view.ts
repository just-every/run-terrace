import { fontHead } from '../base/font-head'
import branding from '../branding.json'
import { escape as e, money, type Row } from './core'
import { usDate } from './format'
import { vacancyPath, type Vacancy, type vacancyManagerData } from './vacancies'

const hidden = (name: string, value: unknown) => `<input type="hidden" name="${name}" value="${e(value)}">`
const usd = (cents: number) => money(cents, 'USD')
export const vacancyTitle = (v: Vacancy) => `${v.property} · Unit ${v.identifier}`
const availability = (v: Vacancy, today: string) => v.availableOn <= today ? 'Available now' : `Available ${usDate(v.availableOn)}`

export function vacancyDetails(v: Vacancy, today: string, photoUrl: (id: string) => string) {
 return `<p>${e(v.address)}</p><p>${e(availability(v, today))} · ${e(v.bedrooms)} bedrooms · ${e(v.bathrooms)} bathrooms</p>
 <p>${e(v.description)}</p>${v.amenities.length ? `<h3>Amenities</h3><ul>${v.amenities.map(a => `<li>${e(a)}</li>`).join('')}</ul>` : ''}
 <h3>Rent and move-in costs</h3><ul><li>Monthly rent: ${usd(v.rentCents)}</li><li>Security deposit: ${usd(v.depositCents)}</li>
 ${v.fees.map(fee => `<li>${e(fee.label)}: ${usd(fee.cents)}</li>`).join('') || '<li>No additional fees listed.</li>'}</ul>
 <h3>Photos</h3><div class="vacancy-photos">${v.photos.map(photo => `<img src="${e(photoUrl(photo.id))}" alt="${e(photo.alt)}">`).join('')}</div>`
}

export function vacancyShell(title: string, body: string) {
 const styles = ['shell', 'controls', 'content', 'pages'].map(n => `<link rel="stylesheet" href="/app/${n}.css">`).join('')
 return `<!doctype html><html lang="en" class="terrace-app"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)} · ${e(branding.name)}</title>${fontHead}<link rel="stylesheet" href="/rer-theme.css">${styles}</head><body>
 <a class="skip-link" href="#content">Skip to content</a><header class="app-header">
 <a class="app-brand" href="/vacancies"><img src="/brand/mark.svg" alt="" width="36" height="24">${e(branding.name)} vacancies</a></header>
 <main class="vacancy-public" id="content" tabindex="-1"><div class="title-row"><h1>${e(title)}</h1></div>${body}</main></body></html>`
}

export function vacancyIndex(rows: { listing: Vacancy; today: string; row: Row }[], received: boolean) {
 return vacancyShell('Available homes', `${received ? '<p role="status" class="notice">Your enquiry was received.</p>' : ''}
 ${rows.length ? `<ul class="vacancy-index">${rows.map(({ row, listing, today }) => `<li><a href="${vacancyPath(row.unit_id)}">${e(vacancyTitle(listing))}</a> · ${usd(listing.rentCents)} per month · ${e(availability(listing, today))}<br>${e(listing.address)}</li>`).join('')}</ul>` : '<p>There are no published vacancies right now.</p>'}`)
}

export function vacancyListing(unitId: string, version: string, listing: Vacancy, today: string, error = '', values: Row = {}) {
 const path = vacancyPath(unitId)
 return vacancyShell(vacancyTitle(listing), `<p><a href="/vacancies">All available homes</a></p>
 <section aria-labelledby="vacancy-details"><h2 id="vacancy-details">Unit details</h2>${vacancyDetails(listing, today, id => path + '/photo/' + id)}</section>
 <section aria-labelledby="vacancy-enquiry"><h2 id="vacancy-enquiry">Enquire about this home</h2>
 ${error ? `<p role="alert" class="notice">${e(error)}</p>` : ''}
 <form method="post" action="${path}/enquiry">${hidden('revision', version)}
 <label>Name<input name="name" autocomplete="name" maxlength="200" required value="${e(values.name)}"></label>
 <label>Email<input type="email" name="email" autocomplete="email" maxlength="254" required value="${e(values.email)}"></label>
 <label>Phone (optional)<input type="tel" name="phone" autocomplete="tel" maxlength="40" value="${e(values.phone)}"></label>
 <label>Preferred move-in date (optional)<input type="date" name="moveIn" value="${e(values.moveIn)}"></label>
 <label>Message (optional)<textarea name="notes" maxlength="2000">${e(values.notes)}</textarea></label>
 <label class="vacancy-choice"><input type="checkbox" name="emailConsent" value="yes"${values.emailConsent === 'yes' ? ' checked' : ''}> The leasing team may email me about this enquiry.</label>
 <button type="submit">Send enquiry</button></form></section>`)
}

export function vacancyManagerView(data: Awaited<ReturnType<typeof vacancyManagerData>>) {
 const { unit, version, preview, decision, blocked, alreadyPublished, today } = data
 const path = vacancyPath(unit.id)
 const form = (command: string, body: string, upload = false) => `<form method="post" action="/app/command"${upload ? ' enctype="multipart/form-data"' : ''}>
 ${hidden('command', 'vacancy.' + command)}${hidden('tab', 'vacancies')}${hidden('unitId', unit.id)}${hidden('version', version)}${body}</form>`
 const value = (n?: number) => n === undefined ? '' : (n / 100).toFixed(2)
 const photos = [1, 2, 3].map(n => {
  const photo = preview?.photos[n - 1]
  return `<fieldset><legend>Photo ${n}</legend><label>${photo ? 'Replace photo' : 'Upload photo'}<input type="file" name="photo${n}" accept="image/jpeg,image/png"></label>
  <label>Photo description<input name="alt${n}" maxlength="200" value="${e(photo?.alt)}"></label>
  ${photo ? `<label class="vacancy-choice"><input type="checkbox" name="remove${n}" value="yes"> Remove photo ${n}</label>` : ''}</fieldset>`
 }).join('')
 const draft = form('draft', `<label>Listing description<textarea name="description" maxlength="2000" required>${e(preview?.description)}</textarea></label>
 <div class="field-row"><label>Monthly rent (USD)<input name="rent" type="number" step="0.01" min="0.01" required value="${value(preview?.rentCents ?? unit.market_rent_cents ?? undefined)}"></label>
 <label>Security deposit (USD)<input name="deposit" type="number" step="0.01" min="0" required value="${value(preview?.depositCents ?? 0)}"></label></div>
 <label>Additional fees (USD, optional)<textarea name="fees" maxlength="1600" aria-describedby="vacancy-fee-format">${e(preview?.fees.map(fee => fee.label + ' | ' + value(fee.cents)).join('\n'))}</textarea></label>
 <p id="vacancy-fee-format">Enter one fee per line as name | amount, including when it is charged in the name.</p>
 <label>Available from<input name="availableOn" type="date" required${unit.available_on ? ` min="${e(unit.available_on)}"` : ''} value="${e(preview?.availableOn ?? unit.available_on ?? today)}"></label>
 <p>Upload up to three JPEG or PNG photos, each up to 750 KB. Describe every photo for people who use screen readers.</p>${photos}
 <button type="submit">Save private preview</button>`, true)
 const review = preview ? `<section><h2>Private preview</h2><p><strong>${e(vacancyTitle(preview))}</strong></p>
 ${vacancyDetails(preview, today, id => `/api/vacancy-preview-photo?unitId=${encodeURIComponent(unit.id)}&photoId=${encodeURIComponent(id)}`)}
 ${blocked ? `<p>${e(blocked)}</p>` : alreadyPublished ? '' : form('publish', hidden('draftId', preview.draftId) + '<button type="submit">Publish on own site</button>')}</section>` : ''
 const status = decision?.kind === 'published' ? `<p>Published on your site. <a href="${path}">Open public vacancy</a></p>
 ${form('withdraw', '<button type="submit" class="secondary">Withdraw vacancy</button>')}` :
  '<p>This vacancy is off the site.</p>'
 return `<p><a href="/app?tab=properties">Back to Properties</a> · <a href="/vacancies">Open all public vacancies</a></p>
 <section><h2>${e(unit.property_name)} · Unit ${e(unit.identifier)}</h2>${status}${!preview && blocked ? `<p>${e(blocked)}</p>` : ''}</section>
 ${review}<section><h2>Edit vacancy details</h2>${draft}</section>`
}
