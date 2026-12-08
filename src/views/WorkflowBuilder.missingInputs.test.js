// @vitest-environment jsdom
// ADM-1470 on the builder page, with the canvas, console, picker and windows stubbed: a Tool step missing a required
// input pops "Some steps are missing inputs" on Run and on Publish, before any request when the builder can tell and
// from the server's 400 otherwise; the step is marked on the canvas, and Go to step centres it and opens its settings.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'
import { resetToolInputs } from '@/components/workflows/settings/toolInputs'

const GRAPH = {
  id: '00000000-0000-4000-8000-000000000009', name: 'Video', version: 2, etag: 'e1', status: 'draft', published_version_id: null, my_role: 'owner',
  triggers: [], workspace: '00000000-0000-4000-8000-000000000005',
  graph: {
    nodes: [
      { id: 'start', type: 'trigger.manual', position: { x: 0, y: 0 }, data: {} },
      { id: 'video', type: 'action.tool', position: { x: 300, y: 0 }, data: { tool: 'GENERATE_VIDEO', label: 'Make the video', params: { prompt: 'a cat' } } },
    ],
    edges: [{ id: 'e1', source: 'start', target: 'video' }],
    vars: {},
    notes: [],
  },
}
const INPUTS = [
  { name: 'prompt', type: 'string', required: true },
  { name: 'model', type: 'string', required: false, required_when: 'no_agent', enum: ['veo-3'], enum_labels: { 'veo-3': 'Veo 3' } },
]
const REFUSAL = {
  error: 'missing_inputs', message: 'Some steps are missing inputs.',
  errors: [{ node_id: 'video', path: 'nodes.video.data.params.model', code: 'tool.missing_input', input: 'model', message: 'Choose a video model for this step.' }],
}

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
  })
})
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

async function mountPage() {
  wrapper = mount(WorkflowBuilder, { attachTo: document.body, global: { stubs: { RouterLink: true } } })
  await flushPromises(); await nextTick(); await flushPromises()
}
const q = (s) => document.body.querySelector(s)
const button = (label) => [...document.body.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label || b.textContent.trim() === label)
const dialog = () => [...document.body.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Some steps are missing inputs'))
async function settle() { await flushPromises(); await nextTick(); await flushPromises() }

describe('missing inputs on the builder page', () => {
  it('Run: known before the request, the dialog names the step and input, and the card is marked', async () => {
    await mountPage()
    button('Run').click()
    await settle()
    expect(apiMock.runWorkflowGraph).not.toHaveBeenCalled()
    const d = dialog()
    expect(d).toBeTruthy()
    expect(d.textContent).toContain('Make the video')
    expect(d.textContent).toContain('model')
    expect(canvasApi.doc.issues.value.video).toContain('"model" is required')
    // The step window shows the finding under the input it names.
    expect(JSON.parse(q('.stub-WfNodeModal').dataset.errors)).toEqual([expect.objectContaining({ node_id: 'video', code: 'tool.missing_input', input: 'model' })])
  })

  it("Run: the server's 400 missing_inputs opens the same dialog, with no error notification", async () => {
    apiMock.getWorkflowToolInputs = vi.fn(async () => { throw { response: { status: 500 } } })   // the builder cannot tell
    apiMock.runWorkflowGraph = vi.fn(async () => { throw { response: { status: 400, data: REFUSAL } } })
    await mountPage()
    button('Run').click()
    await settle()
    expect(apiMock.runWorkflowGraph).toHaveBeenCalledTimes(1)
    expect(dialog().textContent).toContain('Choose a video model for this step.')
    expect(canvasApi.doc.issues.value).toEqual({ video: 'Choose a video model for this step.' })
    expect(notify.error).not.toHaveBeenCalled()
  })

  it('Go to step closes the dialog, centres the step and opens its settings', async () => {
    await mountPage()
    button('Run').click()
    await settle()
    button('Go to step Make the video').click()
    await settle()
    expect(dialog()).toBeFalsy()
    expect(canvasApi.focusNode).toHaveBeenCalledWith('video')
    expect(q('.stub-WfNodeModal').dataset.open).toBe('true')
    expect(q('.stub-WfNodeModal').dataset.node).toBe('video')
  })

  it('Publish: the dialog opens before anything is asked or published; a step with every input publishes', async () => {
    await mountPage()
    button('Publish').click()
    await settle()
    expect(dialog()).toBeTruthy()
    expect(apiMock.getWorkflowGraphImpact).not.toHaveBeenCalled()
    expect(apiMock.saveWorkflowGraph).not.toHaveBeenCalled()
  })

  it('a workflow with every required input runs', async () => {
    const graph = JSON.parse(JSON.stringify(GRAPH))
    graph.graph.nodes[1].data.params.model = 'veo-3'
    apiMock.getWorkflowGraphBundle = vi.fn(async () => ({ data: { graph, all_graphs: [], scripts: [], agents: [] } }))
    await mountPage()
    button('Run').click()
    await settle()
    expect(dialog()).toBeFalsy()
    expect(apiMock.runWorkflowGraph).toHaveBeenCalledTimes(1)
  })
})
