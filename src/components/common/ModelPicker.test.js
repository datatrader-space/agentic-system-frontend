// @vitest-environment jsdom
// The model picker (ADM-1402): providers first ("Free" first; an administrator also sees "OpenRouter" or
// "Standalone"), then a provider's models with their kind; with `for-slot`, only the models the server says fit can
// be picked, the others greyed out under "Other kinds" with the reason. Search spans every provider.
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'

import ModelPicker from './ModelPicker.vue'

// A model row is named by its UUID (ADM-1452); M(7) is the row that was id 7.
const M = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const MODELS = [
  { id: M(1), name: 'Kling v3.0 Pro', model_id: 'kwaivgi/kling-v3.0-pro', metadata: {} },
  { id: M(2), name: 'Veo 3.1', model_id: 'google/veo-3.1', metadata: {} },
  { id: M(3), name: 'Seedance 2.0', model_id: 'bytedance/seedance-2.0', metadata: {} },
  { id: M(4), name: 'Qwen3 14B', model_id: 'qwen/qwen3-14b', metadata: { description: 'Chat model with tool use' } },
]

async function open(props) {
  const w = mount(ModelPicker, { props, attachTo: document.body })
  await w.get('[data-test="model-picker-trigger"]').trigger('click')
  await nextTick()
  return w
}

async function searchFor(q) {
  const w = await open({ models: MODELS })
  await w.find('input').setValue(q)
  await nextTick()
  const names = w.vm.searched.map((m) => m.name)
  w.unmount()
  return names
}

describe('ModelPicker search finds a model by the words of its name, across every provider', () => {
  it('matches words that are not adjacent ("kling pro")', async () => {
    expect(await searchFor('kling pro')).toEqual(['Kling v3.0 Pro'])
  })

  it('ignores punctuation in the id ("veo 3.1" finds google/veo-3.1)', async () => {
    expect(await searchFor('veo 3.1')).toEqual(['Veo 3.1'])
  })

  it('matches the maker as a word ("bytedance")', async () => {
    expect(await searchFor('bytedance')).toEqual(['Seedance 2.0'])
  })

  it('is case-insensitive and needs every word', async () => {
    expect(await searchFor('KLING')).toEqual(['Kling v3.0 Pro'])
    expect(await searchFor('kling veo')).toEqual([])
  })

  it('still matches a description', async () => {
    expect(await searchFor('tool use')).toEqual(['Qwen3 14B'])
  })

  it('with nothing typed, shows the providers, one row per maker', async () => {
    const w = await open({ models: MODELS })
    expect(w.findAll('[data-test^="model-group-"]').map((b) => b.find('.mp-prov-name').text()))
      .toEqual(['ByteDance', 'Google', 'Kwaivgi', 'Qwen'])
    expect(w.find('[data-test^="model-option-"]').exists()).toBe(false)
    w.unmount()
  })
})

describe('ModelPicker providers: Free first, a connection tag for an administrator only', () => {
  const ADMIN_ROWS = [
    { id: M(10), name: 'GPT-X', model_id: 'openai/gpt-x', provider_type: 'openrouter', kind: 'chat', slots: ['default_model'], metadata: {} },
    { id: M(11), name: 'GPT-X direct', model_id: 'gpt-x', provider_type: 'openai', metadata: { vendor: 'openai' }, kind: 'chat', slots: ['default_model'] },
    { id: M(12), name: 'Gemma free', model_id: 'google/gemma:free', provider_type: 'openrouter', kind: 'chat', slots: ['default_model'], metadata: {} },
    { id: M(13), name: 'Batch copy', model_id: 'openai/gpt-x:batch', provider_type: 'openrouter', kind: 'batch', slots: [], metadata: {} },
    { id: M(14), name: 'Flux', model_id: 'fal-ai/flux', provider_type: 'fal', kind: 'image', slots: [], metadata: {} },
  ]

  it('orders Free, then Standalone, then OpenRouter, each with its tag, and never lists a :batch copy', async () => {
    const w = await open({ models: ADMIN_ROWS, forSlot: 'default_model' })
    const rows = w.findAll('[data-test^="model-group-"]').map((b) => [
      b.find('.mp-prov-name').text(), b.find('.mp-tag').exists() ? b.find('.mp-tag').text() : '',
      b.find('.mp-prov-count').text().trim()])
    expect(rows).toEqual([
      ['Free', '', '1 of 1 fit'], ['Fal', 'Standalone', '0 of 1 fit'], ['OpenAI', 'Standalone', '1 of 1 fit'],
      ['Google', 'OpenRouter', '1 of 1 fit'], ['OpenAI', 'OpenRouter', '1 of 1 fit'],
    ])
    expect(w.vm.available.map((m) => m.id)).not.toContain(M(13))
    w.unmount()
  })

  it('a person (no provider on the rows) sees makers without a connection tag', async () => {
    const people = ADMIN_ROWS.map(({ provider_type, ...m }) => m)       // eslint-disable-line no-unused-vars
    const w = await open({ models: people, forSlot: 'default_model' })
    expect(w.findAll('.mp-tag')).toHaveLength(0)
    expect(w.text()).not.toMatch(/OpenRouter|Standalone|fal/i)
    w.unmount()
  })
})

