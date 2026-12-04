// @vitest-environment jsdom
// ADM-1470 on the Run agent step's Settings: "Match the next step" (Output = Typed fields from the next Tool step's
// inputs), an output field's "Allowed values", and "Input from earlier steps" (cleared stays "").
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import AgentRunSettings from './AgentRunSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'
import { mergeOutputFields } from './matchNextStep'
import { resetToolInputs } from './toolInputs'

const VIDEO = [
  { name: 'prompt', type: 'string', required: true, description: 'What the video shows' },
  { name: 'model', type: 'string', required: false, required_when: 'no_agent', enum: ['veo-3', 'kling-2'], enum_labels: { 'veo-3': 'Veo 3' } },
  { name: 'duration', type: 'int', required: false },
]
const api = vi.hoisted(() => ({ get: vi.fn(async () => ({ data: [] })), getWorkflowToolInputs: vi.fn() }))
vi.mock('@/services/api', () => ({ default: api }))

let wrapper
beforeEach(() => { resetToolInputs(); api.getWorkflowToolInputs.mockImplementation(async (tool) => ({ data: { tool, inputs: VIDEO } })) })
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

async function mountAgent(data, { next = true } = {}) {
  const nodes = [{ id: 'ask', type: 'agent.run', data }]
  const edges = []
  if (next) {
    nodes.push({ id: 'video', type: 'action.tool', data: { tool: 'GENERATE_VIDEO', label: 'Make the video', params: {} } })
    edges.push({ id: 'e1', source: 'ask', target: 'video' })
  }
  const ctx = editorHarness({ nodeId: 'ask', nodes, edges, render: () => h(AgentRunSettings, { section: 'settings' }) })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  await flushPromises()
  return ctx
}
const button = (text) => wrapper.findAll('button').find((b) => b.text().includes(text))

describe('Match the next step', () => {
  it('sets Output to Typed fields with the tool\'s inputs (type, required, allowed values), keeping the other fields', async () => {
    const ctx = await mountAgent({ prompt: 'Write', output_mode: 'text', output_schema: [{ name: 'notes', type: 'string', required: false }, { name: 'prompt', type: 'string', description: 'mine' }] })
    const btn = button('Match the next step')
    expect(btn.text()).toContain('Make the video')
    await btn.trigger('click')
    await flushPromises()
    expect(ctx.editor.data.value.output_mode).toBe('schema')
    expect(ctx.editor.data.value.output_schema).toEqual([
      { name: 'prompt', type: 'string', required: true, description: 'What the video shows' },
      { name: 'model', type: 'string', required: true, enum: ['veo-3', 'kling-2'] },
      { name: 'duration', type: 'number', required: false },
      { name: 'notes', type: 'string', required: false },
    ])
    expect(wrapper.get('[role="status"]').text()).toContain('2 fields added, 1 field updated')
    expect(ctx.save()).toBe(true)
    expect(ctx.history.past.value).toHaveLength(1)
  })

  it('is not offered when the step does not feed a Tool step', async () => {
    await mountAgent({ prompt: 'Write' }, { next: false })
    expect(button('Match the next step')).toBeUndefined()
  })

  it('says why when the tool\'s inputs cannot be read', async () => {
    api.getWorkflowToolInputs.mockRejectedValue({ response: { status: 404 } })
    const ctx = await mountAgent({ prompt: 'Write' })
    await button('Match the next step').trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('not one you can use')
    expect(ctx.editor.dirty.value).toBe(false)
  })

  it('mergeOutputFields keeps a description the person wrote when the tool has none', () => {
    expect(mergeOutputFields([{ name: 'a', type: 'string', description: 'mine' }], [{ name: 'a', type: 'number', required: true }]))
      .toEqual([{ name: 'a', type: 'number', required: true, description: 'mine' }])
  })
})

describe('Allowed values of an output field', () => {
  it('opens under the row, saves the values (numbers for a number field), and empty removes them', async () => {
    const ctx = await mountAgent({ prompt: 'Write', output_mode: 'schema', output_schema: [{ name: 'tone', type: 'string' }, { name: 'n', type: 'number' }] }, { next: false })
    const toggle = wrapper.get('button[aria-label="Allowed values of field 1"]')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    await toggle.trigger('click')
    const input = wrapper.get('input[id$="-in"]')
    expect(wrapper.get(`label[for="${input.attributes('id')}"]`).text()).toBe('Allowed values of tone')
    await input.setValue('calm, bold, calm')
    expect(ctx.editor.data.value.output_schema[0]).toEqual({ name: 'tone', type: 'string', enum: ['calm', 'bold'] })
    expect(wrapper.get('button[aria-label="Allowed values of field 1: 2 set"]').exists()).toBe(true)
    await wrapper.get('button[aria-label="Allowed values of field 2"]').trigger('click')
    await wrapper.findAll('input[id$="-in"]')[1].setValue('5, x, 10')
    expect(ctx.editor.data.value.output_schema[1].enum).toEqual([5, 10])
    await wrapper.findAll('input[id$="-in"]')[0].setValue('')
    expect(ctx.editor.data.value.output_schema[0]).toEqual({ name: 'tone', type: 'string' })
  })
})

describe('Input from earlier steps', () => {
  it('is under the prompt with its help; clearing it keeps ""', async () => {
    const ctx = await mountAgent({ prompt: 'Write', input: '{{nodes.fetch.output.text}}' }, { next: false })
    const label = wrapper.findAll('label').find((l) => l.text().startsWith('Input from earlier steps'))
    const field = wrapper.get(`#${label.attributes('for')}`)
    expect(field.element.value).toBe('{{nodes.fetch.output.text}}')
    expect(wrapper.text()).toContain('A line between steps only sets the order.')
    field.element.value = ''
    await field.trigger('input')
    expect(ctx.editor.data.value.input).toBe('')
    expect(ctx.save()).toBe(true)
    expect(ctx.doc.nodes.value[0].data.input).toBe('')
  })
})
