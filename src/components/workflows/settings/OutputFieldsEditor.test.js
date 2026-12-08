// @vitest-environment jsdom
// ONE typed-fields editor for both AI steps (ADM-1471 part A): the AI Agent's "Typed fields" (AgentRunSettings) and the
// Model call's "Structured" output (ModelCallOutput) draw the same OutputFieldsEditor and store the same list. An older
// Model call keeps its JSON Schema box; and the AI Agent is a saved agent or built here (AgentSourceField).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import AgentRunSettings from './AgentRunSettings.vue'
import ModelCallOutput from './ModelCallOutput.vue'
import OutputFieldsEditor from './OutputFieldsEditor.vue'
import { editorHarness } from '../wfNodeModal.testHarness'
import { hydrateNode, serializeNode } from '../wfNodeData'

const api = vi.hoisted(() => ({
  get: vi.fn(async () => ({ data: [] })), getWorkflowAgentUsage: vi.fn(async () => ({ data: {} })),
  listProjects: vi.fn(async () => ({ data: { projects: [] } })), getLlmModels: vi.fn(async () => ({ data: [] })),
}))
vi.mock('@/services/api', () => ({ default: api }))

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

// The agent's and its model's ids are UUIDs, as the API names them (ADM-1452); the old number is the last digits.
const AGENT = '00000000-0000-4000-8000-000000000007'
const MODEL = '00000000-0000-4000-8000-000000000003'
const AGENTS = [{ id: AGENT, name: 'Helper', default_model: MODEL, default_model_name: 'GPT Fast', tools_count: 2 }]
async function mountStep(type, data, render) {
  const ctx = editorHarness({ nodeId: 's', nodes: [{ id: 's', type, data }], agents: AGENTS, render: () => h(render) })
  wrapper = mount(ctx.Host, { attachTo: document.body, global: { stubs: { Icon: true } } })
  await flushPromises()
  return ctx
}
const Settings = { render: () => h(AgentRunSettings, { section: 'settings' }) }
const AgentTab = { render: () => h(AgentRunSettings, { section: 'agent' }) }

describe('the shared output fields editor', () => {
  it('the AI Agent\'s Typed fields and the Model call\'s Structured output draw the same editor', async () => {
    await mountStep('agent.run', { prompt: 'p', output_mode: 'schema', output_schema: [{ name: 'key', type: 'string', required: true }] }, Settings)
    expect(wrapper.findComponent(OutputFieldsEditor).exists()).toBe(true)
    wrapper.unmount()
    await mountStep('llm.call', { prompt: 'p', output_mode: 'schema', output_schema: [{ name: 'key', type: 'string', required: true }] }, ModelCallOutput)
    expect(wrapper.findComponent(OutputFieldsEditor).exists()).toBe(true)
    expect(wrapper.find('input[aria-label="Field 1 name"]').element.value).toBe('key')
  })

  it('adds, edits (with a description) and removes fields as one list', async () => {
    const ctx = await mountStep('llm.call', { prompt: 'p', output_mode: 'schema', output_schema: [] }, ModelCallOutput)
    await wrapper.find('.of-add').trigger('click')
    await wrapper.find('input[aria-label="Field 1 name"]').setValue('priority')
    await wrapper.find('select[aria-label="Field 1 type"]').setValue('number')
    await wrapper.find('.of-req input').setValue(true)
    await wrapper.find('input[aria-label="Field 1 description"]').setValue('1 is the highest')
    expect(ctx.editor.data.value.output_schema).toEqual([{ name: 'priority', type: 'number', required: true, description: '1 is the highest' }])
    await wrapper.find('input[aria-label="Field 1 description"]').setValue('')
    expect(ctx.editor.data.value.output_schema[0]).not.toHaveProperty('description')
    await wrapper.find('button[aria-label="Remove field 1"]').trigger('click')
    expect(ctx.editor.data.value.output_schema).toEqual([])
  })
})

describe('a Model call\'s output: Text or Structured', () => {
  it('a new step offers Text and Structured only; Structured stores a list of fields', async () => {
    const ctx = await mountStep('llm.call', hydrateNode('llm.call', { prompt: 'p', output_mode: 'text', output_schema_json: '' }), ModelCallOutput)
    expect(wrapper.findAll('select[name="output"] option').map((o) => o.text())).toEqual(['Text', 'Structured'])
    await wrapper.find('select[name="output"]').setValue('schema')
    expect(ctx.editor.data.value).toMatchObject({ output_mode: 'schema', output_schema: [] })
    expect(ctx.editor.data.value).not.toHaveProperty('output_schema_json')
  })

  it('an older JSON Schema step keeps its box and round-trips unchanged; a fields list is stored as a list', async () => {
    const legacy = { prompt: 'p', output_mode: 'schema', output_schema: { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] } }
    const edited = hydrateNode('llm.call', legacy)
    expect(serializeNode('llm.call', edited)).toEqual(legacy)
    await mountStep('llm.call', edited, ModelCallOutput)
    expect(wrapper.find('select[name="output"]').element.value).toBe('legacy')
    expect(wrapper.find('textarea[name="output-schema"]').element.value).toContain('"properties"')
    expect(wrapper.findComponent(OutputFieldsEditor).exists()).toBe(false)

    const fields = { prompt: 'p', output_mode: 'schema', output_schema: [{ name: 'a', type: 'string', required: true }] }
    const hydrated = hydrateNode('llm.call', fields)
    expect(hydrated).not.toHaveProperty('output_schema_json')
    expect(serializeNode('llm.call', hydrated)).toEqual(fields)
    // a fresh step's empty JSON text never wipes the list it got
    expect(serializeNode('llm.call', { ...fields, output_schema_json: '' })).toEqual(fields)
  })

  it('an older "JSON object" step keeps that option', async () => {
    await mountStep('llm.call', hydrateNode('llm.call', { prompt: 'p', output_mode: 'json' }), ModelCallOutput)
    expect(wrapper.findAll('select[name="output"] option').map((o) => o.text())).toEqual(['Text', 'Structured', 'JSON object (older)'])
  })
})

describe('the AI Agent: a saved agent or built here', () => {
  it('a step with no source is a saved agent (the picker shows); Build here hides the picker and keeps the agent id', async () => {
    const ctx = await mountStep('agent.run', { prompt: 'p', agent_id: AGENT, agent_name: 'Helper' }, AgentTab)
    expect(wrapper.find('input[type="radio"][value="saved"]').element.checked).toBe(true)
    expect(wrapper.find('input[type="radio"][name$="-agent"]').exists()).toBe(true)
    await wrapper.find('input[type="radio"][value="here"]').setValue(true)
    expect(ctx.editor.data.value).toMatchObject({ agent_source: 'here', agent_id: AGENT })
    expect(wrapper.find('input[type="radio"][name$="-agent"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Instructions')
  })
})
