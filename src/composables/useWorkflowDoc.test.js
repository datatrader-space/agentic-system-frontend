// @vitest-environment jsdom
// useWorkflowDoc (ADM-1333): load, atomic operations with inverses, dirty, save with the etag, conflicts,
// discard, publish and the shared unsaved guard.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'

vi.mock('vue-router', () => ({ onBeforeRouteLeave: vi.fn() }))
vi.mock('@/services/api', () => ({ default: {} }))
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }))
vi.mock('@/composables/useNotify', () => ({ notify }))
const confirmMock = vi.hoisted(() => vi.fn())
vi.mock('@/composables/useConfirm', () => ({ confirm: confirmMock }))
const guardSpy = vi.hoisted(() => vi.fn(() => ({ mayLeave: vi.fn() })))
vi.mock('@/composables/useUnsavedGuard', () => ({ useUnsavedGuard: guardSpy }))

import { useWorkflowDoc, applyWorkflowOps, WORKFLOW_LEAVE_QUESTION } from './useWorkflowDoc'
import { WorkflowInputError } from '@/utils/workflowInput'

// Every object is named by its UUID, as the API names it (ADM-1452); the old number is the last digits.
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const WF = uuid(7)
const LAST_RUN = uuid(41)
const AGENT_1 = uuid(1)
const AGENT_2 = uuid(2)

const GRAPH = {
  id: WF, name: 'Leads', version: 3, etag: 'etag-1', status: 'draft', triggers: [{ node_id: 'trig' }],
  last_run: { id: LAST_RUN, status: 'running' }, published_version_id: null,
  graph: {
    nodes: [
      { id: 'trig', type: 'trigger.manual', position: { x: 0, y: 0 }, data: {} },
      { id: 'fetch', type: 'action.http', position: { x: 300, y: 0 }, data: { url: 'https://a', json: { q: 1 } } },
      { id: 'loose', type: 'logic.delay', data: { seconds: 3 } },
    ],
    edges: [{ id: 'e1', source: 'trig', target: 'fetch' }],
    vars: { region: 'eu' }, viewport: { x: 1, y: 2, zoom: 0.8 }, input_schema: { type: 'object' },
  },
}

function makeApi(overrides = {}) {
  return {
    getWorkflowGraphBundle: vi.fn().mockResolvedValue({ data: { graph: structuredClone(GRAPH), agents: [{ id: AGENT_1 }], all_graphs: [], scripts: [] } }),
    getWorkflowGraph: vi.fn(),
    getAgentPicker: vi.fn(),
    saveWorkflowGraph: vi.fn().mockResolvedValue({ data: { version: 4, etag: 'etag-2', status: 'draft' } }),
    restoreWorkflowGraphVersion: vi.fn(),
    ...overrides,
  }
}

// hydrate/serialize like the builder: the http body is edited as JSON text.
const hydrateNode = (type, data) => (type === 'action.http' ? { ...data, json_text: JSON.stringify(data.json || {}) } : data)
const serializeNode = (type, data) => {
  if (type !== 'action.http') return data
  const { json_text, ...rest } = data
  try { return { ...rest, json: JSON.parse(json_text) } } catch { throw new WorkflowInputError('Enter valid JSON for JSON body.') }
}

function setup(api = makeApi()) {
  let doc
  const C = defineComponent({ setup() { doc = useWorkflowDoc(WF, { api, hydrateNode, serializeNode }); return () => h('div') } })
  const wrapper = mount(C)
  return { doc, api, wrapper }
}

beforeEach(() => { vi.clearAllMocks() })

