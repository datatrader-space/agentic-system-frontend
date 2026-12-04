// @vitest-environment jsdom
// ADM-1399: an Agent step lists the workflows its agent may use in that step (data.workflows, by public id).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import AgentRunSettings from './AgentRunSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'
import { nodeBadge } from '../wfNodeData'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(), listProjects: vi.fn(async () => ({ data: { projects: [] } })), getWorkflowAgentUsage: vi.fn(async () => ({ data: null })) } }))

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null })

const GRAPHS = [
  { id: 1, public_id: 'wf_1', name: 'This workflow', status: 'draft' },            // the one being edited
  { id: 2, public_id: 'u-2', name: 'Nightly report', status: 'published', published: true },
  { id: 3, public_id: 'u-3', name: 'Half done', status: 'draft', published: false },
]

function mountStep(data) {
  const ctx = editorHarness({ nodeId: 'ask', nodes: [{ id: 'ask', type: 'agent.run', data }], graphs: GRAPHS,
                              agents: [{ id: 7, name: 'Helper' }], render: () => h(AgentRunSettings, { section: 'agent' }) })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
const stepData = (ctx) => ctx.editor.data.value
const savedData = (ctx) => ctx.doc.nodes.value.find((n) => n.id === 'ask').data
const box = (name) => wrapper.findAll('label.ar-wf').find((l) => l.text().includes(name)).find('input')

describe('AgentRunSettings: workflows the agent may use (ADM-1399)', () => {
  it('offers every other workflow, never this one, and marks a draft', () => {
    mountStep({ agent_id: 7, prompt: 'Go', workflows: [] })
    const names = wrapper.findAll('label.ar-wf').map((l) => l.text())
    expect(names.some((t) => t.includes('This workflow'))).toBe(false)
    expect(names.some((t) => t.includes('Nightly report'))).toBe(true)
    expect(names.find((t) => t.includes('Half done'))).toContain('draft')
  })

  it('ticking one writes its public id; Save is one undoable change', async () => {
    const ctx = mountStep({ agent_id: 7, prompt: 'Go', workflows: [] })
    await box('Nightly report').setValue(true)
    expect(stepData(ctx).workflows).toEqual(['u-2'])
    expect(ctx.history.past.value).toHaveLength(0)
    ctx.save()
    expect(savedData(ctx).workflows).toEqual(['u-2'])
    expect(ctx.history.past.value).toHaveLength(1)
    ctx.history.undo()
    expect(savedData(ctx).workflows).toEqual([])
  })

  it('the Agent tab holds the agent and its workflows; the Settings tab the prompt and the output', async () => {
    mountStep({ agent_id: 7, prompt: 'Go', workflows: [] })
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
    const ctx = mountStep({ agent_id: 7, prompt: 'Go', workflows: ['gone-id'] })
    expect(wrapper.text()).toContain('not found')
    await box('gone-id').setValue(false)
    expect(stepData(ctx).workflows).toEqual([])
  })

  it('the node chip counts the workflows', () => {
    expect(nodeBadge('agent.run', { agent_id: 7, agent_name: 'Helper', prompt: 'Go', workflows: ['u-2', 'u-3'] }).text)
      .toBe('Helper · 2 workflows')
    expect(nodeBadge('agent.run', { agent_id: 7, agent_name: 'Helper', prompt: 'Go' }).text).toBe('Helper')
  })
})
