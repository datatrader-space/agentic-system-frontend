// ADM-1467 (ADM-1418): the chat socket names the page's active workspace as `?workspace_id=`, the way the server's
// consumer reads it (`_resolve_workspace`), as every HTTP request names it in X-Workspace-ID. A message sent after the
// person switched workspace goes on a socket of the new workspace, never the old one.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ChatConnection } from './chatService'
import { activeWorkspaceId } from '../utils/activeWorkspace'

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

beforeEach(() => {
  sockets.length = 0
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', FakeWS)
  vi.stubGlobal('window', { location: { protocol: 'http:', host: 'localhost' }, addEventListener() {}, removeEventListener() {} })
  vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('the chat socket names the active workspace', () => {
  it('carries it as workspace_id beside client_caps, on the agent and the project routes', () => {
    const conn = new ChatConnection(null, { workspaceId: () => '42' })
    conn.connect(0)
    expect(sockets[0].url.startsWith('ws://localhost/ws/chat/agent/?')).toBe(true)
    expect(query(sockets[0]).get('workspace_id')).toBe('42')
    expect(query(sockets[0]).get('client_caps')).toBe('chat_action')
    const project = new ChatConnection(null, { workspaceId: () => '42' })
    project.connect(7)
    expect(sockets[1].url).toContain('/ws/chat/repository/7/?')
    expect(query(sockets[1]).get('workspace_id')).toBe('42')
  })

  it('names none when the page has none (the server then uses the person\'s home workspace)', () => {
    new ChatConnection(null, { workspaceId: () => '' }).connect(0)
    new ChatConnection(null, {}).connect(0)
    expect(sockets.map((s) => query(s).has('workspace_id'))).toEqual([false, false])
  })

  it('a message after a workspace switch goes on a new socket of the new workspace', () => {
    let active = '42'
    const conn = new ChatConnection(5, { workspaceId: () => active })
    conn.connect(0)
    sockets[0].open()
    conn.sendMessage('first', 'a', null, { clientMessageId: 'm1' })
    expect(sockets[0].sent.filter((m) => m.type === 'chat_message').map((m) => m.message)).toEqual(['first'])

    active = '43'
    conn.sendMessage('second', 'a', null, { clientMessageId: 'm2' })
    expect(sockets).toHaveLength(2)
    expect(sockets[0].readyState).toBe(FakeWS.CLOSED)
    expect(sockets[0].sent.some((m) => m.message === 'second')).toBe(false)     // never on the old workspace's socket
    expect(query(sockets[1]).get('workspace_id')).toBe('43')
    sockets[1].open()
    expect(sockets[1].sent.filter((m) => m.type === 'chat_message').map((m) => m.message)).toContain('second')
    // Unchanged workspace: the same socket stays.
    conn.sendMessage('third', 'a', null, { clientMessageId: 'm3' })
    expect(sockets).toHaveLength(2)
  })

  it('reads the active workspace the HTTP client sends (activeWorkspaceId)', () => {
    const store = { getItem: (k) => (k === 'activeWorkspaceId' ? '9' : null) }
    expect(activeWorkspaceId(store)).toBe('9')
    expect(activeWorkspaceId({ getItem: () => null })).toBe('')
    expect(activeWorkspaceId({ getItem: () => { throw new Error('blocked') } })).toBe('')
  })
})
