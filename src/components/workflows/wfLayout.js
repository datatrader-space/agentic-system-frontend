// "Tidy up" (plan §3.1): lay the workflow out left to right with dagre, on the canvas's 16 px grid.
// Pure: it returns the move operations for the nodes whose place changes, and the caller runs them through the
// history, so a tidy up is one undoable step.
import dagre from '@dagrejs/dagre'
import { attachedPlaces, attachedRoom, hasAiPorts, isAttachEdge, isAttachedType } from './aiAttach'

export const GRID = 16
// The node shapes (owner 2026-12-09, n8n-style): a step is an 84 px square with its title and subtitle BELOW it, an AI
// Agent a 230 x 84 card with its title inside, an attached Model/Memory/Tool a 68 px circle (aiAttach.js). The one
// source of these sizes: WfNode / WfAttachedNode draw them, the layout, the keyboard and the proposal read them here.
export const NODE_WIDTH = 84
export const NODE_HEIGHT = 84
export const AGENT_WIDTH = 230
/** The room a step's title and subtitle take below its shape (WfNode `.wf-node__body`): kept free by the layout. */
export const LABEL_WIDTH = 160
export const LABEL_ROOM = 44
/** A node's drawn size before the canvas has measured it. */
export function defaultSize(type) {
  return { width: hasAiPorts(type) ? AGENT_WIDTH : NODE_WIDTH, height: NODE_HEIGHT }
}

const snap = (v) => Math.round(v / GRID) * GRID

/** A connection whose target sits left of its source is drawn as a loop under the source (plan §3.2). */
export function isBackwards(sourceX, targetX) { return targetX < sourceX - 24 }

/** [path, labelX, labelY] of a backwards connection: out to the right, under both cards, in from the left. */
export function loopPath(sx, sy, tx, ty) {
  const drop = Math.max(sy, ty) + 72
  const d = `M ${sx} ${sy} C ${sx + 64} ${sy}, ${sx + 64} ${drop}, ${sx} ${drop} L ${tx} ${drop} C ${tx - 64} ${drop}, ${tx - 64} ${ty}, ${tx} ${ty}`
  return [d, (sx + tx) / 2, drop]
}

/**
 * Move operations that lay `nodes` out left to right. `sizeOf(node)` returns the measured { width, height } or
 * null (then the card's own size is used). Nodes with no connection keep the order they have.
 */
// Room between two flows (two triggers' graphs) stacked on the canvas, and between the graph and a note moved clear.
const FLOW_GAP = 96
const NOTE_GAP = 32
const NOTE_W = 220
const NOTE_H = 110

/** The flows of a graph: groups of steps joined by connections (in either direction), first-seen order. */
function flowsOf(nodes, edges) {
  const next = new Map(nodes.map((n) => [n.id, []]))
  for (const e of edges) {
    if (next.has(e.source) && next.has(e.target)) { next.get(e.source).push(e.target); next.get(e.target).push(e.source) }
  }
  const seen = new Set()
  const flows = []
  for (const n of nodes) {
    if (seen.has(n.id)) continue
    const flow = []
    const stack = [n.id]
    seen.add(n.id)
    while (stack.length) {
      const id = stack.pop()
      flow.push(id)
      for (const m of next.get(id)) if (!seen.has(m)) { seen.add(m); stack.push(m) }
    }
    flows.push(flow)
  }
  return flows
}

/** One flow laid out left to right: `{id: {x, y}}` from its own top-left corner, and its width and height. A step reached
 *  only by error branches is left out of the main layout and placed in a row under it, below the step it catches, so
 *  the main path stays straight (n8n's look). */
