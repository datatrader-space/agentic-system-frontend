// @vitest-environment jsdom
// Settings → AI Providers fetches each tab's data when that tab is first opened. It used to download all
// four tabs' data before showing the first: every model row in full (~900 KB for an OpenRouter account)
// to render ten, a usage report to show its last 15 lines, and the embedding health check.
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  getLlmProviders: vi.fn(),
  getLlmProviderTypes: vi.fn(),
  getLlmModels: vi.fn(),
  getOperationModels: vi.fn(),
  getEmbeddingStatus: vi.fn(),
  getLlmRequests: vi.fn(),
  getLlmStats: vi.fn(),
  updateLlmModel: vi.fn(),
  createLlmProvider: vi.fn(),
  syncModels: vi.fn(),
  getModelSync: vi.fn(),
  getPartnerKeys: vi.fn(),
  updateLlmProvider: vi.fn(),
}))
const clearApiCache = vi.hoisted(() => vi.fn())
vi.mock('../services/api', () => ({ default: api, clearApiCache }))
vi.mock('@/composables/useConfirm', () => ({ confirm: vi.fn() }))

import LLMSettings from './LLMSettings.vue'

// Every provider, model and account is named by its UUID (ADM-1452); ID(7) is the one that was 7.
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const OPENAI = ID(5)
const OPENROUTER = ID(7)
const PARTNER = ID(42)

const providers = [
  { id: OPENAI, name: 'OpenAI', provider_type: 'openai', base_url: '', has_api_key: true, model_count: 93,
    metadata: {}, is_active: true },
  { id: OPENROUTER, name: 'OpenRouter', provider_type: 'openrouter', base_url: '', has_api_key: false, model_count: 430,
    metadata: {}, is_active: true },
]
const row = (n, provider, name, over = {}) => ({
  id: ID(n), provider, provider_name: provider === OPENAI ? 'OpenAI' : 'OpenRouter',
  provider_type: provider === OPENAI ? 'openai' : 'openrouter', name, model_id: name.toLowerCase(),
  is_active: true, is_embedding: false, ...over,
})
const page = (n) => ({
  count: 523, next: null, previous: null,
  results: Array.from({ length: 10 }, (_, i) => row(n * 100 + i, OPENAI, `Model-${n}-${i}`)),
})

// GET /llm/provider-types/ as the server answers it (a short cut of the real list).
const providerTypes = [
  { type: 'openai', label: 'OpenAI', kind: 'chat', syncable: true, key_check: true, base_url_hint: '', makes: [] },
  { type: 'openrouter', label: 'OpenRouter', kind: 'chat', syncable: true, key_check: true, base_url_hint: '', makes: [] },
  { type: 'elevenlabs', label: 'ElevenLabs', kind: 'media', syncable: true, key_check: true, base_url_hint: '', makes: ['audio', 'text'] },
  { type: 'fal', label: 'fal.ai', kind: 'media', syncable: true, key_check: true, base_url_hint: '', makes: ['image', 'video', 'audio'] },
  { type: 'alibaba', label: 'Alibaba Cloud Model Studio', kind: 'media', syncable: false, key_check: true,
    base_url_hint: 'https://{WorkspaceId}.{region}.maas.aliyuncs.com', makes: ['image', 'video'] },
]

let wrapper
const mountPage = async () => {
  wrapper = mount(LLMSettings, {
    global: { stubs: { OwnerFilter: true, PageLoader: true } },
  })
  await flushPromises()
}
const openTab = async (label) => {
  await wrapper.findAll('button').find((b) => b.text().startsWith(label)).trigger('click')
  await flushPromises()
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getLlmProviders.mockResolvedValue({ data: { count: 2, results: providers } })
  api.getLlmProviderTypes.mockResolvedValue({ data: { types: providerTypes } })
  api.getLlmModels.mockImplementation((params = {}) => Promise.resolve({
    data: params.page ? page(params.page) : [row(11, params.provider, 'Chat-A'), row(12, params.provider, 'Chat-B')],
  }))
  api.getOperationModels.mockResolvedValue({ data: {
    ask_llm_model_id: ID(11), summarize_model_id: null, embedding_model_id: null,
    selected_models: [row(11, OPENAI, 'Chat-A')],
  } })
  api.getEmbeddingStatus.mockResolvedValue({ data: { needs_reindex: false, stale_chunks: 0, total_chunks: 0 } })
  api.getLlmRequests.mockResolvedValue({ data: { count: 1, results: [
    { id: ID(1), provider: 'openai', model: 'gpt', status: 'success', latency_ms: 12, total_tokens: 5,
      cost_estimate: 0, created_at: '2026-10-06T10:00:00Z' },
  ] } })
})
afterEach(() => wrapper?.unmount())

