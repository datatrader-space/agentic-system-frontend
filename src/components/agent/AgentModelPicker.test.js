// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import AgentModelPicker from './AgentModelPicker.vue'
const AGENT = '00000000-0000-4000-8000-000000000007'
const MODEL_12 = '00000000-0000-4000-8000-000000000012'
const MODEL_13 = '00000000-0000-4000-8000-000000000013'
const MODEL_21 = '00000000-0000-4000-8000-000000000021'
const MODEL_40 = '00000000-0000-4000-8000-000000000040'
const MODEL_99 = '00000000-0000-4000-8000-000000000099'
const PROVIDER_1 = '00000000-0000-4000-8000-000000000001'
const PROVIDER_2 = '00000000-0000-4000-8000-000000000002'

// What the page load receives: the current pick and how many models there are, never a provider.
const MODELS = [
  {
    id: MODEL_12, name: 'Sonnet 4.5', model_id: 'claude-sonnet-4-5',
    // Per-TOKEN decimals, exactly as the backend stores them in LLMModel.metadata.
    context_window: 200000, pricing_input: '0.000003', pricing_output: '0.000015',
  },
  { id: MODEL_13, name: 'Opus 4.1', model_id: 'claude-opus-4-1', context_window: 200000 },
  { id: MODEL_21, name: 'GPT-5', model_id: 'gpt-5', context_window: 0, pricing_input: '0', pricing_output: '0' },
]
const payload = {
  current: { id: MODEL_12, name: 'Sonnet 4.5', model_id: 'claude-sonnet-4-5', yours: true },
  source: 'override',
  platform_default: { model_name: 'GPT-5', model_id: 'gpt-5' },
  model_count: 3,
}
const withModels = (models = MODELS) => ({ ...payload, model_count: models.length, models })

const api = vi.hoisted(() => ({
  getAgentModelOptions: vi.fn(),
  selectAgentModel: vi.fn(),
  getAgentReasoningOptions: vi.fn(),
  getAgentCard: vi.fn(() => Promise.resolve({ data: { agent_run_mode: 'manual' } })),
  getAgentMediaModels: vi.fn(),
  selectAgentMediaModel: vi.fn(),
}))

vi.mock('../../services/api', () => ({ default: api }))

const mountPicker = () => mount(AgentModelPicker, {
  props: { agentId: AGENT },
  global: {
    stubs: {
      RouterLink: { template: '<a><slot /></a>' },
      Icon: { props: ['icon'], template: '<i class="icon-stub" :data-icon="icon" />' },
    },
  },
})

beforeEach(() => {
  // AgentModelPicker renders EffortSlider, which calls useChatStore() at setup. Without an active
  // pinia this file only passed when some earlier test file in the same worker happened to create
  // one — so it failed whenever it ran first or in isolation.
  setActivePinia(createPinia())
  api.getAgentModelOptions.mockReset().mockImplementation((_id, params) =>
    Promise.resolve({ data: params?.models ? withModels() : payload }))
  api.selectAgentModel.mockReset().mockResolvedValue({ data: payload })
  // A non-shared agent (the default here): the server refuses, and the image and vision rows stay hidden.
  api.getAgentMediaModels.mockReset().mockRejectedValue({ response: { status: 400 } })
  api.selectAgentMediaModel.mockReset()
  api.getAgentReasoningOptions.mockReset().mockResolvedValue({ data: { enabled: true, supported: true, levels: ['low', 'medium', 'high'] } })
})

async function openModels(wrapper) {
  await wrapper.get('[data-test="model-picker-trigger"]').trigger('click')
  await wrapper.get('[data-test="model-picker-models"]').trigger('click')
  await flushPromises()
  return wrapper.get('[data-test="model-picker-model-flyout"]')
}
const names = (wrapper) => wrapper.findAll('.amp-model .amp-model-name').map((el) => el.text())