describe('applyWorkflowOps', () => {
  const base = () => ({
    name: 'W',
    nodes: [{ id: 'a', type: 't', position: { x: 0, y: 0 }, data: { k: 1 } }, { id: 'b', type: 't', position: { x: 1, y: 1 }, data: {} }],
    edges: [{ id: 'e1', source: 'a', target: 'b' }],
    vars: {},
  })

  it('never changes the state it was given, and the inverse restores it exactly', () => {
    const s0 = base()
    const frozen = JSON.stringify(s0)
    const ops = [
      { op: 'add_node', node: { id: 'c', type: 't', position: { x: 5, y: 5 }, data: {} } },
      { op: 'add_edge', edge: { id: 'e2', source: 'b', target: 'c' } },
      { op: 'update_node', id: 'a', data: { k: 2, extra: true } },
      { op: 'move_node', id: 'b', position: { x: 9, y: 9 } },
      { op: 'update_edge', id: 'e1', patch: { label: 'yes' } },
      { op: 'set_vars', vars: { x: 1 } },
      { op: 'set_name', name: 'Renamed' },
      { op: 'remove_node', id: 'a' },
    ]
    const { state, inverse } = applyWorkflowOps(s0, ops)
    expect(JSON.stringify(s0)).toBe(frozen)
    expect(state.nodes.map((n) => n.id)).toEqual(['b', 'c'])
    expect(state.edges.map((e) => e.id)).toEqual(['e2'])      // e1 went with node a
    expect(state.name).toBe('Renamed')
    const back = applyWorkflowOps(state, inverse).state
    expect(back).toEqual({ ...s0, notes: [] })
  })

  it('canvas notes (ADM-1413): add, edit, move and delete are operations, each undone exactly by its inverse', () => {
    const s0 = { ...base(), notes: [] }
    const added = applyWorkflowOps(s0, [{ op: 'add_note', note: { id: 'n1', text: 'Hello', x: 10.4, y: 20, color: 'blue', extra: 1 } }])
    expect(added.state.notes).toEqual([{ id: 'n1', text: 'Hello', x: 10, y: 20, color: 'blue' }])
    const edited = applyWorkflowOps(added.state, [{ op: 'update_note', id: 'n1', patch: { text: 'Bye', x: 50, color: 'purple' } }])
    expect(edited.state.notes[0]).toEqual({ id: 'n1', text: 'Bye', x: 50, y: 20, color: 'yellow' })
    expect(applyWorkflowOps(edited.state, edited.inverse).state.notes).toEqual(added.state.notes)
    const removed = applyWorkflowOps(edited.state, [{ op: 'remove_note', id: 'n1' }])
    expect(removed.state.notes).toEqual([])
    expect(applyWorkflowOps(removed.state, removed.inverse).state.notes).toEqual(edited.state.notes)
    expect(applyWorkflowOps(added.state, added.inverse).state.notes).toEqual([])
    expect(() => applyWorkflowOps(s0, [{ op: 'update_note', id: 'gone', patch: { text: 'x' } }])).toThrow('no longer on the canvas')
    expect(() => applyWorkflowOps(added.state, [{ op: 'add_note', note: { id: 'n1' } }])).toThrow('already on the canvas')
  })

  it('set_graph replaces the steps, connections, variables and notes; its inverse brings the draft back', () => {
    const s0 = { ...base(), notes: [{ id: 'n', text: 'a', x: 0, y: 0, color: 'yellow' }] }
    const { state, inverse } = applyWorkflowOps(s0, [{ op: 'set_graph', nodes: [{ id: 'z', type: 't', position: { x: 0, y: 0 }, data: {} }], edges: [], vars: { v: 1 }, notes: [] }])
    expect(state.nodes.map((n) => n.id)).toEqual(['z'])
    expect(state.edges).toEqual([])
    expect(state.vars).toEqual({ v: 1 })
    expect(state.notes).toEqual([])
    expect(state.name).toBe(s0.name)
    expect(applyWorkflowOps(state, inverse).state).toEqual(s0)
  })

  it('update_node with an undefined value removes the key, and its inverse puts it back', () => {
    const { state, inverse } = applyWorkflowOps(base(), [{ op: 'update_node', id: 'a', data: { k: undefined } }])
    expect(state.nodes[0].data).toEqual({})
    expect(applyWorkflowOps(state, inverse).state.nodes[0].data).toEqual({ k: 1 })
  })

  it('fails the whole batch with a reason and changes nothing', () => {
    const s0 = base()
    expect(() => applyWorkflowOps(s0, [
      { op: 'update_node', id: 'a', data: { k: 5 } },
      { op: 'add_edge', edge: { id: 'e9', source: 'a', target: 'ghost' } },
    ])).toThrow('There is no step "ghost" in this workflow.')
    expect(s0.nodes[0].data.k).toBe(1)
  })

  it('refuses ids the condition grammar cannot reference, duplicates, rewiring an edge and unknown ops', () => {
    expect(() => applyWorkflowOps(base(), [{ op: 'add_node', node: { id: '1-bad', type: 't' } }])).toThrow(/cannot be a step id/)
    expect(() => applyWorkflowOps(base(), [{ op: 'add_node', node: { id: 'a', type: 't' } }])).toThrow(/already exists/)
    expect(() => applyWorkflowOps(base(), [{ op: 'update_edge', id: 'e1', patch: { target: 'a' } }])).toThrow(/Reconnect/)
    expect(() => applyWorkflowOps(base(), [{ op: 'explode' }])).toThrow(/Unknown change/)
    expect(() => applyWorkflowOps(base(), [{ op: 'set_name', name: '  ' }])).toThrow(/needs a name/)
  })
})

