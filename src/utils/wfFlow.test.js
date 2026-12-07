import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'
import { FIT_VIEW, centerOf, coveredLeft, fitBeside, nodeSize, openView, centerOn, selectNodes, READABLE_ZOOM, selectedIds, deletionSet, deleteSelection } from './wfFlow'

// A stand-in for the @xyflow/vue 2.x instance (setupVueFlow): actions are functions, getters are computed refs.
function fakeFlow({ nodes = [], edges = [], measured = {} } = {}) {
  return {
    screenToFlowPosition: vi.fn((p) => ({ x: p.x / 2, y: p.y / 2 })),
    getInternalNode: vi.fn((id) => (measured[id] ? { id, measured: measured[id] } : undefined)),
    fitView: vi.fn(async () => true),
    setViewport: vi.fn(),
    setCenter: vi.fn(),
    resetSelectedElements: vi.fn(),
    addSelectedNodes: vi.fn(),
    viewport: ref({ x: 0, y: 0, zoom: 0.8 }),
    getSelectedNodes: ref(nodes.filter((n) => n.selected)),
    getSelectedEdges: ref(edges.filter((e) => e.selected)),
    getEdges: ref(edges),
  }
}
const el = { getBoundingClientRect: () => ({ left: 100, top: 50, width: 400, height: 200 }) }

describe('wfFlow on @xyflow/vue 2.x', () => {
  it('fits with a 10 % margin (2.x reads a bare number as pixels) and never past 100 %', () => {
    expect(FIT_VIEW).toEqual({ padding: '10%', maxZoom: 1 })
  })
  it('finds the canvas position at the centre of the canvas element', () => {
    const flow = fakeFlow()
    expect(centerOf(flow, el)).toEqual({ x: 150, y: 75 })
    expect(flow.screenToFlowPosition).toHaveBeenCalledWith({ x: 300, y: 150 })
  })
  it('centerOf fails with a reason while the canvas is not on screen', () => {
    expect(() => centerOf(fakeFlow(), null)).toThrow(/not on screen/)
  })
  it('reads the 2.x measured size, null before measuring', () => {
    expect(nodeSize({ measured: { width: 200, height: 64 } })).toEqual({ width: 200, height: 64 })
    expect(nodeSize({ measured: { width: 0, height: 0 } })).toBeNull()
    expect(nodeSize({ dimensions: { width: 200, height: 64 } })).toBeNull()
    expect(nodeSize(null)).toBeNull()
  })
  it('centres a node by its measured size, keeping the zoom', () => {
    const flow = fakeFlow({ measured: { a: { width: 200, height: 60 } } })
    centerOn(flow, { id: 'a', position: { x: 100, y: 40 } })
    expect(flow.setCenter).toHaveBeenCalledWith(200, 70, { zoom: 0.8, duration: 150 })
  })
  it('selects exactly the nodes asked for', () => {
    const flow = fakeFlow()
    selectNodes(flow, [{ id: 'a' }, { id: 'b' }, { id: 'c' }], ['a', 'c'])
    expect(flow.resetSelectedElements).toHaveBeenCalled()
    expect(flow.addSelectedNodes).toHaveBeenCalledWith([{ id: 'a' }, { id: 'c' }])
  })
  it('reads the selection', () => {
    const flow = fakeFlow({ nodes: [{ id: 'a', selected: true }, { id: 'b' }], edges: [{ id: 'e1', selected: true }] })
    expect(selectedIds(flow)).toEqual({ nodeIds: ['a'], edgeIds: ['e1'] })
  })
})