describe('ModelPicker: Free is only the free models of OpenRouter; an alias "~maker" joins its maker', () => {
  const ROWS = [
    { id: M(30), name: 'Gemma free', model_id: 'google/gemma:free', provider_type: 'openrouter', kind: 'chat', slots: ['default_model'],
      metadata: { pricing_input: '0', pricing_output: '0', capabilities: ['free'] } },
    // OpenRouter lists a video model with token prices "0" (it is billed per second): paid, never Free
    { id: M(31), name: 'Veo', model_id: 'google/veo-3.1', provider_type: 'openrouter', kind: 'video', slots: ['video_model'],
      metadata: { pricing_input: '0', pricing_output: '0', capabilities: ['free'] } },
    { id: M(32), name: 'Claude latest', model_id: '~anthropic/claude-sonnet-latest', provider_type: 'openrouter', kind: 'chat', slots: ['default_model'], metadata: {} },
    { id: M(33), name: 'Claude', model_id: 'anthropic/claude-sonnet', provider_type: 'openrouter', kind: 'chat', slots: ['default_model'], metadata: {} },
  ]

  it('puts only the :free model in Free and never tags a 0-priced video model Free', async () => {
    const w = await open({ models: ROWS, forSlot: 'default_model' })
    const rows = w.findAll('[data-test^="model-group-"]').map((b) => b.find('.mp-prov-name').text())
    expect(rows).toEqual(['Free', 'Anthropic', 'Google'])
    await w.find('[data-test="model-group-free"]').trigger('click')
    await nextTick()
    expect(w.findAll('[data-test^="model-option-"]').map((o) => o.attributes('data-test'))).toEqual([`model-option-${M(30)}`])
    w.unmount()
    const v = await open({ models: ROWS, forSlot: 'video_model' })
    await v.find('[data-test="model-picker-search"]').setValue('veo')
    await nextTick()
    const veo = v.find(`[data-test="model-option-${M(31)}"]`)
    expect(veo.text()).not.toMatch(/Free/)
    v.unmount()
  })

  it('groups "~anthropic/..." with Anthropic', async () => {
    const w = await open({ models: ROWS, forSlot: 'default_model' })
    const anthropic = w.findAll('[data-test^="model-group-"]').find((b) => b.find('.mp-prov-name').text() === 'Anthropic')
    expect(anthropic.find('.mp-prov-count').text()).toMatch(/2 of 2 fit/)
    expect(w.text()).not.toMatch(/~anthropic/)
    w.unmount()
  })
})

