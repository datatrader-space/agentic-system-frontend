// Page-speed plan Phase 3: the chat's history refetches (the reconnect recovery loop, message_posted, the end of
// a turn, a cross-worker run_finished, plan-anchor reload) read the windowed messages endpoint
// (GET /conversations/<id>/messages/?limit=…), not the whole conversation (GET /conversations/<id>/), which
// they never needed. The recovery loop, which asks every 2.5 s, reads only the newest message until the
// answer has landed. Opening a conversation still reads the conversation: it needs its own fields.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'

const api = vi.hoisted(() => ({
  getConversation: vi.fn(),
  getConversationMessages: vi.fn(),
  get: vi.fn(() => Promise.resolve({ data: {} })),
  post: vi.fn(() => Promise.resolve({ data: {} })),
}))
vi.mock('../services/api', () => ({ default: api }))

import { useChatStore } from './useChatStore'

const CONV = '00000000-0000-4000-8000-000000000077'
const OTHER_CONV = '00000000-0000-4000-8000-000000000078'
const MESSAGE_1 = '00000000-0000-4000-8000-000000000001'
const MESSAGE_2 = '00000000-0000-4000-8000-000000000002'
const MESSAGE_3 = '00000000-0000-4000-8000-000000000003'
const MESSAGE_4 = '00000000-0000-4000-8000-000000000004'

const USER_ROW = { id: MESSAGE_1, role: 'user', content: 'what is the title?' }
const ANSWER_ROW = { id: MESSAGE_2, role: 'assistant', content: 'The title is Tide.', model_info: {} }
const page = (results, has_more = false) => ({ data: { results, has_more } })

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})
afterEach(() => vi.useRealTimers())

describe('_refreshHistory', () => {
  it('asks nothing for a new chat the server has not named yet (no /conversations/null/messages/)', async () => {
    const s = useChatStore()
    for (const id of [null, undefined, '']) {
      s.conversationId = id
      expect(await s._refreshHistory({ probe: true })).toBe(false)
      expect(await s._refreshHistory()).toBe(false)
    }
    expect(api.getConversationMessages).not.toHaveBeenCalled()
  })

  it('reads the latest window of messages, not the conversation, and merges it', async () => {
    api.getConversationMessages.mockResolvedValue(page([USER_ROW, ANSWER_ROW], true))
    const s = useChatStore()
    s.conversationId = CONV
    s.messages = [{ id: 'm1', role: 'user', content: 'what is the title?' }]
    s.messagesHasMore = false

    expect(await s._refreshHistory()).toBe(true)

    expect(api.getConversationMessages).toHaveBeenCalledTimes(1)
    expect(api.getConversationMessages).toHaveBeenCalledWith(CONV, { limit: 50 })
    expect(api.getConversation).not.toHaveBeenCalled()
    expect(s.messages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'what is the title?'], ['assistant', 'The title is Tide.'],
    ])
    expect(s.messages[0].id).toBe('m1')          // the same message keeps its identity
    expect(s.messages[1].serverId).toBe(MESSAGE_2)
    expect(s.messagesHasMore).toBe(true)         // older pages exist again beyond this window
  })

  it('keeps a message the person sent that the server has not saved yet (release check C-04)', async () => {
    // The run host saves the message when it starts the turn; while it restarts the newest saved row is the
    // PREVIOUS answer, and the refresh used to replace the thread with it and drop the new message.
    api.getConversationMessages.mockResolvedValue(page([USER_ROW, ANSWER_ROW]))
    const s = useChatStore()
    s.conversationId = CONV
    s.messages = [
      { id: 'm1', role: 'user', content: 'what is the title?', serverId: MESSAGE_1 },
      { id: 'm2', role: 'assistant', content: 'The title is Tide.', serverId: MESSAGE_2 },
      { id: 'm3', role: 'user', content: 'Keep planning: add a size guide link' },
    ]
    expect(await s._refreshHistory()).toBe(true)
    expect(s.messages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'what is the title?'], ['assistant', 'The title is Tide.'],
      ['user', 'Keep planning: add a size guide link'],
    ])
    expect(s.messages[2].id).toBe('m3')
  })

  it('a saved message replaces its bubble once its row arrives: never shown twice', async () => {
    api.getConversationMessages.mockResolvedValue(page([USER_ROW, ANSWER_ROW,
      { id: MESSAGE_3, role: 'user', content: 'Keep planning: add a size guide link' },
      { id: MESSAGE_4, role: 'assistant', content: 'Revised.', model_info: {} }]))
    const s = useChatStore()
    s.conversationId = CONV
    s.messages = [
      { id: 'm1', role: 'user', content: 'what is the title?', serverId: MESSAGE_1 },
      { id: 'm2', role: 'assistant', content: 'The title is Tide.', serverId: MESSAGE_2 },
      { id: 'm3', role: 'user', content: 'Keep planning: add a size guide link' },
    ]
    expect(await s._refreshHistory()).toBe(true)
    expect(s.messages.filter((m) => m.content === 'Keep planning: add a size guide link').length).toBe(1)
    expect(s.messages.find((m) => m.content.startsWith('Keep planning')).serverId).toBe(MESSAGE_3)
  })

  it('leaves the thread alone while the newest saved message is not an answer', async () => {
    api.getConversationMessages.mockResolvedValue(page([USER_ROW]))
    const s = useChatStore()
    s.conversationId = CONV
    const before = [{ id: 'm1', role: 'user', content: 'what is the title?' }, { id: 'm2', role: 'assistant', content: '' }]
    s.messages = before.slice()
    expect(await s._refreshHistory()).toBe(false)
    expect(s.messages).toEqual(before)
  })

  it('writes nothing when another chat was opened while the read was in flight', async () => {
    let release
    api.getConversationMessages.mockImplementation(() => new Promise((r) => { release = r }))
    const s = useChatStore()
    s.conversationId = CONV
    s.messages = []
    const p = s._refreshHistory()
    s.conversationId = OTHER_CONV
    release(page([USER_ROW, ANSWER_ROW]))
    expect(await p).toBe(false)
    expect(s.messages).toEqual([])
  })

  it('probe: reads only the newest message until the answer lands, then the window once', async () => {
    const s = useChatStore()
    s.conversationId = CONV
    s.messages = [{ id: 'm1', role: 'user', content: 'what is the title?' }]
    api.getConversationMessages.mockResolvedValueOnce(page([USER_ROW], true))
    expect(await s._refreshHistory({ probe: true })).toBe(false)
    expect(api.getConversationMessages).toHaveBeenCalledTimes(1)
    expect(api.getConversationMessages).toHaveBeenLastCalledWith(CONV, { limit: 1 })

    api.getConversationMessages
      .mockResolvedValueOnce(page([ANSWER_ROW], true))
      .mockResolvedValueOnce(page([USER_ROW, ANSWER_ROW]))
    expect(await s._refreshHistory({ probe: true })).toBe(true)
    expect(api.getConversationMessages.mock.calls.slice(1)).toEqual([[CONV, { limit: 1 }], [CONV, { limit: 50 }]])
    expect(s.messages.at(-1).content).toBe('The title is Tide.')
  })
})

