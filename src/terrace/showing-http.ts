import type { Bindings } from '../auth.server'
import { escape, Fault, insist, type Context } from './core'
import { changeShowing, guestShowings, invitedProspect } from './showings'
import { showingPage, showingShell } from './showing-view'

const headers = {
 'cache-control': 'private, no-store',
 'content-type': 'text/html; charset=utf-8',
 'referrer-policy': 'strict-origin',
 'x-content-type-options': 'nosniff',
 'x-robots-tag': 'noindex, nofollow',
 'content-security-policy': "default-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
}

export async function showingResponse(request: Request, env: Bindings) {
 const url = new URL(request.url), now = new Date().toISOString(), invite = url.searchParams.get('invite') ?? ''
 try {
  insist(url.origin === env.AUTH_ORIGIN, 'origin', 'Installation origin required.', 403)
  insist(request.method === 'GET' || request.method === 'POST', 'method', 'Use GET or POST.', 405)
  if (request.method === 'POST') {
   insist(request.headers.get('origin') === env.AUTH_ORIGIN && request.headers.get('sec-fetch-site') !== 'cross-site', 'origin', 'Same-origin confirmation required.', 403)
   insist(request.headers.get('content-type')?.split(';')[0] === 'application/x-www-form-urlencoded', 'input', 'Submit the showing form.', 415)
   insist(Number(request.headers.get('content-length') ?? 0) <= 1024, 'body_limit', 'Showing submission is too large.', 413)
  }
  const c: Context = { db: env.DB, now, secret: env.SESSION_SECRET, actor: { id: 'prospect:showing', role: 'member', displayName: 'Prospect' } }
  const prospect = await invitedProspect(c, url.origin, invite)
  const path = `/showing?invite=${invite}`
  if (request.method === 'POST') {
   try {
    const body = await request.text()
    insist(body.length <= 1024, 'body_limit', 'Showing submission is too large.', 413)
    await changeShowing(c, prospect, new URLSearchParams(body))
    return new Response(null, { status: 303, headers: { ...headers, location: path } })
   } catch (error) {
    if (!(error instanceof Fault)) throw error
    const live = await invitedProspect(c, url.origin, invite)
    return new Response(showingPage(live, await guestShowings(c, live), path, error.message), { status: error.status, headers })
   }
  }
  return new Response(showingPage(prospect, await guestShowings(c, prospect), path), { headers })
 } catch (error) {
  if (!(error instanceof Fault)) throw error
  return new Response(showingShell(`<section><p>${escape(error.message)}</p></section>`), { status: error.status, headers })
 }
}
