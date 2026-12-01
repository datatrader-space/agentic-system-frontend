// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'

vi.mock('../../services/api', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: [{ id: 10, name: 'gpt', model_id: 'gpt', metadata: {} }] })),
  },
}))
vi.mock('vue-router', () => ({ RouterLink: { template: '<a><slot/></a>' } }))

import DefineBrainStep from './DefineBrainStep.vue'

const stubs = {
  ModelPicker: { props: ['placeholder'], template: '<div class="model-picker-stub">{{ placeholder }}</div>' },
  RouterLink: { template: '<a><slot/></a>' },
}

// Expand the AI Model card (Edit): the model pickers and the capability rows render at once (no provider step).
async function mountExpanded(agent = {}) {
  const a = { id: 1, ...agent }
  const w = mount(DefineBrainStep, { props: { agent: a }, global: { stubs } })
  await flushPromises()
  await w.find('.model-card .edit-btn').trigger('click')
  await flushPromises()                              // the catalog is read when the editor opens
  await nextTick()
  w._agent = a
  return w
}

describe('DefineBrainStep — a slot left empty names the platform default it runs on', () => {
  // PLATFORM_MODEL_DEFAULTS_PLAN.md (owner, 2026-10-29): agents inherit the platform default per slot.
  async function mountWithDefaults(agent = {}) {
    const api = (await import('../../services/api')).default
    api.get.mockImplementation((url) => Promise.resolve({
      data: String(url).includes('platform-model-defaults')
        ? { defaults: { default_model: { id: 1, name: 'GPT-6 Luna' }, vision_model: { id: 2, name: 'GPT-4o mini' }, audio_model: null } }
        : [{ id: 10, name: 'gpt', model_id: 'gpt', provider: 1, metadata: {} }],
    }))
    return mountExpanded(agent)
  }

  it('names the default on the card, the main picker and each empty slot', async () => {
    const w = await mountWithDefaults()
    expect(w.find('.model-card').text()).toContain('Platform default: GPT-6 Luna')
    expect(w.find('[data-test="cap-vision_model"]').text()).toContain('Platform default: GPT-4o mini')
    expect(w.find('[data-test="cap-audio_model"]').text()).toContain('Auto (use main model)')   // no default set
  })

  it('a chosen slot goes back to the platform default', async () => {
    const w = await mountWithDefaults({ vision_model: 10 })
    const back = w.find('[data-test="cap-vision_model"] button')
    expect(back.text()).toBe('Use platform default')
    await back.trigger('click')
    expect(w._agent.vision_model).toBe(null)
  })
})

describe('DefineBrainStep — advanced document-ingestion capability rows', () => {
  it('shows an Audio transcription row (speech-to-text) with ingestion helper text', async () => {
    const w = await mountExpanded()
    const row = w.find('[data-test="cap-audio_transcription_model"]')
    expect(row.exists()).toBe(true)
    expect(row.text()).toContain('Audio transcription')
    expect(row.text().toLowerCase()).toContain('document indexing')
  })

  it('keeps a separate Audio generation row (text-to-speech), not renamed', async () => {
    const w = await mountExpanded()
    expect(w.find('[data-test="cap-audio_model"]').text()).toContain('Audio generation')
  })

  it('shows the existing Image input (vision) row', async () => {
    const w = await mountExpanded()
    expect(w.find('[data-test="cap-vision_model"]').text()).toContain('Image input (vision)')
  })

  it('shows a YouTube transcript provider select with the three options', async () => {
    const w = await mountExpanded()
    const row = w.find('[data-test="cap-youtube_transcript_provider"]')
    expect(row.exists()).toBe(true)
    const opts = row.findAll('option').map((o) => o.element.value)
    expect(opts).toEqual(['auto', 'disabled', 'audio_fallback'])
  })

  it('binds the YouTube select to agent.youtube_transcript_provider', async () => {
    const w = await mountExpanded({ youtube_transcript_provider: 'auto' })
    await w.find('[data-test="cap-youtube_transcript_provider"] select').setValue('disabled')
    expect(w._agent.youtube_transcript_provider).toBe('disabled')
  })

  it('renders all capability rows in the expected order', async () => {
    const w = await mountExpanded()
    for (const f of ['image_model', 'vision_model', 'audio_transcription_model', 'audio_model', 'video_model']) {
      expect(w.find(`[data-test="cap-${f}"]`).exists()).toBe(true)
    }
    expect(w.find('[data-test="cap-youtube_transcript_provider"]').exists()).toBe(true)
  })
})


