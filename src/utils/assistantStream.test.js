import { describe, it, expect } from 'vitest'
import { applyAssistantWsEvent, turnsFromMessages } from './assistantStream'

const blank = () => ({ answer: '', sources: [] })
const CONVERSATION = '00000000-0000-4000-8000-000000000042'   // a chat is named by its UUID (ADM-1452)

describe('applyAssistantWsEvent — the chat engine protocol', () => {
  it('streams text via chunks and completes', () => {
    const p = blank()
    const c = applyAssistantWsEvent(p, { type: 'conversation_created', conversation_id: CONVERSATION })
    expect(c.convId).toBe(CONVERSATION)
    applyAssistantWsEvent(p, { type: 'assistant_message_chunk', chunk: 'Open ' })
    applyAssistantWsEvent(p, { type: 'assistant_message_chunk', chunk: 'Connectors.' })
    expect(p.answer).toBe('Open Connectors.')
    const r = applyAssistantWsEvent(p, { type: 'assistant_message_complete', full_message: 'Open Connectors and click Connect.' })
    expect(p.answer).toBe('Open Connectors and click Connect.')
    expect(r.done).toBe(true)
  })

  it('renders citations from assistant_message_complete', () => {
    const p = blank()
    applyAssistantWsEvent(p, { type: 'assistant_message_complete', full_message: 'x', citations: [
      { n: 1, title: 'Connect GitHub', section: 'Connect GitHub', url: '/dashboard/help-center/article/connect-github#connect-github' },
    ] })
    expect(p.sources).toEqual([{
      n: 1, content_title: 'Connect GitHub', section_heading: 'Connect GitHub',
      url: '/dashboard/help-center/article/connect-github#connect-github',
    }])
  })

  it('the removed Help Assistant protocol does nothing any more', () => {
    const p = blank()
    for (const ev of [
      { type: 'assistant_delta', delta: 'old' },
      { type: 'citations', sources: [{ content_title: 'A', url: '/a' }] },
      { type: 'no_answer', fallback_message: 'old' },
      { type: 'suggested_actions', actions: [{ label: 'old' }] },
    ]) {
      expect(applyAssistantWsEvent(p, ev)).toEqual({ done: false, error: null, convId: null })
    }
    expect(applyAssistantWsEvent(p, { type: 'assistant_done' }).done).toBe(false)
    expect(p).toEqual(blank())
  })

  it('ignores engine noise (tool_call / reasoning_delta / ping)', () => {
    const p = blank()
    for (const t of ['tool_call', 'reasoning_delta', 'auto_status', 'ping']) {
      const r = applyAssistantWsEvent(p, { type: t, chunk: 'nope' })
      expect(r.done).toBe(false)
    }
    expect(p.answer).toBe('')
  })

  it('surfaces errors', () => {
    expect(applyAssistantWsEvent(blank(), { type: 'error', error: 'boom' }).error).toBe('boom')
  })
})

describe('turnsFromMessages', () => {
  it('rebuilds the panel from a saved conversation, each answer with its own sources', () => {
    expect(turnsFromMessages([
      { role: 'user', content: 'Q?' },
      { role: 'assistant', content: 'A [3].', model_info: { citations: [{ n: 3, title: 'T', section: 'S', url: '/u' }] } },
      { role: 'assistant', content: 'No sources.', model_info: {} },
      { role: 'assistant', content: '   ' },
      { role: 'tool', content: 'internal' },
    ])).toEqual([
      { role: 'user', content: 'Q?' },
      { role: 'assistant', payload: { answer: 'A [3].', sources: [{ n: 3, content_title: 'T', section_heading: 'S', url: '/u' }] } },
      { role: 'assistant', payload: { answer: 'No sources.', sources: [] } },
    ])
  })
})
