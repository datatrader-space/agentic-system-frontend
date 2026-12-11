// @vitest-environment jsdom
// ADM-1471 on the builder page (live test 2026-12-07, workflow 205). The canvas, console, picker and windows are stubbed.
//  - With an AI Agent's attached Tool node selected, the bottom "Add a step" (+) added the new step AFTER the Tool node,
//    with a normal connection from it and its "Input from earlier steps" naming the Tool node's output. An attached
//    node never runs and has no output: the new step follows its AGENT and reads the agent's output.
//  - A proposal of the AI builder on an empty canvas sat off-screen, partly under the AI panel, with "Add a trigger"
//    still over it: the proposal is brought into view clear of the panel, and the empty-canvas prompt goes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'
import { resetToolInputs } from '@/components/workflows/settings/toolInputs'

// Workflow 205 as it was on production: Manual trigger -> AI Agent (built here) -> Model call, with the agent's Tool
// and Model nodes plugged into its ports.
// The workflow and its workspace are named by their UUIDs (ADM-1452); the old number is the last digits.
const WF = '00000000-0000-4000-8000-000000000205'
const GRAPH = {
  id: WF, name: 'Jira digest', version: 3, etag: 'e1', status: 'draft', published_version_id: null, my_role: 'owner',
  triggers: [], workspace: '00000000-0000-4000-8000-000000000005',
  graph: {
    nodes: [
      { id: 'start', type: 'trigger.manual', position: { x: 0, y: 0 }, data: {} },
      { id: 'agent', type: 'agent.run', position: { x: 300, y: 0 }, data: { agent_source: 'here', prompt: 'Summarise the issues' } },
      { id: 'summary', type: 'llm.call', position: { x: 600, y: 0 }, data: { prompt: 'Write it up', input: '{{nodes.agent.output.text}}' } },
      {
        id: 'jira_search_tool', type: 'ai.tool', position: { x: 212, y: 136 },
        data: { tool: 'JIRA_SEARCHISSUESUSINGJQLENHANCED', tool_type: 'action.tool', agent_decides: [], params: { body: { jql: 'project = ADM', fields: ['summary'] } } },
      },
      { id: 'model', type: 'ai.model', position: { x: 404, y: 136 }, data: { model_id: null } },
    ],
    edges: [
      { id: 'e1', source: 'start', target: 'agent' },
      { id: 'e2', source: 'agent', target: 'summary' },
      { id: 'p1', source: 'jira_search_tool', target: 'agent', sourceHandle: 'attach', targetHandle: 'ai_tool' },
      { id: 'p2', source: 'model', target: 'agent', sourceHandle: 'attach', targetHandle: 'ai_model' },
    ],
    vars: {},
    notes: [],
  },
}
const VIDEO_AGENT = { id: 'node:agent.run', kind: 'node', nodeType: 'agent.run', label: 'Video agent' }

