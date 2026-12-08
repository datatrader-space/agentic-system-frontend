// @vitest-environment jsdom
// ADM-1399: an Agent step lists the workflows its agent may use in that step (data.workflows, by their ids: UUIDs, ADM-1452).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import AgentRunSettings from './AgentRunSettings.vue'
import { editorHarness, HARNESS_WORKFLOW_ID } from '../wfNodeModal.testHarness'
import { nodeBadge } from '../wfNodeData'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(), listProjects: vi.fn(async () => ({ data: { projects: [] } })), getWorkflowAgentUsage: vi.fn(async () => ({ data: null })) } }))

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null })

// Every id is a UUID, as the API names it (ADM-1452); the old number is the last digits.
const NIGHTLY = '00000000-0000-4000-8000-000000000002'
const HALF_DONE = '00000000-0000-4000-8000-000000000003'
const GONE_WF = '00000000-0000-4000-8000-000000000099'
const HELPER = '00000000-0000-4000-8000-000000000007'

const GRAPHS = [
  { id: HARNESS_WORKFLOW_ID, name: 'This workflow', status: 'draft' },            // the one being edited
  { id: NIGHTLY, name: 'Nightly report', status: 'published', published: true },
  { id: HALF_DONE, name: 'Half done', status: 'draft', published: false },
]

function mountStep(data) {
  const ctx = editorHarness({ nodeId: 'ask', nodes: [{ id: 'ask', type: 'agent.run', data }], graphs: GRAPHS,
                              agents: [{ id: HELPER, name: 'Helper' }], render: () => h(AgentRunSettings, { section: 'agent' }) })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
const stepData = (ctx) => ctx.editor.data.value
const savedData = (ctx) => ctx.doc.nodes.value.find((n) => n.id === 'ask').data
const box = (name) => wrapper.findAll('label.ar-wf').find((l) => l.text().includes(name)).find('input')

describe('AgentRunSettings: workflows the agent may use (ADM-1399)', () => {
  it('offers every other workflow, never this one, and marks a draft', () => {
    mountStep({ agent_id: HELPER, prompt: 'Go', workflows: [] })
    const names = wrapper.findAll('label.ar-wf').map((l) => l.text())
    expect(names.some((t) => t.includes('This workflow'))).toBe(false)
    expect(names.some((t) => t.includes('Nightly report'))).toBe(true)
    expect(names.find((t) => t.includes('Half done'))).toContain('draft')
  })

  it('ticking one writes its id; Save is one undoable change', async () => {
    const ctx = mountStep({ agent_id: HELPER, prompt: 'Go', workflows: [] })
    await box('Nightly report').setValue(true)
    expect(stepData(ctx).workflows).toEqual([NIGHTLY])
    expect(ctx.history.past.value).toHaveLength(0)
    ctx.save()
    expect(savedData(ctx).workflows).toEqual([NIGHTLY])
    expect(ctx.history.past.value).toHaveLength(1)
    ctx.history.undo()
    expect(savedData(ctx).workflows).toEqual([])
  })

  it('the Agent tab holds the agent and its workflows; the Settings tab the prompt and the output', async () => {
    mountStep({ agent_id: HELPER, prompt: 'Go', workflows: [] })
    expect(wrapper.find('input[type="radio"][name$="-agent"]').exists()).toBe(true)
    expect(wrapper.find('textarea[id$="-prompt"]').exists()).toBe(false)
    wrapper.unmount()
    const ctx = editorHarness({ nodeId: 'ask', nodes: [{ id: 'ask', type: 'agent.run', data: { prompt: 'Go' } }], render: () => h(AgentRunSettings, { section: 'settings' }) })
    wrapper = mount(ctx.Host, { attachTo: document.body })
    expect(wrapper.find('input[type="radio"][name$="-agent"]').exists()).toBe(false)
    expect(wrapper.find('textarea[id$="-prompt"]').exists()).toBe(true)
    expect(wrapper.find('label.ar-wf').exists()).toBe(false)
  })

  it('keeps a picked workflow that is no longer listed, marked, so it can be unticked', async () => {
    const ctx = mountStep({ agent_id: HELPER, prompt: 'Go', workflows: [GONE_WF] })
    expect(wrapper.text()).toContain('not found')
    await box(GONE_WF).setValue(false)
    expect(stepData(ctx).workflows).toEqual([])
  })

  it('the node chip counts the workflows', () => {
    expect(nodeBadge('agent.run', { agent_id: HELPER, agent_name: 'Helper', prompt: 'Go', workflows: [NIGHTLY, HALF_DONE] }).text)
      .toBe('Helper · 2 workflows')
    expect(nodeBadge('agent.run', { agent_id: HELPER, agent_name: 'Helper', prompt: 'Go' }).text).toBe('Helper')
    // An agent with no name is never shown by its id.
    expect(nodeBadge('agent.run', { agent_id: HELPER, prompt: 'Go' }).text).toBe('Unnamed agent')
  })
})