describe('AgentModelPicker', () => {
  it('a model override returns to the named platform default', async () => {
    const wrapper = mountPicker()
    await flushPromises()
    await openModels(wrapper)
    const reset = wrapper.get('.amp-reset')
    expect(reset.text()).toContain('Use platform default')
    expect(reset.text()).toContain('GPT-5')
    await reset.trigger('click')
    expect(api.selectAgentModel).toHaveBeenCalledWith(AGENT, null)
  })

  it('shows a compact summary that names no provider', async () => {
    const wrapper = mountPicker()
    await flushPromises()

    expect(wrapper.get('[data-test="model-picker-trigger"]').text()).toContain('Sonnet 4.5')
    await wrapper.get('[data-test="model-picker-trigger"]').trigger('click')

    const menu = wrapper.get('[data-test="model-picker-menu"]')
    expect(menu.text()).toContain('Your pick')
    expect(menu.text()).toContain('3 available')
    expect(menu.text()).not.toMatch(/provider|anthropic|openai|openrouter/i)
    expect(wrapper.find('[data-test="model-picker-model-flyout"]').exists()).toBe(false)
  })

  it('opens ONE list of every model, with no provider step', async () => {
    const wrapper = mountPicker()
    await flushPromises()
    const list = await openModels(wrapper)
    expect(names(wrapper)).toEqual(['Sonnet 4.5', 'Opus 4.1', 'GPT-5'])
    expect(list.find('[aria-selected="true"]').text()).toContain('Sonnet 4.5')
    expect(wrapper.find('.amp-provider').exists()).toBe(false)
    expect(wrapper.text()).not.toMatch(/provider/i)
  })

  it('searches by model name and model id', async () => {
    const wrapper = mountPicker()
    await flushPromises()
    await openModels(wrapper)
    const search = wrapper.get('[data-test="model-search"]')
    await search.setValue('opus')
    expect(names(wrapper)).toEqual(['Opus 4.1'])
    await search.setValue('claude-sonnet-4-5')
    expect(names(wrapper)).toEqual(['Sonnet 4.5'])
    await search.setValue('not-a-real-model')
    expect(wrapper.findAll('.amp-model')).toHaveLength(0)
    expect(wrapper.get('[data-test="model-search-empty"]').text()).toBe('No matching models')
  })

  it('selects the first search result with Enter', async () => {
    const wrapper = mountPicker()
    await flushPromises()
    await openModels(wrapper)
    const search = wrapper.get('[data-test="model-search"]')
    await search.setValue('opus')
    await search.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(api.selectAgentModel).toHaveBeenCalledWith(AGENT, MODEL_13)
  })

  it('selects a model and closes the menu', async () => {
    const wrapper = mountPicker()
    await flushPromises()
    await openModels(wrapper)
    await wrapper.get(`[data-test="model-option-${MODEL_13}"]`).trigger('click')
    await flushPromises()
    expect(api.selectAgentModel).toHaveBeenCalledWith(AGENT, MODEL_13)
    expect(wrapper.find('[data-test="model-picker-menu"]').exists()).toBe(false)
    expect(wrapper.emitted('changed')).toBeTruthy()
  })

  it('shows each model context window and per-1M price', async () => {
    const wrapper = mountPicker()
    await flushPromises()
    await openModels(wrapper)
    const rows = wrapper.findAll('.amp-model')
    expect(rows[0].text()).toContain('200K ctx')
    expect(rows[0].text()).toContain('$3.00/$15.00 per 1M')
    expect(rows[1].text()).toContain('200K ctx')
    expect(rows[1].text()).not.toContain('per 1M')
    expect(rows[1].text()).not.toContain('·')
    expect(rows[2].text()).toContain('Free')
    expect(rows[2].text()).not.toContain('ctx')
  })

  it('closes the menu and the list with Escape', async () => {
    const wrapper = mountPicker()
    await flushPromises()
    await openModels(wrapper)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-test="model-picker-menu"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="model-picker-trigger"]').attributes('aria-expanded')).toBe('false')
  })

  // Live check 2026-12-08: /model in Let's Code opens the picker with the focus in the model search, and Escape there
  // closed only the list (`.stop` kept the key from the document handler), so the menu stayed open.
  it('Escape in an empty model search closes the whole picker and gives the focus back to its button', async () => {
    const wrapper = mount(AgentModelPicker, { props: { agentId: AGENT }, attachTo: document.body,
      global: { stubs: { RouterLink: { template: '<a><slot /></a>' }, Icon: { template: '<i />' } } } })
    await flushPromises()
    await openModels(wrapper)
    await wrapper.get('[data-test="model-search"]').trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(wrapper.find('[data-test="model-picker-menu"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="model-picker-trigger"]').attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(wrapper.get('[data-test="model-picker-trigger"]').element)
    wrapper.unmount()
  })

  it('Escape in a model search with text clears the search first and keeps the list open', async () => {
    const wrapper = mountPicker()
    await flushPromises()
    await openModels(wrapper)
    const search = wrapper.get('[data-test="model-search"]')
    await search.setValue('opus')
    await search.trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(search.element.value).toBe('')
    expect(wrapper.find('[data-test="model-picker-model-flyout"]').exists()).toBe(true)
    expect(names(wrapper)).toEqual(['Sonnet 4.5', 'Opus 4.1', 'GPT-5'])
  })
})

