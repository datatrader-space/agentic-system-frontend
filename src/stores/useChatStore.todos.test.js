// The agent's task list (TODO_WRITE, AGENT_ENGINE_CAPABILITIES_PLAN.md section 7) lives in the shared chat store, so the
// main chat and Let's Code's chat show the same list. It comes from the conversation on load (a reload keeps it) and
// is replaced whole by each `todo_update` frame of the open conversation; another conversation's frame never lands
// here. A user message also carries the checkpoint Let's Code restores to (metadata.restore_checkpoint_id).
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'

const getConversation = vi.fn()
const getConversationMessages = vi.fn()
vi.mock('../services/api', () => ({
  default: {
    getConversation: (...a) => getConversation(...a),
    getConversationMessages: (...a) => getConversationMessages(...a),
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

import { useChatStore, normalizeTodos } from './useChatStore'

const CONV = '00000000-0000-4000-8000-000000000041'
const OTHER_CONV = '00000000-0000-4000-8000-000000000099'
const NEXT_CONV = '00000000-0000-4000-8000-000000000042'
const CODE_CONV = '00000000-0000-4000-8000-000000003231'
const MESSAGE_10 = '00000000-0000-4000-8000-000000000010'
const MESSAGE_11 = '00000000-0000-4000-8000-000000000011'
const MESSAGE_12 = '00000000-0000-4000-8000-000000000012'
const MESSAGE_13 = '00000000-0000-4000-8000-000000000013'
const MESSAGE_15494 = '00000000-0000-4000-8000-000000015494'
const MESSAGE_15495 = '00000000-0000-4000-8000-000000015495'
const MESSAGE_15496 = '00000000-0000-4000-8000-000000015496'
const MESSAGE_15497 = '00000000-0000-4000-8000-000000015497'
const CONV_7 = '00000000-0000-4000-8000-000000000007'
const CONV_8 = '00000000-0000-4000-8000-000000000008'
const CONV_9 = '00000000-0000-4000-8000-000000000009'

const TODOS = [
  { content: 'Read the router', status: 'completed' },
  { content: 'Add the route', status: 'in_progress', active_form: 'Adding the route' },
  { content: 'Run the tests', status: 'pending' },
]

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('the task list in the shared chat store', () => {
  it('starts empty', () => {
    expect(useChatStore().todos).toEqual([])
  })

  it('takes each todo_update of the open conversation, replacing the list whole', () => {
    const s = useChatStore()
    s.conversationId = CONV
    s._onEvent({ type: 'todo_update', conversation_id: CONV, todos: TODOS })
    expect(s.todos).toEqual([
      { content: 'Read the router', status: 'completed', activeForm: '' },
      { content: 'Add the route', status: 'in_progress', activeForm: 'Adding the route' },
      { content: 'Run the tests', status: 'pending', activeForm: '' },
    ])
    s._onEvent({ type: 'todo_update', conversation_id: CONV, todos: [{ content: 'Only this', status: 'completed' }] })
    expect(s.todos).toEqual([{ content: 'Only this', status: 'completed', activeForm: '' }])
  })

  it('never puts another conversation\'s list on the one on screen', () => {
    const s = useChatStore()
    s.conversationId = CONV
    s._onEvent({ type: 'todo_update', conversation_id: CONV, todos: TODOS })
    s._onEvent({ type: 'todo_update', conversation_id: OTHER_CONV, todos: [{ content: 'elsewhere', status: 'pending' }] })
    expect(s.todos.map((t) => t.content)).toEqual(['Read the router', 'Add the route', 'Run the tests'])
  })

  it('an empty update clears the list (the panel hides)', () => {
    const s = useChatStore()
    s.conversationId = CONV
    s._onEvent({ type: 'todo_update', conversation_id: CONV, todos: TODOS })
    s._onEvent({ type: 'todo_update', conversation_id: CONV, todos: [] })
    expect(s.todos).toEqual([])
  })

  it('keeps the list over a reload: the conversation brings its todos', async () => {
    getConversation.mockResolvedValue({ data: { id: CONV, todos: TODOS, messages: [] } })
    const s = useChatStore()
    await s.openConversation(CONV)
    expect(s.todos).toHaveLength(3)
    expect(s.todos[1]).toEqual({ content: 'Add the route', status: 'in_progress', activeForm: 'Adding the route' })
  })

  it('switching to a chat with no list, or starting a new chat, clears it', async () => {
    getConversation.mockResolvedValueOnce({ data: { id: CONV, todos: TODOS, messages: [] } })
    getConversation.mockResolvedValueOnce({ data: { id: NEXT_CONV, messages: [] } })
    const s = useChatStore()
    await s.openConversation(CONV)
    expect(s.todos).toHaveLength(3)
    await s.openConversation(NEXT_CONV)
    expect(s.todos).toEqual([])
    s.todos = normalizeTodos(TODOS)
    s.reset()
    expect(s.todos).toEqual([])
  })

  it('drops items without words and reads an unknown status as not started', () => {
    expect(normalizeTodos([{ content: '  ', status: 'pending' }, { content: 'x', status: 'weird' }, null, 'text']))
      .toEqual([{ content: 'x', status: 'pending', activeForm: '' }])
    expect(normalizeTodos(undefined)).toEqual([])
  })
})

describe('the restore point on a user message', () => {
  it('is read from the message metadata on load, and kept over a history refresh', async () => {
    const rows = [
      { id: MESSAGE_10, role: 'user', content: 'add a route', metadata: { restore_checkpoint_id: 'cp-7' } },
      { id: MESSAGE_11, role: 'assistant', content: 'Added.' },
      { id: MESSAGE_12, role: 'user', content: 'thanks' },
    ]
    getConversation.mockResolvedValue({ data: { id: CONV, messages: rows } })
    const s = useChatStore()
    await s.openConversation(CONV)
    expect(s.messages.map((m) => m.restoreCheckpointId)).toEqual(['cp-7', null, null])

    getConversationMessages.mockResolvedValue({ data: { results: [...rows, { id: MESSAGE_13, role: 'assistant', content: 'You are welcome.' }], has_more: false } })
    await s._refreshHistory()
    expect(s.messages.map((m) => m.restoreCheckpointId)).toEqual(['cp-7', null, null, null])
  })
})

describe('the restore point of a turn that just ended (live test 2026-11-11)', () => {
  beforeEach(() => { setActivePinia(createPinia()); getConversationMessages.mockReset() })

  it('lands on the message sent in this session, which has no server id yet', async () => {
    const chat = useChatStore()
    chat.conversationId = CODE_CONV
    chat.messages = [
      { id: 'a', role: 'user', content: 'List the files.', serverId: MESSAGE_15494 },
      { id: 'b', role: 'assistant', content: 'Here they are.', serverId: MESSAGE_15495 },
      { id: 'c', role: 'user', content: 'Add one line to README.md', serverId: null },
      { id: 'd', role: 'assistant', content: 'Added it.', serverId: MESSAGE_15497 },
    ]
    getConversationMessages.mockResolvedValue({ data: [
      { id: MESSAGE_15494, role: 'user', content: 'List the files.', metadata: {} },
      { id: MESSAGE_15496, role: 'user', content: 'Add one line to README.md', metadata: { restore_checkpoint_id: 1 } },
    ] })
    await chat.refreshRestorePoints()
    expect(chat.messages[2].serverId).toBe(MESSAGE_15496)
    expect(chat.messages[2].restoreCheckpointId).toBe(1)
    expect(chat.messages[0].restoreCheckpointId).toBeUndefined()
  })

  it('never gives two identical messages one row, and ignores another conversation', async () => {
    const chat = useChatStore()
    chat.conversationId = CONV_7
    chat.messages = [
      { id: 'x', role: 'user', content: 'Fix it', serverId: MESSAGE_10 },
      { id: 'y', role: 'user', content: 'Fix it', serverId: null },
    ]
    getConversationMessages.mockImplementation(async () => {
      return { data: [
        { id: MESSAGE_10, role: 'user', content: 'Fix it', metadata: { restore_checkpoint_id: 4 } },
        { id: MESSAGE_12, role: 'user', content: 'Fix it', metadata: { restore_checkpoint_id: 5 } },
      ] }
    })
    await chat.refreshRestorePoints()
    expect(chat.messages.map((m) => [m.serverId, m.restoreCheckpointId])).toEqual([[MESSAGE_10, 4], [MESSAGE_12, 5]])
    chat.conversationId = CONV_8
    getConversationMessages.mockImplementation(async () => { chat.conversationId = CONV_9; return { data: [] } })
    chat.messages = [{ id: 'z', role: 'user', content: 'Fix it', serverId: null }]
    await chat.refreshRestorePoints()
    expect(chat.messages[0].serverId).toBeNull()
  })
})
