// GitHub connects through the GitHub SERVICE's sign-in, like the Connectors page, never the old provider flow
// whose connection the GitHub resolver does not read (live, 2026-11-10, ADM-1202).
import { describe, it, expect, vi, beforeEach } from 'vitest'

const popup = { result: { ok: true, status: 'success' } }
vi.mock('@/composables/useOAuthPopup', () => ({
  runOAuthPopup: vi.fn(async (getUrl, opts) => {
    try { popup.url = await getUrl() } catch (e) { return { ok: false, status: 'error', error: e.message } }
    popup.opts = opts
    popup.verified = await opts.verify()
    return popup.result
  }),
}))

import { connectGithubService, disconnectGithubService, findGithubService, githubConnectionStatus } from './useGithubConnect'

// Object ids are UUIDs (ADM-1452); the old number is kept as the last digits.
const MCP_GITHUB = '00000000-0000-4000-8000-000000000003'
const SERVICE_GITHUB_CUSTOM = '00000000-0000-4000-8001-000000000040'
const SERVICE_GITHUB = '00000000-0000-4000-8001-000000000021'
const SERVICE_NOTION = '00000000-0000-4000-8001-000000000009'
const rows = [
  { kind: 'mcp', id: MCP_GITHUB, slug: 'github' },
  { kind: 'service', id: SERVICE_GITHUB_CUSTOM, slug: 'github', is_builtin: false },
  { kind: 'service', id: SERVICE_GITHUB, slug: 'github', is_builtin: true },
  { kind: 'service', id: SERVICE_NOTION, slug: 'notion', is_builtin: true },
]
const apiWith = (list) => ({
  getConnectors: vi.fn(async () => ({ data: { connectors: list } })),
  startOAuth: vi.fn(async (id) => ({ data: { redirect_url: `https://github.com/login/oauth/authorize?s=${id}` } })),
  getOAuthStatus: vi.fn(async () => ({ data: { connected: true } })),
  startConnection: vi.fn(),
})

beforeEach(() => { popup.result = { ok: true, status: 'success' }; popup.url = null })

describe('connectGithubService', () => {
  it('starts the built-in GitHub service sign-in and checks that service, never the old provider flow', async () => {
    const api = apiWith(rows)
    await expect(connectGithubService(api)).resolves.toBe(true)
    expect(api.startOAuth).toHaveBeenCalledWith(SERVICE_GITHUB)
    expect(popup.url).toContain(`s=${SERVICE_GITHUB}`)
    expect(popup.opts.messageTypes).toEqual(['oauth_result'])
    expect(popup.verified).toBe(true)
    expect(api.getOAuthStatus).toHaveBeenCalledWith(SERVICE_GITHUB)
    expect(api.startConnection).not.toHaveBeenCalled()
  })

  it('says GitHub is not set up when there is no GitHub service, and starts nothing', async () => {
    const api = apiWith([{ kind: 'service', id: SERVICE_NOTION, slug: 'notion' }])
    await expect(connectGithubService(api)).rejects.toThrow('GitHub is not set up on this platform')
    expect(api.startOAuth).not.toHaveBeenCalled()
    expect(api.startConnection).not.toHaveBeenCalled()
  })

  it('reports a failed or cancelled sign-in as an error', async () => {
    popup.result = { ok: false, status: 'failed', error: 'access_denied' }
    await expect(connectGithubService(apiWith(rows))).rejects.toThrow('access_denied')
    popup.result = { ok: false, status: 'cancelled' }
    await expect(connectGithubService(apiWith(rows))).rejects.toThrow('cancelled')
  })

  it('Switch account asks GitHub for its account picker; a plain connect does not', async () => {
    await connectGithubService(apiWith(rows), { switchAccount: true })
    expect(new URL(popup.url).searchParams.get('prompt')).toBe('select_account')
    expect(new URL(popup.url).searchParams.get('s')).toBe(SERVICE_GITHUB)
    await connectGithubService(apiWith(rows))
    expect(new URL(popup.url).searchParams.get('prompt')).toBeNull()
  })

  it('Disconnect removes the GitHub service credential, as the Connectors page does', async () => {
    const api = { ...apiWith(rows), disconnectOAuth: vi.fn(async () => ({ data: { disconnected: true } })) }
    await disconnectGithubService(api)
    expect(api.disconnectOAuth).toHaveBeenCalledWith(SERVICE_GITHUB)
    const failing = { ...apiWith(rows), disconnectOAuth: vi.fn(async () => { throw { response: { data: { error: 'Service not found' } } } }) }
    await expect(disconnectGithubService(failing)).rejects.toThrow('Service not found')
    await expect(disconnectGithubService(apiWith([]))).rejects.toThrow('GitHub is not set up')
  })

  it('finds the service in a plain list too', async () => {
    const api = { getConnectors: vi.fn(async () => ({ data: rows })) }
    expect((await findGithubService(api)).id).toBe(SERVICE_GITHUB)
  })
})

// "Is GitHub connected" is the GitHub service's sign-in in the ACTIVE workspace (its status endpoint runs there),
// never the account-level `github_username` only the retired /api/auth/github/ sign-in wrote.
describe('githubConnectionStatus', () => {
  it('reads the built-in GitHub service status and returns the login it recorded', async () => {
    const api = { ...apiWith(rows), getOAuthStatus: vi.fn(async () => ({ data: { connected: true, is_valid: true, account_login: 'octo' } })) }
    await expect(githubConnectionStatus(api)).resolves.toEqual({ available: true, connected: true, login: 'octo' })
    expect(api.getOAuthStatus).toHaveBeenCalledWith(SERVICE_GITHUB)
    expect(api.startOAuth).not.toHaveBeenCalled()
  })

  it('is connected with no login when none was recorded', async () => {
    const api = { ...apiWith(rows), getOAuthStatus: vi.fn(async () => ({ data: { connected: true, account_login: null } })) }
    await expect(githubConnectionStatus(api)).resolves.toEqual({ available: true, connected: true, login: '' })
  })

  it('is not connected when the active workspace has no sign-in, or it is turned off', async () => {
    const none = { ...apiWith(rows), getOAuthStatus: vi.fn(async () => ({ data: { connected: false } })) }
    await expect(githubConnectionStatus(none)).resolves.toEqual({ available: true, connected: false, login: '' })
    const off = { ...apiWith(rows), getOAuthStatus: vi.fn(async () => ({ data: { connected: true, is_valid: false, account_login: 'octo' } })) }
    await expect(githubConnectionStatus(off)).resolves.toEqual({ available: true, connected: false, login: '' })
  })

  it('says unavailable when the platform has no GitHub service, and asks no status', async () => {
    const api = apiWith([{ kind: 'service', id: 9, slug: 'notion' }])
    await expect(githubConnectionStatus(api)).resolves.toEqual({ available: false, connected: false, login: '' })
    expect(api.getOAuthStatus).not.toHaveBeenCalled()
  })

  it('rejects when it could not check (e.g. 403 for the workspace), never answering "not connected"', async () => {
    const refused = { response: { status: 403, data: { error: 'workspace_access_denied' } } }
    const api = { ...apiWith(rows), getOAuthStatus: vi.fn(async () => { throw refused }) }
    await expect(githubConnectionStatus(api)).rejects.toBe(refused)
    const listFails = { getConnectors: vi.fn(async () => { throw refused }), getOAuthStatus: vi.fn() }
    await expect(githubConnectionStatus(listFails)).rejects.toBe(refused)
    expect(listFails.getOAuthStatus).not.toHaveBeenCalled()
  })
})