describe('ModelPicker while the page is still reading the models', () => {
  const SELECTED = { id: M(40), name: 'GPT-X', model_id: 'openai/gpt-x', provider_type: 'openrouter', kind: 'chat', slots: ['default_model'], metadata: {} }
  const ALL = [SELECTED,
    { id: M(41), name: 'GPT-Y', model_id: 'openai/gpt-y', provider_type: 'openrouter', kind: 'chat', slots: ['default_model'], metadata: {} },
    { id: M(42), name: 'Claude', model_id: 'anthropic/claude', provider_type: 'openrouter', kind: 'chat', slots: ['default_model'], metadata: {} }]

  it('says "Loading every model" instead of showing the part it has, then opens on the pick when the list arrives', async () => {
    const w = await open({ models: [SELECTED], modelValue: M(40), forSlot: 'default_model', loading: true })
    expect(w.find('[data-test="model-picker-loading"]').text()).toContain('Loading every model')
    expect(w.find('[role="listbox"]').attributes('aria-busy')).toBe('true')
    expect(w.findAll('[data-test^="model-group-"]')).toHaveLength(0)
    expect(w.findAll('[data-test^="model-option-"]')).toHaveLength(0)
    await w.find('input').trigger('keydown', { key: 'Enter' })
    expect(w.emitted('update:modelValue')).toBeFalsy()          // Enter picks nothing while loading
    await w.setProps({ models: ALL, loading: false })
    await nextTick()
    expect(w.find('[data-test="model-picker-loading"]').exists()).toBe(false)
    expect(w.find('[data-test="model-picker-group-head"]').text()).toContain('OpenAI')
    expect(w.findAll('[data-test^="model-option-"]').map((o) => o.attributes('data-test'))).toEqual([`model-option-${M(40)}`, `model-option-${M(41)}`])
    w.unmount()
  })
})

describe('ModelPicker with a slot: only the models that fit can be picked; the others say why', () => {
  const ROWS = [
    { id: M(20), name: 'Chat Pro', model_id: 'openai/chat-pro', kind: 'chat', supports_tools: true, slots: ['default_model', 'summarize_model_id'], metadata: {} },
    { id: M(21), name: 'Plain Chat', model_id: 'openai/plain', kind: 'chat', supports_tools: false, slots: ['summarize_model_id'], metadata: {} },
    { id: M(22), name: 'Sora', model_id: 'openai/sora', kind: 'video', slots: ['video_model'], metadata: {} },
    { id: M(23), name: 'Embed 3', model_id: 'openai/embed-3', kind: 'embedding', is_embedding: true, slots: ['embedding_model_id'], metadata: {} },
  ]

  it('lists every model of the provider with its kind; the others are under "Other kinds", greyed out, with the reason', async () => {
    const w = await open({ models: ROWS, forSlot: 'default_model' })
    await w.get('[data-test="model-group-:openai"]').trigger('click')
    expect(w.get('[data-test="model-picker-group-head"]').text()).toContain('OpenAI')
    expect(w.get(`[data-test="model-kind-${M(20)}"]`).text()).toBe('Chat')
    expect(w.find(`[data-test="model-option-${M(22)}"]`).exists()).toBe(false)        // collapsed at first
    const other = w.get('[data-test="model-picker-other"]')
    expect(other.text()).toContain('Other kinds (3)')
    await other.trigger('click')
    expect(w.get(`[data-test="model-option-${M(22)}"]`).attributes('disabled')).toBeDefined()
    expect(w.get(`[data-test="model-kind-${M(22)}"]`).text()).toBe('Video')
    expect(w.get(`[data-test="model-why-${M(22)}"]`).text()).toBe('Video model: this needs a chat model that can use tools')
    expect(w.get(`[data-test="model-why-${M(21)}"]`).text()).toBe("Can't use tools, so an agent can't work on it")
    expect(w.get(`[data-test="model-kind-${M(23)}"]`).text()).toBe('Embedding')    // embedders listed too, greyed
    await w.get(`[data-test="model-option-${M(22)}"]`).trigger('click')
    expect(w.emitted('update:modelValue')).toBeFalsy()
    await w.get(`[data-test="model-option-${M(20)}"]`).trigger('click')
    expect(w.emitted('update:modelValue')[0]).toEqual([M(20)])
    w.unmount()
  })

  it('the embedding slot takes the embedder and greys out the chat models', async () => {
    const w = await open({ models: ROWS, forSlot: 'embedding_model_id' })
    await w.get('[data-test="model-group-:openai"]').trigger('click')
    expect(w.get(`[data-test="model-option-${M(23)}"]`).attributes('disabled')).toBeUndefined()
    expect(w.get('[data-test="model-picker-other"]').text()).toContain('Other kinds (3)')
    w.unmount()
  })

  it('Back, the left arrow or Backspace on an empty search returns to the providers', async () => {
    const w = await open({ models: ROWS, forSlot: 'default_model' })
    await w.get('[data-test="model-group-:openai"]').trigger('click')
    await w.get('[data-test="model-picker-back"]').trigger('click')
    expect(w.find('[data-test="model-group-:openai"]').exists()).toBe(true)
    const search = w.get('[data-test="model-picker-search"]')
    await search.trigger('keydown', { key: 'ArrowDown' })
    await search.trigger('keydown', { key: 'ArrowRight' })
    expect(w.find('[data-test="model-picker-group-head"]').exists()).toBe(true)
    await search.trigger('keydown', { key: 'ArrowLeft' })
    expect(w.find('[data-test="model-picker-group-head"]').exists()).toBe(false)
    await search.trigger('keydown', { key: 'ArrowDown' })
    await search.trigger('keydown', { key: 'Enter' })
    expect(w.find('[data-test="model-picker-group-head"]').exists()).toBe(true)
    await search.trigger('keydown', { key: 'Backspace' })
    expect(w.find('[data-test="model-picker-group-head"]').exists()).toBe(false)
    w.unmount()
  })

  it('a long provider list renders in pieces, and every model stays reachable', async () => {
    const many = Array.from({ length: 130 }, (_, i) => ({ id: M(100 + i), name: `M ${String(i).padStart(3, '0')}`,
      model_id: `openai/m-${i}`, kind: 'chat', supports_tools: true, slots: ['default_model'], metadata: {} }))
    const w = await open({ models: many, forSlot: 'default_model' })
    await w.get('[data-test="model-group-:openai"]').trigger('click')
    expect(w.findAll('[data-test^="model-option-"]')).toHaveLength(60)
    await w.get('[data-test="model-picker-more"]').trigger('click')
    await w.get('[data-test="model-picker-more"]').trigger('click')
    expect(w.findAll('[data-test^="model-option-"]')).toHaveLength(130)
    expect(w.find('[data-test="model-picker-more"]').exists()).toBe(false)
    w.unmount()
  })
})

