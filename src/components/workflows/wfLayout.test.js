// "Tidy up" with dagre, left to right on the 16 px grid (ADM-1333 plan §3.1).
import { describe, it, expect } from 'vitest'
import { tidyOps, isBackwards, loopPath, GRID } from './wfLayout'
import { applyWorkflowOps } from '@/composables/useWorkflowDoc'

const n = (id, x, y) => ({ id, type: 'logic.delay', position: { x, y }, data: {} })

describe('tidyOps', () => {
  it('lays a chain out left to right, on the grid, from the old top-left corner', () => {
    const nodes = [n('a', 500, 300), n('b', 100, 100), n('c', 40, 700)]
    const edges = [{ id: '1', source: 'a', target: 'b' }, { id: '2', source: 'b', target: 'c' }]
    const ops = tidyOps(nodes, edges)
    const { state } = applyWorkflowOps({ name: 'W', nodes, edges, vars: {} }, ops)
    const pos = Object.fromEntries(state.nodes.map((x) => [x.id, x.position]))
    expect(pos.a.x).toBeLessThan(pos.b.x)
    expect(pos.b.x).toBeLessThan(pos.c.x)
    for (const p of Object.values(pos)) {
      expect(p.x % GRID).toBe(0)
      expect(p.y % GRID).toBe(0)
    }
    expect(Math.min(...Object.values(pos).map((p) => p.x))).toBe(48)   // the old left edge, 40, on the grid
  })
  it('returns no change for a layout that is already tidy, and nothing for an empty graph', () => {
    const nodes = [n('a', 0, 0), n('b', 100, 100)]
    const edges = [{ id: '1', source: 'a', target: 'b' }]
    const { state } = applyWorkflowOps({ name: 'W', nodes, edges, vars: {} }, tidyOps(nodes, edges))
    expect(tidyOps(state.nodes, edges)).toEqual([])
    expect(tidyOps([], [])).toEqual([])
  })
})

describe('backwards connections', () => {
  it('loop under the source', () => {
    expect(isBackwards(500, 100)).toBe(true)
    expect(isBackwards(100, 500)).toBe(false)
    const [d, , labelY] = loopPath(500, 100, 100, 120)
    expect(d.startsWith('M 500 100')).toBe(true)
    expect(labelY).toBe(192)
  })
})

// ADM-1465: Tidy up like n8n's canvases.
describe('tidy up lays a workflow out the way n8n does', () => {
  const at = (ops, id, nodes) => (ops.find((o) => o.op === 'move_node' && o.id === id)?.position) || nodes.find((n) => n.id === id).position
  const n = (id, x = 0, y = 0) => ({ id, position: { x, y } })

  it('stacks two flows (two triggers) one under the other, each laid out left to right', () => {
    const nodes = [n('t1', 500, 500), n('a', 10, 10), n('t2', 900, 40), n('b', 30, 700)]
    const edges = [{ id: 'e1', source: 't1', target: 'a' }, { id: 'e2', source: 't2', target: 'b' }]
    const ops = tidyOps(nodes, edges)
    const p = (id) => at(ops, id, nodes)
    expect(p('a').x).toBeGreaterThan(p('t1').x)
    expect(p('a').y).toBe(p('t1').y)
    expect(p('b').x).toBeGreaterThan(p('t2').x)
    expect(p('t2').y).toBeGreaterThan(p('t1').y + 64)
  })

  it('keeps the main path in a straight row and drops an error branch below it', () => {
    const nodes = [n('t'), n('a'), n('b'), n('c'), n('fail')]
    const edges = [{ id: '1', source: 't', target: 'a' }, { id: '2', source: 'a', target: 'b' }, { id: '3', source: 'b', target: 'c' },
      { id: '4', source: 'a', target: 'fail', sourceHandle: 'error' }]
    const ops = tidyOps(nodes, edges)
    const p = (id) => at(ops, id, nodes)
    expect(new Set(['t', 'a', 'b', 'c'].map((id) => p(id).y)).size).toBe(1)
    expect(p('fail').y).not.toBe(p('a').y)
  })

  it('moves a note a step would cover to above the graph, and leaves a clear one where it is', () => {
    const nodes = [n('t', 0, 0), n('a', 300, 0)]
    const edges = [{ id: '1', source: 't', target: 'a' }]
    const notes = [{ id: 'covered', x: 10, y: 10 }, { id: 'clear', x: 2000, y: 2000 }]
    const ops = tidyOps(nodes, edges, () => null, { notes })
    const moved = ops.filter((o) => o.op === 'update_note')
    expect(moved.map((o) => o.id)).toEqual(['covered'])
    expect(moved[0].patch.y).toBeLessThan(0)
  })
})

