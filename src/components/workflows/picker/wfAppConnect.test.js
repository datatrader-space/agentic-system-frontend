// Connecting an app from the picker (ADM-1413, plan §9.2): `connect.service_id` and `connect.auth` from the apps API;
// a service's own sign-in, an MCP server's MCP OAuth flow, a key app sent to the Connectors page.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const runOAuthPopup = vi.hoisted(() => vi.fn())
vi.mock('@/composables/useOAuthPopup', () => ({ runOAuthPopup }))
const { connectApp, connectMode } = await import('./wfAppConnect')
// Services, MCP servers and MCP connections are named by their UUIDs (ADM-1452).
const GITHUB_SERVICE = '00000000-0000-4000-8000-000000000041'
const KEY_SERVICE = '00000000-0000-4000-8000-000000000003'
const DOCS_SERVER = '00000000-0000-4000-8000-000000000007'
const MINE_SERVICE = '00000000-0000-4000-8000-000000000012'
const STRIPE_SERVICE = '00000000-0000-4000-8000-000000000004'
const MCP_CONNECTION = '00000000-0000-4000-8000-000000000055'

beforeEach(() => {
  runOAuthPopup.mockReset()
  // Run the flow's own steps: start, then the server check.
  runOAuthPopup.mockImplementation(async (getUrl, opts) => {
    try { await getUrl() } catch (e) { return { ok: false, status: 'error', error: e.message } }
    return (await opts.verify()) ? { ok: true } : { ok: false, status: 'cancelled' }
  })
})

const api = (over = {}) => ({
  getConnectors: vi.fn(),
  startOAuth: vi.fn().mockResolvedValue({ data: { redirect_url: 'https://example.test/authorize' } }),
  getOAuthStatus: vi.fn().mockResolvedValue({ data: { connected: true } }),
  mcpOauthInitiate: vi.fn().mockResolvedValue({ data: { authorize_url: 'https://mcp.example.test/authorize', connection_id: MCP_CONNECTION } }),
  mcpOauthStatus: vi.fn().mockResolvedValue({ data: { status: 'connected', connected: true } }),
  ...over,
})
const app = (over) => ({ name: 'GitHub', kind: 'connector', connected: false, connect: { service: 'aadml://service/connector.github', service_id: GITHUB_SERVICE, auth: 'oauth' }, ...over })

describe('connectMode', () => {
  it('a Connect button only for an OAuth app that is not connected; a link for a key app; nothing otherwise', () => {
    expect(connectMode(app())).toBe('oauth')
    expect(connectMode(app({ connect: { service_id: KEY_SERVICE, auth: 'key' } }))).toBe('key')
    expect(connectMode(app({ connect: { service_id: KEY_SERVICE, auth: 'none' } }))).toBeNull()
    expect(connectMode(app({ connect: null }))).toBeNull()
    expect(connectMode(app({ connected: true }))).toBeNull()
    expect(connectMode(app({ connected: null }))).toBeNull()
  })
})

describe('connectApp', () => {
  it("a connector or service: starts its own sign-in with connect.service_id and asks the server after; no connectors lookup", async () => {
    const a = api()
    expect(await connectApp(a, app())).toEqual({ ok: true })
    expect(a.startOAuth).toHaveBeenCalledWith(GITHUB_SERVICE)
    expect(a.getOAuthStatus).toHaveBeenCalledWith(GITHUB_SERVICE)
    expect(a.getConnectors).not.toHaveBeenCalled()
    expect(a.mcpOauthInitiate).not.toHaveBeenCalled()
    expect(runOAuthPopup.mock.calls[0][1]).toMatchObject({ name: 'oauth_popup', messageTypes: ['oauth_result'] })
  })

  it('an OAuth MCP app uses the MCP OAuth flow with the server id, never startOAuth', async () => {
    const a = api()
    const mcp = app({ name: 'Docs MCP', kind: 'mcp', connect: { service: `aadml://service/mcp.${DOCS_SERVER}`, service_id: DOCS_SERVER, auth: 'oauth' } })
    expect(await connectApp(a, mcp)).toEqual({ ok: true })
    expect(a.mcpOauthInitiate).toHaveBeenCalledWith({ server_id: DOCS_SERVER })
    expect(a.mcpOauthStatus).toHaveBeenCalledWith(MCP_CONNECTION)
    expect(a.startOAuth).not.toHaveBeenCalled()
    expect(runOAuthPopup.mock.calls[0][1]).toMatchObject({ name: 'mcp_oauth', messageTypes: ['mcp_oauth_result'] })
  })

  it('a closed sign-in is not an error', async () => {
    const a = api({ getOAuthStatus: vi.fn().mockResolvedValue({ data: { connected: false } }) })
    expect(await connectApp(a, app({ name: 'Mine', kind: 'service', connect: { service_id: MINE_SERVICE, auth: 'oauth' } }))).toEqual({ ok: false, cancelled: true })
    expect(a.startOAuth).toHaveBeenCalledWith(MINE_SERVICE)
  })

  it('says why when it cannot start: a refused start, an MCP start with no address, a key app or no connect at all', async () => {
    const refused = api({ startOAuth: vi.fn().mockRejectedValue({ response: { data: { error: 'This service uses an API key.' } } }) })
    expect((await connectApp(refused, app({ name: 'Mine' }))).error).toBe('This service uses an API key.')
    const noUrl = api({ mcpOauthInitiate: vi.fn().mockResolvedValue({ data: {} }) })
    expect((await connectApp(noUrl, app({ name: 'Docs MCP', kind: 'mcp', connect: { service_id: DOCS_SERVER, auth: 'oauth' } }))).error)
      .toBe('The Docs MCP sign-in sent no address to open. Set it up on the Connectors page.')
    expect((await connectApp(api(), app({ name: 'Stripe', connect: { service_id: STRIPE_SERVICE, auth: 'key' } }))).error)
      .toBe('Stripe connects with a key. Add it on the Connectors page.')
    expect((await connectApp(api(), app({ name: 'Web', connect: null }))).error).toBe('Web is set up on the Connectors page.')
    expect(runOAuthPopup).toHaveBeenCalledTimes(2)
  })
})
