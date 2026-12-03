// ADM-1420 finding 26: a sent chat message is kept until the server's `message_received` comes, and sent again on
// the next socket (before anything queued), which the server's de-duplication makes safe.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ChatConnection } from './chatService'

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
  fail() { this.readyState = 3; this.onclose?.() }
  receive(obj) { this.onmessage?.({ data: JSON.stringify(obj) }) }
}

const chats = (ws) => ws.sent.filter((m) => m.type === 'chat_message').map((m) => m.message)

beforeEach(() => {
  sockets.length = 0
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', FakeWS)
  vi.stubGlobal('window', { location: { protocol: 'http:', host: 'localhost' }, addEventListener() {}, removeEventListener() {} })
  vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('a chat message waits for its receipt', () => {
  it('an unacknowledged message is resent on the next socket, before the queued ones', () => {
    const conn = new ChatConnection('5', {})
    conn.connect(0)
    sockets[0].open()
    // The server acknowledges (an earlier message), so it de-duplicates a resend.
    conn.sendMessage('zero', 1, null, { clientMessageId: 'c-0' })
    sockets[0].receive({ type: 'message_received', client_message_id: 'c-0', conversation_id: '5' })
    conn.sendMessage('first', 1, null, { clientMessageId: 'c-1' })
    sockets[0].fail()                                // dropped before the receipt
    conn.sendMessage('second', 1, null, { clientMessageId: 'c-2' })   // queued while down
    vi.advanceTimersByTime(30000)
    const next = sockets[sockets.length - 1]
    next.open()
    expect(chats(next)).toEqual(['first', 'second'])
  })

  it('an acknowledged message is not sent again', () => {
    const onEvent = vi.fn()
    const conn = new ChatConnection('5', { onEvent })
    conn.connect(0)
    sockets[0].open()
    conn.sendMessage('first', 1, null, { clientMessageId: 'c-1' })
    sockets[0].receive({ type: 'message_received', client_message_id: 'c-1', conversation_id: '5', request_id: 'r1',
                         duplicate: false })
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'message_received' }))
    sockets[0].fail()
    vi.advanceTimersByTime(30000)
    const next = sockets[sockets.length - 1]
    next.open()
    expect(chats(next)).toEqual([])
  })

  it('a server that never acknowledged gets no resend (it would run the message twice)', () => {
    const conn = new ChatConnection('5', {})
    conn.connect(0)
    sockets[0].open()
    conn.sendMessage('first', 1, null, { clientMessageId: 'c-1' })
    sockets[0].fail()
    vi.advanceTimersByTime(30000)
    const next = sockets[sockets.length - 1]
    next.open()
    expect(chats(next)).toEqual([])
  })

  it('no agent_prewarm is sent on open', () => {
    const conn = new ChatConnection('5', {})
    conn.connect(0)
    sockets[0].open()
    expect(sockets[0].sent.some((m) => m.type === 'agent_prewarm')).toBe(false)
  })
})