function layOut(ids, edges, sizes) {
  const inFlow = new Set(ids)
  const own = edges.filter((e) => inFlow.has(e.source) && inFlow.has(e.target))
  const errorOnly = new Set(ids.filter((id) => {
    const into = own.filter((e) => e.target === id)
    return into.length > 0 && into.every((e) => e.sourceHandle === 'error')
  }))
  // The steps after an error handler (its follow-up chain, fed only from the error row) go on the error row too,
  // each right after the step before it: left out, dagre put them at the far left (live 2026-12-09, Automius).
  const follows = {}
  for (let grew = true; grew;) {
    grew = false
    for (const id of ids) {
      if (errorOnly.has(id)) continue
      const into = own.filter((e) => e.target === id)
      if (into.length && into.every((e) => errorOnly.has(e.source))) { errorOnly.add(id); follows[id] = into[0].source; grew = true }
    }
  }
  const main = ids.filter((id) => !errorOnly.has(id))
  const g = new dagre.graphlib.Graph()
  // n8n-style spacing (owner 2026-12-09): about 280 px between columns and 200+ px between parallel rows.
  g.setGraph({ rankdir: 'LR', nodesep: 96, ranksep: 120, marginx: 0, marginy: 0 })
  g.setDefaultEdgeLabel(() => ({}))
  for (const id of main) g.setNode(id, { width: sizes[id].width, height: sizes[id].height })
  for (const e of own) {
    if (e.sourceHandle === 'error' || errorOnly.has(e.source) || errorOnly.has(e.target)) continue
    g.setEdge(e.source, e.target)
  }
  dagre.layout(g)
  const laid = {}
  for (const id of main) { const p = g.node(id); laid[id] = { x: p.x - p.width / 2, y: p.y - p.height / 2 } }
  const lx = main.length ? Math.min(...main.map((id) => laid[id].x)) : 0
  const ly = main.length ? Math.min(...main.map((id) => laid[id].y)) : 0
  for (const id of main) laid[id] = { x: laid[id].x - lx, y: laid[id].y - ly }
  const mainBottom = main.length ? Math.max(...main.map((id) => laid[id].y + sizes[id].height)) : 0
  // Error handlers: one row under the main path, each below the first step it catches, never overlapping.
  let nextFree = 0
  // Under the LAST step it catches, so every error line runs forward and down (under the first one, a later step's
  // error line ran backwards and was drawn as a loop: live 2026-12-04).
  const handlers = [...errorOnly].filter((id) => !follows[id]).map((id) => {
    const xs = own.filter((e) => e.target === id && laid[e.source]).map((e) => laid[e.source].x)
    return { id, x: xs.length ? Math.max(...xs) + 40 : 0 }
  }).sort((a, b) => a.x - b.x)
  for (const h of handlers) {
    const x = Math.max(h.x, nextFree)
    laid[h.id] = { x, y: mainBottom + 96 }
    nextFree = x + sizes[h.id].width + 40
    // Its follow-up steps, in order, to its right on the same row.
    let prev = h.id
    for (let next = Object.keys(follows).find((k) => follows[k] === prev); next; next = Object.keys(follows).find((k) => follows[k] === prev)) {
      const nx = Math.max(laid[prev].x + sizes[prev].width + 120, nextFree)
      laid[next] = { x: nx, y: laid[prev].y + sizes[prev].height / 2 - sizes[next].height / 2 }   // centred on its row
      nextFree = nx + sizes[next].width + 40
      prev = next
    }
  }
  return {
    laid,
    width: Math.max(...ids.map((id) => laid[id].x + sizes[id].width)),
    height: Math.max(...ids.map((id) => laid[id].y + sizes[id].height)),
  }
}

/**
 * The operations that tidy the graph (plan §3.1, ADM-1465): each flow (a trigger and the steps it reaches) laid out
 * left to right on its own, branches fanning out, an error branch below the main path; the flows stacked top to
 * bottom; the whole kept where the graph was (its old top-left corner). With `notes`, a note a step now covers is
 * moved clear, above the graph. `move_node` and `update_note` operations, for the places that change.
 */
