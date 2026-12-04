// @vitest-environment jsdom
// ADM-1448 Phase 4: "Each camera frame" settings: its Inputs as typed rows (name, type, default), the default field
// following the type, problems said at the row, and the rows saved as the trigger's data.inputs.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }))

const { default: NodeSettings } = await import('./NodeSettings.vue')
const { editorHarness } = await import('../wfNodeModal.testHarness')
const { wfDef } = await import('@/config/wfNodeDefinitions')

const TYPE = 'trigger.frame'
let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

function mountStep(data = { inputs: [] }, { readOnly = false } = {}) {
  const ctx = editorHarness({ nodeId: 'f', nodes: [{ id: 'f', type: TYPE, data }], readOnly, render: () => h(NodeSettings, { tab: 'settings' }) })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
const saved = (ctx) => { expect(ctx.save()).toBe(true); return ctx.doc.nodes.value[0].data }

describe('the frame trigger window', () => {
  it('draws the registry\'s note and the Inputs, empty at first', async () => {
    mountStep()
    await flushPromises()
    expect(wfDef(TYPE).fields.find((f) => f.key === 'inputs')).toBeTruthy()
    expect(wrapper.text()).toContain('Inputs (optional)')
    expect(wrapper.text()).toContain('No inputs.')
  })

  it('adds a typed row; the default follows the type; the rows are saved as data.inputs', async () => {
    const ctx = mountStep()
    await flushPromises()
    await wrapper.findAll('button').find((b) => b.text() === 'Add input').trigger('click')
    const name = wrapper.get('input[id$="-n0"]')
    await name.setValue('classes')
    await wrapper.get('select[id$="-t0"]').setValue('list')
    await wrapper.get('input[id$="-d0"]').setValue('person, car')
    expect(wrapper.text()).toContain('{{trigger.inputs.classes}}')
    await wrapper.findAll('button').find((b) => b.text() === 'Add input').trigger('click')
    await wrapper.get('input[id$="-n1"]').setValue('loud')
    await wrapper.get('select[id$="-t1"]').setValue('boolean')
    const box = wrapper.get('input[id$="-d1"]')
    expect(box.attributes('type')).toBe('checkbox')
    await box.setValue(true)
    expect(saved(ctx).inputs).toEqual([{ name: 'classes', type: 'list', default: 'person, car' }, { name: 'loud', type: 'boolean', default: true }])
  })

  it('says a bad name and a number default that is not one, at the row', async () => {
    mountStep({ inputs: [{ name: '2x', type: 'text', default: '' }, { name: 'min', type: 'number', default: 'lots' }] })
    await flushPromises()
    expect(wrapper.get('input[id$="-n0"]').attributes('aria-invalid')).toBe('true')
    expect(wrapper.text()).toContain('A name is a letter or _')
    expect(wrapper.text()).toContain('The default is a number.')
  })

  it('removes a row, and offers no change when read only', async () => {
    const ctx = mountStep({ inputs: [{ name: 'a', type: 'text', default: '' }, { name: 'b', type: 'text', default: '' }] })
    await flushPromises()
    await wrapper.get('button[aria-label="Remove input a"]').trigger('click')
    expect(saved(ctx).inputs).toEqual([{ name: 'b', type: 'text', default: '' }])
    wrapper.unmount()
    mountStep({ inputs: [{ name: 'a', type: 'text', default: '' }] }, { readOnly: true })
    await flushPromises()
    expect(wrapper.find('button[aria-label="Remove input a"]').exists()).toBe(false)
    expect(wrapper.get('input[id$="-n0"]').attributes('disabled')).toBeDefined()
  })
})
