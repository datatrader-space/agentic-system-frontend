// @vitest-environment jsdom
// The always-active workspace (ADM-1418): the first pick, a refused workspace, a switch, another tab.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const t = vi.hoisted(() => ({
  orgs: [],
  serverDefault: null,
  getMyOrgs: null,
  getDefaultWorkspace: null,
  setDefaultWorkspace: null,
  sentDuringOrgs: [],
}))
vi.mock('../services/tenancyApi', () => ({
  default: {
    getMyOrgs: (...a) => t.getMyOrgs(...a),
    getDefaultWorkspace: (...a) => t.getDefaultWorkspace(...a),
    setDefaultWorkspace: (...a) => t.setDefaultWorkspace(...a),
  },
}))
vi.mock('../services/api', () => ({ clearApiCache: vi.fn() }))
const n = vi.hoisted(() => ({ error: null }))
vi.mock('./useNotify', () => ({ notify: { error: (...a) => n.error(...a) } }))

const ORG_1 = '00000000-0000-4000-8000-000000000001'
const ORG_2 = '00000000-0000-4000-8000-000000000002'
const WS_7 = '00000000-0000-4000-8001-000000000007'
const WS_10 = '00000000-0000-4000-8001-000000000010'
const WS_20 = '00000000-0000-4000-8001-000000000020'
const WS_21 = '00000000-0000-4000-8001-000000000021'
const WS_77 = '00000000-0000-4000-8001-000000000077'
const WS_99 = '00000000-0000-4000-8001-000000000099'
const PERSONAL = { id: ORG_1, slug: 'me', name: 'me@example.test', is_personal: true, workspaces: [{ id: WS_10, name: 'Default' }] }
const TEAM = { id: ORG_2, slug: 'acme', name: 'Acme', is_personal: false, workspaces: [{ id: WS_20, name: 'Support' }, { id: WS_21, name: 'Sales' }] }

async function load() {
  vi.resetModules()
  const ws = await import('./useWorkspace')
  const store = await import('../services/activeWorkspace')
  vi.spyOn(ws._nav, 'reload').mockImplementation(() => {})
  vi.spyOn(ws._nav, 'assign').mockImplementation(() => {})
  return { ws, store, api: ws.useWorkspace() }
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  t.orgs = [PERSONAL, TEAM]
  t.serverDefault = WS_10
  t.sentDuringOrgs = []
  t.getMyOrgs = vi.fn(async () => { t.sentDuringOrgs.push(localStorage.getItem('activeWorkspaceId') || ''); return { data: t.orgs } })
  t.getDefaultWorkspace = vi.fn(async () => ({ data: { workspace: t.serverDefault } }))
  t.setDefaultWorkspace = vi.fn(async () => ({ data: {} }))
  n.error = vi.fn()
})
afterEach(() => { vi.restoreAllMocks() })

describe('the first pick: stored, else the server default, else the first', () => {
  it('keeps a stored workspace the person can still open, without asking the server', async () => {
    localStorage.setItem('activeWorkspaceId', WS_21)
    const { ws, api } = await load()
    const hit = await api.ensureActiveWorkspace()
    expect(hit.workspace.id).toBe(WS_21)
    expect(api.activeWorkspace.value.name).toBe('Sales')
    expect(api.activeOrg.value.slug).toBe('acme')
    expect(t.getDefaultWorkspace).not.toHaveBeenCalled()
    expect(t.setDefaultWorkspace).not.toHaveBeenCalled()
    expect(ws._nav.reload).not.toHaveBeenCalled()
  })

  it('with nothing stored, takes the server default (the personal Default) and does not reload', async () => {
    const { ws, api } = await load()
    await api.ensureActiveWorkspace()
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_10)
    expect(JSON.parse(localStorage.getItem('activeOrg')).slug).toBe('me')
    expect(t.setDefaultWorkspace).not.toHaveBeenCalled()
    expect(ws._nav.reload).not.toHaveBeenCalled()
  })

  it('with no usable server default, takes the first workspace and saves it as the default', async () => {
    t.serverDefault = null
    t.orgs = [TEAM]
    const { api } = await load()
    await api.ensureActiveWorkspace()
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_20)
    expect(t.setDefaultWorkspace).toHaveBeenCalledWith(WS_20)
  })

  it('a stored workspace that is gone is replaced by the default, and the page reloads', async () => {
    localStorage.setItem('activeWorkspaceId', WS_99)
    const { ws, api } = await load()
    await api.ensureActiveWorkspace()
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_10)
    expect(ws._nav.reload).toHaveBeenCalledOnce()
  })

  it('a person with no workspace at all gets no active workspace and no reload', async () => {
    t.orgs = []
    t.serverDefault = null
    const { ws, api } = await load()
    expect(await api.ensureActiveWorkspace()).toBeNull()
    expect(api.activeWorkspace.value).toBeNull()
    expect(api.error.value).toBeTruthy()
    expect(ws._nav.reload).not.toHaveBeenCalled()
  })
})