describe('the recovery loop', () => {
  it('polls the newest message and settles on the saved answer without reading the conversation', async () => {
    vi.useFakeTimers()
    const s = useChatStore()
    s.conversationId = CONV
    s._conn = { sendIfOpen: vi.fn(), send: vi.fn() }
    s.messages = [{ id: 'm1', role: 'user', content: 'what is the title?' }]
    s._beginAssistant()
    api.getConversationMessages.mockResolvedValue(page([USER_ROW]))
    const done = s._recoverAfterReconnect()
    await vi.advanceTimersByTimeAsync(2600)
    expect(api.getConversationMessages.mock.calls.every(([, params]) => params.limit === 1)).toBe(true)

    api.getConversationMessages.mockImplementation((id, params) =>
      Promise.resolve(params.limit === 1 ? page([ANSWER_ROW]) : page([USER_ROW, ANSWER_ROW])))
    await vi.advanceTimersByTimeAsync(2600)
    await done
    expect(s.isStreaming).toBe(false)
    expect(s.messages.at(-1).content).toBe('The title is Tide.')
    expect(api.getConversation).not.toHaveBeenCalled()
  })
})

describe('plan anchors', () => {
  it('are never read into the thread: a plan is reviewed on its card and followed on the task list', async () => {
    api.getConversationMessages.mockResolvedValue(page([
      USER_ROW, { ...ANSWER_ROW, plan_artifacts: [{ plan_id: 'p1', run_id: 'run_1' }] },
    ]))
    const s = useChatStore()
    s.conversationId = CONV
    s.messages = [{ id: 'm1', role: 'user', content: 'what is the title?' },
                  { id: 'm2', role: 'assistant', content: 'The title is Tide.' }]
    expect(s._reloadHistoryForAnchors).toBeUndefined()
    await s._refreshHistory()
    expect(s.messages.some((m) => 'planArtifacts' in m)).toBe(false)
  })
})