describe('ModelPicker is accessible and keyboard-driven (owner, 2026-10-29: names no provider to people)', () => {
  const ROUTED = [
    { id: M(1), name: 'OpenAI: GPT-6 Luna', model_id: 'openai/gpt-6-luna', metadata: {} },
    { id: M(2), name: 'Flux LoRA', model_id: 'fal-ai/flux-lora', metadata: {} },
    { id: M(3), name: 'Claude Opus', model_id: 'anthropic/claude-opus', metadata: {} },
  ]

  it('groups by the model maker, and a model id that starts with a route groups under Other', async () => {
    const w = await open({ models: ROUTED, ariaLabel: 'Main model' })
    const labels = w.vm.groups.map((g) => g.label)
    expect(labels).toContain('Other')
    expect(labels.join(' ')).not.toMatch(/fal/i)
    w.unmount()
  })

  it('names the field and the pick, opens on the pick\'s provider, and walks it with the arrow keys and Enter', async () => {
    const w = mount(ModelPicker, { props: { models: ROUTED, modelValue: M(1), ariaLabel: 'Main model' }, attachTo: document.body })
    const trigger = w.get('[data-test="model-picker-trigger"]')
    expect(trigger.attributes('aria-label')).toBe('Main model: OpenAI: GPT-6 Luna')
    expect(trigger.attributes('aria-haspopup')).toBe('listbox')
    await trigger.trigger('click')
    await nextTick()
    expect(trigger.attributes('aria-expanded')).toBe('true')
    expect(w.get('[data-test="model-picker-group-head"]').text()).toContain('OpenAI')
    const search = w.get('[data-test="model-picker-search"]')
    await search.trigger('keydown', { key: 'ArrowDown' })
    expect(search.attributes('aria-activedescendant')).toBeTruthy()
    await search.trigger('keydown', { key: 'Enter' })
    expect(w.emitted('update:modelValue')).toBeTruthy()
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    w.unmount()
  })

  it('Escape closes the list', async () => {
    const w = await open({ models: ROUTED })
    await w.get('[data-test="model-picker-search"]').trigger('keydown', { key: 'Escape' })
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    expect(w.emitted('update:modelValue')).toBeFalsy()
    w.unmount()
  })
})