describe('useWorkflowDoc', () => {
  it('loads the bundle: hydrated nodes, unplaced nodes laid out, meta, not dirty', async () => {
    const { doc, api } = setup()
    expect(await doc.load()).toBe(true)
    expect(api.getWorkflowGraphBundle).toHaveBeenCalledWith(WF)
    expect(doc.name.value).toBe('Leads')
    expect(doc.nodes.value.find((n) => n.id === 'fetch').data.json_text).toBe('{"q":1}')
    expect(doc.nodes.value.find((n) => n.id === 'loose').position).toEqual({ x: 520, y: 120 })
    expect(doc.meta).toMatchObject({ id: WF, etag: 'etag-1', version: 3, lastRun: { id: LAST_RUN, status: 'running' } })
    expect('publicId' in doc.meta).toBe(false)                // one id per workflow: its UUID (ADM-1452)
    expect(doc.viewport.value).toEqual({ x: 1, y: 2, zoom: 0.8 })
    expect(doc.dirty.value).toBe(false)
  })

  // ADM-1410: a workflow written by the MCP, an agent or the API had edges with no id; the canvas drew no line.
  it('gives a loaded edge without an id the id the builder gives a new connection, and is not dirty', async () => {
    const graph = structuredClone(GRAPH)
    graph.graph.edges = [{ source: 'a', target: 'b' }, { source: 'c', target: 'd', sourceHandle: 'true' },
      { id: 'kept', source: 'b', target: 'c' }, { source: 'a', target: 'b' }]
    const api = makeApi({ getWorkflowGraphBundle: vi.fn().mockResolvedValue({ data: { graph, agents: [], all_graphs: [], scripts: [] } }) })
    const { doc } = setup(api)
    await doc.load()
    expect(doc.edges.value.map((e) => e.id)).toEqual(['e_a_b', 'e_c_true_d', 'kept', 'e_a_b_2'])
    expect(doc.edges.value[1]).toMatchObject({ source: 'c', target: 'd', sourceHandle: 'true' })
    expect(doc.dirty.value).toBe(false)
  })

  // ADM-1413 plan §5.4: an old draft opens with its Condition / For-each converted; that is not what is stored yet.
  it('a draft opened converted is unsaved for an editor until the save stores it, and never for a viewer', async () => {
    const opened = (role) => makeApi({ getWorkflowGraphBundle: vi.fn().mockResolvedValue({ data: {
      graph: { ...structuredClone(GRAPH), my_role: role, converted_steps: [{ id: 'c', from: 'logic.condition' }] },
      agents: [], all_graphs: [], scripts: [] } }),
    saveWorkflowGraph: vi.fn().mockResolvedValue({ data: { version: 4, etag: 'etag-2', status: 'draft', converted_steps: [] } }) })
    const editor = setup(opened('editor')).doc
    await editor.load()
    expect(editor.meta.converted).toEqual([{ id: 'c', from: 'logic.condition' }])
    expect(editor.dirty.value).toBe(true)
    expect(await editor.save()).toBe(true)
    expect(editor.meta.converted).toEqual([])
    expect(editor.dirty.value).toBe(false)
    const viewer = setup(opened('viewer')).doc
    await viewer.load()
    expect(viewer.dirty.value).toBe(false)
  })

  // ADM-1551: the server sends the Concurrency limit's range; the Settings panel shows it.
  it('keeps the server\'s concurrency limit range from the load', async () => {
    const api = makeApi({ getWorkflowGraphBundle: vi.fn().mockResolvedValue({ data: {
      graph: { ...structuredClone(GRAPH), concurrency_limits: { default: 5, max: 50 } }, agents: [], all_graphs: [], scripts: [] } }) })
    const { doc } = setup(api)
    expect(doc.meta.concurrencyLimits).toBeNull()
    await doc.load()
    expect(doc.meta.concurrencyLimits).toEqual({ default: 5, max: 50 })
  })

  it('a failed load says so and does not try other endpoints', async () => {
    const api = makeApi({ getWorkflowGraphBundle: vi.fn().mockRejectedValue(new Error('down')) })
    const { doc } = setup(api)
    expect(await doc.load()).toBe(false)
    expect(doc.loadError.value).toMatch(/Could not load this workflow/)
    expect(api.getWorkflowGraph).not.toHaveBeenCalled()
  })

  it('reads every agent when the bundle has only the first page, and says so when that fails', async () => {
    const paged = { results: [{ id: AGENT_1 }], next: '/agents/?page=2' }
    const api = makeApi({
      getWorkflowGraphBundle: vi.fn().mockResolvedValue({ data: { graph: structuredClone(GRAPH), agents: paged } }),
      getAgentPicker: vi.fn().mockResolvedValue({ data: [{ id: AGENT_1 }, { id: AGENT_2 }] }),
    })
    const { doc } = setup(api)
    await doc.load()
    expect(doc.agents.value.map((a) => a.id)).toEqual([AGENT_1, AGENT_2])
    api.getAgentPicker.mockRejectedValueOnce(new Error('x'))
    await doc.load()
    expect(doc.agentsError.value).toMatch(/Only some of your agents/)
  })

  it('reloadAgents reads the agents again past the GET cache, and keeps the list when it cannot (ADM-1465)', async () => {
    const api = makeApi({
      getWorkflowGraphBundle: vi.fn().mockResolvedValue({ data: { graph: structuredClone(GRAPH), agents: [{ id: AGENT_1, name: 'Old' }] } }),
      getAgentPicker: vi.fn().mockResolvedValue({ data: [{ id: AGENT_1, name: 'New', default_model_name: 'GPT', tools_count: 3 }] }),
    })
    const { doc } = setup(api)
    await doc.load()
    expect(await doc.reloadAgents()).toBe(true)
    expect(api.getAgentPicker).toHaveBeenCalledWith({}, { noCache: true })
    expect(doc.agents.value).toEqual([{ id: AGENT_1, name: 'New', default_model_name: 'GPT', tools_count: 3 }])
    api.getAgentPicker.mockRejectedValueOnce(new Error('down'))
    expect(await doc.reloadAgents()).toBe(false)
    expect(doc.agents.value.map((a) => a.name)).toEqual(['New'])
  })

  it('is dirty after a change and clean again when the change is undone', async () => {
    const { doc } = setup()
    await doc.load()
    const inverse = doc.applyOps([{ op: 'update_node', id: 'fetch', data: { url: 'https://b' } }])
    expect(doc.dirty.value).toBe(true)
    doc.applyOps(inverse)
    expect(doc.dirty.value).toBe(false)
  })

  it('a viewport change alone is not an unsaved change', async () => {
    const { doc } = setup()
    await doc.load()
    doc.setViewport({ x: 5, y: 5, zoom: 2 })
    expect(doc.dirty.value).toBe(false)
  })

  it('saves the stored shape with the etag, keeps other graph keys, adopts the new etag', async () => {
    const { doc, api } = setup()
    await doc.load()
    doc.applyOps([{ op: 'update_node', id: 'fetch', data: { json_text: '{"q":2}' } }])
    expect(await doc.save()).toBe(true)
    const [id, body] = api.saveWorkflowGraph.mock.calls[0]
    expect(id).toBe(WF)
    expect(body.etag).toBe('etag-1')
    const fetch = body.graph.nodes.find((n) => n.id === 'fetch')
    expect(fetch.data).toEqual({ url: 'https://a', json: { q: 2 } })
    expect(body.graph.input_schema).toEqual({ type: 'object' })
    expect(body.graph.vars).toEqual({ region: 'eu' })
    expect(doc.meta.etag).toBe('etag-2')
    expect(doc.dirty.value).toBe(false)
  })

  it('an edit made while the save is in flight stays unsaved', async () => {
    let resolve
    const api = makeApi({ saveWorkflowGraph: vi.fn(() => new Promise((r) => { resolve = r })) })
    const { doc } = setup(api)
    await doc.load()
    doc.applyOps([{ op: 'set_name', name: 'One' }])
    const p = doc.save()
    doc.applyOps([{ op: 'set_name', name: 'Two' }])
    resolve({ data: { etag: 'etag-2' } })
    await p
    expect(doc.dirty.value).toBe(true)
  })

  it('a second save while one is in flight joins it: one PUT', async () => {
    let resolve
    const api = makeApi({ saveWorkflowGraph: vi.fn(() => new Promise((r) => { resolve = r })) })
    const { doc } = setup(api)
    await doc.load()
    doc.applyOps([{ op: 'set_name', name: 'One' }])
    const a = doc.save()
    const b = doc.save()
    resolve({ data: { etag: 'etag-2' } })
    expect(await a).toBe(true)
    expect(await b).toBe(true)
    expect(api.saveWorkflowGraph).toHaveBeenCalledTimes(1)
  })

  it('a conflict is reported and its etag is NOT adopted', async () => {
    const err = Object.assign(new Error('409'), { response: { status: 409, data: { error: 'Changed in another tab.', etag: 'etag-9' } } })
    const api = makeApi({ saveWorkflowGraph: vi.fn().mockRejectedValue(err) })
    const { doc } = setup(api)
    await doc.load()
    doc.applyOps([{ op: 'set_name', name: 'One' }])
    expect(await doc.save()).toBe(false)
    expect(doc.conflict.value).toBe('Changed in another tab.')
    expect(doc.meta.etag).toBe('etag-1')
    expect(doc.dirty.value).toBe(true)
    expect(notify.error).toHaveBeenCalledWith('Changed in another tab.')
  })

  it('bad JSON in a step is recorded on that step and nothing is sent', async () => {
    const { doc, api } = setup()
    await doc.load()
    doc.applyOps([{ op: 'update_node', id: 'fetch', data: { json_text: '{oops' } }])
    expect(await doc.save()).toBe(false)
    expect(api.saveWorkflowGraph).not.toHaveBeenCalled()
    expect(doc.issues.value).toEqual({ fetch: 'Enter valid JSON for JSON body.' })
  })

  it('server validation errors land on their steps', async () => {
    const err = { response: { status: 400, data: { error: 'Invalid', errors: [{ node_id: 'fetch', message: 'URL required' }] } } }
    const { doc } = setup(makeApi({ saveWorkflowGraph: vi.fn().mockRejectedValue(err) }))
    await doc.load()
    doc.applyOps([{ op: 'set_name', name: 'X' }])
    await doc.save()
    expect(doc.issues.value).toEqual({ fetch: 'URL required' })
  })

  it('changing a step clears its problem from the last save, and only its own (runbook S6)', async () => {
    const err = { response: { status: 400, data: { error: 'Invalid', errors: [
      { node_id: 'fetch', message: 'URL required' }, { node_id: 'other', message: 'Pick a day' }] } } }
    const { doc } = setup(makeApi({ saveWorkflowGraph: vi.fn().mockRejectedValue(err) }))
    await doc.load()
    doc.applyOps([{ op: 'set_name', name: 'X' }])
    await doc.save()
    expect(doc.issues.value).toEqual({ fetch: 'URL required', other: 'Pick a day' })
    doc.applyOps([{ op: 'update_node', id: 'fetch', data: { url: 'https://example.com' } }])
    expect(doc.issues.value).toEqual({ other: 'Pick a day' })
  })

  it('a save with warnings says so, naming the step (runbook B4)', async () => {
    const answer = { data: { version: 4, etag: 'etag-2', status: 'draft',
      validation: { ok: true, errors: [], warnings: [{ node_id: 'lonely', message: 'Node is not connected to any trigger' }] } } }
    const { doc } = setup(makeApi({ saveWorkflowGraph: vi.fn().mockResolvedValue(answer) }))
    await doc.load()
    notify.success.mockClear(); notify.warning.mockClear()
    doc.applyOps([{ op: 'set_name', name: 'X' }])
    expect(await doc.save()).toBe(true)
    expect(notify.warning).toHaveBeenCalledWith('Workflow saved, with a warning: lonely: Node is not connected to any trigger')
    expect(notify.success).not.toHaveBeenCalled()
  })

  it('saveIfDirty does nothing when clean and saves when dirty', async () => {
    const { doc, api } = setup()
    await doc.load()
    expect(await doc.saveIfDirty()).toBe(true)
    expect(api.saveWorkflowGraph).not.toHaveBeenCalled()
    doc.applyOps([{ op: 'set_name', name: 'X' }])
    expect(await doc.saveIfDirty()).toBe(true)
    expect(api.saveWorkflowGraph).toHaveBeenCalledTimes(1)
  })

  it('publish saves the draft first, then publishes', async () => {
    const { doc, api } = setup()
    await doc.load()
    doc.applyOps([{ op: 'set_name', name: 'X' }])
    api.saveWorkflowGraph
      .mockResolvedValueOnce({ data: { etag: 'etag-2' } })
      .mockResolvedValueOnce({ data: { status: 'published', version: 5 } })
    expect(await doc.publish()).toBe(true)
    expect(api.saveWorkflowGraph.mock.calls[1][1]).toEqual({ status: 'published' })
    expect(doc.meta.status).toBe('published')
    expect(notify.success).toHaveBeenLastCalledWith('Published (v5)')
  })

  it('publish adds the note of what uses the workflow to its message; the request is the same (ADM-1351 phase 4)', async () => {
    const { doc, api } = setup()
    await doc.load()
    api.saveWorkflowGraph.mockResolvedValueOnce({ data: { status: 'published', version: 6 } })
    expect(await doc.publish({ note: 'Used by 2 triggers.' })).toBe(true)
    expect(api.saveWorkflowGraph).toHaveBeenCalledTimes(1)
    expect(api.saveWorkflowGraph.mock.calls[0][1]).toEqual({ status: 'published' })
    expect(notify.success).toHaveBeenLastCalledWith('Published (v6). Used by 2 triggers.', { timeout: 9000 })
  })

  it('discard asks, restores the saved state and tells listeners (the history) to reset', async () => {
    const { doc } = setup()
    await doc.load()
    const reset = vi.fn()
    doc.onReset(reset)
    doc.applyOps([{ op: 'remove_node', id: 'fetch' }])
    confirmMock.mockResolvedValueOnce(false)
    expect(await doc.discard()).toBe(false)
    expect(doc.nodes.value).toHaveLength(2)
    confirmMock.mockResolvedValueOnce(true)
    expect(await doc.discard()).toBe(true)
    expect(doc.nodes.value.map((n) => n.id)).toEqual(['trig', 'fetch', 'loose'])
    expect(doc.edges.value).toHaveLength(1)
    expect(doc.dirty.value).toBe(false)
    expect(reset).toHaveBeenCalled()
  })

  it('uses the shared unsaved guard, counting one unsaved workflow, with workflow wording', async () => {
    const { doc } = setup()
    await doc.load()
    expect(guardSpy).toHaveBeenCalledTimes(1)
    const [count, question] = guardSpy.mock.calls[0]
    expect(question).toBe(WORKFLOW_LEAVE_QUESTION)
    expect(count()).toBe(0)
    doc.applyOps([{ op: 'set_name', name: 'X' }])
    expect(count()).toBe(1)
  })
})

