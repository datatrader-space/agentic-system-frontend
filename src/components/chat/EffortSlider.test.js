// @vitest-environment jsdom
// The Effort control offers only what is true for the agent's model and configuration (2026-09-17):
//   * a model that cannot reason → no control at all
//   * reasoning off in the agent's settings → a fixed "Off", nothing to pick
//   * otherwise → Auto + exactly the levels this model accepts (up to Extra high and Max), and Off only where the
//     model really stops reasoning (2026-12-08); Auto names what it runs at (High for the Coding Agent)
import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import EffortSlider from './EffortSlider.vue'
import { useChatStore } from '../../stores/useChatStore'

const dots = (w) => w.findAll('.eff-dot').map((d) => d.attributes('data-test'))

describe('EffortSlider — offers what the model accepts', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('unknown options keep the full range (never hides a setting the backend may accept)', () => {
    const w = mount(EffortSlider, { props: { options: null } })
    expect(dots(w)).toEqual(['effort-auto', 'effort-off', 'effort-minimal', 'effort-low', 'effort-medium', 'effort-high',
      'effort-xhigh', 'effort-max'])
  })

  it('a model that cannot reason shows no control', () => {
    const w = mount(EffortSlider, { props: { options: { enabled: true, supported: false, levels: [] } } })
    expect(w.find('[data-test="composer-effort"]').exists()).toBe(false)
  })

  it('reasoning off in the agent config shows a fixed Off and clears any pick', () => {
    const chat = useChatStore()
    chat.reasoningEffort = 'high'
    const w = mount(EffortSlider, { props: { options: { enabled: false, supported: true, levels: ['low', 'medium', 'high'] } } })
    expect(w.find('[data-test="effort-locked-off"]').text()).toBe('(Off)')
    expect(w.find('[role="slider"]').exists()).toBe(false)
    expect(chat.reasoningEffort).toBe('')
  })

  it('reasoning on offers Auto plus the provider levels only', () => {
    const w = mount(EffortSlider, { props: { options: { enabled: true, supported: true, levels: ['low', 'high'] } } })
    expect(dots(w)).toEqual(['effort-auto', 'effort-low', 'effort-high'])
  })

  it('a stored level the model does not accept falls back to Auto', () => {
    const chat = useChatStore()
    chat.reasoningEffort = 'medium'
    mount(EffortSlider, { props: { options: { enabled: true, supported: true, levels: ['low', 'high'] } } })
    expect(chat.reasoningEffort).toBe('')
  })

  it('a model with every level offers Off, Extra high and Max, and Auto says it runs at High', () => {
    const w = mount(EffortSlider, { props: { options: { enabled: true, supported: true, canTurnOff: true,
      default: 'high', levels: ['low', 'medium', 'high', 'xhigh', 'max'] } } })
    expect(dots(w)).toEqual(['effort-auto', 'effort-off', 'effort-low', 'effort-medium', 'effort-high', 'effort-xhigh',
      'effort-max'])
    expect(w.find('[data-test="effort-value"]').text()).toBe('(Auto · High)')
    expect(w.find('[role="slider"]').attributes('aria-valuetext')).toBe('Auto · High')
  })

  it('a model that cannot stop reasoning offers no Off', () => {
    const w = mount(EffortSlider, { props: { options: { enabled: true, supported: true, canTurnOff: false,
      default: 'medium', levels: ['low', 'medium', 'high', 'xhigh', 'max'] } } })
    expect(dots(w)).not.toContain('effort-off')
  })

  it('picking Max and Extra high shows their plain names', async () => {
    const chat = useChatStore()
    const w = mount(EffortSlider, { props: { options: { enabled: true, supported: true, canTurnOff: true,
      default: 'high', levels: ['low', 'medium', 'high', 'xhigh', 'max'] } } })
    await w.find('[role="slider"]').trigger('keydown', { key: 'End' })
    expect(chat.reasoningEffort).toBe('max')
    expect(w.find('[data-test="effort-value"]').text()).toBe('(Max)')
    await w.find('[role="slider"]').trigger('keydown', { key: 'ArrowLeft' })
    expect(chat.reasoningEffort).toBe('xhigh')
    expect(w.find('[data-test="effort-value"]').text()).toBe('(Extra high)')
  })

  it('keyboard End picks the highest offered level', async () => {
    const chat = useChatStore()
    const w = mount(EffortSlider, { props: { options: { enabled: true, supported: true, levels: ['low', 'medium', 'high'] } } })
    await w.find('[role="slider"]').trigger('keydown', { key: 'End' })
    expect(chat.reasoningEffort).toBe('high')
  })
})
