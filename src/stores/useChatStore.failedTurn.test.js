import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useChatStore } from './useChatStore'

// A turn that failed keeps its reason (ADM-1421). The server saves the words the person was shown as a `turn_failed`
// row and hands its id over (`message_saved`); the turn's timeline is saved on that row, and a reopened chat draws it
// as the live failure was: the error row, Retry only when it can help, the timeline that said "Could not complete".
vi.mock('../services/api', () => ({ default: { getConversation: vi.fn() } }))

beforeEach(() => { setActivePinia(createPinia()); vi.clearAllMocks() })

const CONV = '00000000-0000-4000-8000-000000000037'
const MESSAGE_51 = '00000000-0000-4000-8000-000000000051'
const MESSAGE_52 = '00000000-0000-4000-8000-000000000052'
const MESSAGE_53 = '00000000-0000-4000-8000-000000000053'
const MESSAGE_54 = '00000000-0000-4000-8000-000000000054'
const MESSAGE_55 = '00000000-0000-4000-8000-000000000055'
const MESSAGE_60 = '00000000-0000-4000-8000-000000000060'

const sent = (chat) => chat._conn.send.mock.calls.map((c) => c[0]).filter((f) => f.type === 'persist_turn_meta')

describe('a failed turn, reopened', () => {
  it('is drawn as the live failure: its reason, no answer, and no Retry when retrying cannot help', () => {
    const chat = useChatStore()
    const timeline = { status: 'failed', steps: [{ stepId: 'w', label: 'Working out how to do this', status: 'ok' }] }
    const m = chat._mapServerMessage({ id: MESSAGE_51, role: 'assistant', kind: 'turn_failed', metadata: { retryable: false },
      content: 'No model is chosen for “Training Assistant”. Choose one in the model menu under the message box.',
      model_info: { authored_by: 'system', timeline } }, CONV)
    expect(m).toMatchObject({ role: 'assistant', kind: 'turn_failed', status: 'error', content: '', retryable: false,
      error: 'No model is chosen for “Training Assistant”. Choose one in the model menu under the message box.',
      serverId: MESSAGE_51 })
    expect(m.timeline).toBeTruthy()
  })

  it('offers Retry when the server did not say retrying cannot help', () => {
    const chat = useChatStore()
    const m = chat._mapServerMessage({ id: MESSAGE_52, role: 'assistant', kind: 'turn_failed', content: 'The provider refused.',
      metadata: {} }, CONV)
    expect(m.retryable).toBe(true)
    expect(m.status).toBe('error')
  })

  // ADM-1435: the Qwen3-0.6B Try showed the error and Retry live, and "I stopped before writing my answer..." as a
  // plain reply after a reload. The row keeps that account for the model and says it failed in model_info.failure.
  it('a turn whose model call failed is drawn as the live error, with Retry when it can help', () => {
    const chat = useChatStore()
    const m = chat._mapServerMessage({ id: MESSAGE_54, role: 'assistant', kind: 'message',
      content: 'I stopped before writing my answer: Qwen3-0.6B was idle and is starting again. Nothing was completed.',
      model_info: { failure: { reason: 'Qwen3-0.6B was idle and is starting again; try again in a minute or two.',
                               retryable: true } } }, CONV)
    expect(m).toMatchObject({ status: 'error', content: '', retryable: true,
      error: 'Qwen3-0.6B was idle and is starting again; try again in a minute or two.' })
    const refused = chat._mapServerMessage({ id: MESSAGE_55, role: 'assistant', kind: 'message', content: 'I stopped…',
      model_info: { failure: { reason: 'Model not found.', retryable: false } } }, CONV)
    expect(refused).toMatchObject({ status: 'error', retryable: false, error: 'Model not found.' })
  })

  it('leaves an ordinary answer as it was', () => {
    const chat = useChatStore()
    const m = chat._mapServerMessage({ id: MESSAGE_53, role: 'assistant', kind: 'message', content: 'Here they are.' }, CONV)
    expect(m).toMatchObject({ status: 'done', error: '', content: 'Here they are.' })
    expect('retryable' in m).toBe(false)
  })
})