describe('403 workspace_access_denied recovery', () => {
  it('drops the refused workspace, reloads the org list without it, picks another and reloads the page', async () => {
    localStorage.setItem('activeWorkspaceId', WS_20)
    t.serverDefault = WS_20                       // even the server default is the refused one
    const { ws, store, api } = await load()
    store.emitWorkspaceSignal('denied', { source: 'http', sent: WS_20 })
    await vi.waitFor(() => expect(ws._nav.reload).toHaveBeenCalledOnce())
    // The org list was asked for without the refused selector.
    expect(t.sentDuringOrgs).toEqual([''])
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_10)
    expect(api.activeWorkspace.value.id).toBe(WS_10)
    expect(t.setDefaultWorkspace).toHaveBeenCalledWith(WS_10)
  })

  it('many refusals at once recover once', async () => {
    localStorage.setItem('activeWorkspaceId', WS_20)
    const { ws, store, api } = await load()
    for (let i = 0; i < 5; i++) store.emitWorkspaceSignal('denied', { source: 'http', sent: WS_20 })
    await api.recoverWorkspace()
    await vi.waitFor(() => expect(ws._nav.reload).toHaveBeenCalledOnce())
    expect(t.getMyOrgs).toHaveBeenCalledOnce()
  })

  it('does not reload in a loop: a second refusal right after a recovery reload stays on the page', async () => {
    localStorage.setItem('activeWorkspaceId', WS_20)
    sessionStorage.setItem('aadml.workspaceRecoveryAt', String(Date.now()))
    const { ws, api } = await load()
    await api.recoverWorkspace({ source: 'http', sent: WS_20 })
    expect(ws._nav.reload).not.toHaveBeenCalled()
    expect(api.error.value).toMatch(/could not be opened/)
  })

  it('a socket 4403 keeps a workspace the person can still open (the refusal was about something else)', async () => {
    localStorage.setItem('activeWorkspaceId', WS_21)
    const { ws, store } = await load()
    store.noteSocketClose({ code: 4403 })
    await vi.waitFor(() => expect(t.getMyOrgs).toHaveBeenCalledOnce())
    await new Promise((r) => setTimeout(r, 0))
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_21)
    expect(ws._nav.reload).not.toHaveBeenCalled()
  })

  it('a socket 4403 for a workspace that is gone recovers like the HTTP refusal', async () => {
    localStorage.setItem('activeWorkspaceId', WS_77)
    const { ws, store } = await load()
    store.noteSocketClose({ code: 4403 })
    await vi.waitFor(() => expect(ws._nav.reload).toHaveBeenCalledOnce())
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_10)
  })

  it('a normal socket close is not a refusal', async () => {
    const { store } = await load()
    store.noteSocketClose({ code: 1006 })
    await new Promise((r) => setTimeout(r, 0))
    expect(t.getMyOrgs).not.toHaveBeenCalled()
  })
})

describe('switching', () => {
  it('stores the workspace, saves it as the server default, then reloads at the given route', async () => {
    localStorage.setItem('activeWorkspaceId', WS_10)
    const { ws, api } = await load()
    await api.switchWorkspace(TEAM.workspaces[0], TEAM, { to: `/workspace/${WS_20}` })
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_20)
    expect(t.setDefaultWorkspace).toHaveBeenCalledWith(WS_20)
    expect(ws._nav.assign).toHaveBeenCalledWith(`/workspace/${WS_20}`)
    // The save happened before the navigation.
    expect(t.setDefaultWorkspace.mock.invocationCallOrder[0]).toBeLessThan(ws._nav.assign.mock.invocationCallOrder[0])
  })

  it('without a route, reloads the current page (every socket and store starts again in the new workspace)', async () => {
    const { ws, api } = await load()
    await api.switchWorkspace(PERSONAL.workspaces[0], PERSONAL)
    expect(ws._nav.reload).toHaveBeenCalledOnce()
  })

  it('still switches when the default cannot be saved (the server checks the selector on every request)', async () => {
    t.setDefaultWorkspace = vi.fn(async () => { throw Object.assign(new Error('x'), { response: { status: 500 } }) })
    const { ws, api } = await load()
    await api.switchWorkspace(TEAM.workspaces[1], TEAM, { to: `/workspace/${WS_21}` })
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_21)
    expect(ws._nav.assign).toHaveBeenCalledWith(`/workspace/${WS_21}`)
  })

  it('another tab switching workspace reloads this one', async () => {
    localStorage.setItem('activeWorkspaceId', WS_10)
    const { ws } = await load()
    window.dispatchEvent(new StorageEvent('storage', { key: 'activeWorkspaceId', oldValue: WS_10, newValue: WS_20 }))
    expect(ws._nav.reload).toHaveBeenCalledOnce()
  })
})

