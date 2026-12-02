import { fontHead } from '../base/font-head'
import { rejectedResponse } from '../base/rejected-response'
import { admitted } from '../base/setup-state'
import { themeFrame } from '../base/theme-frame'
import { identity } from '../identity'
import { escape as e } from './core'
import { companyContent, officeDays } from './first-run'

function websiteLink(website: string | undefined) {
 if (!website) return ''
 const url = new URL(website)
 return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
  ? `<p><a href="${e(url.href)}">Company website</a></p>` : ''
}

export async function companyHomeResponse(request: Request, env: { AUTH_ORIGIN: string; RER_DEMO?: string }) {
 if (!companyContent || env.RER_DEMO === '1' || new URL(request.url).pathname !== '/') return null
 const headers = {
  'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
 }
 if (!admitted(request, env.AUTH_ORIGIN)) return rejectedResponse(request, new Response('Not found', { status: 404, headers }))
 if (request.method !== 'GET' && request.method !== 'HEAD') {
  return rejectedResponse(request, new Response(null, { status: 405, headers: { ...headers, allow: 'GET, HEAD' } }))
 }
 const frame = await themeFrame({ href: identity.theme, productName: identity.product, accentColor: identity.accentColor })
 const { about, email, phone, website, hours, timeZone } = companyContent
 const description = identity.lobbyDescription ?? about
 const emailLink = email ? `<a href="mailto:${e(encodeURIComponent(email).replace('%40', '@'))}">${e(email)}</a>` : ''
 const phoneLink = phone && /^\+?[\d().\s-]+$/.test(phone) && /\d/.test(phone)
  ? `<a href="tel:${e(phone.replace(/[^+\d]/g, ''))}">${e(phone)}</a>` : e(phone)
 const contact = [emailLink, phoneLink].filter(Boolean).join('<br>')
 const days = (Object.keys(officeDays) as (keyof typeof officeDays)[]).map(day => {
  const ranges = hours?.[day]
  return ranges ? `<dt>${officeDays[day]}</dt><dd>${ranges.length ? e(ranges.join(', ')) : 'Closed'}</dd>` : ''
 }).join('')
 const body = `<!doctype html><html lang="en"${frame.htmlClass}><head><meta charset="utf-8">
 <meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(identity.product)} · Resident and leasing services</title>
 ${fontHead}${frame.head}</head><body><main>${frame.brand}<h1>Resident and leasing services</h1>
 ${description ? `<p>${e(description)}</p>` : ''}
 <p><a href="/portal/signin">Sign in to your portal</a><br>View your account or request a repair if your property manager has invited you.</p>
 <p><a href="/vacancies">Browse available homes</a></p>
 ${contact || days || website ? `<section><h2>Management office</h2>${contact ? `<p>${contact}</p>` : ''}${websiteLink(website)}
 ${days ? `<h3>Office hours</h3>${timeZone ? `<p>${e(timeZone)}</p>` : ''}<dl>${days}</dl>` : ''}</section>` : ''}
 <p><a href="/signin">Staff sign-in</a></p>
 </main></body></html>`
 return new Response(request.method === 'HEAD' ? null : body, {
  headers: { ...headers, 'content-type': 'text/html; charset=utf-8',
   'content-security-policy': `default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; ${frame.policy}` },
 })
}
