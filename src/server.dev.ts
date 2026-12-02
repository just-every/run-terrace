// Local-only Worker entry. vite.config.ts loads it only for `vite dev`; the
// deployed main stays src/server.ts, and `rer build` refuses any output that
// contains the dev layer. It adds dev sign-in, personas and the Dev title and name suffix.
import worker from './server'
import { createD1DevelopmentOutbox } from './modules/mail/src/development/index.mjs'
import { devGate } from './modules/operator-auth/index.mjs'
import { withDevIdentity } from './modules/operator-auth/dev/index.mjs'
import { authConfig, runtimeBindings, type Bindings } from './auth.server'
import { devPersonas } from './dev-personas'
import { withDevAi } from './modules/ai/dev/index.mjs'
import { fontDocumentResponse } from './base/font-response'
import { fontLinks } from './base/font-head'

const localMail: typeof worker = {
  ...worker,
  async fetch(request, original, execution) {
    const env = runtimeBindings(original)
    const url = new URL(request.url)
    const enabled = env.TERRACE_LOCAL_MAIL_OUTBOX === '1' &&
      env.MAIL_PROVIDER === 'development' && env.RER_DEV_IDENTITY !== 'off' &&
      env.RER_DEMO !== '1' && !env.RER_INSTALLATION_ID && url.origin === env.AUTH_ORIGIN
    if (!enabled) return worker.fetch(request, original, execution)
    const gate = devGate({ key: env.RER_DEV_KEY, origin: env.AUTH_ORIGIN, local: env.AUTH_LOCAL === 'true' })
    if (!gate) return worker.fetch(request, original, execution)

    if (url.pathname === '/__dev/outbox') {
      if (!['GET', 'HEAD'].includes(request.method) || request.headers.get('sec-fetch-site') === 'cross-site' ||
          !await gate.admits(request)) return worker.fetch(request, original, execution)
      const headers = {
        'cache-control': 'no-store',
        'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
        'content-type': 'application/json',
        'referrer-policy': 'no-referrer',
        'x-content-type-options': 'nosniff',
        'x-robots-tag': 'noindex, nofollow',
      }
      if (request.method === 'HEAD') return new Response(null, { headers })
      const outbox = createD1DevelopmentOutbox({ db: env.DB })
      return Response.json(await outbox.list(), { headers })
    }

    return worker.fetch(request, { ...original, developmentMailOutbox: createD1DevelopmentOutbox({ db: env.DB }) }, execution)
  },
}
const development = withDevAi<Bindings, typeof worker>(localMail, { bindings: runtimeBindings })
const dev = withDevIdentity<Bindings, typeof worker>(development, { bindings: runtimeBindings, config: authConfig, personas: devPersonas })

// The dev layer answers its one-click sign-in and its hand-off page itself; they get the look
// (/fonts/fonts.css) that auth.server.ts gives the deployed sign-in pages, once.
const look = fontLinks.find(link => link.rel === 'stylesheet')!.href
export default {
  ...dev,
  async fetch(request, env, execution) {
    const response = await dev.fetch!(request, env, execution)
    if (!['/signin', '/__dev/key'].includes(new URL(request.url).pathname) || (await response.clone().text()).includes(look)) return response
    return (await fontDocumentResponse(response))!
  },
} satisfies ExportedHandler<Bindings>