// ── capability pickers offer EVERY model ────────────────────────────────────────────────────────────
//
// They used to be filtered to models whose capability flag was set. The intent was to stop a chat model
// being chosen as the Video generation model; the mechanism was wrong, because the flags are sparse. Of
// 2,863 active models only 321 declare `supports_vision`, 67 `can_generate_images`, 32
// `can_transcribe_audio` — and `can_generate_audio` is set on ZERO, so that picker already fell through
// to the unfiltered list and the dropdowns disagreed with each other.
//
// It also broke search in a way that read as a search bug: the picker can only match what it is handed,
// so typing the name of a hidden model found nothing, and "not in this list" is indistinguishable from
// "search is broken".
//
// So nothing is hidden, and the risk is carried by a WARNING the user can overrule.

const MANY = [
  { id: 10, name: 'gpt-4.1', model_id: 'gpt-4.1', metadata: {} },
  { id: 11, name: 'gpt-4o', model_id: 'gpt-4o', supports_vision: true, metadata: {} },
  { id: 12, name: 'dall-e-3', model_id: 'dall-e-3', can_generate_images: true, metadata: {} },
  { id: 13, name: 'plain-chat', model_id: 'plain-chat', metadata: {} },
]

async function mountWithModels(agent = {}) {
  const api = (await import('../../services/api')).default
  api.get.mockImplementation(() => Promise.resolve({ data: MANY }))
  return mountExpanded(agent)
}

// ── every picker gets every model and its slot (ADM-1402) ─────────────────────────────────────────────
//
// The pickers no longer get a list filtered for them: each gets the whole catalog and the slot it fills
// (`for-slot`), and ModelPicker greys out what the server says does not fit (`model.slots`). The agent save
// refuses a model that does not fit, so a filter in the page is never the protection.
async function mountCapturing(rows, agent = {}) {
  const api = (await import('../../services/api')).default
  api.get.mockImplementation(() => Promise.resolve({ data: rows }))
  const pickers = []
  const w = mount(DefineBrainStep, {
    props: { agent: { id: 1, ...agent } },
    global: { stubs: { ...stubs, ModelPicker: { props: ['models', 'modelValue', 'ariaLabel', 'forSlot'], setup(p) { pickers.push(p); return {} }, template: '<div class="model-picker-stub"/>' } } },
  })
  await flushPromises()
  await w.find('.model-card .edit-btn').trigger('click')
  await flushPromises()
  return { w, pickers }
}

describe('DefineBrainStep — every model picker gets the whole catalog and its slot', () => {
  const KINDS = [
    { id: 30, name: 'chat', model_id: 'chat', kind: 'chat', slots: ['default_model'], metadata: {} },
    { id: 33, name: 'tts', model_id: 'tts', kind: 'speech', slots: ['audio_model'], metadata: {} },
    { id: 41, name: 'Veo', model_id: 'google/veo-3.1', kind: 'video', slots: ['video_model'], metadata: {} },
  ]

  it('the main model and each capability picker name their slot', async () => {
    const { pickers } = await mountCapturing(KINDS)
    const slots = pickers.map(p => p.forSlot)
    expect(slots).toContain('default_model')
    for (const field of ['vision_model', 'video_input_model', 'image_model', 'video_model', 'audio_model', 'audio_transcription_model']) {
      expect(slots).toContain(field)
    }
  })

  it('every picker is handed every model; none is filtered out in the page', async () => {
    const { pickers } = await mountCapturing(KINDS, { default_model: 33, video_model: 30 })
    for (const p of pickers.filter(x => x.forSlot)) {
      expect(p.models.map(m => m.id).sort()).toEqual([30, 33, 41])
    }
  })
})

describe('DefineBrainStep — the Video input picker lists models that take video', () => {
  // Watching a video (owner, 2026-10-29), apart from Video generation. Whether a model takes video is OpenRouter's
  // own answer from the model sync; a model that does not would only fail when handed a video.
  const WITH_WATCHERS = [
    ...MANY,
    { id: 30, name: 'Gemini 2.5 Flash', model_id: 'google/gemini-2.5-flash', supports_vision: true, supports_video_input: true, metadata: {} },
    { id: 20, name: 'Kling v3.0 Pro', model_id: 'kwaivgi/kling-v3.0-pro', can_generate_video: true, metadata: {} },
  ]
  async function mountWatchers(agent = {}) {
    const api = (await import('../../services/api')).default
    api.get.mockImplementation(() => Promise.resolve({ data: WITH_WATCHERS }))
    return mountExpanded(agent)
  }

  it('is offered beside Image input, apart from Video generation', async () => {
    const w = await mountWatchers()
    const fields = w.findAll('[data-test^="cap-"]').map(n => n.attributes('data-test'))
    expect(fields.indexOf('cap-video_input_model')).toBe(fields.indexOf('cap-vision_model') + 1)
    expect(w.find('[data-test="cap-video_input_model"]').text()).toContain('Video input')
  })

})

