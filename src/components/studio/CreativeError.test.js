// @vitest-environment jsdom
// A refusal says the field and the models that can, in words (live 2026-10-28: "model: Choose a video model first.
// Alternatives: [object Object], [object Object]").
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import CreativeError from './CreativeError.vue'
const KLING_ROUTE = '00000000-0000-4000-8000-000000000001'
const KLING_OWN_KEY = '00000000-0000-4000-8000-000000000002'
const WAN_ROUTE = '00000000-0000-4000-8000-000000000003'

describe('CreativeError', () => {
  it('names the field and the models that can, never [object Object]', () => {
    const w = mount(CreativeError, { props: { error: { field: 'model', message: 'Choose a video model first.',
      alternatives: [{ route_id: KLING_ROUTE, model_id: 'a/b', name: 'Kling 3.0 Pro' }, { route_id: KLING_OWN_KEY, model_id: 'c/d', name: 'Kling 3.0 Pro' }, { route_id: WAN_ROUTE, model_id: 'x/wan' }] } } })
    expect(w.text()).toBe('Model: Choose a video model first. Models that can: Kling 3.0 Pro, x/wan.')
    expect(w.text()).not.toContain('object')
  })
  it('says a request field in words', () => {
    const w = mount(CreativeError, { props: { error: { field: 'request.upscale_factor', message: 'this model enlarges 1.5× to 3×' } } })
    expect(w.text()).toBe('Upscale factor: this model enlarges 1.5× to 3×')
  })
})