describe('a failed turn, live', () => {
  it('saves its timeline on the row the server saved for it', () => {
    const chat = useChatStore()
    chat.conversationId = CONV
    chat._conn = { send: vi.fn() }
    chat._beginAssistant()
    const bubble = chat._cur()
    bubble.timeline = { steps: [{ stepId: 'w', label: 'Working out how to do this' }] }
    chat._onEvent({ type: 'error', error: 'No model is chosen for “Training Assistant”.', retryable: false })
    expect(bubble.status).toBe('error')
    expect(sent(chat)).toEqual([])                                   // no row id yet
    chat._onEvent({ type: 'message_saved', message_id: MESSAGE_51, conversation_id: CONV })
    expect(bubble.serverId).toBe(MESSAGE_51)
    const frames = sent(chat)
    expect(frames).toHaveLength(1)
    expect(frames[0]).toMatchObject({ conversation_id: CONV, message_id: MESSAGE_51 })
  })

  it('a dropped connection (not a server failure) saves nothing', () => {
    const chat = useChatStore()
    chat.conversationId = CONV
    chat._conn = { send: vi.fn() }
    chat._beginAssistant()
    chat._cur().timeline = { steps: [{ stepId: 'w', label: 'x' }] }
    chat._errAssistant('Connection lost.', true, false)
    chat._onEvent({ type: 'message_saved', message_id: MESSAGE_60, conversation_id: CONV })
    expect(sent(chat)).toEqual([])
  })
})

// ADM-1478: the server keeps each file edit's diffs itself; the timeline the page saves never carries them, so a turn
// of large edits is never over the size the server writes. The page's own copy keeps them.
describe('the saved timeline carries no diff', () => {
  it('sends the steps without their diffs and leaves the open page\'s timeline as it is', () => {
    const chat = useChatStore()
    chat.conversationId = 37
    chat._conn = { send: vi.fn() }
    const diff = [{ path: 'a.py', added: 1, removed: 0, unified: `@@ -0,0 +1 @@\n+${'z'.repeat(200000)}\n` }]
    const m = { serverId: 70, timeline: { steps: [{ stepId: 's1', toolCallId: 'c1', status: 'ok', diff }] } }
    chat._persistTurnMeta(m)
    const [frame] = sent(chat)
    expect(frame.timeline.steps[0]).toEqual({ stepId: 's1', toolCallId: 'c1', status: 'ok' })
    expect(m.timeline.steps[0].diff).toBe(diff)
  })
})

// ADM-1478: a timeline is never dropped in silence. Over the server's bound (15 MiB) it is not sent and the person is
// told; the server's own refusal (`turn_meta_not_saved`) is said too.
describe('a timeline too large to save is said, not lost in silence', () => {
  it('is not sent over the bound, and the person is told', async () => {
    const { notify } = await import('../composables/useNotify')
    const spy = vi.spyOn(notify, 'error').mockImplementation(() => {})
    const chat = useChatStore()
    chat.conversationId = 37
    chat._conn = { send: vi.fn() }
    const m = { serverId: 71, timeline: { steps: [{ stepId: 's1', text: 'z'.repeat(16 * 1024 * 1024) }] } }
    chat._persistTurnMeta(m)
    expect(sent(chat)).toEqual([])
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('too large to save'))
    const small = { serverId: 72, timeline: { steps: [{ stepId: 's1', text: 'z'.repeat(3 * 1024 * 1024) }] } }
    chat._persistTurnMeta(small)
    expect(sent(chat)).toHaveLength(1)                              // 3 MB is sent: the server stores it whole
    spy.mockClear()
    chat._onEvent({ type: 'turn_meta_not_saved', conversation_id: 37, message_id: 72, reason: 'error' })
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('could not be saved'))
    spy.mockRestore()
  })
})
