// ADM-1420 finding 25 and 28: a page shows one conversation's frames only (except the few meant to cross chats), the
// saved answer's id binds to the answer that named it, and an answer that could not be saved says so.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useChatStore } from './useChatStore'

vi.mock('../services/api', () => ({
  default: { getConversationMessages: vi.fn(() => Promise.resolve({ data: { results: [] } })), getAgents: vi.fn(() => Promise.resolve({ data: [] })) },
}))

const lastAssistant = (s) => [...s.messages].reverse().find((m) => m.role === 'assistant')

function onConversation(id = '41') {
  const s = useChatStore()
  s.conversationId = id
  s._persistTurnMeta = vi.fn()
  s._beginAssistant()
  return s
}

beforeEach(() => setActivePinia(createPinia()))

describe('only the open conversation is drawn', () => {
  it('drops a frame of another conversation whatever its type and however it came', () => {
    const s = onConversation('41')
    s._onEvent({ type: 'assistant_message_chunk', conversation_id: '42', chunk: 'not mine' })
    s._onEvent({ type: 'tool_call', conversation_id: '42', tool: 'X' })
    s._onEvent({ type: 'assistant_message_complete', conversation_id: '42', full_message: 'not mine' })
    expect(lastAssistant(s).content).toBe('')
    expect(s.isStreaming).toBe(true)
    s._onEvent({ type: 'assistant_message_chunk', conversation_id: '41', chunk: 'mine' })
    expect(lastAssistant(s).content).toBe('mine')
  })

  it('a new chat (no conversation yet) draws no frame that names a conversation', () => {
    const s = onConversation(null)
    s.conversationId = null
    s._onEvent({ type: 'assistant_message_chunk', conversation_id: '42', chunk: 'not mine' })
    expect(lastAssistant(s).content).toBe('')
  })

  it('lets the cross-chat frames through', () => {
    const s = onConversation('41')
    const seen = []
    s.surfaceHandler = (m) => { seen.push(m.type); return true }
    for (const type of ['run_finished', 'run_state', 'background_task', 'memory_saved', 'media_job', 'video_plan',
      'video_stage']) {
      s._onEvent({ type, conversation_id: '42' })
    }
    s._onEvent({ type: 'tool_call', conversation_id: '42' })
    expect(seen).toEqual(['run_finished', 'run_state', 'background_task', 'memory_saved', 'media_job', 'video_plan',
      'video_stage'])
  })
})

describe('the saved answer is bound by its id', () => {
  it('assistant_message_complete names the saved row, and message_saved binds that answer only', () => {
    const s = onConversation('41')
    s.messages.unshift({ id: 'old', role: 'assistant', content: 'earlier', status: 'done', serverId: null })
    s._onEvent({ type: 'assistant_message_complete', conversation_id: '41', full_message: 'Done.',
                 saved_message_id: 900 })
    const answer = lastAssistant(s)
    expect(answer.serverId).toBe(900)
    s._onEvent({ type: 'message_saved', conversation_id: '41', message_id: 900 })
    expect(answer.serverId).toBe(900)
    expect(s.messages[0].serverId).toBe(null)         // never "the last assistant" by position
  })

  it('a message_saved of another conversation or an unknown id binds nothing', () => {
    const s = onConversation('41')
    s._onEvent({ type: 'assistant_message_complete', conversation_id: '41', full_message: 'Done.',
                 saved_message_id: 900 })
    s._onEvent({ type: 'message_saved', conversation_id: '42', message_id: 77 })
    s._onEvent({ type: 'message_saved', conversation_id: '41', message_id: 78 })
    expect(lastAssistant(s).serverId).toBe(900)
  })

  it('an answer that could not be saved keeps its text and says so, without Retry', () => {
    const s = onConversation('41')
    s._onEvent({ type: 'assistant_message_complete', conversation_id: '41', full_message: 'Here it is.', saved: false })
    s._onEvent({ type: 'error', conversation_id: '41', code: 'ANSWER_NOT_SAVED',
                 error: 'Your answer is shown but could not be saved; it will be missing after a reload.' })
    const answer = lastAssistant(s)
    expect(answer.content).toBe('Here it is.')
    expect(answer.status).toBe('error')
    expect(answer.error).toMatch(/could not be saved/)
    expect(answer.retryable).toBe(false)
    expect(answer.serverId ?? null).toBe(null)
  })
})

describe('the server refuses the agent or receives the message', () => {
  it('AGENT_NOT_AVAILABLE is shown as an error and frees the composer', () => {
    const s = onConversation('41')
    s._onEvent({ type: 'error', code: 'AGENT_NOT_AVAILABLE', conversation_id: '',
                 error: 'This agent is not available to you.' })
    expect(s.isStreaming).toBe(false)
    expect(lastAssistant(s).status).toBe('error')
    expect(lastAssistant(s).error).toMatch(/not available/)
    expect(lastAssistant(s).retryable).toBe(false)
  })

  it('message_received marks the sent message delivered', () => {
    const s = onConversation('41')
    s.messages.push({ id: 'u1', role: 'user', content: 'hi', clientMessageId: 'c-1' })
    s._onEvent({ type: 'message_received', conversation_id: '41', client_message_id: 'c-1', request_id: 'r',
                 duplicate: false })
    expect(s.messages.find((m) => m.id === 'u1').delivered).toBe(true)
  })
})