describe('useWorkflowDoc: the role the server sends (ADM-1339)', () => {
  const withGraph = (extra) => makeApi({
    getWorkflowGraphBundle: vi.fn().mockResolvedValue({ data: { graph: { ...structuredClone(GRAPH), ...extra }, agents: [], all_graphs: [], scripts: [] } }),
  })

  it('keeps my_role and the owner from the load', async () => {
    const { doc } = setup(withGraph({ my_role: 'runner', owner: { id: uuid(3), email: 'o@x.test', name: 'Olga' } }))
    await doc.load()
    expect(doc.meta.myRole).toBe('runner')
    expect(doc.meta.owner).toEqual({ id: uuid(3), email: 'o@x.test', name: 'Olga' })
  })

  it('reads a missing or unknown role as viewer (fail closed: the page offers less, never more)', async () => {
    for (const extra of [{}, { my_role: 'admin' }]) {
      const { doc } = setup(withGraph(extra))
      await doc.load()
      expect(doc.meta.myRole).toBe('viewer')
    }
  })

  it('a save the server refuses for the role shows the server sentence', async () => {
    const api = withGraph({ my_role: 'editor' })
    api.saveWorkflowGraph = vi.fn().mockRejectedValue({ response: { status: 403, data: { error: 'Only editors and the owner can change this workflow.', code: 'forbidden_role', required: 'edit' } } })
    const { doc } = setup(api)
    await doc.load()
    doc.applyOps([{ op: 'set_name', name: 'Renamed' }])
    expect(await doc.save()).toBe(false)
    expect(notify.error).toHaveBeenCalledWith('Only editors and the owner can change this workflow.')
  })
})

// ADM-1470: a publish refused for steps missing a required input hands the list to the page's dialog.
describe('a publish refused for missing inputs', () => {
  it('goes to onMissingInputs, not a notification', async () => {
    const api = makeApi()
    const onMissingInputs = vi.fn()
    let doc
    const C = defineComponent({ setup() { doc = useWorkflowDoc(WF, { api, hydrateNode, serializeNode, onMissingInputs }); return () => h('div') } })
    mount(C)
    await doc.load()
    const errors = [{ node_id: 'fetch', path: 'nodes.fetch.data.params.q', code: 'tool.missing_input', input: 'q', message: 'q is required.' }]
    api.saveWorkflowGraph.mockRejectedValueOnce({ response: { status: 400, data: { error: 'missing_inputs', message: 'Some steps are missing inputs.', errors } } })
    expect(await doc.publish()).toBe(false)
    expect(onMissingInputs).toHaveBeenCalledWith(errors)
    expect(notify.error).not.toHaveBeenCalled()
    expect(doc.meta.status).not.toBe('published')
  })
})
