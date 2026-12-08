// F-C3: fast chat switching must never show the wrong chat; re-opening a chat whose load failed loads it
// again; the reconnect recovery loop stops when the person opens another chat.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'

const h = vi.hoisted(() => ({ pending: new Map(), pendingMessages: new Map() }))

vi.mock('../services/api', () => ({
  default: {
    getConversation: vi.fn((id) => new Promise((resolve, reject) => { h.pending.set(String(id), { resolve, reject }) })),
    getConversationMessages: vi.fn((id) => new Promise((resolve, reject) => { h.pendingMessages.set(String(id), { resolve, reject }) })),
    getAgents: vi.fn(() => Promise.resolve({ data: [] })),
    getAgent: vi.fn(() => Promise.resolve({ data: {} })),
    getAgentCard: vi.fn(() => Promise.resolve({ data: {} })),
    get: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

vi.mock('../services/chatService', () => ({
  ChatConnection: class {
    constructor(cid) { this.conversationId = cid; this.repoId = 0 }
    connect(repo) { this.connectedTo = repo }
    setConversation(c) { this.conversationId = c }
    sendIfOpen() {}
    reconnectNow() { this.reconnected = true }
    close() {}
  },
  browserTimeZone: () => 'UTC',
}))

import { useChatStore } from './useChatStore'
import api from '../services/api'

const CONV_1 = '00000000-0000-4000-8000-000000000001'
const CONV_2 = '00000000-0000-4000-8000-000000000002'
const CONV_3 = '00000000-0000-4000-8000-000000000003'
const CONV_4 = '00000000-0000-4000-8000-000000000004'
const CONV_7 = '00000000-0000-4000-8000-000000000007'
const CONV_8 = '00000000-0000-4000-8000-000000000008'
const CONV_9 = '00000000-0000-4000-8000-000000000009'
const CONV_11 = '00000000-0000-4000-8000-000000000011'
const REPO = '00000000-0000-4000-8000-000000000016'
// A conversation's message, named by its own UUID.
const MSG = (convId) => convId.replace('-4000-', '-4001-')

const conv = (id, text) => ({ data: { id, messages: [{ id: MSG(id), role: 'assistant', content: text }] } })
const flush = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  setActivePinia(createPinia())
  h.pending.clear()
  vi.clearAllMocks()
})

describe('openConversation — stale responses (F-C3)', () => {
  it('a slow response for chat A never lands in chat B', async () => {
    const chat = useChatStore()
    const a = chat.openConversation(CONV_1)
    const b = chat.openConversation(CONV_2)
    h.pending.get(CONV_2).resolve(conv(CONV_2, 'from B'))
    await b
    h.pending.get(CONV_1).resolve(conv(CONV_1, 'from A'))
    await a
    expect(chat.conversationId).toBe(CONV_2)
    expect(chat.messages.map((m) => m.content)).toEqual(['from B'])
    expect(chat.loadingHistory).toBe(false)
  })

  it('a failed load of chat A does not put an error on chat B', async () => {
    const chat = useChatStore()
    const a = chat.openConversation(CONV_1)
    const b = chat.openConversation(CONV_2)
    h.pending.get(CONV_1).reject(new Error('boom'))
    await a
    expect(chat.error).toBe('')
    expect(chat.loadingHistory).toBe(true)        // B is still loading
    h.pending.get(CONV_2).resolve(conv(CONV_2, 'B'))
    await b
    expect(chat.loadingHistory).toBe(false)
  })
})

describe('openConversation — retry after a failed load (F-C3)', () => {
  it('re-opening the same chat after a failure loads it again, even with a socket open', async () => {
    const chat = useChatStore()
    chat._conn = { setConversation() {}, connect() {}, repoId: 0 }
    const first = chat.openConversation(CONV_7)
    h.pending.get(CONV_7).reject(new Error('network'))
    await first
    expect(chat.error).toBe('Failed to load conversation')
    expect(api.getConversation).toHaveBeenCalledTimes(1)

    const second = chat.openConversation(CONV_7)
    expect(api.getConversation).toHaveBeenCalledTimes(2)
    h.pending.get(CONV_7).resolve(conv(CONV_7, 'loaded'))
    await second
    expect(chat.messages.map((m) => m.content)).toEqual(['loaded'])
    expect(chat.error).toBe('')
  })

  it('a successfully loaded chat is not reloaded when opened again', async () => {
    const chat = useChatStore()
    const p = chat.openConversation(CONV_8)
    h.pending.get(CONV_8).resolve(conv(CONV_8, 'x'))
    await p
    await chat.openConversation(CONV_8)
    expect(api.getConversation).toHaveBeenCalledTimes(1)
  })

  it('a second open while the first is still loading does not start another request', async () => {
    const chat = useChatStore()
    const p = chat.openConversation(CONV_9)
    chat.openConversation(CONV_9)
    expect(api.getConversation).toHaveBeenCalledTimes(1)
    h.pending.get(CONV_9).resolve(conv(CONV_9, 'x'))
    await p
  })
})

describe('a project chat opens on its project socket (ADM-1188)', () => {
  // Prod conv 3200, 2026-11-09: the server sends `repository` as a bare id; reading `.id` of it lost the project, the
  // reopened Let's Code chat joined /ws/chat/agent/, and the turn had no CODE_* tools ("Code Mode isn't enabled").
  for (const [label, data, want] of [
    ['a bare id, as the server sends it', { repository: REPO }, REPO],
    ['an object', { repository: { id: REPO } }, REPO],
    ['repository_id', { repository_id: REPO }, REPO],
    ['no repository (an ordinary chat)', { repository: null }, 0],
  ]) {
    it(`reads ${label}`, async () => {
      const chat = useChatStore()
      const p = chat.openConversation(CONV_11)
      h.pending.get(CONV_11).resolve({ data: { id: CONV_11, messages: [], ...data } })
      await p
      expect(chat.repoId).toBe(want)
      expect(chat._conn.connectedTo).toBe(want)
    })
  }
})

describe('reconnect recovery stops on a chat switch (F-C3)', () => {
  it('stops polling history for the old chat once another is open', async () => {
    const chat = useChatStore()
    chat.conversationId = CONV_3
    chat.isStreaming = true
    const run = chat._recover()
    await flush()
    // It reads the newest message only (the windowed messages endpoint), not the whole conversation.
    expect(api.getConversationMessages).toHaveBeenCalledWith(CONV_3, { limit: 1 })
    chat.conversationId = CONV_4                     // the person opened another chat
    h.pendingMessages.get(CONV_3).resolve({ data: { results: [], has_more: false } })
    await run
    expect(api.getConversationMessages).toHaveBeenCalledTimes(1)   // no further reads for chat 3
    expect(api.getConversation).not.toHaveBeenCalled()
  })
})

describe('Reconnect now', () => {
  it('asks the socket to connect immediately', () => {
    const chat = useChatStore()
    const conn = { reconnectNow: vi.fn() }
    chat._conn = conn
    chat.reconnectNow()
    expect(conn.reconnectNow).toHaveBeenCalled()
  })

  it('connectionLost follows the socket state', () => {
    const chat = useChatStore()
    const handlers = chat._connectionHandlers()
    handlers.onConnectionState('lost')
    expect(chat.connectionLost).toBe(true)
    handlers.onConnectionState('open')
    expect(chat.connectionLost).toBe(false)
  })
})

// ADM-1418 local browser check: another workspace's chat (GET /conversations/<id>/ answers 404 in the active one) is
// a not-found chat, never an empty one that a message would start anew at the old address.
describe('openConversation — a chat the active workspace does not hold', () => {
  it('a 404 marks the chat not found (no load error to retry) and nothing can be sent into it', async () => {
    const chat = useChatStore()
    const p = chat.openConversation('77')
    h.pending.get('77').reject({ response: { status: 404, data: { detail: 'Not found.' } } })
    await p
    expect(chat.notFoundConversationId).toBe('77')
    expect(chat.error).toBe('')
    expect(chat.messages).toEqual([])
    expect(await chat.sendMessage('hello')).toBe(false)
  })

  it('another failure stays a load error, not a not-found chat', async () => {
    const chat = useChatStore()
    const p = chat.openConversation('78')
    h.pending.get('78').reject({ response: { status: 500 } })
    await p
    expect(chat.notFoundConversationId).toBe(null)
    expect(chat.error).toBe('Failed to load conversation')
  })

  it('opening a chat of this workspace, or a new chat, clears the not-found state', async () => {
    const chat = useChatStore()
    const p = chat.openConversation('77')
    h.pending.get('77').reject({ response: { status: 404 } })
    await p
    const q = chat.openConversation('2')
    expect(chat.notFoundConversationId).toBe(null)
    h.pending.get('2').resolve(conv('2', 'mine'))
    await q
    expect(chat.messages.map((m) => m.content)).toEqual(['mine'])
    chat.notFoundConversationId = '2'
    chat.reset()
    expect(chat.notFoundConversationId).toBe(null)
  })
})