describe('tidyOps: an AI Agent\'s attached nodes (ADM-1471)', () => {
  const at = (id, type, x = 0, y = 0) => ({ id, type, position: { x, y }, data: {} })
  const plug = (source, target, port) => ({ id: `p_${source}`, source, target, sourceHandle: 'attach', targetHandle: port })
  it('lays the steps out, then puts the attached nodes in a row under their agent; a loose one stays put', () => {
    const nodes = [n('t', 0, 0), { ...at('agent', 'agent.run', 900, 900) }, n('after', 50, 50),
      at('tool', 'ai.tool', 10, 10), at('model', 'ai.model', 20, 20), at('loose', 'ai.memory', 777, 777)]
    const edges = [{ id: '1', source: 't', target: 'agent' }, { id: '2', source: 'agent', target: 'after' },
      plug('tool', 'agent', 'ai_tool'), plug('model', 'agent', 'ai_model')]
    const ops = tidyOps(nodes, edges)
    const { state } = applyWorkflowOps({ name: 'W', nodes, edges, vars: {} }, ops)
    const pos = Object.fromEntries(state.nodes.map((x) => [x.id, x.position]))
    // the flow stays one straight row: the attached nodes are not columns of it
    expect(pos.t.y).toBe(pos.agent.y)
    expect(pos.after.y).toBe(pos.agent.y)
    expect(pos.t.x).toBeLessThan(pos.agent.x)
    expect(pos.agent.x).toBeLessThan(pos.after.x)
    // under the agent, Model before Tools, on one row
    expect(pos.model.y).toBe(pos.tool.y)
    expect(pos.model.y).toBeGreaterThan(pos.agent.y + 64)
    expect(pos.model.x).toBeLessThan(pos.tool.x)
    expect(Math.abs((pos.model.x + pos.tool.x + 68) / 2 - (pos.agent.x + 115))).toBeLessThanOrEqual(GRID)
    expect(pos.loose).toEqual({ x: 777, y: 777 })
    expect(ops.some((o) => o.id === 'loose')).toBe(false)
  })

  it('a tidy graph with an AI Agent stays put: a second Tidy up moves nothing (it moved everything down each time)', () => {
    const nodes = [n('t', 0, 0), at('agent', 'agent.run', 300, 0), n('after', 600, 0), at('tool', 'ai.tool', 0, 500), at('model', 'ai.model', 40, 500)]
    const edges = [{ id: '1', source: 't', target: 'agent' }, { id: '2', source: 'agent', target: 'after' },
      plug('tool', 'agent', 'ai_tool'), plug('model', 'agent', 'ai_model')]
    const { state } = applyWorkflowOps({ name: 'W', nodes, edges, vars: {} }, tidyOps(nodes, edges))
    expect(state.nodes.find((x) => x.id === 't').position).toEqual({ x: 0, y: 0 })   // the old top-left corner
    expect(tidyOps(state.nodes, edges)).toEqual([])
  })
})

describe('tidyOps: an error handler\'s follow-up steps (live 2026-12-09, Automius)', () => {
  it('go on the error row right after their handler, centred on it, never at the far left', () => {
    const at = (id, x = 0, y = 0) => ({ id, type: 'action.http', position: { x, y }, data: {} })
    const nodes = [at('a'), at('b', 300), at('blocked', 600, 200), at('release', 10, 10)]
    const edges = [{ id: '1', source: 'a', target: 'b' }, { id: '2', source: 'b', target: 'blocked', sourceHandle: 'error' },
      { id: '3', source: 'blocked', target: 'release' }]
    const { state } = applyWorkflowOps({ name: 'W', nodes, edges, vars: {} }, tidyOps(nodes, edges))
    const pos = Object.fromEntries(state.nodes.map((x) => [x.id, x.position]))
    expect(pos.release.y).toBe(pos.blocked.y)
    expect(pos.release.x).toBeGreaterThan(pos.blocked.x)
    expect(pos.blocked.y).toBeGreaterThan(pos.a.y)
  })
})