describe('deleting', () => {
  const edges = [
    { id: 'e1', source: 'a', target: 'b' }, { id: 'e2', source: 'b', target: 'c' },
    { id: 'e3', source: 'x', target: 'y' },
  ]
  it('takes every edge connected to a deleted node', () => {
    expect(deletionSet(edges, { nodeIds: ['b'], edgeIds: ['e3', 'e1'] })).toEqual({
      nodeIds: ['b'], edgeIds: ['e3'], connectedEdgeIds: ['e1', 'e2'],
    })
  })

  it('asks first, then hands remove ops to the history', async () => {
    const flow = fakeFlow({ nodes: [{ id: 'b', selected: true }], edges: [...edges.slice(0, 2), { ...edges[2], selected: true }] })
    const confirm = vi.fn().mockResolvedValue(true)
    const apply = vi.fn()
    const set = await deleteSelection(flow, { apply, confirm })
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Delete 1 step and 3 connections?', danger: true }))
    expect(apply).toHaveBeenCalledWith([{ op: 'remove_edge', id: 'e3' }, { op: 'remove_node', id: 'b' }])
    expect(set.connectedEdgeIds).toEqual(['e1', 'e2'])
  })

  it('does nothing when the person says no', async () => {
    const flow = fakeFlow({ nodes: [{ id: 'a', selected: true }], edges })
    const apply = vi.fn()
    expect(await deleteSelection(flow, { apply, confirm: vi.fn().mockResolvedValue(false) })).toBeNull()
    expect(apply).not.toHaveBeenCalled()
  })

  it('does not ask when nothing is selected', async () => {
    const flow = fakeFlow({ nodes: [{ id: 'a' }], edges })
    const confirm = vi.fn()
    expect(await deleteSelection(flow, { apply: vi.fn(), confirm })).toBeNull()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('deletes an explicit target instead of the selection', async () => {
    const flow = fakeFlow({ nodes: [], edges })
    const apply = vi.fn()
    await deleteSelection(flow, { apply, target: { edgeIds: ['e2'] }, confirm: vi.fn().mockResolvedValue(true) })
    expect(apply).toHaveBeenCalledWith([{ op: 'remove_edge', id: 'e2' }])
  })

  it('refuses to delete without a way to record it', async () => {
    await expect(deleteSelection(fakeFlow(), {})).rejects.toThrow(/apply/)
  })
})


// ADM-1399 live test: a 13-step chain opened at about 25 %, every card unreadable.
describe('openView', () => {
  const wide = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1400, height: 800 }) }
  const chain = Array.from({ length: 13 }, (_, i) => ({ id: `n${i}`, position: { x: i * 304, y: 120 } }))
  const measured = Object.fromEntries(chain.map((n) => [n.id, { width: 200, height: 64 }]))

  it('keeps the whole-graph fit when it is readable', async () => {
    const flow = fakeFlow({ measured })
    await openView(flow, chain.slice(0, 3), wide)
    expect(flow.fitView).toHaveBeenCalledWith(FIT_VIEW)
    expect(flow.setViewport).not.toHaveBeenCalled()
  })

  it('opens a long graph at a readable zoom with its first step at the left, its row in the middle', async () => {
    const flow = fakeFlow({ measured })
    flow.viewport.value = { x: 0, y: 0, zoom: 0.25 }
    await openView(flow, chain, wide)
    expect(flow.setViewport).toHaveBeenCalledWith({ x: 48, y: 400 - 152 * READABLE_ZOOM, zoom: READABLE_ZOOM })
  })
})

// ADM-1471 live test: a proposal on an empty canvas sat off-screen and under the AI builder panel on the left.
describe('a view clear of a panel over the canvas', () => {
  const canvas = { left: 100, top: 60, width: 1200, height: 800, right: 1300 }
  it('measures how much of the canvas a panel covers from its left edge; a hidden or right-hand panel covers none', () => {
    expect(coveredLeft(canvas, { left: 112, right: 512, width: 400, height: 700 })).toBe(412)
    expect(coveredLeft(canvas, { left: 0, right: 0, width: 0, height: 0 })).toBe(0)
    expect(coveredLeft(canvas, { left: 900, right: 1290, width: 390, height: 700 })).toBe(0)
    expect(coveredLeft(canvas, null)).toBe(0)
  })
  it('fits the nodes with the left margin starting at the panel, else the usual margins', () => {
    expect(fitBeside(['a', 'b'], 412, 1200)).toEqual({
      ...FIT_VIEW, nodes: [{ id: 'a' }, { id: 'b' }],
      padding: { top: '10%', right: '10%', bottom: '10%', left: `${412 + Math.round((1200 - 412) * 0.1)}px` },
    })
    expect(fitBeside(['a'], 0, 1200)).toEqual({ ...FIT_VIEW, nodes: [{ id: 'a' }] })
    // A panel over most of the canvas (a phone) is not allowed for: there is nothing beside it.
    expect(fitBeside(['a'], 1100, 1200).padding).toBe(FIT_VIEW.padding)
  })
})
