// What choosing an item in the node picker does to the document (plan §3.1; the apps picker, ADM-1413). Pure, so it
// is tested without a DOM: `createNode` makes the node for a chosen item (the items come from picker/wfApps.js);
// `connectOps` returns the operations that add it and wire it where the picker was opened from.
//
// Picker context (where it was opened from):
//   { mode: 'free', position, firstStep? }                         toolbar +, N, Tab, Ctrl/⌘+K, the empty canvas's +
//                                                                  (firstStep: the picker lists triggers)
//   { mode: 'from', source: { nodeId, handle }, position? }        an output's + or a connection dropped on the canvas
//   { mode: 'into', target: { nodeId, handle }, position }         a connection dragged backwards from an input
//   { mode: 'insert', edgeId, position? }                          the + in the middle of a connection
// Every connection made here carries the output's handle (F13: the quick-add edge had no `sourceHandle`, so a step
// added from a condition's "false" output ran on the true branch) and an id of our own (newEdgeId, D1 rule 4).
// `anchor` (a screen rectangle) only places the picker; it never reaches the document.
import { wfDefaultData } from '@/config/wfNodeDefinitions'
import { newEdgeId, newNodeId } from '@/utils/wfVarExpr'
import { firstOutputHandle } from '@/utils/wfRouter'
import { freeWorkflowPosition } from '@/utils/workflowNodePlacement'
import { NOT_A_STEP_CONNECTION, isAttachEdge } from './aiAttach'

export const RECENT_KEY = 'wfb_recent_nodes_v1'
export const RECENT_SIZE = 6

const isTrigger = (type) => String(type || '').startsWith('trigger.')

/** True when the step being added will get a connection INTO it, so it cannot be a trigger. */
export function needsInput(ctx) { return ctx?.mode === 'from' || ctx?.mode === 'insert' }

/**
 * The node for a chosen item, in the document's edited shape. `agent` ({ id, name }) is required for an MCP tool:
 * the call runs with that agent's credentials and permissions.
 */
export function createNode(item, { existingIds = [], position = { x: 0, y: 0 }, agent = null } = {}) {
  let type
  let data
  if (item.kind === 'tool') {
    type = 'action.tool'
    data = { ...wfDefaultData(type), tool: item.toolName, label: item.label || item.toolName }
  } else if (item.kind === 'mcp-server') {
    type = 'agent.run'
    data = { ...wfDefaultData(type), notes: `Use an agent that has the "${item.serverName}" MCP server attached.` }
  } else if (item.kind === 'mcp-tool') {
    if (!agent?.id) throw new Error('Choose the agent whose credentials this MCP tool runs with.')
    type = 'action.mcp_tool'
    data = {
      ...wfDefaultData(type), agent_id: agent.id, agent_name: agent.name || '', server_id: item.serverId,
      server_name: item.serverName, tool_name: item.toolName, label: `${item.serverName}: ${item.label || item.toolName}`,
    }
  } else {
    type = item.nodeType
    // An item may preset fields (an app's event: a Connector event with its provider and event type).
    data = { ...wfDefaultData(type), ...(item.data && typeof item.data === 'object' ? item.data : {}) }
  }
  return { id: newNodeId(type, existingIds), type, position: { x: Math.round(position.x), y: Math.round(position.y) }, data }
}

// A deciding step has no plain output: a connection out of one leaves its first branch ("true", "exists", a router's
// first route) unless the person picks another (wfRouter.wfOutputHandles).
const outHandle = (node) => firstOutputHandle(node.type, node.data) || undefined

function edge(source, target, edges, { sourceHandle, targetHandle } = {}) {
  const e = { id: newEdgeId(source, target, edges.map((x) => x.id), sourceHandle || null), source, target }
  if (sourceHandle) e.sourceHandle = sourceHandle
  if (targetHandle) e.targetHandle = targetHandle
  return e
}

/** Where a step added from `ctx` goes when the picker was not opened at a point on the canvas. */
export function placeFor(ctx, nodes, edges) {
  const byId = (id) => nodes.find((n) => n.id === id)
  let preferred = ctx?.position
  if (!preferred && ctx?.mode === 'from') {
    const src = byId(ctx.source.nodeId)
    const dy = ['false', 'missing', 'fallback'].includes(ctx.source.handle) ? 112 : ctx.source.handle === 'error' ? 160 : 0
    if (src) preferred = { x: src.position.x + 272, y: src.position.y + dy }
  }
  if (!preferred && ctx?.mode === 'insert') {
    const e = edges.find((x) => x.id === ctx.edgeId)
    const a = e && byId(e.source)
    const b = e && byId(e.target)
    if (a && b) preferred = { x: (a.position.x + b.position.x) / 2, y: (a.position.y + b.position.y) / 2 + 96 }
  }
  return freeWorkflowPosition(nodes, preferred || { x: 0, y: 0 }, { width: 200, height: 64 })
}

/**
 * The operations that add `node` and wire it as `ctx` says. Throws when the connection the picker was opened for
 * no longer exists (it was deleted meanwhile), would make a trigger a target, or would join a step to an AI Agent's
 * port or an attached node's handle (ADM-1471: those take only Model, Memory, Tool and Skill nodes, aiAttach.js).
 */
export function connectOps(ctx, node, edges) {
  const ops = [{ op: 'add_node', node }]
  const mode = ctx?.mode || 'free'
  if (needsInput(ctx) && isTrigger(node.type)) throw new Error('A trigger starts a workflow, so nothing can connect into it.')
  if (mode === 'from') {
    ops.push({ op: 'add_edge', edge: edge(ctx.source.nodeId, node.id, edges, { sourceHandle: ctx.source.handle }) })
  } else if (mode === 'into') {
    ops.push({ op: 'add_edge', edge: edge(node.id, ctx.target.nodeId, edges, { sourceHandle: outHandle(node), targetHandle: ctx.target.handle }) })
  } else if (mode === 'insert') {
    const old = edges.find((e) => e.id === ctx.edgeId)
    if (!old) throw new Error('That connection is gone, so the step was not inserted.')
    const rest = edges.filter((e) => e.id !== old.id)
    const first = edge(old.source, node.id, rest, { sourceHandle: old.sourceHandle })
    const second = edge(node.id, old.target, [...rest, first], { sourceHandle: outHandle(node), targetHandle: old.targetHandle })
    ops.unshift({ op: 'remove_edge', id: old.id })
    ops.push({ op: 'add_edge', edge: first }, { op: 'add_edge', edge: second })
  }
  if (ops.some((o) => o.op === 'add_edge' && isAttachEdge(o.edge))) throw new Error(NOT_A_STEP_CONNECTION)
  return ops
}

// Recently added items, per viewer, in this browser only (a convenience; nothing depends on it).
export function loadRecent(storage = globalThis.localStorage) {
  try {
    const v = JSON.parse(storage?.getItem(RECENT_KEY) || '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch { return [] }
}
export function pushRecent(id, storage = globalThis.localStorage) {
  const next = [id, ...loadRecent(storage).filter((x) => x !== id)].slice(0, RECENT_SIZE)
  try { storage?.setItem(RECENT_KEY, JSON.stringify(next)) } catch { /* private mode: no recents */ }
  return next
}