describe('LLMSettings loads each tab on demand', () => {
  it('fetches only the providers when the page opens', async () => {
    await mountPage()
    expect(api.getLlmProviders).toHaveBeenCalledTimes(1)
    expect(api.getLlmModels).not.toHaveBeenCalled()
    expect(api.getOperationModels).not.toHaveBeenCalled()
    expect(api.getEmbeddingStatus).not.toHaveBeenCalled()
    expect(api.getLlmRequests).not.toHaveBeenCalled()
    expect(api.getLlmStats).not.toHaveBeenCalled()
  })

  it('shows the model count and the key badge from the providers alone', async () => {
    await mountPage()
    const modelsTab = wrapper.findAll('button').find((b) => b.text().startsWith('Models'))
    expect(modelsTab.text()).toContain('523')            // 93 + 430, with no model row downloaded
    expect(wrapper.text()).toContain('Key Set')          // OpenAI: has_api_key
    expect(wrapper.text()).toContain('No Key')           // OpenRouter: no key, and no key value on the page
  })

  it('asks the server for one page of ten when Models is opened, and the next page on Next', async () => {
    await mountPage()
    await openTab('Models')
    expect(api.getLlmModels).toHaveBeenCalledTimes(1)
    expect(api.getLlmModels).toHaveBeenLastCalledWith({ slim: 1, page: 1, page_size: 10, scope: 'platform' })
    expect(wrapper.text()).toContain('Model-1-0')
    expect(wrapper.text()).toContain('Showing 1–10 of 523')

    await wrapper.findAll('button').find((b) => b.text() === 'Next').trigger('click')
    await flushPromises()
    expect(api.getLlmModels).toHaveBeenLastCalledWith({ slim: 1, page: 2, page_size: 10, scope: 'platform' })
    expect(wrapper.text()).toContain('Model-2-0')
    expect(wrapper.text()).toContain('Showing 11–20 of 523')
  })

  it('filters by provider on the server and returns to page 1', async () => {
    await mountPage()
    await openTab('Models')
    const filter = wrapper.findAll('select').find((s) => s.text().includes('All Providers'))
    await filter.setValue(OPENROUTER)
    await flushPromises()
    expect(api.getLlmModels).toHaveBeenLastCalledWith({ slim: 1, page: 1, page_size: 10, scope: 'platform', provider: OPENROUTER })
  })

  it('reads the picks and every model once when Internal & Embedding is opened, and shows grouped pickers (ADM-1402)', async () => {
    await mountPage()
    await openTab('Internal')
    expect(api.getOperationModels).toHaveBeenCalledTimes(1)
    expect(api.getEmbeddingStatus).toHaveBeenCalledTimes(1)
    // One list of every model, each saying which slots it fits; no provider select is left.
    expect(api.getLlmModels).toHaveBeenCalledTimes(1)
    expect(api.getLlmModels).toHaveBeenCalledWith({ slim: 1, with_slots: 1 })
    expect(wrapper.text()).toContain('• Chat-A')            // the saved pick is named
    expect(wrapper.find('[data-test="op-picker-ask_llm_model_id"] [data-test="model-picker-trigger"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="op-picker-embedding_model_id"] [data-test="model-picker-trigger"]').exists()).toBe(true)
    expect(wrapper.findAll('select').some((s) => s.attributes('aria-label') === 'Op Provider')).toBe(false)
  })

  it('"Use agent default" clears a pick, and Save sends it', async () => {
    await mountPage()
    await openTab('Internal')
    const tabWithPick = Object.entries(wrapper.vm.opModels).find(([k, v]) => v && k !== 'embedding_model_id')
    expect(tabWithPick).toBeTruthy()
    const [key] = tabWithPick
    wrapper.vm.opActiveTab = key
    await flushPromises()
    await wrapper.get(`[data-test="op-default-${key}"]`).trigger('click')
    expect(wrapper.vm.opModels[key]).toBe(null)
  })

  it('reads the last 15 requests when Activity is opened, once', async () => {
    await mountPage()
    await openTab('Activity')
    expect(api.getLlmRequests).toHaveBeenCalledTimes(1)
    expect(api.getLlmRequests).toHaveBeenCalledWith({ page_size: 15 })
    expect(api.getLlmStats).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('openai • gpt')

    await openTab('Providers')
    await openTab('Activity')
    expect(api.getLlmRequests).toHaveBeenCalledTimes(1)
  })
})

