import { agentDocs } from './terrace/agent-door/docs'
import { isAgentDoorPath, terraceAgentDoor } from './terrace/agent-door/index.server'
import { businessSettings } from './terrace/agent-door/business.server'
import { workflowScheduled } from './terrace/workflow-scheduler'
import { withDemo } from './modules/demo/index.mjs'
import { seedDemo } from './demo'
import { rejectedResponse } from './base/rejected-response'
import start from '@tanstack/react-start/server-entry'
import { Hono } from 'hono'
import { dispatch } from './base/dispatch'
import { staticAssetResponse } from './base/static-assets'
import { deploymentHealth } from './base/deployment-health'
import { lobbyResponse } from './base/lobby'
import { setupStateResponse } from './base/setup-state'
import { authResponse, nativeOperatorAuth, runtimeBindings, type Bindings } from './auth.server'
import { identity } from './identity'
import { terraceResponse } from './terrace/api'

const api = new Hono<{ Bindings: Bindings }>()
api.get('/health', (context) => context.json({ status: 'ok', ...deploymentHealth(context.env) }))

// Start documents keep their own cache policy and add no-transform, so no proxy
// rewrites the HTML React hydrates (Cloudflare's email address obfuscation
// honours it; src/base/hydration/README.md).
function noTransform(response: Response): Response {
  const headers = new Headers(response.headers), policy = headers.get('cache-control')
  headers.set('cache-control', policy ? `${policy}, no-transform` : 'no-transform')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

const worker = {
  scheduled: workflowScheduled,
  async fetch(request, env, execution) {
    const docs = agentDocs(request)
    if (docs) return docs
    const path = new URL(request.url).pathname
    if (['/api/rer/business-settings','/rer-business-logo','/rer-business.css'].includes(path)) {
      const settings = await businessSettings(runtimeBindings(env)).handle(request)
      if (settings) return rejectedResponse(request, settings)
    }
    if (isAgentDoorPath(path)) {
      const door = await terraceAgentDoor(runtimeBindings(env)).handle(request)
      if (door) return rejectedResponse(request, door)
    }
    const asset = await staticAssetResponse(request, env)
    if (asset) return asset
    const auth = await authResponse(request, env)
    if (auth) return auth
    const terrace = await terraceResponse(request, runtimeBindings(env))
    if (terrace) return terrace
    // The installed variant: the Lobby at / and the public claim state it reads.
    // Local dev serves the saved origin's data at its own port (RER_DEV_ORIGIN).
    const localBindings = runtimeBindings(env)
    const state = await setupStateResponse(request, localBindings)
    if (state) return state
    const lobby = await lobbyResponse(request, localBindings, identity, undefined, req => nativeOperatorAuth(localBindings).getSession(req))
    if (lobby) return lobby
    return rejectedResponse(request, await dispatch(request, () => api.fetch(request, env, execution), async () => noTransform(await start.fetch(request))))
  },
} satisfies ExportedHandler<Bindings>

export default withDemo(worker, { seed: seedDemo })
