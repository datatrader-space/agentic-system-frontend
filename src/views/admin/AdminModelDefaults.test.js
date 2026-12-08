// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import AdminModelDefaults from './AdminModelDefaults.vue'

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
vi.mock('../../services/api', () => ({ default: api }))

// A model row is named by its UUID (ADM-1452).
const LUNA = '00000000-0000-4000-8000-000000000001'
const GEMINI = '00000000-0000-4000-8000-000000000002'
const FLASH = '00000000-0000-4000-8000-000000000007'
const luna = { id: LUNA, name: 'GPT-6 Luna', model_id: 'openai/gpt-6-luna', provider_name: 'Platform OpenRouter', pricing_input: '0.000001', pricing_output: '0.000004' }
const gemini = { id: GEMINI, name: 'Gemini 2.5 Flash', model_id: 'google/gemini-2.5-flash', provider_name: 'Platform OpenRouter' }
const payload = (main = luna) => ({ slots: [
  { slot: 'default_model', label: 'Main model', model: main, options: [luna, gemini] },
  { slot: 'video_input_model', label: 'Video input', model: gemini, options: [gemini] },
  { slot: 'audio_model', label: 'Audio generation', model: null, options: [] },
  { slot: 'fast_model', label: 'Fast model', model: null, options: [luna, gemini] },
] })

const stubs = {
  ModelPicker: {
    props: ['modelValue', 'models', 'placeholder'],
    emits: ['update:modelValue'],
    template: '<select class="picker" :value="modelValue ?? \'\'" @change="$emit(\'update:modelValue\', $event.target.value || null)"><option value="">{{ placeholder }}</option><option v-for="m in models" :key="m.id" :value="m.id">{{ m.name }}</option></select>',
  },
}

beforeEach(() => {
  api.get.mockReset().mockResolvedValue({ data: payload() })
  api.put.mockReset()
})

describe('AdminModelDefaults (PLATFORM_MODEL_DEFAULTS_PLAN.md)', () => {
  it('shows each job with its default, its price, and says when no model can do it', async () => {
    const w = mount(AdminModelDefaults, { global: { stubs } })
    await flushPromises()
    expect(api.get).toHaveBeenCalledWith('/admin/platform-model-defaults/')
    const main = w.get('[data-test="default-default_model"]')
    expect(main.text()).toContain('Main model')
    expect(main.text()).toContain('$1.00 in / $4.00 out per 1M tokens')
    expect(w.get('[data-test="default-audio_model"]').text()).toContain('No platform model can do this yet')
    expect(w.get('[data-test="defaults-save"]').attributes('disabled')).toBeDefined()   // nothing changed yet
  })

  it('saves only what changed', async () => {
    api.put.mockResolvedValue({ data: payload(gemini) })
    const w = mount(AdminModelDefaults, { global: { stubs } })
    await flushPromises()
    await w.get('[data-test="default-default_model"] select').setValue(GEMINI)
    await w.get('[data-test="defaults-save"]').trigger('click')
    await flushPromises()
    expect(api.put).toHaveBeenCalledExactlyOnceWith('/admin/platform-model-defaults/', { default_model: GEMINI })
    expect(w.text()).toContain('Saved')
  })

  it('shows why a default was refused, next to it', async () => {
    api.put.mockRejectedValue({ response: { data: { error: { message: 'Some defaults were not saved.', fields: { default_model: 'openai/x cannot do the Main model job.' } } } } })
    const w = mount(AdminModelDefaults, { global: { stubs } })
    await flushPromises()
    await w.get('[data-test="default-default_model"] select').setValue(GEMINI)
    await w.get('[data-test="defaults-save"]').trigger('click')
    await flushPromises()
    expect(w.get('[data-test="default-default_model"]').text()).toContain('cannot do the Main model job')
    expect(w.text()).toContain('Some defaults were not saved.')
  })
})

describe('the Fast model slot (AGENT_ENGINE_CAPABILITIES_PLAN.md section 9, D5)', () => {
  it('is listed with what it is for, and saves like every other slot', async () => {
    api.put.mockResolvedValue({ data: payload() })
    const w = mount(AdminModelDefaults, { global: { stubs } })
    await flushPromises()
    const fast = w.get('[data-test="default-fast_model"]')
    expect(fast.text()).toContain('Fast model')
    expect(fast.text()).toContain('Small steps: summaries, notes, Explore subagents.')
    await fast.get('select').setValue(GEMINI)
    await w.get('[data-test="defaults-save"]').trigger('click')
    await flushPromises()
    expect(api.put).toHaveBeenCalledExactlyOnceWith('/admin/platform-model-defaults/', { fast_model: GEMINI })
  })

  it('is still named when the server sends no label for it', async () => {
    api.get.mockResolvedValue({ data: { slots: [{ slot: 'fast_model', label: '', model: null, options: [] }] } })
    const w = mount(AdminModelDefaults, { global: { stubs } })
    await flushPromises()
    expect(w.get('[data-test="default-fast_model"] .md-label').text()).toBe('Fast model')
  })
})

describe('AdminModelDefaults: the voice replies are spoken in (VOICE_NOTES_PLAN.md)', () => {
  const flash = { id: FLASH, name: 'Eleven Flash v2.5', model_id: 'eleven_flash_v2_5', provider_name: 'Eleven Lab' }
  const withAudio = (voice = null) => ({ audio_voice: voice, slots: [
    { slot: 'default_model', label: 'Main model', model: luna, options: [luna] },
    { slot: 'audio_model', label: 'Audio generation', model: flash, options: [flash] },
  ] })
  const voices = { listed: true, voices: [
    { voice_id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah', preview_url: 'https://x.test/sarah.mp3' },
    { voice_id: 'JBFqnCBsd6RMkjVDRZzb', name: 'George', preview_url: '' },
  ] }

  beforeEach(() => {
    api.get.mockReset().mockImplementation((url) => Promise.resolve({
      data: url.endsWith('/voices/') ? voices : withAudio() }))
  })

  it('lists the voices of the saved Audio generation model and saves the one chosen', async () => {
    api.put.mockResolvedValue({ data: withAudio({ voice_id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah' }) })
    const w = mount(AdminModelDefaults, { global: { stubs } })
    await flushPromises()
    expect(api.get).toHaveBeenCalledWith('/admin/platform-model-defaults/voices/')
    const sel = w.get('[data-test="voice-select"]')
    expect(sel.text()).toContain('Sarah')
    await sel.setValue('EXAVITQu4vr4xnSDxMaL')
    expect(w.find('[data-test="voice-sample"]').exists()).toBe(true)
    await w.get('[data-test="defaults-save"]').trigger('click')
    await flushPromises()
    expect(api.put).toHaveBeenCalledExactlyOnceWith('/admin/platform-model-defaults/',
      { audio_voice: { voice_id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah' } })
  })

  it('asks to save a new Audio generation model before choosing its voice', async () => {
    const w = mount(AdminModelDefaults, { global: { stubs } })
    await flushPromises()
    await w.get('[data-test="default-audio_model"] select').setValue('')
    expect(w.get('[data-test="default-audio-voice"]').text()).toContain('Save the Audio generation model first')
    expect(w.find('[data-test="voice-select"]').exists()).toBe(false)
  })
})