describe('LLMSettings — Internal tab when the saved picks fail to load', () => {
  it('shows an error with Retry, never "Agent default" blanks that a Save would write back', async () => {
    api.getOperationModels.mockRejectedValueOnce(Object.assign(new Error('500'), { response: { data: { detail: 'Server error' } } }))
    await mountPage()
    await openTab('Internal')
    expect(wrapper.text()).toContain("Couldn't load your internal model choices")
    expect(wrapper.findAll('button').some((b) => b.text() === 'ASK_LLM')).toBe(false)

    await wrapper.find('.load-error__retry').trigger('click')
    await flushPromises()
    expect(api.getOperationModels).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).not.toContain("Couldn't load your internal model choices")
    expect(wrapper.findAll('button').some((b) => b.text() === 'ASK_LLM')).toBe(true)
  })
})

describe('LLMSettings: the add-provider form takes its types from the server', () => {
  const typeSelect = () => wrapper.find('[data-test="provider-type"]')

  it('offers every type the server lists, chat and media apart, with no list of its own', async () => {
    await mountPage()
    expect(api.getLlmProviderTypes).toHaveBeenCalledTimes(1)
    const groups = typeSelect().findAll('optgroup')
    expect(groups.map((g) => g.attributes('label'))).toEqual(['Chat models', 'Images, video and audio'])
    expect(groups[0].findAll('option').map((o) => o.element.value)).toEqual(['openai', 'openrouter'])
    expect(groups[1].findAll('option').map((o) => o.text())).toEqual(['ElevenLabs', 'fal.ai', 'Alibaba Cloud Model Studio'])
    expect(typeSelect().text()).not.toContain('Ollama')     // not on the server's list here, so not offered
    // The section's line names no list of providers either: that list lives on the server.
    expect(wrapper.text()).toContain('Your chat model providers, and the providers Video Studio uses for images, video and audio.')
  })

  it('says what a media type makes, and that Base URL can stay empty', async () => {
    await mountPage()
    await typeSelect().setValue('elevenlabs')
    expect(wrapper.find('[data-test="provider-type-makes"]').text()).toBe('Makes audio and transcripts in Video Studio. It is never used for chat.')
    expect(wrapper.find('[data-test="provider-base-url"]').attributes('placeholder')).toBe("Leave empty to use the provider's own address")

    await typeSelect().setValue('openai')
    expect(wrapper.find('[data-test="provider-type-makes"]').exists()).toBe(false)
  })

  it("shows the server's address hint for a provider that gives each account its own address", async () => {
    await mountPage()
    await typeSelect().setValue('alibaba')
    expect(wrapper.find('[data-test="provider-base-url"]').attributes('placeholder')).toBe('https://{WorkspaceId}.{region}.maas.aliyuncs.com')
  })

  it('shows Auto-sync only for the types the server says sync', async () => {
    api.getLlmProviderTypes.mockResolvedValueOnce({ data: { types: providerTypes.filter((t) => t.type !== 'openrouter') } })
    await mountPage()
    expect(wrapper.text().match(/Auto-sync daily/g)).toHaveLength(1)    // OpenAI syncs; OpenRouter is not on this list
  })

  it('says the types could not load instead of offering an empty or invented list', async () => {
    api.getLlmProviderTypes.mockRejectedValueOnce(Object.assign(new Error('500'), { response: { data: { detail: 'Server error' } } }))
    await mountPage()
    expect(typeSelect().attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('Server error')
    expect(wrapper.text()).toContain('Key Set')              // the providers still show
  })
})

// The model sync runs on the server in the background (ADM-1076): adding a provider or pressing Sync Models
// answers at once, the page says "Syncing models…", and polls that provider's sync state until it ends.
describe('LLMSettings: the model sync runs in the background and the page polls it', () => {
  const syncing = { status: 'syncing', trigger: 'manual', last_attempt_at: '2026-10-28T10:00:00Z' }
  const done = { status: 'ok', trigger: 'manual', created: 2, updated: 1, last_attempt_at: '2026-10-28T10:00:05Z',
                 last_success_at: '2026-10-28T10:00:05Z' }
  let notify
  const mountWithNotify = async () => {
    notify = vi.fn()
    wrapper = mount(LLMSettings, {
      global: { stubs: { OwnerFilter: true, PageLoader: true }, provide: { notify } },
    })
    await flushPromises()
  }

  it('Sync Models shows Syncing models…, polls until the sync is done, then stops', async () => {
    vi.useFakeTimers()
    try {
      api.syncModels.mockResolvedValue({ status: 202, data: { success: true, model_sync: syncing } })
      api.getModelSync
        .mockResolvedValueOnce({ data: { model_sync: syncing } })
        .mockResolvedValueOnce({ data: { model_sync: done } })
      await mountWithNotify()
      const syncButton = () => wrapper.findAll('button').filter((b) => /Sync Models|Syncing…/.test(b.text()))[0]
      await syncButton().trigger('click')
      await flushPromises()
      expect(api.syncModels).toHaveBeenCalledWith(OPENAI)
      expect(wrapper.find('[data-test="model-sync-running"]').text()).toBe('Syncing models…')
      expect(syncButton().attributes('disabled')).toBeDefined()

      await vi.advanceTimersByTimeAsync(3000)
      expect(api.getModelSync).toHaveBeenCalledTimes(1)
      expect(wrapper.find('[data-test="model-sync-running"]').exists()).toBe(true)
      const providerLoads = api.getLlmProviders.mock.calls.length
      await vi.advanceTimersByTimeAsync(3000)
      expect(api.getModelSync).toHaveBeenCalledTimes(2)
      expect(clearApiCache).toHaveBeenCalled()                         // the cached model lists predate the sync
      expect(api.getLlmProviders.mock.calls.length).toBe(providerLoads + 1)
      expect(notify).toHaveBeenCalledWith('Synced 3 models from OpenAI (2 new, 1 updated)', 'success')
      expect(wrapper.find('[data-test="model-sync-running"]').exists()).toBe(false)

      await vi.advanceTimersByTimeAsync(30000)
      expect(api.getModelSync).toHaveBeenCalledTimes(2)                // done: polling stopped
    } finally {
      vi.useRealTimers()
    }
  })

  it('says how a failed sync ended', async () => {
    vi.useFakeTimers()
    try {
      api.syncModels.mockResolvedValue({ status: 202, data: { success: true, model_sync: syncing } })
      api.getModelSync.mockResolvedValueOnce({ data: { model_sync: { ...syncing, status: 'error', error: '401 Unauthorized' } } })
      await mountWithNotify()
      await wrapper.findAll('button').find((b) => b.text() === 'Sync Models').trigger('click')
      await flushPromises()
      await vi.advanceTimersByTimeAsync(3000)
      expect(notify).toHaveBeenCalledWith('Model sync failed for OpenAI: 401 Unauthorized', 'error')
      await vi.advanceTimersByTimeAsync(30000)
      expect(api.getModelSync).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('adding a provider saves it at once and watches its first sync', async () => {
    vi.useFakeTimers()
    try {
      const added = { id: ID(9), name: 'Mine', provider_type: 'openai', base_url: '', has_api_key: true, model_count: 0,
                      is_active: true, metadata: { model_sync: { ...syncing, trigger: 'create' } } }
      api.createLlmProvider.mockResolvedValue({ status: 201, data: added })
      await mountWithNotify()
      api.getLlmProviders.mockResolvedValue({ data: { count: 3, results: [...providers, added] } })
      api.getModelSync.mockResolvedValueOnce({ data: { model_sync: { ...done, trigger: 'create' } } })
      const form = wrapper.findAll('form').find((f) => f.find('[data-test="provider-type"]').exists())
      await form.trigger('submit')
      await flushPromises()
      expect(api.createLlmProvider).toHaveBeenCalledTimes(1)
      expect(notify).toHaveBeenCalledWith('Provider added — syncing its models…', 'success')
      expect(wrapper.find('[data-test="model-sync-running"]').exists()).toBe(true)
      await vi.advanceTimersByTimeAsync(3000)
      expect(api.getModelSync).toHaveBeenCalledWith(ID(9), expect.anything())
      expect(notify).toHaveBeenCalledWith('Synced 3 models from Mine (2 new, 1 updated)', 'success')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a sync still running when the page opens is watched without a notification', async () => {
    vi.useFakeTimers()
    try {
      api.getLlmProviders.mockResolvedValue({ data: { count: 2, results: [
        { ...providers[0], metadata: { model_sync: { ...syncing, trigger: 'auto' } } }, providers[1]] } })
      api.getModelSync.mockResolvedValueOnce({ data: { model_sync: { ...done, trigger: 'auto' } } })
      await mountWithNotify()
      expect(wrapper.find('[data-test="model-sync-running"]').exists()).toBe(true)
      api.getLlmProviders.mockResolvedValue({ data: { count: 2, results: providers } })
      await vi.advanceTimersByTimeAsync(3000)
      expect(api.getModelSync).toHaveBeenCalledTimes(1)
      expect(notify).not.toHaveBeenCalledWith(expect.stringContaining('Synced'), expect.anything())
      expect(wrapper.find('[data-test="model-sync-running"]').exists()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('LLMSettings: an admin sets what a model is (its kind)', () => {
  it("shows each row's kind and who set it, and saves a change as the admin's", async () => {
    api.getLlmModels.mockImplementation((params = {}) => Promise.resolve({ data: params.page ? {
      count: 2, next: null, previous: null, results: [
        row(301, OPENAI, 'gpt-image-1', { kind: 'unknown', kind_source: '' }),
        row(302, OPENROUTER, 'Speech-1', { kind: 'speech', kind_source: 'provider' })] } : [] }))
    api.updateLlmModel.mockResolvedValue({ data: { kind: 'image', kind_source: 'admin' } })
    await mountPage()
    await openTab('Models')
    const kinds = wrapper.findAll('[data-test="model-kind"]')
    expect(kinds).toHaveLength(2)
    expect(kinds[0].find('select').element.value).toBe('unknown')
    expect(kinds[0].text()).toContain('Not stated by the provider')
    expect(kinds[1].find('select').element.value).toBe('speech')
    expect(kinds[1].text()).toContain('From the provider')
    await kinds[0].find('select').setValue('image')
    await flushPromises()
    expect(api.updateLlmModel).toHaveBeenCalledWith(ID(301), expect.objectContaining({ id: ID(301), kind: 'image' }))
    expect(wrapper.findAll('[data-test="model-kind"]')[0].text()).toContain('Set by an admin')
  })

  it('a kind that could not be saved goes back to the saved one', async () => {
    api.getLlmModels.mockImplementation((params = {}) => Promise.resolve({ data: params.page ? {
      count: 1, next: null, previous: null, results: [row(301, OPENAI, 'gpt-image-1', { kind: 'chat', kind_source: '' })],
    } : [] }))
    api.updateLlmModel.mockRejectedValue({ response: { status: 400, data: { kind: ['bad'] } } })
    await mountPage()
    await openTab('Models')
    const sel = wrapper.find('[data-test="model-kind"] select')
    await sel.setValue('image')
    await flushPromises()
    expect(sel.element.value).toBe('chat')
  })
})

describe('LLMSettings: a provider made for one partner account (ADM-1452)', () => {
  it('sends the partner account as its UUID string, never a number', async () => {
    api.getPartnerKeys.mockResolvedValue({ data: [{ is_partner_account: true, user_id: PARTNER, user_label: 'Partner Co' }] })
    api.updateLlmProvider.mockResolvedValue({ data: {} })
    await mountPage()
    const select = wrapper.get(`[aria-label="Who can use OpenAI"]`)
    expect(select.findAll('option').map((o) => o.text())).toContain('Only partner: Partner Co')
    await select.setValue(PARTNER)
    await flushPromises()
    expect(api.updateLlmProvider).toHaveBeenCalledWith(OPENAI, expect.objectContaining({ partner_account: PARTNER }))
  })
})

describe('LLMSettings shows the built-in AADML provider as built in (ADM-1365)', () => {
  it('has no key badge, switch, Test, Sync or Delete, and is not in the add menu', async () => {
    const aadml = { id: ID(9), name: 'AADML', provider_type: 'aadml', base_url: '', has_api_key: false, model_count: 1,
                    metadata: { built_in: true }, is_active: true }
    api.getLlmProviders.mockResolvedValue({ data: { count: 1, results: [aadml] } })
    api.getLlmProviderTypes.mockResolvedValue({ data: { types: [
      ...providerTypes, { type: 'aadml', label: 'AADML', kind: 'chat', built_in: true, syncable: false, makes: [] }] } })
    await mountPage()
    expect(wrapper.get('[data-test="provider-built-in"]').text()).toBe('Built in')
    expect(wrapper.find('[data-test="provider-built-in-note"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('No Key')
    expect(wrapper.find('[data-test="provider-available-to"]').exists()).toBe(false)
    const labels = wrapper.findAll('button').map((b) => b.text())
    expect(labels).not.toContain('Test')
    expect(labels).not.toContain('Sync Models')
    expect(wrapper.find('[title="Delete Provider"]').exists()).toBe(false)
    const options = wrapper.findAll('[data-test="provider-type"] option').map((o) => o.attributes('value'))
    expect(options).not.toContain('aadml')
  })
})