describe("the server's echoed X-Workspace-ID", () => {
  it('is adopted when nothing was sent (first load on a new device), without a reload', async () => {
    const { ws, store } = await load()
    store.emitWorkspaceSignal('echo', { sent: '', echoed: WS_10 })
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_10)
    expect(ws._nav.reload).not.toHaveBeenCalled()
  })

  it('differing from the one sent is adopted and the page reloads, so nothing mixes', async () => {
    localStorage.setItem('activeWorkspaceId', WS_20)
    const { ws, store } = await load()
    store.emitWorkspaceSignal('echo', { sent: WS_20, echoed: WS_10 })
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_10)
    expect(ws._nav.reload).toHaveBeenCalledOnce()
  })
})

describe('a link that names its workspace (?ws=, ADM-1418)', () => {
  const route = (fullPath) => {
    const url = new URL(fullPath, 'http://x')
    return { fullPath, path: url.pathname, query: Object.fromEntries(url.searchParams), hash: url.hash }
  }

  it('does nothing for a route without ws', async () => {
    const { api } = await load()
    expect(await api.adoptLinkWorkspace(route('/dashboard/chat/12'))).toBeUndefined()
    expect(t.getMyOrgs).not.toHaveBeenCalled()
  })

  it('switches to another workspace the person can open, at the same route without ws', async () => {
    localStorage.setItem('activeWorkspaceId', WS_10)
    const { ws, api } = await load()
    const result = await api.adoptLinkWorkspace(route(`/dashboard/lets-code?project=3&ws=${WS_21}#files`))
    expect(result).toBe(false)                                 // the navigation stops: the page loads again
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_21)
    expect(t.setDefaultWorkspace).toHaveBeenCalledWith(WS_21)     // through the one switch path
    expect(ws._nav.assign).toHaveBeenCalledWith('/dashboard/lets-code?project=3#files')
    expect(n.error).not.toHaveBeenCalled()
  })

  it('already in that workspace: only removes ws from the address', async () => {
    localStorage.setItem('activeWorkspaceId', WS_20)
    const { ws, api } = await load()
    expect(await api.adoptLinkWorkspace(route(`/dashboard/chat/12?ws=${WS_20}`))).toEqual({ path: '/dashboard/chat/12', replace: true })
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_20)
    expect(ws._nav.assign).not.toHaveBeenCalled()
    expect(ws._nav.reload).not.toHaveBeenCalled()
  })

  it('a workspace the person cannot open is said, never a silent stay, and nothing switches', async () => {
    localStorage.setItem('activeWorkspaceId', WS_10)
    const { ws, api } = await load()
    const result = await api.adoptLinkWorkspace(route(`/dashboard/chat/12?ws=${WS_99}`))
    expect(result).toEqual({ path: '/dashboard/chat/12', replace: true })
    expect(n.error).toHaveBeenCalledOnce()
    expect(n.error.mock.calls[0][0]).toMatch(/cannot open/)
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_10)
    expect(t.setDefaultWorkspace).not.toHaveBeenCalled()
    expect(ws._nav.assign).not.toHaveBeenCalled()
  })

  it('when the list cannot be loaded it says so and switches nothing', async () => {
    localStorage.setItem('activeWorkspaceId', WS_10)
    t.getMyOrgs = vi.fn(async () => { throw Object.assign(new Error('x'), { response: { status: 500 } }) })
    const { ws, api } = await load()
    await api.adoptLinkWorkspace(route(`/dashboard/chat/12?ws=${WS_21}`))
    expect(n.error).toHaveBeenCalledOnce()
    expect(n.error.mock.calls[0][0]).toMatch(/Could not check/)
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_10)
    expect(ws._nav.assign).not.toHaveBeenCalled()
  })

  it('an empty ws is only removed', async () => {
    const { api } = await load()
    expect(await api.adoptLinkWorkspace(route('/dashboard?ws='))).toEqual({ path: '/dashboard', replace: true })
    expect(t.getMyOrgs).not.toHaveBeenCalled()
  })

  it('withoutLinkWorkspace keeps every other part of the address', async () => {
    const { ws } = await load()
    expect(ws.withoutLinkWorkspace(`/dashboard/training-data/?ws=${WS_7}#project/~5`)).toBe('/dashboard/training-data/#project/~5')
    expect(ws.withoutLinkWorkspace(`/a?x=1&ws=${WS_7}&y=2`)).toBe('/a?x=1&y=2')
  })
})

