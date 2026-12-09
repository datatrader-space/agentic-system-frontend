// F-H4: the chat socket never gives up, backs off with full jitter capped at 30 s, and a send on a dead
// socket connects at once.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ChatConnection, reconnectDelay, RECONNECT_CAP_MS, RECONNECT_LOST_AFTER } from './chatService'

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
}

beforeEach(() => {
  sockets.length = 0
  vi.useFakeTimers()
  vi.stubGlobal('WebSocket', FakeWS)
  vi.stubGlobal('window', { location: { protocol: 'http:', host: 'localhost' }, addEventListener() {}, removeEventListener() {} })
  vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('reconnectDelay', () => {
  it('is full jitter: anywhere between the floor and the exponential ceiling', () => {
    expect(reconnectDelay(0, () => 0)).toBe(250)
    expect(reconnectDelay(3, () => 1)).toBe(8000)
    expect(reconnectDelay(3, () => 0.5)).toBe(4000)
  })
  it('is capped at 30 s however many attempts have failed', () => {
    expect(RECONNECT_CAP_MS).toBe(30000)
    expect(reconnectDelay(50, () => 1)).toBe(30000)
  })
})

describe('ChatConnection reconnect', () => {
  it('never gives up and never tells the person to refresh', () => {
    const onError = vi.fn()
    const conn = new ChatConnection(null, { onError })
    conn.connect(0)
    for (let i = 0; i < 25; i++) {
      sockets[sockets.length - 1].fail()
      vi.advanceTimersByTime(RECONNECT_CAP_MS)
    }
    expect(sockets.length).toBe(26)               // still trying after 25 failures
    expect(onError.mock.calls.flat().some((m) => /refresh/i.test(String(m)))).toBe(false)
  })

  // ADM-1418: a refused socket is accepted and closed at once with its code so the page receives it; that open is no
  // success, so the backoff keeps growing (never a tight reconnect loop).
  it('a refusal close (4401/4403) right after the open keeps the backoff growing', () => {
    const conn = new ChatConnection(null, {})
    conn.connect(0)
    sockets[0].fail()
    vi.advanceTimersByTime(RECONNECT_CAP_MS)
    sockets[1].fail()
    vi.advanceTimersByTime(RECONNECT_CAP_MS)
    expect(conn._reconnectAttempts).toBe(2)
    sockets[2].readyState = 1
    sockets[2].onopen?.()
    expect(conn._reconnectAttempts).toBe(0)
    sockets[2].readyState = 3
    sockets[2].onclose?.({ code: 4403 })
    expect(conn._reconnectAttempts).toBe(3)       // went on from 2, not back to 1
    vi.advanceTimersByTime(RECONNECT_CAP_MS)
    sockets[3].open()
    sockets[3].readyState = 3
    sockets[3].onclose?.({ code: 1006 })          // a drop after a real open: a fresh backoff, as before
    expect(conn._reconnectAttempts).toBe(1)
  })

  it('reports "lost" after a few failures in a row, and "open" when it is back', () => {
    const onConnectionState = vi.fn()
    const conn = new ChatConnection(null, { onConnectionState })
    conn.connect(0)
    for (let i = 0; i < RECONNECT_LOST_AFTER; i++) {
      sockets[sockets.length - 1].fail()
      vi.advanceTimersByTime(RECONNECT_CAP_MS)
    }
    expect(onConnectionState).toHaveBeenCalledWith('lost')
    sockets[sockets.length - 1].open()
    expect(onConnectionState).toHaveBeenLastCalledWith('open')
  })

  it('a send on a dead socket connects at once with a fresh budget, and the message goes out on open', () => {
    const conn = new ChatConnection('5', {})
    conn.connect(0)
    sockets[0].fail()                             // backoff timer now pending
    for (let i = 0; i < 4; i++) { vi.advanceTimersByTime(RECONNECT_CAP_MS); sockets[sockets.length - 1].fail() }
    const before = sockets.length
    conn.sendMessage('hello', 7)
    expect(sockets.length).toBe(before + 1)       // connected now, not after the backoff
    expect(conn._reconnectAttempts).toBe(0)
    sockets[sockets.length - 1].open()
    expect(sockets[sockets.length - 1].sent.some((m) => m.type === 'chat_message' && m.message === 'hello')).toBe(true)
  })

  it('a send while the socket is still connecting just queues: no attempt is counted, no second socket', () => {
    const conn = new ChatConnection('5', {})
    conn.connect(0)
    conn.sendMessage('one', 7)
    conn.sendMessage('two', 7)
    expect(sockets.length).toBe(1)
    expect(conn._reconnectAttempts).toBe(0)
    sockets[0].open()
    expect(sockets[0].sent.filter((m) => m.type === 'chat_message').map((m) => m.message)).toEqual(['one', 'two'])
  })

  // ADM-1484: the browser back online reconnects at once, never waiting for the next backoff step.
  it('the online event reconnects at once, skipping the pending backoff with a fresh budget', () => {
    const listeners = {}
    vi.stubGlobal('window', { location: { protocol: 'http:', host: 'localhost' },
      addEventListener(name, fn) { listeners[name] = fn }, removeEventListener() {} })
    const conn = new ChatConnection(null, {})
    conn.connect(0)
    sockets[0].fail()
    sockets[0].fail()
    expect(sockets.length).toBe(1)
    expect(conn._reconnectTimer).not.toBe(null)
    listeners.online()
    expect(sockets.length).toBe(2)
    expect(conn._reconnectAttempts).toBe(0)
    expect(conn._reconnectTimer).toBe(null)
  })

  // ADM-1484, live 2026-12-09: after "lost", the "Reconnect now" button reset the attempt count before connecting, so
  // the open socket never said "open" and the page kept "Reconnecting" with the button over a working connection.
  it('"Reconnect now" after "lost" says "open" once the socket is back, and only once', () => {
    const onConnectionState = vi.fn()
    const conn = new ChatConnection(null, { onConnectionState })
    conn.connect(0)
    for (let i = 0; i < RECONNECT_LOST_AFTER; i++) {
      sockets[sockets.length - 1].fail()
      vi.advanceTimersByTime(RECONNECT_CAP_MS)
    }
    expect(onConnectionState).toHaveBeenLastCalledWith('lost')
    sockets[sockets.length - 1].fail()             // the socket the backoff opened fails too
    conn.reconnectNow()
    expect(conn._reconnectAttempts).toBe(0)
    sockets[sockets.length - 1].open()
    expect(onConnectionState).toHaveBeenLastCalledWith('open')
    sockets[sockets.length - 1].fail()             // a later single drop is not "lost" yet, and says nothing
    vi.advanceTimersByTime(RECONNECT_CAP_MS)
    sockets[sockets.length - 1].open()
    expect(onConnectionState.mock.calls.filter(([s]) => s === 'open')).toHaveLength(1)
  })

  it('a send on a dead socket after "lost" also says "open" when it is back', () => {
    const onConnectionState = vi.fn()
    const conn = new ChatConnection('5', { onConnectionState })
    conn.connect(0)
    for (let i = 0; i < RECONNECT_LOST_AFTER; i++) {
      sockets[sockets.length - 1].fail()
      vi.advanceTimersByTime(RECONNECT_CAP_MS)
    }
    sockets[sockets.length - 1].fail()
    conn.sendMessage('hello', 7)
    sockets[sockets.length - 1].open()
    expect(onConnectionState).toHaveBeenLastCalledWith('open')
  })

  it('reconnectNow skips the pending backoff', () => {
    const conn = new ChatConnection(null, {})
    conn.connect(0)
    sockets[0].fail()
    expect(sockets.length).toBe(1)
    conn.reconnectNow()
    expect(sockets.length).toBe(2)
  })
})

describe('ChatConnection on a signed-out page', () => {
  it('asks the server once after a few failures and stops retrying when the session is gone (401)', async () => {
    const checkSignedIn = vi.fn(async () => false)                 // the caller's check: the session is gone
    const onConnectionState = vi.fn()
    const conn = new ChatConnection(null, { onConnectionState, checkSignedIn })
    conn.connect(0)
    for (let i = 0; i < RECONNECT_LOST_AFTER; i++) {
      sockets[sockets.length - 1].fail()
      vi.advanceTimersByTime(RECONNECT_CAP_MS)
    }
    await vi.waitFor(() => expect(onConnectionState).toHaveBeenCalledWith('signed_out'))
    const before = sockets.length
    vi.advanceTimersByTime(RECONNECT_CAP_MS * 5)
    expect(sockets.length).toBe(before)                  // no more attempts: the 401 handler lands on /login
  })

  it('keeps reconnecting when the person is still signed in', async () => {
    const checkSignedIn = vi.fn(async () => true)
    const onConnectionState = vi.fn()
    const conn = new ChatConnection(null, { onConnectionState, checkSignedIn })
    conn.connect(0)
    for (let i = 0; i < RECONNECT_LOST_AFTER + 2; i++) {
      sockets[sockets.length - 1].fail()
      vi.advanceTimersByTime(RECONNECT_CAP_MS)
      await Promise.resolve()
    }
    expect(onConnectionState).not.toHaveBeenCalledWith('signed_out')
    expect(sockets.length).toBe(RECONNECT_LOST_AFTER + 3)
  })
})
