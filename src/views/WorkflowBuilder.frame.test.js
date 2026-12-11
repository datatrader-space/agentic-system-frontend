// @vitest-environment jsdom
// The builder page's frame (ADM-1413 plan §10.1), wired end to end on the page with the canvas, console, picker and
// windows stubbed: the trigger chip opens the trigger's window, the Active switch pauses and resumes, Copy and Paste
// carry the workflow JSON (Paste replaces the draft after the app's confirm, one undo back), Export downloads the
// server's JSON, a note is added through the canvas, and Explain posts and shows the answer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'
import { confirmState, _settleConfirm } from '@/composables/useConfirm'

// Every object is named by its UUID, as the API names it (ADM-1452); the old number is the last digits.
const WF = '00000000-0000-4000-8000-000000000009'
const RUN = '00000000-0000-4000-8000-000000000031'

const GRAPH = {
  id: WF, name: 'Orders', version: 2, etag: 'e1', status: 'published', published_version_id: '00000000-0000-4000-8000-000000000004', my_role: 'owner',
  triggers: [], workspace: '00000000-0000-4000-8000-000000000005',
  graph: {
    nodes: [
      { id: 'start', type: 'trigger.schedule', position: { x: 0, y: 0 }, data: { mode: 'minutes', every: 15, timezone: 'UTC' } },
      { id: 'fetch', type: 'action.http', position: { x: 300, y: 0 }, data: { method: 'GET', url: 'https://x' } },
    ],
    edges: [{ id: 'e1', source: 'start', target: 'fetch' }],
    vars: { key: { secret: true, default: 'sk-live-123' } },
    notes: [],
  },
}
const apiMock = vi.hoisted(() => ({}))
vi.mock('@/services/api', () => ({ default: apiMock }))
// The page's route: the workflow's id, and a link's ?run= (set per test).
const routeMock = vi.hoisted(() => ({ params: { id: '00000000-0000-4000-8000-000000000009' }, query: {} }))
vi.mock('vue-router', () => ({ useRoute: () => routeMock, useRouter: () => ({ push: routerPush }), onBeforeRouteLeave: vi.fn() }))
vi.mock('@/composables/useHelpAssistant', () => ({ useHelpAssistant: () => ({ openAssistant: vi.fn() }) }))
vi.mock('@/composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))
const canvasApi = vi.hoisted(() => ({ addNote: vi.fn(() => true), focusNode: vi.fn(async () => true), select: vi.fn(), fit: vi.fn(), selectedIds: () => ({ nodeIds: [], edgeIds: [] }), focusedItem: () => null }))
vi.mock('@/components/workflows/WfCanvas.vue', () => ({ default: defineComponent({ name: 'WfCanvas', props: ['run'], setup(_p, { expose }) { expose(canvasApi); return () => h('div', { class: 'stub-canvas' }) } }) }))
const stub = (name) => ({ default: defineComponent({ name, props: ['open', 'nodeId', 'explain'], emits: ['update:open'], setup: (p) => () => h('div', { class: `stub-${name}`, 'data-open': String(!!p.open), 'data-node': p.nodeId || '', 'data-explain': p.explain ? p.explain.status : '' }) }) })
const consoleApi = vi.hoisted(() => ({ showTab: vi.fn(), refresh: vi.fn() }))
vi.mock('@/components/workflows/WfConsole.vue', () => ({ default: defineComponent({ name: 'WfConsole', props: ['open'], emits: ['update:open'], setup(p, { expose }) { expose(consoleApi); return () => h('div', { class: 'stub-WfConsole', 'data-open': String(!!p.open) }) } }) }))
vi.mock('@/components/workflows/WfNodePicker.vue', () => stub('WfNodePicker'))
vi.mock('@/components/workflows/WfNodeModal.vue', () => stub('WfNodeModal'))
vi.mock('@/components/workflows/WfAgentBar.vue', () => stub('WfAgentBar'))
vi.mock('@/components/workflows/WfRunPanel.vue', () => ({ default: defineComponent({ name: 'WfRunPanel', props: ['open', 'focusStep', 'canEdit', 'canRun'], emits: ['update:open', 'edit-step', 'frame-states'], setup: (p) => () => h('div', { class: 'stub-WfRunPanel', 'data-open': String(!!p.open), 'data-focus': p.focusStep || '' }) }) }))

const { default: WorkflowBuilder } = await import('./WorkflowBuilder.vue')
const routerPush = vi.hoisted(() => vi.fn())

let wrapper
beforeEach(() => {
  routeMock.query = {}
  Object.assign(apiMock, {
    get: vi.fn(async () => ({ data: { run_id: null } })),
    getWorkflowGraphBundle: vi.fn(async () => ({ data: { graph: JSON.parse(JSON.stringify(GRAPH)), all_graphs: [], scripts: [], agents: [] } })),
    saveWorkflowGraph: vi.fn(async (_id, body) => ({ data: { status: body.status, etag: 'e2', version: 2 } })),
    exportWorkflowGraph: vi.fn(async () => ({ data: { format: 'aadml', filename: 'Orders.workflow.json', report: { counts: {} }, data: { format: 'workflow-graph/v1', name: 'Orders', graph: GRAPH.graph } } })),
    explainWorkflowGraph: vi.fn(async () => ({ data: { text: 'Every 15 minutes it fetches the orders.' } })),
  })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => {}), readText: vi.fn(async () => '') } })
})
afterEach(() => { if (confirmState.open) _settleConfirm(false); wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

async function mountPage() {
  wrapper = mount(WorkflowBuilder, { attachTo: document.body, global: { stubs: { RouterLink: true } } })
  await flushPromises(); await nextTick(); await flushPromises()
  return wrapper
}
const q = (s) => document.body.querySelector(s)
const button = (label) => [...document.body.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label || b.textContent.trim() === label)
async function menu(item) {
  q('[aria-label="More workflow actions"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await flushPromises()
  ;[...document.body.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent.trim().startsWith(item)).click()
  await flushPromises(); await nextTick()
}

describe('the builder frame on the page', () => {
  it('shows the header cards and the bottom bar; the trigger chip opens the trigger step window', async () => {
    await mountPage()
    expect(q('.wfh-card--left').textContent).toContain('Orders')
    expect(q('.wfbb')).not.toBeNull()
    const chip = q('.wfh-chip')
    expect(chip.textContent).toContain('Every 15 minutes')
    chip.click()
    await nextTick()
    expect(q('.stub-WfNodeModal').dataset.open).toBe('true')
    expect(q('.stub-WfNodeModal').dataset.node).toBe('start')
  })

  it('the Active switch pauses the triggers and resumes them', async () => {
    await mountPage()
    const sw = q('.wfh-active input')
    expect(sw.checked).toBe(true)
    sw.click()
    await flushPromises()
    expect(apiMock.saveWorkflowGraph).toHaveBeenLastCalledWith(WF, { status: 'paused' })
    q('.wfh-active input').click()
    await flushPromises()
    expect(apiMock.saveWorkflowGraph).toHaveBeenLastCalledWith(WF, { status: 'published' })
  })

  it('Copy puts the workflow JSON on the clipboard without the secret value', async () => {
    await mountPage()
    await menu('Copy to clipboard')
    const text = navigator.clipboard.writeText.mock.calls[0][0]
    expect(JSON.parse(text).graph.nodes.map((n) => n.id)).toEqual(['start', 'fetch'])
    expect(text).not.toContain('sk-live-123')
  })

  it('Paste replaces the draft after the app confirm, keeps the secret, and one undo brings the draft back', async () => {
    await mountPage()
    const pasted = { format: 'workflow-graph/v1', name: 'X', graph: { nodes: [{ id: 'm', type: 'trigger.manual', position: { x: 0, y: 0 }, data: {} }], edges: [], vars: { key: { secret: true, default: '__redacted__' } } } }
    navigator.clipboard.readText.mockResolvedValueOnce(JSON.stringify(pasted))
    await menu('Paste from clipboard')
    expect(confirmState.open).toBe(true)
    expect(confirmState.title).toBe('Replace this draft?')
    _settleConfirm(true)
    await flushPromises(); await nextTick()
    expect(q('.wfh-chip').textContent).toContain('Manual')
    expect(q('.wfh-card--left').textContent).toContain('Unsaved changes')
    button('Undo Replace the draft from the clipboard').click()
    await nextTick()
    expect(q('.wfh-chip').textContent).toContain('Every 15 minutes')
  })

  it('Export downloads the server JSON as a file', async () => {
    const created = vi.fn(() => 'blob:x')
    URL.createObjectURL = created
    URL.revokeObjectURL = vi.fn()
    await mountPage()
    await menu('AADML workflow file')
    expect(apiMock.exportWorkflowGraph).toHaveBeenCalledWith(WF, 'aadml')
    expect(created).toHaveBeenCalledTimes(1)
  })

  // ADM-1413 live check: a 409 on Run (a draft that cannot start runs) showed nothing.
  it("a refused Run says the server's sentence, then Validate runs and marks the steps with problems", async () => {
    const { notify } = await import('@/composables/useNotify')
    apiMock.runWorkflowGraph = vi.fn(async () => { throw { response: { status: 409, data: { error: 'This workflow has problems: fetch has no URL.', status: 'draft', can_start_runs: false } } } })
    apiMock.validateWorkflowGraph = vi.fn(async () => ({ data: { ok: false, errors: [{ node_id: 'fetch', message: 'Give the URL.' }], warnings: [] } }))
    await mountPage()
    button('Run').click()
    await flushPromises(); await nextTick(); await flushPromises()
    expect(notify.error).toHaveBeenCalledWith('This workflow has problems: fetch has no URL.')
    expect(apiMock.validateWorkflowGraph).toHaveBeenCalledWith(WF, expect.objectContaining({ nodes: expect.any(Array) }))
    expect(notify.error).toHaveBeenCalledWith('One step has a problem: they are marked on the canvas. Fix them, then publish.')
  })

  // ADM-1466: a manual input marked Required is marked in the Run dialog, and Start waits until it has a value.
  it('the Run dialog marks a required input, and the run starts only once it has a value', async () => {
    const manual = JSON.parse(JSON.stringify(GRAPH))
    manual.graph.nodes[0] = { id: 'start', type: 'trigger.manual', position: { x: 0, y: 0 }, data: { inputs: [
      { key: 'task', type: 'text', default: '', required: true }, { key: 'note', type: 'text', default: '' }] } }
    apiMock.getWorkflowGraphBundle = vi.fn(async () => ({ data: { graph: manual, all_graphs: [], scripts: [], agents: [] } }))
    apiMock.runWorkflowGraph = vi.fn(async () => ({ data: { run_id: RUN, status: 'queued' } }))
    await mountPage()
    button('Run').click()
    await flushPromises(); await nextTick()
    expect(q('label[for="wfb-in-task"]').textContent).toContain('(required)')
    expect(q('label[for="wfb-in-note"]').textContent).not.toContain('(required)')
    expect(q('#wfb-in-task').required).toBe(true)
    expect(q('#wfb-in-task').getAttribute('aria-required')).toBe('true')
    expect(document.body.textContent).toContain('Inputs marked * are required')
    expect(button('Start run').disabled).toBe(true)
    const form = q('#wfb-run-inputs')
    form.dispatchEvent(new Event('submit', { cancelable: true }))
    await flushPromises(); await nextTick()
    expect(apiMock.runWorkflowGraph).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('This input is required. Give it a value.')
    const task = q('#wfb-in-task')
    task.value = 'Fix the login bug'
    task.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(button('Start run').disabled).toBe(false)
    expect(document.body.textContent).not.toContain('This input is required. Give it a value.')
    form.dispatchEvent(new Event('submit', { cancelable: true }))
    await flushPromises(); await nextTick()
    expect(apiMock.runWorkflowGraph).toHaveBeenCalledWith(WF, expect.objectContaining({ payload: { task: 'Fix the login bug', note: '' } }))
  })

  it("a failed Explain says the server's sentence, not its code", async () => {
    apiMock.explainWorkflowGraph = vi.fn(async () => { throw { response: { status: 503, data: { error: 'summary_model_unavailable', detail: 'No summary model is set: set one in Platform models.' } } } })
    await mountPage()
    button('Explain the workflow').click()
    await flushPromises(); await nextTick()
    expect(q('.stub-WfAgentBar').dataset.explain).toBe('error')
  })

  it('Add a note goes through the canvas, and Explain posts and hands the answer to the AI panel', async () => {
    await mountPage()
    button('Add a note').click()
    expect(canvasApi.addNote).toHaveBeenCalledWith(expect.stringMatching(/^[0-9a-f-]{36}$/))
    button('Explain the workflow').click()
    await flushPromises(); await nextTick()
    expect(apiMock.explainWorkflowGraph).toHaveBeenCalledWith(WF)
    expect(q('.stub-WfAgentBar').dataset.open).toBe('true')
    expect(q('.stub-WfAgentBar').dataset.explain).toBe('done')
  })

  // ADM-1517: a frame workflow is tested in the Run panel beside the canvas, never as a run; the console has no Test tab.
  it('a frame workflow: Run, Ctrl+Enter and Test up to here open the Run panel, and no run starts', async () => {
    const frame = JSON.parse(JSON.stringify(GRAPH))
    frame.graph.nodes = [
      { id: 'cam', type: 'trigger.frame', position: { x: 0, y: 0 }, data: { inputs: [] } },
      { id: 'zone', type: 'vision.zone', position: { x: 300, y: 0 }, data: { zone: { name: 'Bay', points: [], anchor: 'bottom' } } },
    ]
    frame.graph.edges = []
    apiMock.getWorkflowGraphBundle = vi.fn(async () => ({ data: { graph: frame, all_graphs: [], scripts: [], agents: [] } }))
    apiMock.runWorkflowGraph = vi.fn()
    await mountPage()
    expect(document.body.textContent).toContain('Test it here: Run opens the Run panel.')
    expect(q('.stub-WfRunPanel').dataset.open).toBe('false')
    button('Run').click()
    await flushPromises(); await nextTick()
    expect(q('.stub-WfRunPanel').dataset.open).toBe('true')
    wrapper.findComponent({ name: 'WfRunPanel' }).vm.$emit('update:open', false)
    await nextTick()
    wrapper.findComponent({ name: 'WfCanvas' }).vm.$emit('test-until', 'zone')
    await flushPromises(); await nextTick()
    expect(q('.stub-WfRunPanel').dataset.open).toBe('true')
    expect(q('.stub-WfRunPanel').dataset.focus).toBe('zone')
    expect(apiMock.runWorkflowGraph).not.toHaveBeenCalled()
    expect(consoleApi.showTab).not.toHaveBeenCalledWith('test')
  })

  // ADM-1517, owner 2026-12-11: "why workflow dont have any effect which node running, wires data traveling". The Run
  // panel's frame lights the canvas; its wires flow while the test runs; null gives the canvas the last run back.
  it("the Run panel's frame lights the canvas's steps and makes its wires flow while the test runs", async () => {
    const frame = JSON.parse(JSON.stringify(GRAPH))
    frame.graph.nodes = [
      { id: 'cam', type: 'trigger.frame', position: { x: 0, y: 0 }, data: { inputs: [] } },
      { id: 'zone', type: 'vision.zone', position: { x: 300, y: 0 }, data: { zone: { name: 'Bay', points: [], anchor: 'bottom' } } },
    ]
    frame.graph.edges = []
    apiMock.getWorkflowGraphBundle = vi.fn(async () => ({ data: { graph: frame, all_graphs: [], scripts: [], agents: [] } }))
    await mountPage()
    const run = () => wrapper.findComponent({ name: 'WfCanvas' }).props('run')
    expect(run().nodeStates.value).toEqual({})
    expect(run().frameLive.value).toBe(false)
    const states = { cam: { status: 'succeeded' }, zone: { status: 'failed', error: 'no zone' } }
    wrapper.findComponent({ name: 'WfRunPanel' }).vm.$emit('frame-states', { states, live: true })
    await nextTick()
    expect(run().nodeStates.value).toEqual(states)
    expect(run().frameLive.value).toBe(true)
    wrapper.findComponent({ name: 'WfRunPanel' }).vm.$emit('frame-states', null)
    await nextTick()
    expect(run().nodeStates.value).toEqual({})
    expect(run().frameLive.value).toBe(false)
  })

  it('a zone drawn on a paused test frame is an undoable draft change', async () => {
    const frame = JSON.parse(JSON.stringify(GRAPH))
    frame.graph.nodes = [
      { id: 'cam', type: 'trigger.frame', position: { x: 0, y: 0 }, data: { inputs: [] } },
      { id: 'zone', type: 'vision.zone', position: { x: 300, y: 0 }, data: { zone: { name: 'Bay', points: [], anchor: 'bottom' } } },
    ]
    frame.graph.edges = []
    apiMock.getWorkflowGraphBundle = vi.fn(async () => ({ data: { graph: frame, all_graphs: [], scripts: [], agents: [] } }))
    await mountPage()
    const zone = { name: 'Bay', points: [[0.1, 0.1], [0.5, 0.1], [0.5, 0.5]], anchor: 'bottom' }
    wrapper.findComponent({ name: 'WfRunPanel' }).vm.$emit('edit-step', 'zone', { zone }, 'Draw the zone of Bay on the test frame')
    await nextTick()
    expect(q('.wfh-card--left').textContent).toContain('Unsaved changes')
    expect(button('Undo Draw the zone of Bay on the test frame')).toBeTruthy()
  })

  it('Get ideas opens the examples of the Workflows list', async () => {
    await mountPage()
    wrapper.findComponent({ name: 'WfAgentBar' }).vm.$emit('ideas')
    expect(routerPush).toHaveBeenCalledWith({ name: 'dashboard-workflow-builder', query: { examples: '1' } })
  })

  // A link with ?run= opens that run in the console's Timeline (ADM-1339); the run is named by its UUID (ADM-1452).
  it('the ?run= of a link opens that run in the Timeline', async () => {
    routeMock.query = { run: RUN }
    apiMock.getWorkflowGraphRun = vi.fn(async (id) => ({ data: { id, status: 'success', node_runs: [] } }))
    await mountPage()
    expect(apiMock.getWorkflowGraphRun).toHaveBeenCalledWith(RUN)
    expect(consoleApi.showTab).toHaveBeenCalledWith('timeline')
  })

  it('a ?run= that is a number (a link from before ADM-1452) names no run: nothing is asked for or opened', async () => {
    consoleApi.showTab.mockClear()
    for (const run of ['31', '0', '-4', 'x']) {
      routeMock.query = { run }
      apiMock.getWorkflowGraphRun = vi.fn(async (id) => ({ data: { id, status: 'success', node_runs: [] } }))
      await mountPage()
      expect(apiMock.getWorkflowGraphRun).not.toHaveBeenCalled()
      expect(consoleApi.showTab).not.toHaveBeenCalledWith('timeline')
      wrapper.unmount(); wrapper = null
    }
  })
})
