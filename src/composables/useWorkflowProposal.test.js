// useWorkflowProposal (ADM-1333, plan §3.4): the agent's proposal as hunks the person accepts or rejects. Runs on the
// real operation engine (applyWorkflowOps) and the real undo history; no server.
import { describe, it, expect, vi } from 'vitest'
import { ref, shallowRef } from 'vue'
import { applyWorkflowOps } from './useWorkflowDoc'
import { useWorkflowHistory } from './useWorkflowHistory'
import { useWorkflowProposal, REDACTED } from './useWorkflowProposal'
import { tidyOps } from '@/components/workflows/wfLayout'
import { ATTACHED_HEIGHT, ATTACHED_WIDTH, isAttachedType, ATTACHED_GAP } from '@/components/workflows/aiAttach'

const clone = (v) => JSON.parse(JSON.stringify(v))

// Like the builder: an action.tool node keeps its params as JSON text while it is edited.
function hydrate(type, data) {
  if (type === 'action.tool') return { ...data, params_json: JSON.stringify(data.params || {}) }
  return data
}

function fakeDoc({ nodes = [], edges = [], vars = {}, notes = [] } = {}) {
  const name = ref('W')
  const n = shallowRef(clone(nodes).map((x) => ({ ...x, data: hydrate(x.type, x.data || {}) })))
  const e = shallowRef(clone(edges))
  const v = shallowRef(clone(vars))
  const t = shallowRef(clone(notes))
  return {
    name, nodes: n, edges: e, vars: v, notes: t,
    applyOps(ops) {
      const r = applyWorkflowOps({ name: name.value, nodes: n.value, edges: e.value, vars: v.value, notes: t.value }, ops)
      name.value = r.state.name; n.value = r.state.nodes; e.value = r.state.edges; v.value = r.state.vars
      t.value = r.state.notes
      return r.inverse
    },
    onReset() {},
    toEditableNode(node) {
      return { id: node.id, type: node.type, position: { ...(node.position || { x: 0, y: 0 }) }, data: hydrate(node.type, clone(node.data || {})) }
    },
  }
}

const BASE = {
  nodes: [
    { id: 'a', type: 'trigger.manual', position: { x: 0, y: 0 }, data: { label: 'A', token: 'secret', auth: { key: 'k', user: 'u' } } },
    { id: 'c', type: 'logic.condition', position: { x: 300, y: 0 }, data: { label: 'C' } },
    { id: 'd', type: 'action.tool', position: { x: 600, y: 0 }, data: { tool: 'SEARCH', params: { q: 'old' } } },
  ],
  edges: [{ id: 'e1', source: 'a', target: 'c' }, { id: 'e2', source: 'c', target: 'd' }],
  vars: { api: { type: 'secret', value: 'S' }, old: { type: 'string', value: 'x' } },
}

function setup(opts = {}) {
  const doc = fakeDoc(opts.state || BASE)
  const history = useWorkflowHistory(doc)
  const notify = { error: vi.fn(), warning: vi.fn() }
  const confirm = opts.confirm || vi.fn(async () => true)
  const proposal = useWorkflowProposal(doc, history, { confirm, notify })
  return { doc, history, notify, confirm, proposal }
}
const GRAPH = '00000000-0000-4000-8000-000000000005'   // the workflow's UUID (ADM-1452)
const frame = (operations, errors = [], id = 'wfp_1') => ({ type: 'workflow_proposal', graph_id: GRAPH, proposal_id: id, operations, errors })
const node = (doc, id) => doc.nodes.value.find((x) => x.id === id)
const docText = (doc) => JSON.stringify({ n: doc.nodes.value, e: doc.edges.value })

