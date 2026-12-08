// @vitest-environment jsdom
// The one socket URL builder always carries the active workspace (ADM-1418).
import { beforeEach, describe, expect, it } from 'vitest'
import { socketUrl, withWorkspaceId, withLinkWorkspace, getActiveWorkspaceId, storeActiveWorkspace, storeActiveWorkspaceId, forgetActiveWorkspace, readStoredWorkspace } from './activeWorkspace'
import { lspSocketUrl, projectSocketUrl } from './lspClient'
import { liveUrl } from '../composables/useBrowserLive'

const ORG_1 = '00000000-0000-4000-8000-000000000001'
const WS_1 = '00000000-0000-4000-8001-000000000001'
const WS_2 = '00000000-0000-4000-8001-000000000002'
const WS_5 = '00000000-0000-4000-8001-000000000005'
const WS_7 = '00000000-0000-4000-8001-000000000007'
const WS_8 = '00000000-0000-4000-8001-000000000008'
const WS_9 = '00000000-0000-4000-8001-000000000009'
const WS_10 = '00000000-0000-4000-8001-000000000010'
const WS_20 = '00000000-0000-4000-8001-000000000020'
const WS_42 = '00000000-0000-4000-8001-000000000042'
const REPO_3 = '00000000-0000-4000-8002-000000000003'
const REPO_4 = '00000000-0000-4000-8002-000000000004'
const HTTPS = { protocol: 'https:', host: 'aadml.com' }

beforeEach(() => { localStorage.clear() })

describe('socketUrl', () => {
  it('appends workspace_id to a URL without a query', () => {
    localStorage.setItem('activeWorkspaceId', WS_42)
    expect(socketUrl('/ws/chat/agent/', { loc: HTTPS, env: {} })).toBe(`wss://aadml.com/ws/chat/agent/?workspace_id=${WS_42}`)
  })

  it('appends it with & after an existing query', () => {
    localStorage.setItem('activeWorkspaceId', WS_42)
    expect(socketUrl('/ws/chat/agent/', { loc: HTTPS, env: {}, params: { client_caps: 'chat_action' } }))
      .toBe(`wss://aadml.com/ws/chat/agent/?client_caps=chat_action&workspace_id=${WS_42}`)
    expect(withWorkspaceId('ws://h/ws/x/?a=1')).toBe(`ws://h/ws/x/?a=1&workspace_id=${WS_42}`)
    expect(withWorkspaceId('ws://h/ws/x/?')).toBe(`ws://h/ws/x/?workspace_id=${WS_42}`)
  })

  it('reads the workspace at call time, so a reconnect carries the one in use now', () => {
    localStorage.setItem('activeWorkspaceId', WS_1)
    const first = socketUrl('/ws/lets-code/3/', { loc: HTTPS, env: {} })
    localStorage.setItem('activeWorkspaceId', WS_2)
    expect(first).toContain(`workspace_id=${WS_1}`)
    expect(socketUrl('/ws/lets-code/3/', { loc: HTTPS, env: {} })).toContain(`workspace_id=${WS_2}`)
  })

  it('drops empty params, uses ws: on http and VITE_WS_HOST when set', () => {
    localStorage.setItem('activeWorkspaceId', WS_5)
    expect(socketUrl('/ws/lets-code/3/terminal/1/', { loc: { protocol: 'http:', host: 'localhost:5173' }, env: { VITE_WS_HOST: 'api.local:8000' }, params: { shell: '', new: '1' } }))
      .toBe(`ws://api.local:8000/ws/lets-code/3/terminal/1/?new=1&workspace_id=${WS_5}`)
  })

  it('adds the id (a UUID, unchanged by encoding) and never adds it twice', () => {
    localStorage.setItem('activeWorkspaceId', WS_42)
    expect(withWorkspaceId('ws://h/x/')).toBe(`ws://h/x/?workspace_id=${WS_42}`)
    expect(withWorkspaceId(`ws://h/x/?workspace_id=${WS_9}`)).toBe(`ws://h/x/?workspace_id=${WS_9}`)
  })

  it('before any workspace is known, adds nothing (the server uses the person\'s default, as for HTTP)', () => {
    expect(socketUrl('/ws/chat/agent/', { loc: HTTPS, env: {} })).toBe('wss://aadml.com/ws/chat/agent/')
  })

  it('the Let\'s Code language server and the live browser sockets go through it', () => {
    localStorage.setItem('activeWorkspaceId', WS_8)
    expect(lspSocketUrl(REPO_4, 'python', HTTPS, {})).toBe(`wss://aadml.com/ws/lets-code/${REPO_4}/lsp/python/?workspace_id=${WS_8}`)
    expect(liveUrl('bs_1', HTTPS)).toBe(`wss://aadml.com/ws/browser/bs_1/live/?workspace_id=${WS_8}`)
  })
})

describe('the stored selection', () => {
  it('stores, reads and forgets the workspace and its org under the keys Training Data reads too', () => {
    storeActiveWorkspace({ id: WS_10, name: 'Default' }, { id: ORG_1, slug: 'me' })
    expect(getActiveWorkspaceId()).toBe(WS_10)
    expect(readStoredWorkspace()).toEqual({ workspace: { id: WS_10, name: 'Default' }, org: { id: ORG_1, slug: 'me' } })
    storeActiveWorkspaceId(WS_20)              // a different id alone: the old names no longer fit
    expect(getActiveWorkspaceId()).toBe(WS_20)
    expect(readStoredWorkspace()).toEqual({ workspace: null, org: null })
    forgetActiveWorkspace()
    expect(getActiveWorkspaceId()).toBe('')
  })
})

describe('withLinkWorkspace (an address the browser fetches by itself, such as an <img src>)', () => {
  it('adds ws=<active> to a same-site path, with & after a query, and never twice', () => {
    localStorage.setItem('activeWorkspaceId', WS_7)
    expect(withLinkWorkspace('/api/video/community/templates/abc/cover/')).toBe(`/api/video/community/templates/abc/cover/?ws=${WS_7}`)
    expect(withLinkWorkspace('/api/x/?a=1#top')).toBe(`/api/x/?a=1&ws=${WS_7}#top`)
    expect(withLinkWorkspace(`/api/x/?ws=${WS_7}`)).toBe(`/api/x/?ws=${WS_7}`)
  })

  it('leaves another site, an empty address and a page with no workspace yet alone', () => {
    expect(withLinkWorkspace('/api/x/')).toBe('/api/x/')
    localStorage.setItem('activeWorkspaceId', WS_7)
    expect(withLinkWorkspace('https://cdn.example.com/a.png')).toBe('https://cdn.example.com/a.png')
    expect(withLinkWorkspace('')).toBe('')
  })
})

describe("a project's editor sockets (language server and debugger)", () => {
  it('carry the active workspace', () => {
    localStorage.setItem('activeWorkspaceId', WS_9)
    expect(projectSocketUrl(REPO_3, 'dap/python', HTTPS, {})).toBe(`wss://aadml.com/ws/lets-code/${REPO_3}/dap/python/?workspace_id=${WS_9}`)
  })
})
