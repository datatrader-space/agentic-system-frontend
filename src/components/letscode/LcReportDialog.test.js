// @vitest-environment jsdom
// "Report a problem" and "Send feedback" from a Let's Code chat (ADM-1482): the details the server reads from the chat
// are shown before Send; the conversation goes only when "Include this conversation" is ticked, and can be read here
// first; the page sends the chat's id, never the conversation itself; a refusal is said in words.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/services/api', () => ({ default: api }))
const confirm = vi.hoisted(() => vi.fn(() => Promise.resolve(false)))
vi.mock('@/composables/useConfirm', () => ({ confirm }))

import LcReportDialog from './LcReportDialog.vue'

const DETAILS = {
  host: "aadml.com Let's Code", project: 'shop', working_copy: 'shared', branch: 'main', chat_id: 61,
  chat_public_id: null, messages: 3, model_id: null, error_code: 'turn_failed', error_message: 'The provider refused.',
  request_id: null, steps: [{ tool: 'CODE_READ_FILE', ok: true }, { tool: 'CODE_RUN', ok: false }], time: '2026-12-07T10:00:00Z',
}
const TRANSCRIPT = { records: [{ role: 'user', text: 'Fix the cart' }, { role: 'tool', name: 'CODE_RUN', status: 'failed' },
                               { role: 'error', code: 'turn_failed', text: 'The provider refused.' }], omitted: 0 }

let w
async function open(props = {}) {
  w = mount(LcReportDialog, { props: { open: true, kind: 'bug', conversationId: 61, title: 'Fix the cart', ...props },
                              attachTo: document.body, global: { stubs: { Icon: true } } })
  await flushPromises()
}
const $ = (sel) => document.querySelector(sel)
async function type(sel, value) { const el = $(sel); el.value = value; el.dispatchEvent(new Event('input')); await flushPromises() }
async function click(sel) { $(sel).click(); await flushPromises() }

beforeEach(() => {
  vi.clearAllMocks()
  api.get.mockImplementation((_url, cfg) => Promise.resolve({ data: { details: DETAILS, transcript: cfg?.params?.conversation ? TRANSCRIPT : null } }))
  api.post.mockResolvedValue({ data: { report_id: '0c5c4d4e-1d2b-4c71-9a35-6c2f0e7a4412', reference: 'RPT-7KQ2M9XD' } })
})
afterEach(() => { w?.unmount(); document.body.innerHTML = ''; document.documentElement.style.overflow = '' })

describe('the report form', () => {
  it('shows every detail that is sent, with the words typed after the command', async () => {
    await open({ args: 'the diff is empty', model: 'coder-large' })
    expect(api.get).toHaveBeenCalledWith('/lets-code/conversations/61/report/')
    expect($('[data-test="lc-report-text"]').value).toBe('the diff is empty')
    const shown = $('[data-test="lc-report-details"]').textContent
    for (const part of ['shop', 'main (the shared copy)', 'Fix the cart (61)', 'coder-large', 'turn_failed: The provider refused.',
      'when you press Send']) expect(shown).toContain(part)
    expect($('[data-test="lc-report-steps"]').textContent).toContain('CODE_RUN failed')
    expect($('[data-test="lc-report-include"]').checked).toBe(false)
    expect(document.activeElement).toBe($('[data-test="lc-report-text"]'))
  })

  it('sends the chat id and the choice, never the conversation; then says the number', async () => {
    await open({ error: { code: 'provider_refused', message: 'Refused', requestId: 'req_1' }, model: 'coder-large' })
    expect($('[data-test="lc-report-details"]').textContent).toContain('provider_refused: Refused')
    await type('[data-test="lc-report-text"]', '  The cart broke  ')
    $('[data-test="lc-report-include"]').click(); await flushPromises()
    await click('[data-test="lc-report-send"]')
    expect(api.post).toHaveBeenCalledWith('/lets-code/conversations/61/report/', {
      description: 'The cart broke', kind: 'bug', include_conversation: true,
      error: { code: 'provider_refused', message: 'Refused', request_id: 'req_1' }, model: 'coder-large' })
    expect(JSON.stringify(api.post.mock.calls[0][1])).not.toContain('records')
    expect($('[data-test="lc-report-sent"]').textContent).toContain('Report RPT-7KQ2M9XD sent')
  })

  it('the conversation that goes can be read here first', async () => {
    await open()
    $('[data-test="lc-report-include"]').click(); await flushPromises()
    await click('[data-test="lc-report-preview"]')
    expect(api.get).toHaveBeenLastCalledWith('/lets-code/conversations/61/report/', { params: { conversation: 1 } })
    const rows = [...document.querySelectorAll('[data-test="lc-report-records"] li')]
      .map((li) => [...li.children].map((c) => c.textContent.trim()).join(' '))
    expect(rows).toEqual(['You Fix the cart', 'Tool CODE_RUN · failed', 'Error turn_failed: The provider refused.'])
  })

  it('feedback says so; an empty report is not sent; a refusal is said in words', async () => {
    await open({ kind: 'feedback' })
    expect($('h2').textContent).toBe('Send feedback')
    await click('[data-test="lc-report-send"]')
    expect(api.post).not.toHaveBeenCalled()
    expect($('[data-test="lc-report-text"]').getAttribute('aria-invalid')).toBe('true')
    api.post.mockRejectedValueOnce({ response: { status: 429, data: { error: 'Too many requests. Wait a moment and try again.', code: 'rate_limited' } } })
    await type('[data-test="lc-report-text"]', 'More themes')
    await click('[data-test="lc-report-send"]')
    expect(api.post.mock.calls[0][1]).toMatchObject({ kind: 'feedback', include_conversation: false })
    expect($('[data-test="lc-report-error"]').textContent).toContain('Too many requests')
  })

  it('Escape and Cancel close it', async () => {
    await open()
    $('[data-test="lc-report"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    expect(w.emitted('update:open')).toEqual([[false]])
    await click('[data-test="lc-report-cancel"]')
    expect(w.emitted('update:open').length).toBe(2)
    expect(confirm).not.toHaveBeenCalled()
  })

  it('words typed and not sent are asked about before they are thrown away', async () => {
    await open()
    await type('[data-test="lc-report-text"]', 'half a report')
    await click('[data-test="lc-report-cancel"]')
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(w.emitted('update:open')).toBeUndefined()          // kept: the person chose not to discard
    confirm.mockResolvedValueOnce(true)
    await click('[data-test="lc-report-cancel"]')
    expect(w.emitted('update:open')).toEqual([[false]])
  })
})
