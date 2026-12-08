// ADM-1467 (ADM-1418): the chat socket names the page's active workspace as `?workspace_id=` (socketUrl), the way the
// server's consumer reads it (`_resolve_workspace`), as every HTTP request names it in X-Workspace-ID. A message sent
// after the person switched workspace goes on a socket of the new workspace, never the old one.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ChatConnection } from './chatService'
import { getActiveWorkspaceId } from './activeWorkspace'
const WS_42 = '00000000-0000-4000-8000-000000000042'
const WS_43 = '00000000-0000-4000-8000-000000000043'
const WS_9 = '00000000-0000-4000-8000-000000000009'
const REPO = '00000000-0000-4000-8000-000000000007'
const CHAT = '00000000-0000-4000-8000-000000000005'

const sockets = []
class FakeWS {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this) }
  send(p) { this.sent.push(JSON.parse(p)) }
  close() { this.readyState = 3; this.onclose?.() }
  open() { this.readyState = 1; this.onopen?.() }
}

const query = (ws) => new URL(ws.url.replace(/^ws/, 'http')).searchParams

// The page's storage: the one place the active workspace lives (services/activeWorkspace.js, set by useWorkspace).
let stored = {}
const setActive = (id) => { if (id) stored.activeWorkspaceId = String(id); else delete stored.activeWorkspaceId }

beforeEach(() => {
  sockets.length = 0
  stored = {}
  vi.useFakeTimers()
  vi.stubGlobal('localStorage', {
    getItem: (k) => (k in stored ? stored[k] : null),
    setItem: (k, v) => { stored[k] = String(v) },
    removeItem: (k) => { delete stored[k] },
  })
  vi.stubGlobal('WebSocket', FakeWS)
  vi.stubGlobal('window', { location: { protocol: 'http:', host: 'localhost' }, addEventListener() {}, removeEventListener() {} })
  vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('the chat socket names the active workspace', () => {
  it('carries it as workspace_id beside client_caps, on the agent and the project routes', () => {
    setActive(WS_42)
    const conn = new ChatConnection(null, {})
    conn.connect(0)
    expect(sockets[0].url.startsWith('ws://localhost/ws/chat/agent/?')).toBe(true)
    expect(query(sockets[0]).get('workspace_id')).toBe(WS_42)
    expect(query(sockets[0]).get('client_caps')).toBe('chat_action')
    const project = new ChatConnection(null, {})
    project.connect(REPO)
    expect(sockets[1].url).toContain(`/ws/chat/repository/${REPO}/?`)
    expect(query(sockets[1]).get('workspace_id')).toBe(WS_42)
  })

  it('names none when the page has none (the server then uses the person\'s home workspace)', () => {
    new ChatConnection(null, {}).connect(0)
    expect(sockets.map((s) => query(s).has('workspace_id'))).toEqual([false])
  })

  it('a message after a workspace switch goes on a new socket of the new workspace', () => {
    setActive(WS_42)
    const conn = new ChatConnection(CHAT, {})
    conn.connect(0)
    sockets[0].open()
    conn.sendMessage('first', 'a', null, { clientMessageId: 'm1' })
    expect(sockets[0].sent.filter((m) => m.type === 'chat_message').map((m) => m.message)).toEqual(['first'])

    setActive(WS_43)
    conn.sendMessage('second', 'a', null, { clientMessageId: 'm2' })
    expect(sockets).toHaveLength(2)
    expect(sockets[0].readyState).toBe(FakeWS.CLOSED)
    expect(sockets[0].sent.some((m) => m.message === 'second')).toBe(false)     // never on the old workspace's socket
    expect(query(sockets[1]).get('workspace_id')).toBe(WS_43)
    sockets[1].open()
    expect(sockets[1].sent.filter((m) => m.type === 'chat_message').map((m) => m.message)).toContain('second')
    // Unchanged workspace: the same socket stays.
    conn.sendMessage('third', 'a', null, { clientMessageId: 'm3' })
    expect(sockets).toHaveLength(2)
  })

  it('reads the active workspace the HTTP client sends (getActiveWorkspaceId)', () => {
    setActive(WS_9)
    expect(getActiveWorkspaceId()).toBe(WS_9)
    setActive('')
    expect(getActiveWorkspaceId()).toBe('')
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked') } })
    expect(getActiveWorkspaceId()).toBe('')
  })

  it('the socket opened after a switch names the new workspace, and a reconnect reads it again', () => {
    setActive(WS_42)
    const conn = new ChatConnection(null, {})
    conn.connect(0)
    setActive(WS_43)
    sockets[0].close()            // dropped (not by us): the reconnect is built again by socketUrl
    vi.runOnlyPendingTimers()
    expect(sockets.length).toBeGreaterThan(1)
    expect(query(sockets[sockets.length - 1]).get('workspace_id')).toBe(WS_43)
  })

  // ADM-1452: a workspace is named by its UUID; a number kept from before names nothing and is never sent.
  it('a stored activeWorkspaceId that is an old number is read as none, and the socket names no workspace', () => {
    setActive('9')
    expect(getActiveWorkspaceId()).toBe('')
    new ChatConnection(null, {}).connect(0)
    expect(query(sockets[0]).has('workspace_id')).toBe(false)
    expect(sockets[0].url).not.toContain('workspace_id=9')
  })
})
