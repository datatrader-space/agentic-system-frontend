import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useChatStore } from './useChatStore'
import api from '../services/api'

vi.mock('../services/api', () => ({
  default: {
    setMessageFeedback: vi.fn(() => Promise.resolve({ data: { ok: true } })),
    submitTrainingFeedback: vi.fn(() => Promise.resolve({ data: {} })),
  },
}))

vi.mock('../composables/useNotify', () => ({
  notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), show: vi.fn() },
}))

const CONV = '00000000-0000-4000-8000-000000000042'
const ANCHOR_MESSAGE = '00000000-0000-4000-8000-000000001234'
const OTHER_ANCHOR = '00000000-0000-4000-8000-000000000099'
const MESSAGE = '00000000-0000-4000-8000-000000000077'
const SAVED_MESSAGE = '00000000-0000-4000-8000-000000000501'
const MESSAGE_1 = '00000000-0000-4000-8000-000000000001'
const MESSAGE_2 = '00000000-0000-4000-8000-000000000002'

describe('useChatStore — share sheet', () => {
  beforeEach(() => { setActivePinia(createPinia()); vi.clearAllMocks() })

  it('opens the sheet for the whole thread', () => {
    const chat = useChatStore()
    chat.conversationId = CONV
    chat.openShare()
    expect(chat.shareOpen).toBe(true)
    expect(chat.shareAnchorId).toBeNull()
  })

  it('carries the anchor when opened from one message ("share up to here")', () => {
    const chat = useChatStore()
    chat.conversationId = CONV
    chat.openShare(ANCHOR_MESSAGE)
    expect(chat.shareOpen).toBe(true)
    expect(chat.shareAnchorId).toBe(ANCHOR_MESSAGE)
  })

  it('refuses to open on a thread that was never saved', () => {
    const chat = useChatStore()
    chat.conversationId = null
    chat.openShare()
    expect(chat.shareOpen).toBe(false)
  })

  it('clears the anchor on close so the next open is not anchored by accident', () => {
    const chat = useChatStore()
    chat.conversationId = CONV
    chat.openShare(OTHER_ANCHOR)
    chat.closeShare()
    expect(chat.shareOpen).toBe(false)
    expect(chat.shareAnchorId).toBeNull()
  })
})

describe('useChatStore — message feedback', () => {
  beforeEach(() => { setActivePinia(createPinia()); vi.clearAllMocks() })

  const seed = (chat, extra = {}) => {
    chat.messages = [{ id: 'a1', role: 'assistant', content: 'answer', serverId: MESSAGE, feedback: null, ...extra }]
    return chat.messages[0]
  }

  it('POSTs the thumb against the message DB row', async () => {
    const chat = useChatStore()
    const m = seed(chat)
    await chat.setFeedback('a1', 'up')
    expect(m.feedback).toBe('up')
    expect(api.setMessageFeedback).toHaveBeenCalledWith(MESSAGE, { value: 'up', reasons: [], comment: '' })
  })

  it('clicking the active thumb again clears it (value null)', async () => {
    const chat = useChatStore()
    const m = seed(chat, { feedback: 'up' })
    await chat.setFeedback('a1', 'up')
    expect(m.feedback).toBeNull()
    expect(api.setMessageFeedback).toHaveBeenCalledWith(MESSAGE, { value: null, reasons: [], comment: '' })
  })

  it('sends reasons + comment from the thumbs-down sheet, and does NOT toggle off', async () => {
    const chat = useChatStore()
    const m = seed(chat, { feedback: 'down' })
    await chat.setFeedback('a1', 'down', { reasons: ['incorrect'], comment: 'made up a flag' })
    expect(m.feedback).toBe('down')       // detail submit must not clear the thumb
    expect(api.setMessageFeedback).toHaveBeenCalledWith(MESSAGE, {
      value: 'down', reasons: ['incorrect'], comment: 'made up a flag',
    })
  })

  it('re-sending "down" with no reasons would CLEAR the thumb — so the sheet must not send it', async () => {
    // Guards the interaction between the reason sheet and the toggle rule: the thumb is already
    // recorded when the sheet opens, so a no-op "Send feedback" that re-sent the same value would
    // be read as a toggle and silently wipe the rating the user just gave.
    const chat = useChatStore()
    const m = seed(chat, { feedback: 'down' })
    await chat.setFeedback('a1', 'down')                    // what an empty re-send would do
    expect(m.feedback).toBeNull()                            // ← proves the hazard is real
  })

  it('reverts the optimistic thumb when the write fails', async () => {
    api.setMessageFeedback.mockRejectedValueOnce(new Error('boom'))
    const chat = useChatStore()
    const m = seed(chat, { feedback: 'up' })
    await chat.setFeedback('a1', 'down')
    expect(m.feedback).toBe('up')         // a silently-unsaved thumb is worse than none
  })

  it('does not POST when the message has no DB row yet', async () => {
    const chat = useChatStore()
    seed(chat, { serverId: null })
    await chat.setFeedback('a1', 'up')
    expect(api.setMessageFeedback).not.toHaveBeenCalled()
  })

  it('flags forked messages as untrusted so the chat renders them with the strict markdown path', async () => {
    // Content copied in from someone else's shared conversation. Without this flag it would hit
    // the permissive renderer and `<img onerror=…>` would execute in THIS user's session.
    api.getConversation = vi.fn(() => Promise.resolve({
      data: {
        messages: [
          { id: MESSAGE_1, role: 'user', content: '<img src=x onerror=alert(1)>',
            model_info: { from_shared_conversation: 'tok', untrusted_content: true } },
          { id: MESSAGE_2, role: 'assistant', content: 'normal answer', model_info: {} },
        ],
      },
    }))
    const chat = useChatStore()
    chat._connect = vi.fn()
    chat._hydratePlanAnchors = vi.fn()
    await chat.openConversation(CONV)
    expect(chat.messages[0].untrusted).toBe(true)
    expect(chat.messages[1].untrusted).toBe(false)
  })

  it('adopts the DB pk from the message_saved event so thumbs become sendable', () => {
    const chat = useChatStore()
    chat.conversationId = CONV
    chat._beginAssistant()
    const cur = chat.messages[chat.messages.length - 1]
    expect(cur.serverId).toBeNull()
    // The answer is saved before it is told done: its frame names the row, which message_saved then binds.
    chat._onEvent({ type: 'assistant_message_complete', full_message: 'Done.', conversation_id: CONV,
                    saved_message_id: SAVED_MESSAGE })
    chat._onEvent({ type: 'message_saved', message_id: SAVED_MESSAGE, conversation_id: CONV })
    expect(cur.serverId).toBe(SAVED_MESSAGE)
  })
})