describe('AgentModelPicker — models load on demand and a long list never freezes the page', () => {
  const many = Array.from({ length: 533 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(1000 + i).padStart(12, '0')}`, name: `Model ${i}`, model_id: `vendor/model-${i}` }))
  const answer = () => api.getAgentModelOptions.mockReset().mockImplementation((_id, params) =>
    Promise.resolve({ data: params?.models ? withModels(many) : { ...payload, model_count: 533 } }))

  it('loads the models only when the list is opened, once', async () => {
    answer()
    const wrapper = mountPicker()
    await flushPromises()
    expect(api.getAgentModelOptions).toHaveBeenCalledTimes(1)
    expect(api.getAgentModelOptions.mock.calls[0][1]).toBeUndefined()

    await wrapper.get('[data-test="model-picker-trigger"]').trigger('click')
    expect(wrapper.get('[data-test="model-picker-models"]').text()).toContain('533 available')
    await wrapper.get('[data-test="model-picker-models"]').trigger('click')
    await flushPromises()
    expect(api.getAgentModelOptions).toHaveBeenLastCalledWith(AGENT, { models: 1 })

    await wrapper.get('[data-test="model-picker-model-flyout"] .amp-model-back').trigger('click')
    await wrapper.get('[data-test="model-picker-models"]').trigger('click')
    await flushPromises()
    expect(api.getAgentModelOptions).toHaveBeenCalledTimes(2)
  })

  it('draws at most 60 rows and says how to reach the rest; search covers all of them', async () => {
    answer()
    const wrapper = mountPicker()
    await flushPromises()
    await openModels(wrapper)
    expect(wrapper.findAll('.amp-model')).toHaveLength(60)
    expect(wrapper.get('[data-test="model-more"]').text()).toContain('Showing 60 of 533')

    await wrapper.get('[data-test="model-search"]').setValue('model-532')
    expect(names(wrapper)).toEqual(['Model 532'])
    expect(wrapper.find('[data-test="model-more"]').exists()).toBe(false)
  })
})

describe('AgentModelPicker — reasoning options follow the picked model', () => {
  it('loads them for the agent and reloads after a model pick', async () => {
    const w = mountPicker()
    await flushPromises()
    expect(api.getAgentReasoningOptions).toHaveBeenCalledWith(AGENT)
    const before = api.getAgentReasoningOptions.mock.calls.length
    await w.vm.$.setupState.pick({ id: MODEL_21 })
    await flushPromises()
    expect(api.getAgentReasoningOptions.mock.calls.length).toBeGreaterThan(before)
  })
})

describe('AgentModelPicker — frontend and backend can be released separately', () => {
  const legacy = { current: payload.current, source: 'override', platform_default: payload.platform_default,
    providers: [{ id: PROVIDER_1, name: 'Anthropic', model_count: 2 }, { id: PROVIDER_2, name: 'OpenAI', model_count: 2 }] }
  function olderServer(denySecond = false) {
    api.getAgentModelOptions.mockImplementation((_id, params) => {
      if (!params?.provider) return Promise.resolve({ data: legacy })
      if (denySecond && params.provider === PROVIDER_2) return Promise.reject({ response: { status: 403 } })
      return Promise.resolve({ data: { providers: [{ models: params.provider === PROVIDER_1
        ? [MODELS[0], MODELS[1]] : [{ ...MODELS[0], id: MODEL_99 }, MODELS[2]] }] } })
    })
  }
  it('reads authorized legacy lists without exposing connections or duplicating the chosen model', async () => {
    olderServer()
    const w = mountPicker()
    await flushPromises()
    await openModels(w)
    expect(names(w)).toEqual(['Sonnet 4.5', 'Opus 4.1', 'GPT-5'])
    expect(w.get('[aria-selected="true"]').attributes('data-test')).toBe(`model-option-${MODEL_12}`)
    expect(w.text()).not.toMatch(/Anthropic|OpenAI|provider/i)
    expect(api.getAgentModelOptions).toHaveBeenCalledWith(AGENT, { provider: PROVIDER_2 })
  })
  it('shows an error instead of a partial list when a legacy list is denied', async () => {
    olderServer(true)
    const w = mountPicker()
    await flushPromises()
    await openModels(w)
    expect(w.findAll('.amp-model')).toHaveLength(0)
    expect(w.get('[role="alert"]').text()).toBe('Could not load the models.')
  })
})

describe('AgentModelPicker — the Mode section', () => {
  // Picking Plan left the menu open over the composer (release check A-04, 2026-11-23); a mode that took effect
  // closes it, as a model pick does.
  it('picking Plan switches the chat to plan mode and closes the menu', async () => {
    const { useChatStore } = await import('../../stores/useChatStore')
    const wrapper = mountPicker()
    await flushPromises()
    await wrapper.get('[data-test="model-picker-trigger"]').trigger('click')
    await wrapper.get('[data-test="model-picker-mode-plan"]').trigger('click')
    await flushPromises()
    expect(useChatStore().turnMode).toBe('plan')
    expect(wrapper.find('[data-test="model-picker-menu"]').exists()).toBe(false)
  })
})


describe('AgentModelPicker: an AADML hosted model that is not running (ADM-1365)', () => {
  it('is listed with the reason and cannot be chosen', async () => {
    const hosted = [
      { id: MODEL_40, name: 'Qwen3 0.6B (AADML)', model_id: 'qwen3-0-6b', running: false,
        why_not: 'Qwen3 0.6B is not running now. AADML starts it.', price_per_1000_tokens: '0.0005' },
      ...MODELS,
    ]
    api.getAgentModelOptions.mockImplementation((_id, params) =>
      Promise.resolve({ data: params?.models ? withModels(hosted) : payload }))
    const wrapper = mountPicker()
    await flushPromises()
    const flyout = await openModels(wrapper)
    const off = flyout.get(`[data-test="model-option-${MODEL_40}"]`)
    expect(off.attributes('disabled')).toBeDefined()
    expect(off.attributes('aria-disabled')).toBe('true')
    expect(flyout.get(`[data-test="model-off-${MODEL_40}"]`).text()).toContain('not running now')
    expect(off.text()).toContain('$0.0005 per 1K tokens')
    await off.trigger('click')
    expect(api.selectAgentModel).not.toHaveBeenCalled()
  })
})

// A panel's header (the Workflow Builder's AI panel, ADM-1471): a small settings button named by the model, its menu
// opening under it.
describe('AgentModelPicker as a settings button', () => {
  const mountIcon = () => mount(AgentModelPicker, {
    props: { agentId: AGENT, icon: true, placement: 'down' },
    global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } },
  })

  it('is an icon button named by the model it runs on, and opens the same model menu under it', async () => {
    const w = mountIcon()
    await flushPromises()
    const btn = w.get('[data-test="model-picker-trigger"]')
    expect(btn.classes()).toContain('amp-icon-btn')
    expect(btn.text()).toBe('')                                        // no model pill in the header
    expect(btn.attributes('aria-label')).toBe('Model settings. Model: Sonnet 4.5')
    expect(btn.attributes('aria-expanded')).toBe('false')
    expect(w.classes()).toContain('amp--down')
    await btn.trigger('click')
    expect(btn.attributes('aria-expanded')).toBe('true')
    expect(w.find('[data-test="model-picker-menu"]').exists()).toBe(true)
    expect(w.get('[data-test="model-picker-menu"]').text()).toContain('Sonnet 4.5')
  })

  it('without `icon` it is the model pill, opening upward as in the composer', async () => {
    const w = mountPicker()
    await flushPromises()
    expect(w.get('[data-test="model-picker-trigger"]').classes()).toContain('amp-btn')
    expect(w.classes()).not.toContain('amp--down')
  })
})

describe('AgentModelPicker: image and vision models (ADM-1554)', () => {
  const IMG_A = '00000000-0000-4000-8000-0000000000a1'
  const IMG_B = '00000000-0000-4000-8000-0000000000b2'
  const media = (imageChosen = null, visionChosen = null) => ({
    image: {
      chosen_model_id: imageChosen, default_model_id: IMG_A,
      models: [
        { id: IMG_A, name: 'Pixel One', maker: 'Acme', price_per_image_usd: 0.04, price_label: null, usable: true, unavailable_reason: null },
        { id: IMG_B, name: 'Pixel Two', maker: 'Acme', price_per_image_usd: null, price_label: null, usable: false, unavailable_reason: 'No price set' },
      ],
    },
    vision: {
      chosen_model_id: visionChosen, default_model_id: 'vis-1',
      models: [{ id: 'vis-1', name: 'Seer', price_per_million_usd: { input: 3, output: 15 } }],
    },
  })

  it('a shared agent shows both rows on Auto, read only when the menu opens', async () => {
    api.getAgentMediaModels.mockResolvedValue({ data: media() })
    const wrapper = mountPicker()
    await flushPromises()
    expect(api.getAgentMediaModels).not.toHaveBeenCalled()
    await wrapper.get('[data-test="model-picker-trigger"]').trigger('click')
    await flushPromises()
    expect(api.getAgentMediaModels).toHaveBeenCalledWith(AGENT)
    expect(wrapper.get('[data-test="model-picker-image"]').text()).toContain('Auto')
    expect(wrapper.get('[data-test="model-picker-vision"]').text()).toContain('Auto')
  })

  it('a non-shared agent shows no image or vision row', async () => {
    const wrapper = mountPicker()
    await flushPromises()
    await wrapper.get('[data-test="model-picker-trigger"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="model-picker-image"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="model-picker-vision"]').exists()).toBe(false)
  })

  it('lists image models with their price; an unusable one says why and cannot be chosen; a pick is stored', async () => {
    api.getAgentMediaModels.mockResolvedValue({ data: media() })
    api.selectAgentMediaModel.mockResolvedValue({ data: media(IMG_A) })
    const wrapper = mountPicker()
    await flushPromises()
    await wrapper.get('[data-test="model-picker-trigger"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="model-picker-image"]').trigger('click')
    const flyout = wrapper.get('[data-test="model-picker-image-flyout"]')
    expect(flyout.get('[data-test="media-option-image-auto"]').text()).toContain('Now Pixel One')
    expect(flyout.get(`[data-test="media-option-image-${IMG_A}"]`).text()).toContain('$0.040 per image')
    const off = flyout.get(`[data-test="media-option-image-${IMG_B}"]`)
    expect(off.text()).toContain('Not available: No price set')
    expect(off.attributes('disabled')).toBeDefined()
    await flyout.get(`[data-test="media-option-image-${IMG_A}"]`).trigger('click')
    await flushPromises()
    expect(api.selectAgentMediaModel).toHaveBeenCalledWith(AGENT, 'image', IMG_A)
    expect(wrapper.find('[data-test="model-picker-image-flyout"]').exists()).toBe(false)
    expect(wrapper.get('[data-test="model-picker-image"]').text()).toContain('Pixel One')
  })

  it('Auto clears the vision pick; a refused pick shows the server reason', async () => {
    api.getAgentMediaModels.mockResolvedValue({ data: media(null, 'vis-1') })
    api.selectAgentMediaModel.mockResolvedValueOnce({ data: media() })
      .mockRejectedValueOnce({ response: { data: { detail: 'Seer cannot be used in this workspace.' } } })
    const wrapper = mountPicker()
    await flushPromises()
    await wrapper.get('[data-test="model-picker-trigger"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="model-picker-vision"]').text()).toContain('Seer')
    await wrapper.get('[data-test="model-picker-vision"]').trigger('click')
    expect(wrapper.get('[data-test="media-option-vision-vis-1"]').text()).toContain('$3.00/$15.00 per 1M')
    await wrapper.get('[data-test="media-option-vision-auto"]').trigger('click')
    await flushPromises()
    expect(api.selectAgentMediaModel).toHaveBeenCalledWith(AGENT, 'vision', null)
    expect(wrapper.get('[data-test="model-picker-vision"]').text()).toContain('Auto')
    await wrapper.get('[data-test="model-picker-vision"]').trigger('click')
    await wrapper.get('[data-test="media-option-vision-vis-1"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('.amp-error').text()).toBe('Seer cannot be used in this workspace.')
  })

  it('a stored vision model that is no longer usable is named as such, never shown as Auto', async () => {
    api.getAgentMediaModels.mockResolvedValue({ data: media(null, 'gone-model') })
    const wrapper = mountPicker()
    await flushPromises()
    await wrapper.get('[data-test="model-picker-trigger"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-test="model-picker-vision"]').text()).toContain('Not available')
    await wrapper.get('[data-test="model-picker-vision"]').trigger('click')
    expect(wrapper.get('[data-test="media-vision-gone"]').text()).toContain('Choose another model, or Auto')
  })

  it('opening the image list closes the chat model list, and the other way round', async () => {
    api.getAgentMediaModels.mockResolvedValue({ data: media() })
    const wrapper = mountPicker()
    await flushPromises()
    await openModels(wrapper)
    await wrapper.get('[data-test="model-picker-image"]').trigger('click')
    expect(wrapper.find('[data-test="model-picker-model-flyout"]').exists()).toBe(false)
    expect(wrapper.find('[data-test="model-picker-image-flyout"]').exists()).toBe(true)
    await wrapper.get('[data-test="model-picker-models"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-test="model-picker-image-flyout"]').exists()).toBe(false)
  })
})
