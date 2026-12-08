// @vitest-environment jsdom
// The answer parts the main chat (ChatMessage) and the Let's Code chat share: the thumbs-down reasons sheet, the
// message editor, the stop-reason badge and the answer's sources and full text (answerMeta).
import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const get = vi.hoisted(() => vi.fn())
vi.mock('../../services/api', () => ({ default: { get } }))

import FeedbackReasons from './FeedbackReasons.vue'
import UserMessageEditor from './UserMessageEditor.vue'
import StopReasonBadge from './StopReasonBadge.vue'
import { panelCitations, hasFullAnswer, loadFullAnswer } from './answerMeta'
const CHAT = '00000000-0000-4000-8000-000000000007'

describe('FeedbackReasons', () => {
  it('sends the chosen reasons and the note; nothing chosen is a Skip (a second write would clear the thumb)', async () => {
    const w = mount(FeedbackReasons)
    await w.get('[data-test="fb-sheet"] button.fb-submit').trigger('click')
    expect(w.emitted('submit')).toBeUndefined()
    expect(w.emitted('skip')).toHaveLength(1)
    const chips = w.findAll('.fb-chip')
    expect(chips.map((c) => c.text())).toContain('Not factually correct')
    await chips[0].trigger('click')
    expect(chips[0].attributes('aria-pressed')).toBe('true')
    await w.get('textarea').setValue('  wrong file  ')
    await w.get('button.fb-submit').trigger('click')
    expect(w.emitted('submit')).toEqual([[{ reasons: ['incorrect'], comment: 'wrong file' }]])
  })
})

describe('UserMessageEditor', () => {
  it('starts with the message, Enter saves the new words, Esc cancels, empty cannot be saved', async () => {
    const w = mount(UserMessageEditor, { props: { initial: 'old words' }, attachTo: document.body })
    const ta = w.get('textarea')
    expect(ta.element.value).toBe('old words')
    await ta.setValue('')
    expect(w.get('button.ue-save').attributes('disabled')).toBeDefined()
    await ta.setValue('new words')
    await ta.trigger('keydown', { key: 'Enter' })
    expect(w.emitted('save')).toEqual([['new words']])
    await ta.trigger('keydown', { key: 'Escape' })
    expect(w.emitted('cancel')).toHaveLength(1)
    w.unmount()
  })
})

describe('StopReasonBadge', () => {
  it('says why a run ended, and nothing for a clean high-confidence end', () => {
    expect(mount(StopReasonBadge, { props: { stopReason: 'max_iterations', confidence: 'low' } })
      .find('[data-test="stop-badge"]').exists()).toBe(true)
    expect(mount(StopReasonBadge, { props: { stopReason: '', confidence: 'high' } })
      .find('[data-test="stop-badge"]').exists()).toBe(false)
  })
})

describe('answerMeta', () => {
  it('the sources are the cited set when the answer basis has one, else every citation', () => {
    expect(panelCitations({ citations: [{ id: 1 }, { id: 2 }], answerBasis: { citations: [{ id: 2 }] } })).toEqual([{ id: 2 }])
    expect(panelCitations({ citations: [{ id: 1 }] })).toEqual([{ id: 1 }])
    expect(panelCitations({})).toEqual([])
  })

  it('a finished long answer loads its whole text; a failure says why in words', async () => {
    const m = { status: 'done', isLongResponse: true, longAnswerRef: 'r1', conversationId: CHAT }
    expect(hasFullAnswer(m)).toBe(true)
    expect(hasFullAnswer({ ...m, status: 'streaming' })).toBe(false)
    get.mockResolvedValueOnce({ data: { content: 'the whole answer' } })
    await expect(loadFullAnswer(m)).resolves.toBe('the whole answer')
    expect(get).toHaveBeenCalledWith(`/conversations/${CHAT}/long-answer/`, { params: { ref: 'r1' } })
    get.mockRejectedValueOnce({ response: { data: { error: 'Gone' } } })
    await expect(loadFullAnswer(m)).rejects.toThrow('Gone')
    get.mockResolvedValueOnce({ data: { content: '' } })
    await expect(loadFullAnswer(m)).rejects.toThrow('Full answer is empty.')
    await flushPromises()
  })
})