describe('useWorkflowProposal', () => {
  it('builds hunks, marks and ghosts from the frame', async () => {
    const { proposal } = setup()
    expect(await proposal.receive(frame([
      { op: 'add_node', node: { id: 'b', type: 'action.http', data: { url: 'https://x.test' } } },
      { op: 'add_edge', edge: { id: 'e_a_b', source: 'a', target: 'b' } },
      { op: 'update_node', id: 'a', data: { label: 'A2' } },
      { op: 'remove_edge', id: 'e1' },
      { op: 'remove_node', id: 'c' },
      { op: 'set_vars', vars: { region: { type: 'string', value: 'eu' } } },
    ]))).toBe(true)
    const h = proposal.hunks.value
    expect(h.map((x) => [x.index, x.op.op, x.target.kind, x.target.id, x.mark, x.state])).toEqual([
      [0, 'add_node', 'node', 'b', 'add', 'pending'],
      [1, 'add_edge', 'edge', 'e_a_b', 'add', 'pending'],
      [2, 'update_node', 'node', 'a', 'change', 'pending'],
      [3, 'remove_edge', 'edge', 'e1', 'remove', 'pending'],
      [4, 'remove_node', 'node', 'c', 'remove', 'pending'],
      [5, 'set_vars', 'vars', 'region', 'add', 'pending'],
    ])
    expect(h.every((x) => x.error === null)).toBe(true)
    expect(proposal.nodeMarks.value).toEqual({ b: 'add', a: 'change', c: 'remove' })
    // c's connections go with it.
    expect(proposal.edgeMarks.value).toEqual({ e_a_b: 'add', e1: 'remove', e2: 'remove' })
    expect(proposal.ghostNodes.value.map((g) => g.id)).toEqual(['b'])
    const ghost = proposal.ghostNodes.value[0]
    expect(Number.isFinite(ghost.position.x) && Number.isFinite(ghost.position.y)).toBe(true)
    expect(ghost.position.x).toBeGreaterThan(0)   // placed after "a", which connects to it
    expect(proposal.ghostEdges.value.map((g) => g.id)).toEqual(['e_a_b'])
    expect(proposal.pendingCount.value).toBe(6)
  })

  // Live check 2026-11-20: the agent put a delay "between" two steps 300 px apart (x 150); accepted, it covered both.
  it('a step the agent places on top of others lands in free space; the existing steps never move', async () => {
    const { doc, proposal } = setup()
    const before = doc.nodes.value.map((n) => ({ id: n.id, ...n.position }))
    await proposal.receive(frame([
      { op: 'add_node', node: { id: 'wait', type: 'logic.delay', position: { x: 150, y: 0 }, data: { seconds: 1 } } },
    ]))
    const ghost = proposal.ghostNodes.value[0]
    const W = 230, H = 110   // the room an unmeasured step is given (workflowNodePlacement.js)
    const overlaps = (p, q) => p.x < q.x + W && q.x < p.x + W && p.y < q.y + H && q.y < p.y + H
    expect(doc.nodes.value.some((n) => overlaps(ghost.position, n.position))).toBe(false)
    expect(proposal.acceptAll()).toBe(1)
    expect(node(doc, 'wait').position).toEqual(ghost.position)
    expect(doc.nodes.value.filter((n) => n.id !== 'wait').map((n) => ({ id: n.id, ...n.position }))).toEqual(before)
  })

  // Live 2026-12-04: the AI rebuilt a pipeline as 10 new steps with error branches; placed one by one beside "their"
  // steps they landed between the old ones and every error line crossed the canvas.
  it('several new steps are laid out together, in order, under the existing ones, never overlapping', async () => {
    const { doc, proposal } = setup()
    const before = doc.nodes.value.map((n) => ({ id: n.id, ...n.position }))
    const step = (id) => ({ op: 'add_node', node: { id, type: 'logic.delay', position: { x: 300, y: 0 }, data: { seconds: 1 } } })
    const link = (source, target, sourceHandle) => ({ op: 'add_edge', edge: { id: `e_${source}_${target}`, source, target, ...(sourceHandle ? { sourceHandle } : {}) } })
    await proposal.receive(frame([
      step('s1'), step('s2'), step('s3'), step('s4'), step('failed'),
      link('a', 's1'), link('s1', 's2'), link('s2', 's3'), link('s3', 's4'),
      link('s1', 'failed', 'error'), link('s3', 'failed', 'error'),
    ]))
    const at = Object.fromEntries(proposal.ghostNodes.value.map((g) => [g.id, g.position]))
    const lowest = Math.max(...before.map((n) => n.y)) + 64
    for (const id of ['s1', 's2', 's3', 's4', 'failed']) expect(at[id].y).toBeGreaterThan(lowest)
    expect(at.s1.x).toBeLessThan(at.s2.x)
    expect(at.s2.x).toBeLessThan(at.s3.x)
    expect(at.s3.x).toBeLessThan(at.s4.x)
    const ids = Object.keys(at)
    for (const p of ids) for (const q of ids) {
      if (p >= q) continue
      const apart = Math.abs(at[p].x - at[q].x) >= 200 || Math.abs(at[p].y - at[q].y) >= 64
      expect(apart, `${p} and ${q} overlap`).toBe(true)
    }
    expect(doc.nodes.value.map((n) => ({ id: n.id, ...n.position }))).toEqual(before)
  })

  it('a group fed by an existing step continues to its right, on its row, when that space is free', async () => {
    const { doc, proposal } = setup({ state: { nodes: [{ id: 'a', type: 'trigger.manual', position: { x: 0, y: 120 }, data: {} }], edges: [] } })
    const step = (id) => ({ op: 'add_node', node: { id, type: 'logic.delay', data: { seconds: 1 } } })
    const link = (source, target, sourceHandle) => ({ op: 'add_edge', edge: { id: `e_${source}_${target}`, source, target, ...(sourceHandle ? { sourceHandle } : {}) } })
    await proposal.receive(frame([step('s1'), step('s2'), step('s3'), step('fail'),
      link('a', 's1'), link('s1', 's2'), link('s2', 's3'), link('s2', 'fail', 'error')]))
    const at = Object.fromEntries(proposal.ghostNodes.value.map((g) => [g.id, g.position]))
    expect(at.s1).toEqual({ x: 280, y: 120 })
    expect(at.s2.y).toBe(120)
    expect(at.s3.y).toBe(120)
    expect(at.s2.x).toBeGreaterThan(at.s1.x)
    expect(at.fail.y).toBeGreaterThan(120)
    expect(doc.nodes.value[0].position).toEqual({ x: 0, y: 120 })
  })

  // Live 2026-12-07 (ADM-1471): on an empty canvas the AI proposed Manual trigger -> AI Agent -> Model call with the
  // agent's Tool and Model nodes; the attached nodes landed in odd places with crossing lines until Tidy up.
  describe("an AI Agent's attached nodes and an empty canvas", () => {
    const cardSize = (n) => (isAttachedType(n.type) ? { width: ATTACHED_WIDTH, height: ATTACHED_HEIGHT } : null)
    const add = (id, type, position, data = {}) => ({ op: 'add_node', node: { id, type, ...(position ? { position } : {}), data } })
    const link = (source, target) => ({ op: 'add_edge', edge: { id: `e_${source}_${target}`, source, target } })
    const plug = (source, target, port) => ({ op: 'add_edge', edge: { id: `p_${source}`, source, target, sourceHandle: 'attach', targetHandle: port } })

    it("a proposal with attached nodes is laid out as Tidy up lays it out: each under its agent's ports", async () => {
      const { doc, proposal } = setup({ state: { nodes: [], edges: [] } })
      await proposal.receive(frame([
        add('start', 'trigger.manual', { x: 0, y: 0 }),
        add('agent', 'agent.run', { x: 320, y: 0 }, { agent_source: 'here', prompt: 'p' }),
        add('summary', 'llm.call', { x: 640, y: 0 }, { prompt: 'p' }),
        add('jira_search_tool', 'ai.tool', { x: 900, y: -400 }, { tool: 'JIRA_SEARCHISSUESUSINGJQLENHANCED', tool_type: 'action.tool' }),
        add('model', 'ai.model', { x: -300, y: 700 }, { model_id: null }),
        link('start', 'agent'), link('agent', 'summary'),
        plug('jira_search_tool', 'agent', 'ai_tool'), plug('model', 'agent', 'ai_model'),
      ]))
      const at = Object.fromEntries(proposal.ghostNodes.value.map((g) => [g.id, g.position]))
      expect(at.model.y).toBe(at.jira_search_tool.y)
      expect(at.model.y).toBeGreaterThan(at.agent.y + 64)
      expect(at.model.x).toBeLessThan(at.jira_search_tool.x)                 // Model, then Tools, left to right
      expect(at.start.y).toBe(at.agent.y)
      expect(at.summary.y).toBe(at.agent.y)
      // Accepted, it is already tidy: Tidy up would move nothing.
      expect(proposal.acceptAll()).toBe(9)
      expect(tidyOps(doc.nodes.value, doc.edges.value, cardSize)).toEqual([])
    })

    it('on an empty canvas even two steps are laid out together, whatever positions the agent gave', async () => {
      const { proposal } = setup({ state: { nodes: [], edges: [] } })
      await proposal.receive(frame([add('start', 'trigger.manual', { x: 0, y: 0 }), add('next', 'logic.delay', { x: -900, y: 900 }, { seconds: 1 }), link('start', 'next')]))
      const at = Object.fromEntries(proposal.ghostNodes.value.map((g) => [g.id, g.position]))
      expect(at.next.y).toBe(at.start.y)
      expect(at.next.x).toBeGreaterThan(at.start.x + 200)
    })

    it('a Tool node plugged into an agent already on the canvas goes in the row under it, after what is there', async () => {
      const agentNode = { id: 'agent', type: 'agent.run', position: { x: 400, y: 200 }, data: { prompt: 'p' } }
      const model = { id: 'model', type: 'ai.model', position: { x: 312, y: 336 }, data: {} }
      const { proposal } = setup({ state: { nodes: [agentNode, model], edges: [{ id: 'pm', source: 'model', target: 'agent', sourceHandle: 'attach', targetHandle: 'ai_model' }] } })
      await proposal.receive(frame([add('tool', 'ai.tool', { x: -800, y: -800 }, { tool: 'X' }), plug('tool', 'agent', 'ai_tool')]))
      expect(proposal.ghostNodes.value[0].position).toEqual({ x: 312 + ATTACHED_WIDTH + ATTACHED_GAP, y: 336 })
    })
  })

  it('a position the agent gives in free space is kept exactly', async () => {
    const { doc, proposal } = setup()
    await proposal.receive(frame([
      { op: 'add_node', node: { id: 'far', type: 'logic.delay', position: { x: 0, y: 600 }, data: { seconds: 1 } } },
    ]))
    expect(proposal.ghostNodes.value[0].position).toEqual({ x: 0, y: 600 })
    proposal.acceptAll()
    expect(node(doc, 'far').position).toEqual({ x: 0, y: 600 })
  })

  it('keeps hidden values: an exact __redacted__ keeps what is stored and is never written', async () => {
    const { doc, proposal } = setup()
    await proposal.receive(frame([
      { op: 'update_node', id: 'a', data: { token: REDACTED, label: 'B', auth: { key: REDACTED, user: 'v' } } },
      { op: 'set_vars', vars: { api: { type: 'secret', value: REDACTED }, region: { type: 'string', value: 'eu' }, old: null } },
    ]))
    expect(proposal.acceptAll()).toBe(2)
    expect(node(doc, 'a').data).toEqual({ label: 'B', token: 'secret', auth: { key: 'k', user: 'v' } })
    expect(doc.vars.value).toEqual({ api: { type: 'secret', value: 'S' }, region: { type: 'string', value: 'eu' } })
    expect(JSON.stringify(doc.vars.value) + docText(doc)).not.toContain(REDACTED)
  })

  it('refuses a marker it cannot resolve instead of writing it', async () => {
    const { doc, proposal, notify } = setup()
    const before = docText(doc)
    await proposal.receive(frame([
      { op: 'update_node', id: 'c', data: { secret: { nested: REDACTED } } },   // nothing stored to keep
      { op: 'add_node', node: { id: 'z', type: 't', data: { k: REDACTED } } },     // a new node has nothing to keep
    ]))
    expect(proposal.hunks.value[1].state).toBe('refused')
    expect(proposal.hunks.value[1].error.code).toBe('redaction_marker')
    expect(proposal.accept(0)).toBe(false)
    expect(proposal.hunks.value[0].state).toBe('refused')
    expect(proposal.hunks.value[0].error.code).toBe('redaction_marker')
    expect(notify.error).toHaveBeenCalled()
    expect(docText(doc)).toBe(before)
  })

  it('skips operations the server refused and lists the other errors as issues', async () => {
    const { doc, proposal } = setup()
    await proposal.receive(frame([
      { op: 'update_node', id: 'a', data: { label: 'A2' } },
      { op: 'update_node', id: 'c', data: { label: '[redacted:api]' } },
      { op: 'remove_edge', id: 'e2' },
    ], [
      { node_id: 'c', path: 'operations[1]', code: 'redaction_marker', message: 'contains a redaction marker' },
      { node_id: 'd', path: 'nodes.d.data.tool', code: 'tool.unknown', message: 'Unknown tool' },
    ]))
    const [h0, h1, h2] = proposal.hunks.value
    expect(h1.state).toBe('refused')
    expect(h1.error).toMatchObject({ code: 'redaction_marker', message: 'contains a redaction marker' })
    expect(proposal.issues.value).toEqual([{ node_id: 'd', path: 'nodes.d.data.tool', code: 'tool.unknown', message: 'Unknown tool' }])
    expect(proposal.nodeMarks.value).toEqual({ a: 'change' })   // refused hunks are not drawn
    expect(proposal.accept(1)).toBe(false)
    expect(proposal.acceptAll()).toBe(2)
    expect([h0.state, h1.state, h2.state]).toEqual(['accepted', 'refused', 'accepted'])
    expect(node(doc, 'c').data.label).toBe('C')
    expect(doc.edges.value.map((e) => e.id)).toEqual(['e1'])
  })

  it('accept goes through the history, and undo restores the document', async () => {
    const { doc, history, proposal } = setup()
    await proposal.receive(frame([{ op: 'remove_node', id: 'c' }, { op: 'update_node', id: 'a', data: { label: 'A2' } }]))
    expect(proposal.accept(0)).toBe(true)
    expect(node(doc, 'c')).toBeUndefined()
    expect(doc.edges.value).toEqual([])
    expect(history.undoLabel.value).toBe('Agent change')
    expect(proposal.hunks.value[0].state).toBe('accepted')
    expect(proposal.nodeMarks.value).toEqual({ a: 'change' })
    history.undo()
    expect(node(doc, 'c').data.label).toBe('C')
    expect(doc.edges.value.map((e) => e.id)).toEqual(['e1', 'e2'])
  })

  it('acceptAll applies every pending hunk as ONE history entry', async () => {
    const { doc, history, proposal } = setup()
    await proposal.receive(frame([
      { op: 'add_node', node: { id: 'b', type: 'action.http', data: {} } },
      { op: 'add_edge', edge: { id: 'e_a_b', source: 'a', target: 'b' } },
      { op: 'update_node', id: 'a', data: { label: 'A2' } },
    ]))
    expect(proposal.reject(2)).toBe(true)
    expect(proposal.acceptAll()).toBe(2)
    expect(history.past.value.length).toBe(1)
    expect(node(doc, 'b')).toBeTruthy()
    expect(Number.isFinite(node(doc, 'b').position.x)).toBe(true)
    expect(doc.edges.value.map((e) => e.id)).toContain('e_a_b')
    expect(node(doc, 'a').data.label).toBe('A')   // rejected
    expect(proposal.ghostNodes.value).toEqual([])
    history.undo()
    expect(node(doc, 'b')).toBeUndefined()
    expect(doc.edges.value.map((e) => e.id)).toEqual(['e1', 'e2'])
  })

  it('refuses a hunk whose target changed since the proposal', async () => {
    const { history, proposal, notify } = setup()
    await proposal.receive(frame([
      { op: 'update_node', id: 'c', data: { label: 'C2' } },
      { op: 'add_edge', edge: { id: 'e_c_a', source: 'c', target: 'a' } },
      { op: 'remove_edge', id: 'e2' },
    ]))
    history.run('Delete', [{ op: 'remove_node', id: 'c' }])   // the person removed c meanwhile
    expect(proposal.accept(0)).toBe(false)
    expect(proposal.hunks.value[0].state).toBe('refused')
    expect(proposal.hunks.value[0].error.message).toMatch(/no longer in the workflow/)
    expect(notify.error).toHaveBeenCalledWith(expect.stringMatching(/cannot be applied/))
    expect(proposal.accept(1)).toBe(false)
    expect(proposal.hunks.value[1].error.message).toMatch(/needs the step “c”/)
    expect(proposal.accept(2)).toBe(false)   // e2 went with c
    expect(history.past.value.length).toBe(1)
  })

  it('asks for the new step first when a connection needs a step still waiting', async () => {
    const { doc, proposal, notify } = setup()
    await proposal.receive(frame([
      { op: 'add_node', node: { id: 'b', type: 'action.http', data: {} } },
      { op: 'add_edge', edge: { id: 'e_a_b', source: 'a', target: 'b' } },
    ]))
    expect(proposal.accept(1)).toBe(false)
    expect(notify.warning).toHaveBeenCalledWith('Accept the new step “b” first.')
    expect(proposal.hunks.value[1].state).toBe('pending')
    expect(proposal.accept(0)).toBe(true)
    expect(proposal.accept(1)).toBe(true)
    expect(doc.edges.value.map((e) => e.id)).toContain('e_a_b')
  })

  it('carries the edited fields derived from a changed key, and leaves the others as the person typed them', async () => {
    const { doc, proposal } = setup()
    doc.nodes.value = doc.nodes.value.map((n) => (n.id === 'd' ? { ...n, data: { ...n.data, params_json: '{"q": "typed"}' } } : n))
    await proposal.receive(frame([{ op: 'update_node', id: 'd', data: { tool: 'FETCH' } }]))
    expect(proposal.accept(0)).toBe(true)
    expect(node(doc, 'd').data).toMatchObject({ tool: 'FETCH', params_json: '{"q": "typed"}' })
    await proposal.receive(frame([{ op: 'update_node', id: 'd', data: { params: { q: 'new' } } }], [], 'wfp_2'))
    expect(proposal.accept(0)).toBe(true)
    expect(node(doc, 'd').data).toMatchObject({ params: { q: 'new' }, params_json: '{"q":"new"}' })
  })

  it('adds, changes and removes canvas notes, and undo puts them back (ADM-1413)', async () => {
    const note = { id: 'n1', text: 'Ask Ana before changing the URL', x: 10, y: 20, color: 'blue' }
    const { doc, history, proposal } = setup({ state: { ...BASE, notes: [note] } })
    await proposal.receive(frame([
      { op: 'add_note', note: { id: 'n2', text: 'Runs every Monday', x: 40, y: 80, color: 'green' } },
      { op: 'update_note', id: 'n1', note: { text: 'Ask Ana first' } },
      { op: 'remove_note', id: 'n2' },
    ]))
    expect(proposal.hunks.value.map((h) => [h.target.kind, h.mark, h.summary])).toEqual([
      ['note', 'add', 'Add a note: “Runs every Monday”'],
      ['note', 'change', 'Change a note: “Ask Ana first”'],
      ['note', 'remove', 'Remove a note'],
    ])
    expect(proposal.accept(0)).toBe(true)
    expect(proposal.accept(1)).toBe(true)
    expect(doc.notes.value).toEqual([{ ...note, text: 'Ask Ana first' },
      { id: 'n2', text: 'Runs every Monday', x: 40, y: 80, color: 'green' }])
    expect(proposal.accept(2)).toBe(true)
    expect(doc.notes.value.map((x) => x.id)).toEqual(['n1'])
    history.undo(); history.undo(); history.undo()
    expect(doc.notes.value).toEqual([note])
  })

  it('refuses a note change whose note is gone, and a hidden value in a note', async () => {
    const { proposal, notify } = setup()
    await proposal.receive(frame([
      { op: 'update_note', id: 'gone', note: { text: 'x' } },
      { op: 'add_note', note: { id: 'n3', text: REDACTED } },
    ]))
    expect(proposal.accept(0)).toBe(false)
    expect(proposal.hunks.value[0].error.message).toBe('That note is no longer on the canvas.')
    expect(proposal.accept(1)).toBe(false)
    expect(proposal.hunks.value[1].error.code).toBe('redaction_marker')
    expect(notify.error).toHaveBeenCalled()
  })

  it('keeping the earlier proposal answers the new one as all rejected (so a reload shows the kept one)', async () => {
    const confirm = vi.fn(async () => false)
    const { proposal } = setup({ confirm })
    const kept = vi.fn()
    await proposal.receive(frame([{ op: 'update_node', id: 'a', data: { label: 'one' } }], [], 'wfp_1'), { kept })
    expect(kept).not.toHaveBeenCalled()
    const two = [{ op: 'remove_node', id: 'c' }, { op: 'remove_edge', id: 'e1' }]
    expect(await proposal.receive(frame(two, [], 'wfp_2'), { kept })).toBe(false)
    expect(kept).toHaveBeenCalledWith(['rejected', 'rejected'])
    // The same proposal sent again is not a "keep": nothing is answered for it.
    kept.mockClear()
    expect(await proposal.receive(frame([], [], 'wfp_1'), { kept })).toBe(false)
    expect(kept).not.toHaveBeenCalled()
  })

  it('a new proposal replaces the pending one only when the person agrees', async () => {
    const confirm = vi.fn(async () => false)
    const { proposal } = setup({ confirm })
    await proposal.receive(frame([{ op: 'update_node', id: 'a', data: { label: 'one' } }], [], 'wfp_1'))
    expect(confirm).not.toHaveBeenCalled()
    expect(await proposal.receive(frame([{ op: 'remove_node', id: 'c' }], [], 'wfp_2'))).toBe(false)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(confirm.mock.calls[0][0].message).toMatch(/1 change from the earlier one is still waiting/)
    expect(proposal.proposalId.value).toBe('wfp_1')
    confirm.mockResolvedValueOnce(true)
    expect(await proposal.receive(frame([{ op: 'remove_node', id: 'c' }], [], 'wfp_2'))).toBe(true)
    expect(proposal.proposalId.value).toBe('wfp_2')
    expect(proposal.hunks.value.map((h) => h.op.op)).toEqual(['remove_node'])
    // The same proposal again is ignored; with nothing pending a new one replaces it without asking.
    expect(await proposal.receive(frame([], [], 'wfp_2'))).toBe(false)
    proposal.rejectAll()
    expect(await proposal.receive(frame([{ op: 'remove_edge', id: 'e1' }], [], 'wfp_3'))).toBe(true)
    expect(confirm).toHaveBeenCalledTimes(2)
    proposal.clear()
    expect(proposal.hunks.value).toEqual([])
    expect(proposal.proposalId.value).toBe(null)
  })
})