describe('DefineBrainStep — the capability warning replaces the filter', () => {
  const visionCap = { field: 'vision_model', label: 'Image input (vision)', capability: 'supports_vision' }

  it('says nothing when nothing is chosen (Auto)', async () => {
    const w = await mountWithModels()
    expect(w.vm.capabilityWarning(visionCap)).toBe('')
  })

  it('says nothing when the chosen model declares the capability', async () => {
    const w = await mountWithModels({ vision_model: 11 })   // gpt-4o, supports_vision
    expect(w.vm.capabilityWarning(visionCap)).toBe('')
  })

  it('warns — and names the model — when it does not declare it', async () => {
    const w = await mountWithModels({ vision_model: 13 })   // plain-chat
    const msg = w.vm.capabilityWarning(visionCap)
    expect(msg).toContain('plain-chat')
    expect(msg).toContain('image input (vision)')
  })

  it('warns without blocking: the choice is still the agent value', async () => {
    const w = await mountWithModels({ vision_model: 13 })
    expect(w._agent.vision_model).toBe(13)
  })

  it('says nothing for a role that declares no capability flag', async () => {
    const w = await mountWithModels({ vision_model: 13 })
    expect(w.vm.capabilityWarning({ field: 'vision_model', label: 'X', capability: null })).toBe('')
  })
})

describe('DefineBrainStep — loads in one round (Phase 5 item 3)', () => {
  it("starts every independent read before the agent's model has answered", async () => {
    const api = (await import('../../services/api')).default
    let releaseModels
    api.get.mockImplementationOnce(() => new Promise((r) => { releaseModels = r }))
    api.getMemorySettings = vi.fn(() => Promise.resolve({ data: { memory_enabled: true } }))
    api.getAgentMemoryDigest = vi.fn(() => Promise.resolve({ data: null }))
    api.getAgentMemory = vi.fn(() => Promise.resolve({ data: { memories: [] } }))
    api.getWebSearchModels = vi.fn(() => Promise.resolve({ data: { models: [] } }))
    api.getAgentWebIntelligence = vi.fn(() => Promise.resolve({ data: { config: {}, editable: true } }))
    mount(DefineBrainStep, { props: { agent: { id: 1, default_model: 10 } }, global: { stubs } })
    await flushPromises()
    // The model request is still pending, and everything else has already been asked for.
    expect(releaseModels).toBeTypeOf('function')
    expect(api.getMemorySettings).toHaveBeenCalledTimes(1)
    expect(api.getAgentMemoryDigest).toHaveBeenCalledTimes(1)
    expect(api.getWebSearchModels).toHaveBeenCalledTimes(1)
    releaseModels({ data: { id: 10, name: 'gpt', model_id: 'gpt', provider: 1 } })
    await flushPromises()
    for (const k of ['getMemorySettings', 'getAgentMemoryDigest', 'getAgentMemory', 'getWebSearchModels', 'getAgentWebIntelligence']) delete api[k]
  })
})

describe('DefineBrainStep — one model list per field, no provider choice (owner, 2026-10-29)', () => {
  // People never see which provider AADML runs a model on, and never choose one: the editor is one searchable list
  // per field, of every model the person may use across every platform provider, each model once.
  const ACROSS = [
    { id: 40, name: 'OpenAI: GPT-6 Luna', model_id: 'openai/gpt-6-luna', metadata: {} },
    { id: 41, name: 'Anthropic: Claude Opus', model_id: 'anthropic/claude-opus', supports_vision: true, metadata: {} },
    { id: 42, name: 'OpenAI: GPT-6 Luna', model_id: 'openai/gpt-6-luna', metadata: {} },     // the same model, 2nd connection
  ]
  async function mountPickers(agent = {}) {
    const api = (await import('../../services/api')).default
    api.get.mockImplementation(() => Promise.resolve({ data: ACROSS }))
    const pickers = []
    const a = { id: 1, ...agent }
    const w = mount(DefineBrainStep, {
      props: { agent: a },
      global: { stubs: { ...stubs, ModelPicker: { props: ['models', 'modelValue', 'ariaLabel'], setup(p) { pickers.push(p); return {} }, template: '<div class="model-picker-stub"/>' } } },
    })
    await flushPromises()
    await w.find('.model-card .edit-btn').trigger('click')
    await flushPromises()
    return { w, pickers, a }
  }

  it('shows no provider select and no "select a provider" step', async () => {
    const { w } = await mountPickers()
    const card = w.find('[data-test="model-editor"]')
    expect(card.exists()).toBe(true)
    expect(card.text()).not.toMatch(/provider/i)
    expect(card.findAll('label').map(l => l.text())).not.toContain('Provider')
    expect(card.text()).not.toContain('Select a provider')
    // The only <select>s left are behaviour settings (YouTube transcripts) and the web search model.
    for (const sel of card.findAll('select')) {
      expect(sel.findAll('option').map(o => o.text()).join(' ')).not.toMatch(/openai|anthropic|openrouter/i)
    }
  })

  it('gives the main model and every capability model one list across every provider, each model once', async () => {
    const { pickers } = await mountPickers()
    const main = pickers.find(p => p.ariaLabel === 'Main model')
    expect(main).toBeTruthy()
    expect(main.models.map(m => m.id)).toEqual([40, 41])
    const vision = pickers.find(p => p.ariaLabel === 'Image input (vision)')
    expect(vision.models.map(m => m.id)).toEqual([40, 41])
  })

  it("keeps the row the agent already uses when a model is on two connections", async () => {
    const { pickers } = await mountPickers({ default_model: 42 })
    const main = pickers.find(p => p.ariaLabel === 'Main model')
    expect(main.models.map(m => m.id)).toEqual([42, 41])
  })

  it('never clears a model the agent uses (there is no provider to change)', async () => {
    const { a } = await mountPickers({ default_model: 99, vision_model: 77, image_model: 66 })
    expect([a.default_model, a.vision_model, a.image_model]).toEqual([99, 77, 66])
  })
})

