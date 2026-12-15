// @vitest-environment jsdom
// ADM-1557: the one editor for the model limits, used by the platform, an organization and a workspace.
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import LlmLimitsEditor from './LlmLimitsEditor.vue'

const ABSOLUTE = {
  max_input_tokens: 500000, max_images_per_turn: 20,
  max_image_bytes: 20971520, max_image_width: 8192, max_image_height: 8192,
}
const ORG_LAYERS = [{ label: 'platform', values: { max_input_tokens: 250000 } }]
const WS_LAYERS = [
  { label: 'platform', values: { max_input_tokens: 250000 } },
  { label: 'organization', values: { max_input_tokens: 120000, max_images_per_turn: 30 } },
]
const field = (w, key) => w.find(`[data-test="llm-${key}"]`)
const lastEmit = (w) => w.emitted('update:modelValue').at(-1)[0]

describe('LlmLimitsEditor on the platform (no layers above)', () => {
  it('a set value is not capped and blank is the absolute default', async () => {
    const w = mount(LlmLimitsEditor, { props: { modelValue: {}, absolute: ABSOLUTE } })
    expect(field(w, 'max_input_tokens').text()).toContain('Blank = default 500,000 tokens')
    expect(field(w, 'max_input_tokens').find('input').attributes('max')).toBeUndefined()
    await field(w, 'max_input_tokens').find('input').setValue('900000')
    expect(lastEmit(w).max_input_tokens).toBe(900000)
  })

  it('keeps the other platform settings it holds', async () => {
    const w = mount(LlmLimitsEditor, { props: { modelValue: { prompt_cache_enabled: false }, absolute: ABSOLUTE } })
    await field(w, 'max_images_per_turn').find('input').setValue('5')
    expect(lastEmit(w)).toEqual({ prompt_cache_enabled: false, max_images_per_turn: 5 })
  })
})

describe('LlmLimitsEditor in an organization (the platform above)', () => {
  const mountOrg = (props = {}) => mount(LlmLimitsEditor, {
    props: { modelValue: {}, absolute: ABSOLUTE, layers: ORG_LAYERS, ...props } })

  it('loads a current value and emits the parsed integer', async () => {
    const w = mountOrg({ modelValue: { max_input_tokens: 120000 } })
    expect(field(w, 'max_input_tokens').find('input').element.value).toBe('120000')
    await field(w, 'max_input_tokens').find('input').setValue('100000')
    expect(lastEmit(w).max_input_tokens).toBe(100000)
    expect(w.emitted('change')).toBeTruthy()
  })

  it('caps at the platform limit, says so, and clamps a higher value', async () => {
    const w = mountOrg()
    const input = field(w, 'max_input_tokens').find('input')
    expect(input.attributes('max')).toBe('250000')
    expect(input.attributes('placeholder')).toBe('platform: 250,000')
    expect(field(w, 'max_input_tokens').text()).toContain('max 250,000 (platform limit)')
    await input.setValue('999999')
    expect(lastEmit(w).max_input_tokens).toBe(250000)
    expect(w.find('[data-test="capped-max_input_tokens"]').text()).toContain('platform limit (250,000)')
  })

  it('falls back to the absolute guard where the platform sets nothing, even with no API values', () => {
    const w = mount(LlmLimitsEditor, { props: { modelValue: {}, absolute: {}, layers: [{ label: 'platform', values: {} }] } })
    const input = field(w, 'max_image_bytes').find('input')
    expect(input.attributes('max')).toBe('20971520')
    expect(input.attributes('placeholder')).toBe('absolute default: 20,971,520')
  })

  it('blank removes the key (the platform limit applies)', async () => {
    const w = mountOrg({ modelValue: { max_input_tokens: 120000 } })
    await field(w, 'max_input_tokens').find('input').setValue('')
    expect('max_input_tokens' in lastEmit(w)).toBe(false)
  })

  it('never sends a platform-only switch, even one already stored', async () => {
    const w = mountOrg({ modelValue: { max_input_tokens: 120000, prompt_cache_enabled: false, durable_steps_enabled: true } })
    await field(w, 'image_downscale_enabled').find('input').setValue(false)
    expect(lastEmit(w)).toEqual({ max_input_tokens: 120000, image_downscale_enabled: false })
    expect(w.text()).not.toContain('Prompt caching')
  })

  it('shows the API errors on their field and is read-only when disabled', () => {
    const w = mountOrg({ disabled: true, errors: { max_input_tokens: "'max_input_tokens' (400000) exceeds the platform limit (250000)" } })
    expect(w.find('[data-test="err-max_input_tokens"]').text()).toContain('exceeds the platform limit')
    expect(w.findAll('input').every((i) => i.element.disabled)).toBe(true)
  })
})

describe('LlmLimitsEditor in a workspace (the platform and the organization above)', () => {
  it('is capped by the LOWEST layer above it, and names that layer', async () => {
    const w = mount(LlmLimitsEditor, { props: { modelValue: {}, absolute: ABSOLUTE, layers: WS_LAYERS } })
    // the organization (120,000) is lower than the platform (250,000)
    expect(field(w, 'max_input_tokens').find('input').attributes('max')).toBe('120000')
    expect(field(w, 'max_input_tokens').text()).toContain('organization limit')
    // the organization's 30 images is above the absolute guard (20): the guard binds
    expect(field(w, 'max_images_per_turn').find('input').attributes('max')).toBe('20')
    expect(field(w, 'max_images_per_turn').text()).toContain('absolute default')
    await field(w, 'max_input_tokens').find('input').setValue('200000')
    expect(lastEmit(w).max_input_tokens).toBe(120000)
  })
})
