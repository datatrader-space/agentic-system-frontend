// @vitest-environment jsdom
// ADM-1548: Fail if (logic.fail_if): its condition is one Router route's filters (the same FilterRows), its message and
// note are the registry's own fields; NodeSettings draws it from the registry (the committed fixture).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import NodeSettings from './NodeSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'
import { wfDefaultData } from '@/config/wfNodeDefinitions'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }))

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

function mountFailIf(data) {
  const ctx = editorHarness({
    nodeId: 'gate', nodes: [{ id: 'qa', type: 'agent.run', data: {} }, { id: 'gate', type: 'logic.fail_if', data }],
    edges: [{ id: 'e1', source: 'qa', target: 'gate' }], render: () => h(NodeSettings, { tab: 'settings' }),
  })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
const saved = (ctx) => ctx.doc.nodes.value.find((n) => n.id === 'gate').data

describe('FailIfSettings', () => {
  it('a new step starts with one empty filter and no message, as the registry defaults say', () => {
    expect(wfDefaultData('logic.fail_if')).toEqual({ condition: { match: 'all', filters: [{ left: '', op: 'eq', right: '' }] }, message: '' })
  })

  it('draws the filter rows, the message and the note; never the "no settings" notification', () => {
    mountFailIf(wfDefaultData('logic.fail_if'))
    expect(wrapper.text()).not.toContain('has no settings the builder knows')
    expect(wrapper.text()).toContain('Condition')
    expect(wrapper.text()).toContain('Message')
    expect(wrapper.text()).toContain('When the condition is true this step fails with the message')
    expect(wrapper.findAll('.fr-filter')).toHaveLength(1)
  })

  it('saves the condition as {match, filters} and the message with its {{ }} values', async () => {
    const ctx = mountFailIf(wfDefaultData('logic.fail_if'))
    await wrapper.get('input[id$="-0-left"]').setValue('{{nodes.qa.output.passed}}')
    await wrapper.get('.fr-op').setValue('ne')
    await wrapper.get('input[id$="-0-right"]').setValue('true')
    const message = wrapper.findAll('textarea').find((t) => t.attributes('placeholder')?.startsWith('QA rejected'))
    await message.setValue('QA rejected the change: {{nodes.qa.output.text}}')
    ctx.save()
    expect(saved(ctx)).toEqual({
      condition: { match: 'all', filters: [{ left: '{{nodes.qa.output.passed}}', op: 'ne', right: 'true' }] },
      message: 'QA rejected the change: {{nodes.qa.output.text}}',
    })
  })

  it('with no filters says one is needed; a second filter offers All or Any', async () => {
    const ctx = mountFailIf({ condition: { match: 'all', filters: [] }, message: 'x' })
    expect(wrapper.text()).toContain('Add at least one filter.')
    await wrapper.get('.fr-add').trigger('click')
    await wrapper.get('.fr-add').trigger('click')
    await wrapper.get('select[id$="-m"]').setValue('any')
    ctx.save()
    expect(saved(ctx).condition.match).toBe('any')
    expect(saved(ctx).condition.filters).toHaveLength(2)
    expect(wrapper.text()).not.toContain('Add at least one filter.')
  })
})
