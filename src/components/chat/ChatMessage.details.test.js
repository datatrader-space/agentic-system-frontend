// @vitest-environment jsdom
// An answer's details in a narrow panel (the Workflow Builder's AI panel, ADM-1471): the memories it used and its tokens
// and cost are folded under one "Details" line (`foldDetails`), opened on a click. Elsewhere they show as always.
import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import ChatMessage from './ChatMessage.vue'

const ANSWER = {
  id: 'a1', role: 'assistant', status: 'complete', content: 'I added the Slack step.', toolCalls: [], planArtifacts: [],
  memories: [{ ref: 'm1', kind: 'fact', text: 'The team uses #ops for alerts', via: 'given' }],
  usage: { prompt_tokens: 3200, completion_tokens: 1000, total_tokens: 4200, cost_usd: 0.012 },
}
const mountIt = (message, props = {}) => mount(ChatMessage, {
  props: { message, ...props },
  attachTo: document.body,
  global: { stubs: { SourcesList: true, ProvenanceFooter: true, MediaThumb: true } },
})

describe('ChatMessage — folded details', () => {
  beforeEach(() => { setActivePinia(createPinia()) })

  it('folds the memories used and the tokens under "Details", opened and closed on a click', async () => {
    const w = mountIt(ANSWER, { foldDetails: true })
    const toggle = w.get('[data-test="msg-details-toggle"]')
    const details = w.get('[data-test="msg-details"]')
    expect(toggle.text()).toBe('Details')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(toggle.attributes('aria-controls')).toBe(details.attributes('id'))
    expect(details.isVisible()).toBe(false)
    expect(details.find('[data-test="memory-chips"]').exists()).toBe(true)
    expect(details.text()).toContain('4.2k tokens')
    expect(w.text()).toContain('I added the Slack step.')

    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(details.isVisible()).toBe(true)
    await toggle.trigger('click')
    expect(details.isVisible()).toBe(false)
  })

  it('offers no "Details" when there are none, or while the answer is still being written', () => {
    expect(mountIt({ ...ANSWER, memories: [], usage: null }, { foldDetails: true }).find('[data-test="msg-details-toggle"]').exists()).toBe(false)
    expect(mountIt({ ...ANSWER, status: 'streaming' }, { foldDetails: true }).find('[data-test="msg-details-toggle"]').exists()).toBe(false)
  })

  it('without foldDetails the details show as always, with no toggle', () => {
    const w = mountIt(ANSWER)
    expect(w.find('[data-test="msg-details-toggle"]').exists()).toBe(false)
    expect(w.get('[data-test="msg-details"]').isVisible()).toBe(true)
    expect(w.find('[data-test="memory-chips"]').exists()).toBe(true)
  })
})
