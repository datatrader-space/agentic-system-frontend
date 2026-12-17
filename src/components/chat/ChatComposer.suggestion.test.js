// @vitest-environment jsdom
// The suggested next message in the web chat's composer (ADM-1565, as Claude Code): faint in the EMPTY box after a
// reply, Tab puts it in the box without sending, typing drops it, Enter on the empty box sends nothing, and Tab with no
// suggestion is left alone. The cache clock sits beside the context ring.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

vi.mock('../../composables/useNotify', () => ({
  notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))
vi.mock('../../composables/useVoiceInput', () => ({
  useVoiceInput: () => ({
    supported: false, enabled: { value: false }, disabledMessage: { value: '' },
    state: { value: 'idle' }, elapsed: { value: 0 }, maxSeconds: { value: 120 }, info: { value: null },
    recording: { value: false }, transcribing: { value: false },
    toggle: vi.fn(), start: vi.fn(), stop: vi.fn(), cancel: vi.fn(),
    explainDisabled: vi.fn(), refresh: vi.fn(),
  }),
}))

import ChatComposer from './ChatComposer.vue'
import { useChatStore } from '../../stores/useChatStore'

const AGENT = '00000000-0000-4000-8000-000000000007'
const CONV = '00000000-0000-4000-8000-000000000041'
const OTHER_CONV = '00000000-0000-4000-8000-000000000099'
const ANSWER = '00000000-0000-4000-8000-000000000005'
const TEXT = 'Now add a test for it'

const stubs = {
  AgentModePicker: { template: '<div />' },
  AgentModelPicker: { template: '<div />' },
  AgentSwitcher: { template: '<div />' },
  AddDocumentUrl: { template: '<div />' },
  TurnModeSwitch: { template: '<div />' },
  VoiceNoteMic: { template: '<div />' },
}

let chat
const mountC = (props = {}) =>
  mount(ChatComposer, { props: { agentId: AGENT, conversationId: CONV, ...props }, global: { stubs }, attachTo: document.body })

function suggest(conversationId = CONV) {
  chat._onEvent({ type: 'next_message_suggestion', conversation_id: conversationId, message_id: ANSWER, text: TEXT })
}

beforeEach(() => {
  setActivePinia(createPinia())
  chat = useChatStore()
  chat.conversationId = CONV
  chat.messages = [{ id: 'a1', role: 'assistant', content: 'Fixed.', status: 'done', serverId: ANSWER }]
})
afterEach(() => { document.body.innerHTML = '' })

describe('the suggested next message in the composer', () => {
  it('a suggestion frame shows faint text with a Tab hint, described to a screen reader', async () => {
    const w = mountC()
    expect(w.find('[data-test="composer-suggestion"]').exists()).toBe(false)
    suggest()
    await w.vm.$nextTick()
    const ghost = w.get('[data-test="composer-suggestion"]')
    expect(ghost.text()).toContain(TEXT)
    expect(ghost.text()).toContain('Tab')
    expect(ghost.attributes('aria-hidden')).toBe('true')
    const box = w.get('textarea')
    expect(box.attributes('placeholder')).toBe('')
    const described = document.getElementById(box.attributes('aria-describedby'))
    expect(described.textContent).toContain(`Suggested message: ${TEXT}`)
    w.unmount()
  })

  it('a screen reader hears the suggestion with ONE end mark: never ".." or "?."', async () => {
    const w = mountC()
    const read = () => document.getElementById(w.get('textarea').attributes('aria-describedby')).textContent
    for (const [text, heard] of [
      ['Now add a test for it', 'Now add a test for it. Press Tab'],
      ['Run the tests again.', 'Run the tests again. Press Tab'],
      ['Can you explain the diff?', 'Can you explain the diff? Press Tab'],
    ]) {
      chat._onEvent({ type: 'next_message_suggestion', conversation_id: CONV, message_id: ANSWER, text })
      await w.vm.$nextTick()
      expect(read()).toContain(heard)
      expect(read()).not.toMatch(/\.\.|\?\./)
    }
    w.unmount()
  })

  it('Tab puts it in the box and sends nothing', async () => {
    const w = mountC()
    suggest()
    await w.vm.$nextTick()
    const box = w.get('textarea')
    await box.trigger('keydown', { key: 'Tab' })
    expect(box.element.value).toBe(TEXT)
    expect(w.emitted('send')).toBeUndefined()
    expect(chat.nextSuggestion).toBeNull()
    expect(w.find('[data-test="composer-suggestion"]').exists()).toBe(false)
    w.unmount()
  })

  it('typing drops it', async () => {
    const w = mountC()
    suggest()
    await w.vm.$nextTick()
    await w.get('textarea').setValue('W')
    expect(chat.nextSuggestion).toBeNull()
    expect(w.find('[data-test="composer-suggestion"]').exists()).toBe(false)
    await w.get('textarea').setValue('')
    expect(w.find('[data-test="composer-suggestion"]').exists()).toBe(false)
    w.unmount()
  })

  it('Enter on the empty box does not send the suggestion', async () => {
    const w = mountC()
    suggest()
    await w.vm.$nextTick()
    await w.get('textarea').trigger('keydown', { key: 'Enter' })
    expect(w.emitted('send')).toBeUndefined()
    expect(w.get('textarea').element.value).toBe('')
    w.unmount()
  })

  it('Tab without a suggestion keeps its usual behaviour (the browser moves the focus)', async () => {
    const w = mountC()
    const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    w.get('textarea').element.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(false)
    expect(w.get('textarea').element.value).toBe('')
    w.unmount()
  })

  it('a suggestion for another conversation is never shown', async () => {
    const w = mountC()
    suggest(OTHER_CONV)
    await w.vm.$nextTick()
    expect(w.find('[data-test="composer-suggestion"]').exists()).toBe(false)
    w.unmount()
  })

  it('shows the cache clock beside the ring when the expiry is known', async () => {
    const w = mountC()
    expect(w.find('[data-test="cache-clock"]').exists()).toBe(false)
    chat.cacheExpiresAt = new Date(Date.now() + 30 * 60000 + 5000).toISOString()
    await w.vm.$nextTick()
    expect(w.get('[data-test="cache-clock-text"]').text()).toBe('30m')
    w.unmount()
  })
})
