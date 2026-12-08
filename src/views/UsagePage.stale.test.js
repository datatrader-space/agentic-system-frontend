// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const api = vi.hoisted(() => ({ get: vi.fn(), getAgentPicker: vi.fn(), getConversations: vi.fn(), getLlmCostByConversation: vi.fn() }))
vi.mock('../services/api', () => ({ default: api, isAbortError: () => false }))

import UsagePage from './UsagePage.vue'

const STALE_REQUEST = '00000000-0000-4000-8000-000000000001'
const NEWEST_REQUEST = '00000000-0000-4000-8000-000000000002'
const CONV = '00000000-0000-4000-8000-000000000041'
const UNTITLED_CONV = '00000000-0000-4000-8000-000000000042'

let wrapper
beforeEach(() => vi.clearAllMocks())
afterEach(() => wrapper?.unmount())

describe('UsagePage — filters', () => {
  it('does not wait for the agent walk, and applies only the newest filter answer', async () => {
    api.getAgentPicker.mockReturnValue(new Promise(() => {}))   // never answers
    const requests = []
    api.get.mockImplementation((url, cfg) => {
      if (url !== '/llm/requests/') return Promise.resolve({ data: {} })
      return new Promise((resolve) => requests.push({ cfg, resolve }))
    })
    wrapper = mount(UsagePage, { global: { stubs: { Icon: true, PageLoader: true } } })
    await flushPromises()
    expect(requests.length).toBe(1)               // the data load started without the agent list

    // Change the period while the first load is still out: the first is aborted and its answer dropped.
    await wrapper.findAll('select')[1].setValue(30)
    await flushPromises()
    expect(requests.length).toBe(2)
    expect(requests[0].cfg.signal.aborted).toBe(true)
    expect(requests[1].cfg.params.days).toBe(30)

    requests[1].resolve({ data: { results: [{ id: NEWEST_REQUEST, model: 'model-newest', status: 'success' }], count: 1 } })
    await flushPromises()
    requests[0].resolve({ data: { results: [{ id: STALE_REQUEST, model: 'model-stale', status: 'success' }], count: 1 } })
    await flushPromises()
    expect(wrapper.text()).toContain('model-newest')
    expect(wrapper.text()).not.toContain('model-stale')
  })
})

describe('UsagePage — Cost Breakdown', () => {
  it('names each conversation by its title only, and asks for the one picked by its UUID (ADM-1452)', async () => {
    api.getAgentPicker.mockResolvedValue({ data: [] })
    api.get.mockResolvedValue({ data: {} })
    api.getConversations.mockResolvedValue({ data: { results: [{ id: CONV, title: 'Price list' }, { id: UNTITLED_CONV, title: '' }] } })
    api.getLlmCostByConversation.mockResolvedValue({ data: null })
    wrapper = mount(UsagePage, { global: { stubs: { Icon: true, PageLoader: true } } })
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Cost Breakdown').trigger('click')
    await flushPromises()
    const select = wrapper.find('.log-filters select')
    expect(select.findAll('option').map((o) => o.text())).toEqual(['Select a conversation…', 'Price list', 'Untitled'])
    expect(select.text()).not.toContain('#')
    await select.setValue(CONV)
    await flushPromises()
    expect(api.getLlmCostByConversation).toHaveBeenCalledWith(expect.objectContaining({ conversation_id: CONV }))
  })
})
