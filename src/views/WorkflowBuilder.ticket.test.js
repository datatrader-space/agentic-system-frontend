// @vitest-environment jsdom
// ADM-1581 on the builder page, with the canvas, console, picker and windows stubbed: Run on a workflow that starts on a
// Jira ticket asks which ticket and sends it with the run; the server's ticket_required (the published version starts on
// a ticket) opens the same question; a workflow with another trigger runs as before.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'
import { resetToolInputs } from '@/components/workflows/settings/toolInputs'

const GRAPH = {
  id: '00000000-0000-4000-8000-000000000009', name: 'Video', version: 2, etag: 'e1', status: 'draft', published_version_id: null, my_role: 'owner',
  triggers: [], workspace: '00000000-0000-4000-8000-000000000005',
  graph: {
    nodes: [
      { id: 'jt', type: 'trigger.connector', position: { x: 0, y: 0 }, data: { provider: 'jira', event_type: 'jira:issue_updated', label: 'Jira' } },
      { id: 'video', type: 'action.tool', position: { x: 300, y: 0 }, data: { tool: 'GENERATE_VIDEO', label: 'Make the video', params: { prompt: 'a cat', model: 'veo-3' } } },
    ],
    edges: [{ id: 'e1', source: 'jt', target: 'video' }],
    vars: {},
    notes: [],
  },
}
const INPUTS = [
  { name: 'prompt', type: 'string', required: true },
  { name: 'model', type: 'string', required: false, required_when: 'no_agent', enum: ['veo-3'], enum_labels: { 'veo-3': 'Veo 3' } },
]
const apiMock = vi.hoisted(() => ({}))
vi.mock('@/services/api', () => ({ default: apiMock }))
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { id: '00000000-0000-4000-8000-000000000009' }, query: {} }), useRouter: () => ({ push: vi.fn() }), onBeforeRouteLeave: vi.fn() }))
vi.mock('@/composables/useHelpAssistant', () => ({ useHelpAssistant: () => ({ openAssistant: vi.fn() }) }))
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('@/composables/useNotify', () => ({ notify }))
const canvasApi = vi.hoisted(() => ({ doc: null, focusNode: vi.fn(async () => true), select: vi.fn(), fit: vi.fn(), selectedIds: () => ({ nodeIds: [], edgeIds: [] }), focusedItem: () => null }))
vi.mock('@/components/workflows/WfCanvas.vue', () => ({ default: defineComponent({ name: 'WfCanvas', props: ['doc'], setup(p, { expose }) { canvasApi.doc = p.doc; expose(canvasApi); return () => h('div', { class: 'stub-canvas' }) } }) }))
const stub = (name) => ({ default: defineComponent({ name, props: ['open', 'nodeId', 'validation'], emits: ['update:open'], setup: (p) => () => h('div', { class: `stub-${name}`, 'data-open': String(!!p.open), 'data-node': p.nodeId || '', 'data-errors': JSON.stringify(p.validation?.errors || []) }) }) })
vi.mock('@/components/workflows/WfConsole.vue', () => ({ default: defineComponent({ name: 'WfConsole', setup(_p, { expose }) { expose({ showTab: vi.fn(), refresh: vi.fn() }); return () => h('div') } }) }))
vi.mock('@/components/workflows/WfNodePicker.vue', () => stub('WfNodePicker'))
vi.mock('@/components/workflows/WfNodeModal.vue', () => stub('WfNodeModal'))
vi.mock('@/components/workflows/WfAgentBar.vue', () => stub('WfAgentBar'))

const { default: WorkflowBuilder } = await import('./WorkflowBuilder.vue')

let wrapper
beforeEach(() => {
  resetToolInputs()
  vi.clearAllMocks()
  Object.assign(apiMock, {
    get: vi.fn(async () => ({ data: { run_id: null } })),
    getWorkflowGraphBundle: vi.fn(async () => ({ data: { graph: JSON.parse(JSON.stringify(GRAPH)), all_graphs: [], scripts: [], agents: [] } })),
    saveWorkflowGraph: vi.fn(async (_id, body) => ({ data: { status: body.status || 'draft', etag: 'e2', version: 2 } })),
    getWorkflowToolInputs: vi.fn(async (tool) => ({ data: { tool, inputs: INPUTS } })),
    runWorkflowGraph: vi.fn(async () => ({ data: { run_id: '00000000-0000-4000-8000-000000000031', status: 'queued' } })),
    getWorkflowGraphImpact: vi.fn(async () => ({ data: { confirm: false, total: 0 } })),
    workflowGraphTickets: vi.fn(async () => ({ data: { tickets: [{ key: 'AUT-25', title: 'Login fails', status: 'To Do', labels: [] }], next_cursor: '' } })),
  })
})
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

async function mountPage() {
  wrapper = mount(WorkflowBuilder, { attachTo: document.body, global: { stubs: { RouterLink: true } } })
  await flushPromises(); await nextTick(); await flushPromises()
}
const q = (s) => document.body.querySelector(s)
const button = (label) => [...document.body.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label || b.textContent.trim() === label)
const picker = () => [...document.body.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Run on a Jira ticket'))
async function settle() { await flushPromises(); await nextTick(); await flushPromises() }

describe('a run on a ticket on the builder page', () => {
  it('Run asks which ticket before any run request, and runs on the one picked', async () => {
    await mountPage()
    button('Run').click()
    await settle()
    expect(apiMock.runWorkflowGraph).not.toHaveBeenCalled()
    expect(picker()).toBeTruthy()
    expect(apiMock.workflowGraphTickets).toHaveBeenCalledWith(GRAPH.id, { q: '', node: 'jt' })
    document.body.querySelector('[role="radio"]').click()
    await settle()
    button('Run on AUT-25').click()
    await settle()
    expect(apiMock.runWorkflowGraph).toHaveBeenCalledWith(GRAPH.id, { payload: {}, dry_run: false, until_node: null, ticket: 'AUT-25' })
    expect(picker()).toBeFalsy()
  })

  it("a refused ticket keeps the question open with the server's sentence", async () => {
    apiMock.runWorkflowGraph = vi.fn(async () => { throw { response: { status: 409, data: { code: 'issue_has_active_run', error: 'AUT-25 already has an unfinished run.' } } } })
    await mountPage()
    button('Run').click()
    await settle()
    document.body.querySelector('[role="radio"]').click()
    await settle()
    button('Run on AUT-25').click()
    await settle()
    expect(notify.error).toHaveBeenCalledWith('AUT-25 already has an unfinished run.')
    expect(picker()).toBeTruthy()
  })

  it("the server's ticket_required (the published version starts on a ticket) opens the same question", async () => {
    const graph = JSON.parse(JSON.stringify(GRAPH))
    graph.graph.nodes[0] = { id: 'start', type: 'trigger.manual', position: { x: 0, y: 0 }, data: {} }
    graph.graph.edges = [{ id: 'e1', source: 'start', target: 'video' }]
    apiMock.getWorkflowGraphBundle = vi.fn(async () => ({ data: { graph, all_graphs: [], scripts: [], agents: [] } }))
    apiMock.runWorkflowGraph = vi.fn(async () => { throw { response: { status: 400, data: { code: 'ticket_required', error: 'Pick the ticket.', provider: 'jira', trigger_node_id: 'jt' } } } })
    await mountPage()
    button('Run').click()
    await settle()
    expect(apiMock.runWorkflowGraph).toHaveBeenCalledTimes(1)
    expect(picker()).toBeTruthy()
    expect(notify.error).not.toHaveBeenCalled()
  })
})