describe('a page of one organization (ensureActiveOrg, 403 organization_not_active)', () => {
  it('the active workspace is in it: active, nothing switches', async () => {
    localStorage.setItem('activeWorkspaceId', WS_21)
    const { ws, api } = await load()
    expect(await api.ensureActiveOrg('acme')).toBe('active')
    expect(t.setDefaultWorkspace).not.toHaveBeenCalled()
    expect(ws._nav.reload).not.toHaveBeenCalled()
    expect(ws._nav.assign).not.toHaveBeenCalled()
  })

  it('another org the person has a workspace in: switches to it through the switch path, at the same address', async () => {
    localStorage.setItem('activeWorkspaceId', WS_10)
    const { ws, api } = await load()
    expect(await api.ensureActiveOrg('acme')).toBe('switching')
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_20)
    expect(JSON.parse(localStorage.getItem('activeOrg')).slug).toBe('acme')
    expect(t.setDefaultWorkspace).toHaveBeenCalledWith(WS_20)
    expect(ws._nav.reload).toHaveBeenCalledOnce()          // the same route: the address is kept
    expect(ws._nav.assign).not.toHaveBeenCalled()
  })

  it('an org the person has no workspace in: none, nothing switches', async () => {
    localStorage.setItem('activeWorkspaceId', WS_10)
    t.orgs = [PERSONAL, { ...TEAM, workspaces: [] }]
    const { ws, api } = await load()
    expect(await api.ensureActiveOrg('acme')).toBe('none')
    expect(await api.ensureActiveOrg('other-org')).toBe('none')
    expect(await api.ensureActiveOrg('')).toBe('none')
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_10)
    expect(t.setDefaultWorkspace).not.toHaveBeenCalled()
    expect(ws._nav.reload).not.toHaveBeenCalled()
  })

  it('the org list cannot be loaded: none, nothing switches', async () => {
    localStorage.setItem('activeWorkspaceId', WS_10)
    t.getMyOrgs = vi.fn(async () => { throw Object.assign(new Error('x'), { response: { status: 500 } }) })
    const { ws, api } = await load()
    expect(await api.ensureActiveOrg('acme')).toBe('none')
    expect(ws._nav.reload).not.toHaveBeenCalled()
  })

  it('does not switch in a loop: a second switch to the same org right after one stays on the page', async () => {
    localStorage.setItem('activeWorkspaceId', WS_10)
    sessionStorage.setItem('aadml.orgSwitch', JSON.stringify({ slug: 'acme', at: Date.now() }))
    const { ws, api } = await load()
    expect(await api.ensureActiveOrg('acme')).toBe('none')
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_10)
    expect(ws._nav.reload).not.toHaveBeenCalled()
  })

  it('many calls at once switch once', async () => {
    localStorage.setItem('activeWorkspaceId', WS_10)
    const { ws, api } = await load()
    const all = await Promise.all([api.ensureActiveOrg('acme'), api.ensureActiveOrg('acme'), api.ensureActiveOrg('acme')])
    expect(all).toEqual(['switching', 'switching', 'switching'])
    expect(ws._nav.reload).toHaveBeenCalledOnce()
    expect(t.getMyOrgs).toHaveBeenCalledOnce()
  })

  it('a 403 organization_not_active from an org API opens that org when the person has a workspace in it', async () => {
    localStorage.setItem('activeWorkspaceId', WS_10)
    const { ws, store } = await load()
    store.emitWorkspaceSignal('org_inactive', { slug: 'acme' })
    await vi.waitFor(() => expect(ws._nav.reload).toHaveBeenCalledOnce())
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_20)
  })

  it('a 403 organization_not_active for an org the person has no workspace in changes nothing', async () => {
    localStorage.setItem('activeWorkspaceId', WS_10)
    const { ws, store } = await load()
    store.emitWorkspaceSignal('org_inactive', { slug: 'someone-else' })
    await vi.waitFor(() => expect(t.getMyOrgs).toHaveBeenCalledOnce())
    await new Promise((r) => setTimeout(r, 0))
    expect(localStorage.getItem('activeWorkspaceId')).toBe(WS_10)
    expect(ws._nav.reload).not.toHaveBeenCalled()
  })
})