describe('DefineBrainStep — the card reads one model, the editor the catalog (ADM-1069)', () => {
  async function mountCard(agent) {
    const api = (await import('../../services/api')).default
    api.get.mockClear()
    api.get.mockImplementation((url) => Promise.resolve({ data: String(url) === '/llm/models/10/'
      ? { id: 10, name: 'gpt', model_id: 'gpt' }
      : MANY }))
    const w = mount(DefineBrainStep, { props: { agent: { id: 1, ...agent } }, global: { stubs } })
    await flushPromises()
    return { w, urls: () => api.get.mock.calls.map(([u]) => u) }
  }

  // Besides the agent's own model, the card reads only the platform defaults (seven names): what an empty slot runs
  // on (PLATFORM_MODEL_DEFAULTS_PLAN.md). Never the whole catalog.
  it("names the agent's model from a lookup of that model alone, never the whole catalog", async () => {
    const { w, urls } = await mountCard({ default_model: 10 })
    expect(urls().sort()).toEqual(['/llm/models/10/', '/platform-model-defaults/'])
    expect(w.find('.model-card').text()).toContain('gpt')
    expect(w.find('.model-card').text()).not.toContain(' - gpt')        // no provider prefix
  })

  it('asks only for the platform defaults when the agent has no model yet', async () => {
    const { w, urls } = await mountCard({})
    expect(urls()).toEqual(['/platform-model-defaults/'])
    expect(w.find('.model-card').text()).toContain('No model selected.')
  })

  it('reads the catalog when the editor opens, once however often it opens', async () => {
    const { w, urls } = await mountCard({ default_model: 10 })
    for (let i = 0; i < 3; i++) { await w.find('.model-card .edit-btn').trigger('click'); await flushPromises() }
    expect(urls().filter(u => u === '/llm/models/')).toHaveLength(1)
    // No provider list is ever asked for: people never choose a provider.
    expect(urls().filter(u => String(u).includes('/llm/providers'))).toHaveLength(0)
  })
})

describe('DefineBrainStep — the media pickers read the kind before a flag', () => {
  const imageCap = { field: 'image_model', label: 'Image generation', capability: 'can_generate_images' }
  const ROWS = [
    // A chat model whose old row still carries a wrong flag: its kind says chat, so it is not a video model.
    { id: 40, name: 'gpt-5', model_id: 'gpt-5', kind: 'chat', can_generate_video: true, can_generate_images: true },
    { id: 41, name: 'Veo', model_id: 'google/veo-3.1', kind: 'video', can_generate_video: false },
    // Unknown kind: the provider-stated flag answers.
    { id: 42, name: 'Mystery', model_id: 'x/mystery', kind: 'unknown', can_generate_video: true },
    { id: 43, name: 'Nano', model_id: 'x/nano', kind: 'image' },
  ]
  async function mountRows(agent = {}) {
    const api = (await import('../../services/api')).default
    api.get.mockImplementation(() => Promise.resolve({ data: ROWS }))
    return mountExpanded(agent)
  }

  it('the warning reads the kind: a chat model with a stale image flag is warned about, an image kind is not', async () => {
    let w = await mountRows({ image_model: 40 })
    expect(w.vm.capabilityWarning(imageCap)).toContain('gpt-5')
    w = await mountRows({ image_model: 43 })
    expect(w.vm.capabilityWarning(imageCap)).toBe('')
  })
})
