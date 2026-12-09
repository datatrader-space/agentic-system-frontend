// The Workflow Builder canvas's own helpers on @xyflow/vue 2.x (ADM-1336). Components call the 2.x API directly (the
// instance from `setupVueFlow()`: `screenToFlowPosition`, `getInternalNode`, `fitView`, `setCenter`, …); this module
// holds only what the builder adds on top: the first view of a workflow, the size of a step, selecting by id, and
// the one way every delete goes (ask, then hand the change to the document's history so it can be undone).
import { confirm as askConfirm } from '@/composables/useConfirm'

/** How the builder fits a graph in view: a 10 % margin, never zoomed in past 100 %. (2.x reads a bare number as
 *  pixels, so the margin is a percentage string.) */
export const FIT_VIEW = Object.freeze({ padding: '10%', maxZoom: 1 })

/**
 * How many pixels of the canvas (`canvas`, its screen rectangle) a panel drawn over it (`panel`, its rectangle) covers
 * from the canvas's left edge: 0 when the panel is hidden (no size) or not on the left half.
 */
export function coveredLeft(canvas, panel) {
  if (!canvas || !panel || !(panel.width > 0) || !(panel.height > 0)) return 0
  if (panel.left > canvas.left + canvas.width / 2) return 0
  return Math.max(0, Math.min(canvas.width, panel.right - canvas.left))
}

/**
 * The fitView options that bring the nodes `ids` into view in the part of a canvas `width` px wide that a panel does
 * not cover (`covered` px from its left, coveredLeft): FIT_VIEW's 10 % margins, the left one measured from the panel's
 * edge. A panel that leaves less than 40 % of the canvas (a phone, where it covers all of it) is not allowed for.
 */
export function fitBeside(ids, covered = 0, width = 0) {
  const c = covered > 0 && width > 0 && covered <= width * 0.6 ? Math.round(covered) : 0
  const padding = c ? { top: '10%', right: '10%', bottom: '10%', left: `${c + Math.round((width - c) * 0.1)}px` } : FIT_VIEW.padding
  return { ...FIT_VIEW, padding, nodes: (ids || []).map((id) => ({ id })) }
}

/** The zoom under which a step card's title and badge can no longer be read (ADM-1399 live test). */
export const READABLE_ZOOM = 0.55

/** A node's measured size (2.x `measured`), or null before the canvas has measured it. */
export function nodeSize(node) {
  const m = node?.measured
  return m && m.width > 0 && m.height > 0 ? { width: m.width, height: m.height } : null
}

/** The canvas position at the centre of `el` (the canvas's element). Throws while the canvas is not on screen. */
export function centerOf(flow, el) {
  if (!el) throw new Error('The canvas is not on screen yet.')
  const r = el.getBoundingClientRect()
  return flow.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 })
}

/**
 * The first view of a workflow with no saved place: the whole graph when it fits at a readable zoom; else, as n8n
 * does, a readable zoom with the graph's first steps at the left edge and its middle row in the middle, so the
 * person starts reading where it starts (the minimap and the zoom controls reach the rest). A 13-step chain used to
 * open at about 25 %, every card unreadable. `nodes` are the drawn nodes, `el` the canvas's element.
 */
export async function openView(flow, nodes, el) {
  await flow.fitView(FIT_VIEW)
  const zoom = flow.viewport.value?.zoom ?? 1
  if (zoom >= READABLE_ZOOM || !nodes.length) return
  const box = el?.getBoundingClientRect?.()
  if (!box?.width || !box?.height) return
  const sizeOf = (n) => nodeSize(flow.getInternalNode(n.id)) || { width: 84, height: 128 }   // the shape and its title below
  const left = Math.min(...nodes.map((n) => n.position.x))
  const top = Math.min(...nodes.map((n) => n.position.y))
  const bottom = Math.max(...nodes.map((n) => n.position.y + sizeOf(n).height))
  const margin = 48
  return flow.setViewport({
    x: margin - left * READABLE_ZOOM,
    y: box.height / 2 - ((top + bottom) / 2) * READABLE_ZOOM,
    zoom: READABLE_ZOOM,
  })
}

/** Bring a node into the middle of the view, keeping the zoom. */
export function centerOn(flow, node) {
  const s = nodeSize(flow.getInternalNode(node.id)) || { width: 200, height: 64 }
  return flow.setCenter(node.position.x + s.width / 2, node.position.y + s.height / 2, { zoom: flow.viewport.value.zoom, duration: 150 })
}

/** Select exactly the nodes with these ids (among `nodes`, the drawn ones). */
export function selectNodes(flow, nodes, ids) {
  const set = new Set(ids)
  flow.resetSelectedElements()
  flow.addSelectedNodes(nodes.filter((n) => set.has(n.id)))
}

/** The ids of the selected nodes and edges. */
export function selectedIds(flow) {
  return {
    nodeIds: flow.getSelectedNodes.value.map((n) => n.id),
    edgeIds: flow.getSelectedEdges.value.map((e) => e.id),
  }
}

/**
 * What deleting `target` removes: the nodes, the edges asked for, and every edge connected to one of the nodes.
 * `edgeIds` are the edges asked for directly (not connected to a deleted node); `connectedEdgeIds` go with a node.
 */
export function deletionSet(edges, { nodeIds = [], edgeIds = [] } = {}) {
  const nodes = new Set(nodeIds)
  const connected = edges.filter((e) => nodes.has(e.source) || nodes.has(e.target)).map((e) => e.id)
  const connectedSet = new Set(connected)
  return {
    nodeIds: [...nodes],
    edgeIds: [...new Set(edgeIds)].filter((id) => !connectedSet.has(id)),
    connectedEdgeIds: connected,
  }
}

function deleteQuestion({ nodeIds, edgeIds, connectedEdgeIds }) {
  const n = nodeIds.length
  const e = edgeIds.length + connectedEdgeIds.length
  const parts = []
  if (n) parts.push(n === 1 ? '1 step' : `${n} steps`)
  if (e) parts.push(e === 1 ? '1 connection' : `${e} connections`)
  return {
    title: `Delete ${parts.join(' and ')}?`,
    message: 'You can undo this with Ctrl+Z until you leave the page.',
    confirmText: 'Delete',
    danger: true,
  }
}

/**
 * Delete the selection (or `target`) after asking. `apply(ops)` receives the document operations
 * (`remove_edge` for each edge asked for, then `remove_node`, which takes the node's connected edges with it) and
 * must run them through the history, e.g. `(ops) => history.run('Delete', ops)`. The canvas never deletes by itself:
 * its `onBeforeDelete` sends any deletion @xyflow/vue starts here and refuses it, so the document stays the one truth.
 * Returns the deletion set, or null when there was nothing to delete or the person said no.
 */
// `edges` are the document's connections (the canvas also draws proposed ones that are not in the document yet).
export async function deleteSelection(flow, { apply, target = selectedIds(flow), confirm = askConfirm, edges = flow.getEdges.value } = {}) {
  if (typeof apply !== 'function') throw new Error('deleteSelection needs apply(ops) to record the change.')
  const set = deletionSet(edges, target)
  if (!set.nodeIds.length && !set.edgeIds.length) return null
  if (!(await confirm(deleteQuestion(set)))) return null
  apply([
    ...set.edgeIds.map((id) => ({ op: 'remove_edge', id })),
    ...set.nodeIds.map((id) => ({ op: 'remove_node', id })),
  ])
  return set
}
