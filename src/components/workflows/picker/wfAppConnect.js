// Connect an app from the step picker (ADM-1413, plan §3.3 and §9.2) the way the Connectors page connects it.
//
// The apps API sends `app.connect` on every app that is not built in (null for a built-in one):
//   { service: 'aadml://service/<key>', service_id: <int>, auth: 'oauth' | 'key' | 'none' }
// - auth 'oauth', kind connector or service: the service's own sign-in, /api/oauth/start/<service_id>/
//   (api.startOAuth) in the one OAuth popup flow (useOAuthPopup), checked with /api/oauth/status/<service_id>/ when
//   the popup's message is lost (as useGithubConnect.js).
// - auth 'oauth', kind mcp: `service_id` is the MCP SERVER id, so the MCP OAuth 2.1 flow is used (api.mcpOauthInitiate
//   { server_id }, checked with /api/mcp/oauth/status/<connection id>/), as the Connectors page does. Never startOAuth.
// - auth 'key': the key is added on the Connectors page; the picker shows a link there, not a Connect button.
// - auth 'none', or no connect: nothing to connect, no button.
import { runOAuthPopup } from '@/composables/useOAuthPopup'

export const CONNECTORS_PATH = '/dashboard/connectors'

/** How the picker offers to connect `app` while it is not connected: 'oauth' (a Connect button), 'key' (a link), or null. */
export function connectMode(app) {
  if (app?.connected !== false || !app?.connect) return null
  const auth = app.connect.auth
  return auth === 'oauth' || auth === 'key' ? auth : null
}

const startError = (e, fallback) => {
  const d = e?.response?.data
  return new Error(d?.detail || d?.error || fallback, { cause: e })
}

function connectService(api, serviceId, name) {
  return runOAuthPopup(async () => {
    try {
      return (await api.startOAuth(serviceId)).data?.redirect_url
    } catch (e) {
      throw startError(e, `Could not start the ${name} sign-in. Set it up on the Connectors page.`)
    }
  }, {
    name: 'oauth_popup',
    messageTypes: ['oauth_result'],
    verify: async () => {
      try { return !!(await api.getOAuthStatus(serviceId)).data?.connected } catch { return false }
    },
  })
}

function connectMcp(api, serverId, name) {
  let connectionId = null
  return runOAuthPopup(async () => {
    let data
    try {
      ({ data } = await api.mcpOauthInitiate({ server_id: serverId }))
    } catch (e) {
      throw startError(e, `Could not start the ${name} sign-in. Set it up on the Connectors page.`)
    }
    if (!data?.authorize_url) throw new Error(`The ${name} sign-in sent no address to open. Set it up on the Connectors page.`)
    connectionId = data.connection_id || null
    return data.authorize_url
  }, {
    name: 'mcp_oauth',
    features: 'width=560,height=720',
    messageTypes: ['mcp_oauth_result'],
    isSuccess: (d) => !!d?.ok,
    timeoutMs: 300000,
    verify: async () => {
      if (!connectionId) return false
      try {
        const { data: st } = await api.mcpOauthStatus(connectionId)
        return !!st?.connected || st?.status === 'connected'
      } catch { return false }
    },
  })
}

/**
 * Resolves { ok: true } when the app is connected, { ok: false, cancelled: true } when the person closed the
 * sign-in, or { ok: false, error } with a sentence to show beside a link to the Connectors page. Call it inside the
 * click, before any await: the popup opens synchronously.
 */
export async function connectApp(api, app) {
  const name = app?.name || 'This app'
  const connect = app?.connect
  if (connect?.auth === 'key') return { ok: false, error: `${name} connects with a key. Add it on the Connectors page.` }
  if (connect?.auth !== 'oauth' || connect.service_id == null) return { ok: false, error: `${name} is set up on the Connectors page.` }
  const result = app.kind === 'mcp'
    ? await connectMcp(api, connect.service_id, name)
    : await connectService(api, connect.service_id, name)
  if (result.ok) return { ok: true }
  if (result.status === 'cancelled') return { ok: false, cancelled: true }
  return { ok: false, error: result.error || `${name} was not connected.` }
}