export function tidyOps(allNodes, allEdges, sizeOf = () => null, { notes = [] } = {}) {
  if (!allNodes.length) return []
  const sizes = Object.fromEntries(allNodes.map((n) => [n.id, sizeOf(n) || defaultSize(n.type)]))
  // An AI Agent's attached nodes (ADM-1471, aiAttach.js) are not steps of the flow: the steps are laid out with room
  // reserved under each agent, then its attached nodes go in a row under it. An unattached one stays where it is.
  const nodes = allNodes.filter((n) => !isAttachedType(n.type))
  // A retry connection (ADM-1520) goes back to an earlier step: the steps are laid out by the forward flow only.
  const edges = allEdges.filter((e) => !isAttachEdge(e) && e.type !== 'retry')
  if (!nodes.length) return []
  const boxes = { ...sizes }
  // A step's title sits below its shape (WfNode): its box keeps the label's width free, and the label's height above
  // as well as below, so every shape stays centred on its row (a step beside an AI Agent on one straight line).
  for (const n of nodes) {
    if (hasAiPorts(n.type) || n.type === 'note') continue
    boxes[n.id] = { width: Math.max(sizes[n.id].width, LABEL_WIDTH), height: sizes[n.id].height + 2 * LABEL_ROOM }
  }
  for (const n of nodes) {
    if (!hasAiPorts(n.type)) continue
    const room = attachedRoom(n.id, allNodes, allEdges, sizes)
    // The room is kept above as well as below, so the agent stays centred on its row and the flow stays straight.
    if (room.height) boxes[n.id] = { width: Math.max(sizes[n.id].width, room.width), height: sizes[n.id].height + 2 * room.height }
  }
  const minX = Math.min(...nodes.map((n) => n.position.x))
  const minY = Math.min(...nodes.map((n) => n.position.y))
  const placed = {}
  let top = 0
  for (const flow of flowsOf(nodes, edges)) {
    const { laid, height } = layOut(flow, edges, boxes)
    for (const id of flow) {
      const dx = (boxes[id].width - sizes[id].width) / 2
      const dy = (boxes[id].height - sizes[id].height) / 2
      placed[id] = { x: snap(minX + laid[id].x + dx), y: snap(minY + top + laid[id].y + dy) }
    }
    top += height + FLOW_GAP
  }
  // The steps' own top-left corner is the old one: the room kept above an agent's attached row (and beside a row wider
  // than its agent) is not a step, so without this every Tidy up moved a graph with an AI Agent down by that room.
  const shiftX = snap(minX) - Math.min(...nodes.map((n) => placed[n.id].x))
  const shiftY = snap(minY) - Math.min(...nodes.map((n) => placed[n.id].y))
  for (const n of nodes) placed[n.id] = { x: placed[n.id].x + shiftX, y: placed[n.id].y + shiftY }
  for (const [id, p] of Object.entries(attachedPlaces(allNodes, allEdges, placed, sizes))) placed[id] = { x: snap(p.x), y: snap(p.y) }
  const ops = []
  for (const n of allNodes) {
    const position = placed[n.id]
    if (!position) continue
    if (n.position.x !== position.x || n.position.y !== position.y) ops.push({ op: 'move_node', id: n.id, position })
  }
  // Notes a step now covers go above the graph, side by side from its left edge.
  const covers = (note) => allNodes.some((n) => {
    const p = placed[n.id]; const s = sizes[n.id]
    if (!p) return false
    return note.x < p.x + s.width && p.x < note.x + NOTE_W && note.y < p.y + s.height && p.y < note.y + NOTE_H
  })
  let noteX = minX
  for (const note of notes) {
    if (!covers(note)) continue
    const at = { x: snap(noteX), y: snap(minY - NOTE_H - NOTE_GAP) }
    noteX += NOTE_W + NOTE_GAP
    ops.push({ op: 'update_note', id: note.id, patch: at })
  }
  return ops
}
