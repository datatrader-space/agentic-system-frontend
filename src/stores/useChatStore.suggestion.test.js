// The cache clock's expiry and the suggested next message in the shared chat store (ADM-1565). The expiry comes with the
// open conversation's `context_usage` frame and its saved measurement; a suggestion is kept only for the chat on screen,
// only while no newer turn runs, and goes away when the person sends, switches chat, or an error arrives.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'

const CONV = '00000000-0000-4000-8000-000000000041'
const OTHER_CONV = '00000000-0000-4000-8000-000000000099'
const ANSWER = '00000000-0000-4000-8000-000000000005'
const OLD_ANSWER = '00000000-0000-4000-8000-000000000003'
const EXPIRES = '2026-12-15T11:00:00Z'

const getConversation = vi.fn()
vi.mock('../services/api', () => ({
  default: {
    getConversation: (...a) => getConversation(...a),
    getConversationMessages: vi.fn(() => Promise.resolve({ data: [] })),
    getAgents: vi.fn(() => Promise.resolve({ data: [] })),
    getAgent: vi.fn(() => Promise.resolve({ data: {} })),
    getAgentCard: vi.fn(() => Promise.resolve({ data: {} })),
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))
vi.mock('../services/chatService', () => ({
  ChatConnection: class {
    constructor(cid) { this.conversationId = cid }
    connect() {}
    setConversation(c) { this.conversationId = c }
    sendIfOpen() {}
    reconnectNow() {}
    close() {}
  },
  browserTimeZone: () => 'UTC',
}))

import { useChatStore, normalizeCacheExpiry } from './useChatStore'

const suggestion = (extra = {}) => ({ type: 'next_message_suggestion', conversation_id: CONV, message_id: ANSWER,
  text: 'Now add a test for it', ...extra })

function openChat() {
  const s = useChatStore()
  s.conversationId = CONV
  s.messages = [
    { id: 'u1', role: 'user', content: 'Fix the bug', status: 'done' },
    { id: 'a1', role: 'assistant', content: 'Fixed.', status: 'done', serverId: ANSWER },
  ]
  return s
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('the prompt cache expiry', () => {
  it('takes cache_expires_at from the open conversation\'s context_usage frame, null as not known', () => {
    const s = openChat()
    s._onEvent({ type: 'context_usage', conversation_id: CONV, used_tokens: 1000, window_tokens: 200000,
      cache_expires_at: EXPIRES })
    expect(s.cacheExpiresAt).toBe(EXPIRES)
    s._onEvent({ type: 'context_usage', conversation_id: CONV, used_tokens: 1000, window_tokens: 200000,
      cache_expires_at: null })
    expect(s.cacheExpiresAt).toBeNull()
  })

  it('never takes another conversation\'s expiry', () => {
    const s = openChat()
    s._onEvent({ type: 'context_usage', conversation_id: OTHER_CONV, used_tokens: 1, window_tokens: 2,
      cache_expires_at: EXPIRES })
    expect(s.cacheExpiresAt).toBeNull()
  })

  it('a reopened chat shows its saved expiry, and a new chat clears it', async () => {
    getConversation.mockResolvedValue({ data: { id: CONV, messages: [],
      context_usage: { used_tokens: 1000, window_tokens: 200000, cache_expires_at: EXPIRES } } })
    const s = useChatStore()
    await s.openConversation(CONV)
    expect(s.cacheExpiresAt).toBe(EXPIRES)
    s.reset()
    expect(s.cacheExpiresAt).toBeNull()
  })

  it('accepts only a real time', () => {
    expect(normalizeCacheExpiry(EXPIRES)).toBe(EXPIRES)
    expect(normalizeCacheExpiry('soon')).toBeNull()
    expect(normalizeCacheExpiry(3600)).toBeNull()
    expect(normalizeCacheExpiry(undefined)).toBeNull()
  })
})

describe('the suggested next message', () => {
  it('keeps the suggestion made for the chat on screen after its last answer', () => {
    const s = openChat()
    s._onEvent(suggestion())
    expect(s.nextSuggestion).toEqual({ conversationId: CONV, messageId: ANSWER, text: 'Now add a test for it' })
  })

  it('ignores a suggestion for another conversation', () => {
    const s = openChat()
    s._onEvent(suggestion({ conversation_id: OTHER_CONV }))
    expect(s.nextSuggestion).toBeNull()
  })

  it('ignores a suggestion that names no conversation, or is empty', () => {
    const s = openChat()
    s._onEvent(suggestion({ conversation_id: undefined }))
    s._onEvent(suggestion({ text: '   ' }))
    expect(s.nextSuggestion).toBeNull()
  })

  it('ignores a suggestion while a newer turn runs, or for an older answer', () => {
    const s = openChat()
    s.isStreaming = true
    s._onEvent(suggestion())
    expect(s.nextSuggestion).toBeNull()
    s.isStreaming = false
    s._onEvent(suggestion({ message_id: OLD_ANSWER }))
    expect(s.nextSuggestion).toBeNull()
  })

  it('an error frame drops it', () => {
    const s = openChat()
    s._onEvent(suggestion())
    s._onEvent({ type: 'error', conversation_id: CONV, error: 'The model failed' })
    expect(s.nextSuggestion).toBeNull()
  })

  it('switching to a new chat drops it, and so does dismissing it', () => {
    const s = openChat()
    s._onEvent(suggestion())
    s.dismissNextSuggestion()
    expect(s.nextSuggestion).toBeNull()
    s._onEvent(suggestion())
    s.reset()
    expect(s.nextSuggestion).toBeNull()
  })

  it('sending a message drops it', async () => {
    const s = openChat()
    s._onEvent(suggestion())
    // No socket here: the send stops early, but only after the suggestion is gone.
    await s.sendMessage('something else').catch(() => {})
    expect(s.nextSuggestion).toBeNull()
  })
})