const apiMock = vi.hoisted(() => ({}))
vi.mock('@/services/api', () => ({ default: apiMock }))
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { id: '00000000-0000-4000-8000-000000000205' }, query: {} }), useRouter: () => ({ push: vi.fn() }), onBeforeRouteLeave: vi.fn() }))
vi.mock('@/composables/useHelpAssistant', () => ({ useHelpAssistant: () => ({ openAssistant: vi.fn() }) }))
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('@/composables/useNotify', () => ({ notify }))
const canvasApi = vi.hoisted(() => ({
  doc: null, selected: [], focusNode: vi.fn(async () => true), select: vi.fn(), fit: vi.fn(), focusedItem: () => null,
  selectedIds() { return { nodeIds: this.selected, edgeIds: [] } },
  showProposal: vi.fn(async () => true),
}))
vi.mock('@/components/workflows/WfCanvas.vue', () => ({ default: defineComponent({ name: 'WfCanvas', props: ['doc'], setup(p, { expose }) { canvasApi.doc = p.doc; expose(canvasApi); return () => h('div', { class: 'stub-canvas' }) } }) }))
// The picker: what it was opened for, and a way to choose an item as the person would.
const picker = vi.hoisted(() => ({ ctx: null, choose: null }))
vi.mock('@/components/workflows/WfNodePicker.vue', () => ({
  default: defineComponent({
    name: 'WfNodePicker', props: ['open', 'ctx'], emits: ['update:open', 'choose'],
    setup(p, { emit }) {
      picker.choose = (payload) => emit('choose', payload)
      return () => { picker.ctx = p.open ? p.ctx : null; return h('div', { class: 'stub-WfNodePicker', 'data-open': String(!!p.open) }) }
    },
  }),
}))
const stub = (name) => ({ default: defineComponent({ name, props: ['open'], emits: ['update:open'], setup: () => () => h('div', { class: `stub-${name}` }) }) })
vi.mock('@/components/workflows/WfConsole.vue', () => ({ default: defineComponent({ name: 'WfConsole', setup(_p, { expose }) { expose({ showTab: vi.fn(), refresh: vi.fn() }); return () => h('div') } }) }))
vi.mock('@/components/workflows/WfNodeModal.vue', () => stub('WfNodeModal'))
// The AI builder panel: its root element, and the proposal it hands frames to.
const bar = vi.hoisted(() => ({ proposal: null }))
vi.mock('@/components/workflows/WfAgentBar.vue', () => ({
  default: defineComponent({ name: 'WfAgentBar', props: ['open', 'proposal'], emits: ['update:open'], setup(p) { bar.proposal = p.proposal; return () => h('aside', { class: 'stub-WfAgentBar' }) } }),
}))

const { default: WorkflowBuilder } = await import('./WorkflowBuilder.vue')

let wrapper
beforeEach(() => {
  resetToolInputs()
  vi.clearAllMocks()
  canvasApi.selected = []
  picker.ctx = null
  Object.assign(apiMock, {
    get: vi.fn(async () => ({ data: { run_id: null } })),
    getWorkflowGraphBundle: vi.fn(async () => ({ data: { graph: JSON.parse(JSON.stringify(GRAPH)), all_graphs: [], scripts: [], agents: [] } })),
    getWorkflowToolInputs: vi.fn(async (tool) => ({ data: { tool, inputs: [] } })),
    getWorkflowConnections: vi.fn(async () => ({ data: { refs: {} } })),
  })
})
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

async function settle() { await flushPromises(); await nextTick(); await flushPromises() }
async function mountPage() {
  wrapper = mount(WorkflowBuilder, { attachTo: document.body, global: { stubs: { RouterLink: true } } })
  await settle()
}
const button = (label) => [...document.body.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label)
async function addAfterSelection(selected) {
  canvasApi.selected = selected
  button('Add a step').click()
  await settle()
  const ctx = picker.ctx
  picker.choose({ item: VIDEO_AGENT, agent: null })
  await settle()
  const doc = canvasApi.doc
  const added = doc.nodes.value.find((n) => !GRAPH.graph.nodes.some((g) => g.id === n.id))
  return { ctx, added, edgesInto: doc.edges.value.filter((e) => e.target === added?.id) }
}

describe('adding a step while an AI Agent\'s attached node is selected', () => {
  it('the Tool node: the step follows its agent and reads the agent\'s output, never the Tool node\'s', async () => {
    await mountPage()
    const { ctx, added, edgesInto } = await addAfterSelection(['jira_search_tool'])
    expect(ctx).toEqual({ mode: 'from', source: { nodeId: 'agent', handle: null } })
    expect(added.type).toBe('agent.run')
    expect(edgesInto).toEqual([expect.objectContaining({ source: 'agent', target: added.id })])
    expect(edgesInto[0].sourceHandle).toBeUndefined()
    expect(canvasApi.doc.edges.value.some((e) => e.source === 'jira_search_tool' && e.target === added.id)).toBe(false)
    expect(added.data.input).toBe('{{nodes.agent.output.text}}')
    expect(JSON.stringify(added.data)).not.toContain('jira_search_tool')
  })

  it('the Model node too; a step selected as before is still followed', async () => {
    await mountPage()
    expect((await addAfterSelection(['model'])).ctx.source.nodeId).toBe('agent')
    wrapper.unmount()
    await mountPage()
    const { ctx, added } = await addAfterSelection(['summary'])
    expect(ctx.source.nodeId).toBe('summary')
    expect(added.data.input).toBe('{{nodes.summary.output.text}}')
  })

  it('an attached node on no agent: the step is added on its own, connected to nothing', async () => {
    apiMock.getWorkflowGraphBundle = vi.fn(async () => {
      const g = JSON.parse(JSON.stringify(GRAPH))
      g.graph.edges = g.graph.edges.filter((e) => e.id !== 'p1')
      return { data: { graph: g, all_graphs: [], scripts: [], agents: [] } }
    })
    await mountPage()
    const { ctx, added, edgesInto } = await addAfterSelection(['jira_search_tool'])
    expect(ctx.mode).toBe('free')
    expect(edgesInto).toEqual([])
    expect(added.data.input || '').toBe('')
  })
})

