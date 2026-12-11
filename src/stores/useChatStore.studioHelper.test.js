// ADM-1535: Video Studio's "Write it for me" / "Suggest settings" buttons send a request the page wrote and read the
// answer into the form. Both rows carry `studio_helper` (the request in `metadata`, the answer in `model_info`), and
// the store marks them `studioHelper` live and after a reload, so the chat list does not draw them.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'

vi.mock('../services/api', () => ({
  default: {
    getConversation: vi.fn(() => Promise.resolve({ data: { id: 7, messages: [
      { id: 1, role: 'user', content: 'Write an editable creative prompt…', metadata: { studio_helper: 'prompt' } },
      { id: 2, role: 'assistant', content: '{"prompt":"x"}', model_info: { studio_helper: 'prompt' } },
      { id: 3, role: 'user', content: 'Make a poster', metadata: {} },
      { id: 4, role: 'assistant', content: 'Here it is', model_info: {} },
    ] } })),
    getConversationMessages: vi.fn(() => Promise.resolve({ data: [] })),
    getAgents: vi.fn(() => Promise.resolve({ data: [] })),
    getAgent: vi.fn(() => Promise.resolve({ data: {} })),
    getAgentCard: vi.fn(() => Promise.resolve({ data: {} })),
    get: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

vi.mock('../services/chatService', () => ({
  ChatConnection: class {
    constructor(cid) { this.conversationId = cid; this.repoId = 0 }
    connect() {}
    setConversation(c) { this.conversationId = c }
    prewarm() {}
    sendIfOpen() {}
    sendMessage() {}
    close() {}
  },
  browserTimeZone: () => 'UTC',
}))

import { useChatStore } from './useChatStore'

beforeEach(() => { setActivePinia(createPinia()) })

describe('a Studio helper exchange is marked, not drawn as conversation', () => {
  it('a reloaded chat marks the helper request and its answer, and nothing else', async () => {
    const chat = useChatStore()
    await chat.openConversation('7')
    expect(chat.messages.map((m) => [m.content.slice(0, 13), m.studioHelper])).toEqual([
      ['Write an edit', 'prompt'], ['{"prompt":"x"', 'prompt'], ['Make a poster', ''], ['Here it is', ''],
    ])
  })

  it('a helper request sent now is marked before it is drawn, with its answer bubble', () => {
    const chat = useChatStore()
    chat.conversationId = '7'
    chat._conn = { sendMessage() {}, sendIfOpen() {} }
    chat.studioContext = { page: 'image', helper: 'settings' }
    chat.sendMessage('Suggest settings only as a JSON object…')
    expect(chat.messages.map((m) => [m.role, m.studioHelper])).toEqual([['user', 'settings'], ['assistant', 'settings']])
  })

  it('a helper request that starts a new chat keeps its mark when the page resets the context meanwhile', async () => {
    // Live, chat ca967b14 (2026-12-11): the request went out unmarked, was drawn as the person's and named the chat.
    const chat = useChatStore()
    const sent = []
    chat.ensureConversation = vi.fn(async () => {
      chat.studioContext = { page: 'video' }          // the page re-entering its context while the chat is made
      chat.conversationId = '9'
      chat._conn = { sendMessage: (...a) => sent.push(a[3]), sendIfOpen() {} }
      return '9'
    })
    chat.studioContext = { page: 'video', helper: 'prompt' }
    await chat.sendMessage('Write an editable creative prompt…')
    expect(chat.messages.map((m) => [m.role, m.studioHelper])).toEqual([['user', 'prompt'], ['assistant', 'prompt']])
    expect(sent).toHaveLength(1)
    expect(sent[0].studioContext).toEqual({ page: 'video', helper: 'prompt' })
  })

  it('an ordinary Studio message is not marked', () => {
    const chat = useChatStore()
    chat.conversationId = '7'
    chat._conn = { sendMessage() {}, sendIfOpen() {} }
    chat.studioContext = { page: 'image' }
    chat.sendMessage('Make a poster')
    expect(chat.messages.map((m) => m.studioHelper || '')).toEqual(['', ''])
  })
})
