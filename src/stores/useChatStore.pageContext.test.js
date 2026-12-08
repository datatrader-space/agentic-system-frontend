import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useChatStore } from './useChatStore'
import { withPageContext } from '../utils/pageContext'

// A page's context (ADM-1419: Auto-label's batch configuration) is sent in front of the person's words and is never
// drawn as theirs: not when a reopened chat reads its history, and not when a turn's start frame (`turn_started`, sent
// to every tab of the person, and to this tab when the run host resumed the turn) brings the message from the server.
vi.mock('../services/api', () => ({ default: { getConversation: vi.fn() } }))

beforeEach(() => { setActivePinia(createPinia()); vi.clearAllMocks() })

const CONV = '00000000-0000-4000-8000-000000000009'
const MESSAGE_1 = '00000000-0000-4000-8000-000000000001'
const MESSAGE_70 = '00000000-0000-4000-8000-000000000070'
const MESSAGE_71 = '00000000-0000-4000-8000-000000000071'

const CONTEXT = { label: 'Auto Label', text: '{\n  "batch": { "id": "u1" },\n\n  "classes": ["wall"]\n}' }
const SENT = withPageContext('Label the walls', CONTEXT)

describe('a message sent with a page context', () => {
  it('is the person\'s own words when its history is read', () => {
    const chat = useChatStore()
    expect(chat._mapServerMessage({ id: MESSAGE_1, role: 'user', content: SENT }, CONV).content).toBe('Label the walls')
  })

  it('is the person\'s own words when another tab learns of the turn', () => {
    const chat = useChatStore()
    chat.conversationId = CONV
    chat._onEvent({ type: 'turn_started', conversation_id: CONV, message_id: MESSAGE_70, message: SENT })
    const users = chat.messages.filter((m) => m.role === 'user')
    expect(users.map((m) => m.content)).toEqual(['Label the walls'])
  })

  it('is recognised as this tab\'s own bubble, which takes its id instead of a second bubble', () => {
    const chat = useChatStore()
    chat.conversationId = CONV
    chat.messages.push({ id: 'own', role: 'user', content: 'Label the walls', serverId: null, status: 'done' })
    chat._onEvent({ type: 'turn_started', conversation_id: CONV, message_id: MESSAGE_71, message: SENT })
    const users = chat.messages.filter((m) => m.role === 'user')
    expect(users).toHaveLength(1)
    expect(users[0].serverId).toBe(MESSAGE_71)
  })
})