describe('ModelPicker theming and capability chips', () => {
  const CAPABLE = [
    { id: M(1), name: 'Seer', model_id: 'openai/seer', metadata: { capabilities: ['image_input', 'reasoning'] } },
    { id: M(2), name: 'Plain', model_id: 'openai/plain', metadata: {} },
  ]

  it('uses no emoji: chips and capability badges carry Lucide icons, hidden from assistive tech', async () => {
    const w = await open({ models: CAPABLE })
    await w.get('[data-test="model-group-:openai"]').trigger('click')
    expect(w.text()).not.toMatch(/\p{Extended_Pictographic}/u)
    const chips = w.findAll('.mp-chip')
    expect(chips.map((c) => c.text())).toEqual(['Vision', 'Reasoning', 'Coding', 'Tools', 'Long context', 'Free'])
    for (const chip of chips) {
      expect(chip.attributes('aria-label')).toMatch(/^Only .+ models$/)
      expect(chip.get('svg').attributes('aria-hidden')).toBe('true')
    }
    expect(w.findAll(`[data-test="model-option-${M(1)}"] .mp-cap svg`)).toHaveLength(2)
    w.unmount()
  })

  it('a chip is a toggle (aria-pressed) that filters the list', async () => {
    const w = await open({ models: CAPABLE })
    await w.get('[data-test="model-group-:openai"]').trigger('click')
    const vision = w.get('[data-test="model-filter-image_input"]')
    expect(vision.attributes('aria-pressed')).toBe('false')
    await vision.trigger('click')
    expect(vision.attributes('aria-pressed')).toBe('true')
    expect(w.find(`[data-test="model-option-${M(2)}"]`).exists()).toBe(false)
    expect(w.find(`[data-test="model-option-${M(1)}"]`).exists()).toBe(true)
    w.unmount()
  })

  it('draws with the app theme tokens, never a fixed light colour', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(`${process.cwd()}/src/components/common/ModelPicker.vue`, 'utf8')
    const style = src.slice(src.indexOf('<style'))
    const template = src.slice(0, src.indexOf('<script'))
    expect(template).not.toMatch(/#[0-9a-f]{3,6}\b|bg-white|text-white/i)
    expect(style.replace(/color: #fff;/g, '')).not.toMatch(/#[0-9a-f]{3,6}\b/i)
  })
})

describe('ModelPicker lists AADML hosted models whether they run or not (ADM-1365)', () => {
  const HOSTED = [
    { id: M(30), name: 'Qwen3 0.6B (AADML)', model_id: 'qwen3-0-6b', supports_tools: true,
      metadata: { ready_model: 'qwen3-0-6b', running: false, why_not: 'Qwen3 0.6B is not running now. AADML starts it.',
                  price_per_1000_tokens: '0.0005' } },
    { id: M(31), name: 'Qwen3-VL (AADML)', model_id: 'qwen3-vl', supports_vision: true,
      metadata: { ready_model: 'qwen3-vl', running: true, vision: true, price_per_1000_tokens: '0.001' } },
  ]

  it('groups them under AADML, says why one is not running, and never chooses it', async () => {
    const w = await open({ models: HOSTED })
    expect(w.text()).toContain('AADML')
    await w.get('[data-test="model-group-:aadml"]').trigger('click')
    const off = w.get(`[data-test="model-option-${M(30)}"]`)
    expect(off.attributes('disabled')).toBeDefined()
    expect(w.get(`[data-test="model-why-${M(30)}"]`).text()).toContain('not running now')
    expect(off.text()).toContain('$0.0005 per 1K tokens')
    w.vm.select(HOSTED[0])
    expect(w.emitted('update:modelValue')).toBeUndefined()
    await w.get(`[data-test="model-option-${M(31)}"]`).trigger('click')
    expect(w.emitted('update:modelValue')[0]).toEqual([M(31)])
    w.unmount()
  })
})
