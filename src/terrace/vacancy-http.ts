import type { Bindings } from '../auth.server'
import { Fault, escape as e, insist, type Context } from './core'
import { publicVacancies, publicVacancy, vacancyEnquiry, vacancyPhoto } from './vacancies'
import { vacancyIndex, vacancyListing, vacancyShell } from './vacancy-view'

const headers = {
 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
 'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
}
const html = (body: string | null, status = 200) =>
 new Response(body, { status, headers: { ...headers, 'content-type': 'text/html; charset=utf-8' } })
const formLimit = 16 * 1024

async function enquiryFields(request: Request) {
 insist(request.headers.get('content-type')?.split(';')[0] === 'application/x-www-form-urlencoded',
  'input', 'Send the enquiry form from the vacancy page.', 415)
 insist(Number(request.headers.get('content-length') ?? 0) <= formLimit, 'body_limit', 'The enquiry is too large.', 413)
 const reader = request.body?.getReader()
 const decoder = new TextDecoder()
 let size = 0, body = ''
 if (reader) {
  for (;;) {
   const { value, done } = await reader.read()
   if (done) break
   size += value.byteLength
   if (size > formLimit) {
    await reader.cancel()
    throw new Fault('body_limit', 'The enquiry is too large.', 413)
   }
   body += decoder.decode(value, { stream: true })
  }
 }
 return Object.fromEntries(new URLSearchParams(body + decoder.decode()))
}

export async function vacancyResponse(request: Request, env: Bindings, now: string) {
 const url = new URL(request.url)
 const c: Context = { db: env.DB, actor: { id: 'public:vacancy-enquiry', role: 'member', displayName: 'Vacancy visitor' }, now }
 const head = request.method === 'HEAD'
 try {
  insist(url.origin === env.AUTH_ORIGIN, 'not_found', 'Page not found.', 404)
  if (url.pathname === '/vacancies') {
   insist(head || request.method === 'GET', 'method', 'Use GET to browse vacancies.', 405)
   return html(head ? null : vacancyIndex(await publicVacancies(c), url.searchParams.get('enquiry') === 'received'))
  }
  const route = /^\/vacancies\/([a-f0-9-]{36})(?:\/(enquiry|photo\/([a-f0-9-]{36})))?$/.exec(url.pathname)
  insist(route, 'not_found', 'Page not found.', 404)
  const [, unitId, subpath, photoId] = route
  insist(subpath === 'enquiry' ? request.method === 'POST' : head || request.method === 'GET', 'method', 'Method not allowed.', 405)
  if (subpath === 'enquiry') {
   insist(request.headers.get('origin') === env.AUTH_ORIGIN && request.headers.get('sec-fetch-site') !== 'cross-site',
    'origin', 'Use the enquiry form on this site.', 403)
   const fields = await enquiryFields(request)
   try {
    await vacancyEnquiry(c, unitId, fields)
   } catch (error) {
    if (!(error instanceof Fault) || ![400, 409].includes(error.status)) throw error
    const v = await publicVacancy(c, unitId)
    return html(vacancyListing(unitId, v.row.id, v.listing, v.today, error.message, fields), error.status)
   }
   return new Response(null, { status: 303, headers: { ...headers, location: '/vacancies?enquiry=received' } })
  }
  const { listing, row, today } = await publicVacancy(c, unitId)
  if (photoId) {
   const response = await vacancyPhoto(c, unitId, photoId, listing)
   return head ? new Response(null, { headers: response.headers }) : response
  }
  return html(head ? null : vacancyListing(unitId, row.id, listing, today))
 } catch (error) {
  if (!(error instanceof Fault)) throw error
  return html(head ? null : vacancyShell(error.status === 404 ? 'Vacancy unavailable' : 'Enquiry needs attention',
   `<p role="alert">${e(error.message)}</p><p><a href="/vacancies">See available homes</a></p>`), error.status)
 }
}