describe('useWorkflowProposal, a proposal read again after a reload (ADM-1582)', () => {
  const ops = [
    { op: 'add_node', node: { id: 'n1', type: 'logic.delay', position: { x: 900, y: 0 }, data: { label: 'Wait' } } },
    { op: 'add_edge', edge: { id: 'e3', source: 'd', target: 'n1' } },
  ]

  it('shows a proposal still waiting, with its hunks and ghost steps, and asks nothing', async () => {
    const { proposal, confirm } = setup()
    expect(await proposal.receive(frame(ops), { restored: true })).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
    expect(proposal.hunks.value.map((h) => h.state)).toEqual(['pending', 'pending'])
    expect(proposal.ghostNodes.value.map((n) => n.id)).toEqual(['n1'])
    expect(proposal.ghostEdges.value.map((e) => e.id)).toEqual(['e3'])
  })

  it('shows nothing when the saved workflow already holds every change (accepted and saved)', async () => {
    const state = clone(BASE)
    state.nodes.push({ id: 'n1', type: 'logic.delay', position: { x: 900, y: 0 }, data: { label: 'Wait' } })
    state.edges.push({ id: 'e3', source: 'd', target: 'n1' })
    const { proposal } = setup({ state })
    expect(await proposal.receive(frame(ops), { restored: true })).toBe(false)
    expect(proposal.hunks.value).toEqual([])
    expect(proposal.proposalId.value).toBe(null)
    expect(proposal.ghostNodes.value).toEqual([])
  })

  it('counts a change already in the workflow as accepted and keeps the rest waiting', async () => {
    const state = clone(BASE)
    state.nodes.push({ id: 'n1', type: 'logic.delay', position: { x: 900, y: 0 }, data: { label: 'Wait' } })
    const { proposal } = setup({ state })
    expect(await proposal.receive(frame(ops), { restored: true })).toBe(true)
    expect(proposal.hunks.value.map((h) => h.state)).toEqual(['accepted', 'pending'])
    expect(proposal.pendingCount.value).toBe(1)
  })

  it('never replaces a proposal already shown', async () => {
    const { proposal, confirm } = setup()
    await proposal.receive(frame(ops, [], 'wfp_live'))
    expect(await proposal.receive(frame([{ op: 'remove_node', id: 'c' }], [], 'wfp_old'), { restored: true })).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
    expect(proposal.proposalId.value).toBe('wfp_live')
  })
})