describe('a proposal of the AI builder on an empty canvas', () => {
  const EMPTY = { ...GRAPH, graph: { nodes: [], edges: [], vars: {}, notes: [] } }
  const startPrompt = () => [...document.body.querySelectorAll('h2')].find((x) => x.textContent.trim() === 'Add a trigger')
  const FRAME = {
    type: 'workflow_proposal', graph_id: WF, proposal_id: 'wfp_1', errors: [],
    operations: [
      { op: 'add_node', node: { id: 'start', type: 'trigger.manual', data: {} } },
      { op: 'add_node', node: { id: 'agent', type: 'agent.run', data: { agent_source: 'here', prompt: 'p' } } },
      { op: 'add_edge', edge: { id: 'e1', source: 'start', target: 'agent' } },
    ],
  }

  it('hides "Add a trigger" while proposed steps are shown, and brings them into view clear of the AI panel', async () => {
    apiMock.getWorkflowGraphBundle = vi.fn(async () => ({ data: { graph: JSON.parse(JSON.stringify(EMPTY)), all_graphs: [], scripts: [], agents: [] } }))
    await mountPage()
    expect(startPrompt()).toBeTruthy()
    expect(await bar.proposal.receive(FRAME)).toBe(true)
    await settle()
    expect(startPrompt()).toBeFalsy()
    expect(canvasApi.showProposal).toHaveBeenCalledTimes(1)
    expect(canvasApi.showProposal.mock.calls[0][0].panel).toBe(document.body.querySelector('.stub-WfAgentBar'))
    // Rejected, the canvas is empty again and says how to start.
    bar.proposal.rejectAll()
    await settle()
    expect(startPrompt()).toBeTruthy()
  })
})

describe('an AI Agent\'s Skills + (ADM-1549)', () => {
  const SKILL = { id: '00000000-0000-4000-8000-0000000000d1', name: 'Release notes', description: '', source: 'builtin' }
  async function pickSkill() {
    wrapper.findComponent({ name: 'WfCanvas' }).vm.$emit('pick', { mode: 'attach', target: { nodeId: 'agent', port: 'ai_skill' } })
    await settle()
    const ctx = picker.ctx
    picker.choose({ skill: SKILL })
    await settle()
    return ctx
  }

  it('opens the picker on the Skills port and adds the chosen skill as a Skill node joined to the agent', async () => {
    await mountPage()
    const ctx = await pickSkill()
    expect(ctx.target).toEqual({ nodeId: 'agent', port: 'ai_skill' })
    expect(ctx.skillIds).toEqual(new Set())
    const doc = canvasApi.doc
    const node = doc.nodes.value.find((n) => n.type === 'ai.skill')
    expect(node.data).toEqual({ skill_id: SKILL.id, name: 'Release notes' })
    expect(doc.edges.value).toContainEqual(expect.objectContaining({ source: node.id, target: 'agent', sourceHandle: 'attach', targetHandle: 'ai_skill' }))
    expect(canvasApi.select).toHaveBeenCalledWith([node.id])
  })

  it('the picker knows the skills the agent has, and the same skill is never added twice', async () => {
    await mountPage()
    await pickSkill()
    const ctx = await pickSkill()
    expect(ctx.skillIds).toEqual(new Set([SKILL.id]))
    expect(canvasApi.doc.nodes.value.filter((n) => n.type === 'ai.skill')).toHaveLength(1)
    expect(notify.error).toHaveBeenCalledWith('This agent already has the skill Release notes.')
  })
})
