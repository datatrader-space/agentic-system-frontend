// Each app step's connection (ADM-1471 part C, agentic-docs/WORKFLOW_AI_STEPS_PLAN.md "Connections"): the one store the
// step's settings, its card, the missing-inputs dialog and the check before a run or a publish read.
//
//   GET /api/workflow-graphs/connections/?graph=<id>&ref=<TOOL or app key>,...
//   -> { refs: { <ref>: { app: { key, name, kind }, state, connected, account, source, connect, message } } }
//
// `state`: 'connected' ("Jira: connected as <account>"), 'not_connected' (a Connect button; a key app links to the
// Connectors page), 'reconnect' (the sign-in expired or was revoked: Reconnect), 'none' (nothing to connect) or
// 'unknown' (not one of the person's apps; the run says so). Judged by the server in the WORKFLOW'S workspace, for the
// person at the page: nothing here decides it.
//
// A step's ref is its tool name (upper case) for a Tool step and `mcp.<server id>` for an MCP step, the app keys the
// apps picker uses. An AI Agent's Tool node given a whole MCP server reads `mcp.<server id>` too, and one given a
// database `database.<connection id>` (app.kind 'database': connected while the connection is one the person can use;
// there is nothing to sign in to, it is managed under Connectors, Databases). Kept per workflow (setConnectionsGraph);
// Connect runs the app's own sign-in in a popup (picker/wfAppConnect.connectApp, the Connectors page's flow: a
// service's /api/oauth/start/<service id>/, GitHub's included, an MCP server's MCP OAuth) and every status is read again
// when it returns.
//
// The server refuses a run or a publish with an app that is not connected (400 missing_inputs, codes app.not_connected
// and app.reconnect); precheckConnections says the same before the request when the statuses are loaded.
import { reactive, watch, getCurrentScope, onScopeDispose } from 'vue'
import api from '@/services/api'
import { CONNECTORS_PATH, connectApp } from './picker/wfAppConnect'

export const NOT_CONNECTED = 'app.not_connected'
export const RECONNECT = 'app.reconnect'
export const CONNECTION_CODES = [NOT_CONNECTED, RECONNECT]
export const isConnectionCode = (code) => CONNECTION_CODES.includes(code)
export { CONNECTORS_PATH }

const APP_STEPS = ['action.tool', 'action.mcp_tool']
// An AI Agent's Tool node (ADM-1471 A) calls its app too: its `tool_type` says which kind of app step it is.
const ATTACHED_TOOL = 'ai.tool'
const CALLS_AN_APP = [...APP_STEPS, ATTACHED_TOOL]
// Coming back to the page (from the Connectors page in another tab) reads the statuses again, at most this often.
const FOCUS_REFRESH_MS = 5000

const store = reactive({ graph: null, byRef: {}, loading: {}, error: '' })

const filled = (v) => !(v === undefined || v === null || v === '')

/**
 * The connection ref of a step: its tool (upper case) for a Tool step, `mcp.<server id>` for an MCP step (and an AI
 * Agent's MCP server Tool node), `database.<connection id>` for an AI Agent's database Tool node, else null.
 */
export function stepConnectionRef(type, data) {
  if (type === ATTACHED_TOOL && data) {
    const kind = data.tool_type || 'action.tool'
    if (kind === 'mcp_server') return filled(data.server_id) ? `mcp.${data.server_id}` : null
    if (kind === 'database') return filled(data.connection_id) ? `database.${data.connection_id}` : null
    return APP_STEPS.includes(kind) ? stepConnectionRef(kind, data) : null      // a workflow or knowledge base: no app
  }
  if (!APP_STEPS.includes(type) || !data) return null
  if (type === 'action.mcp_tool') {
    const server = data.server_id ?? data.server
    return filled(server) ? `mcp.${server}` : null
  }
  const tool = String(data.tool || data.tool_name || '').trim()
  return tool ? tool.toUpperCase() : null
}

/** The workflow whose statuses are kept; another workflow forgets the last one's. */
export function setConnectionsGraph(graphId) {
  const next = graphId === undefined || graphId === null || graphId === '' ? null : String(graphId)
  if (next === store.graph) return
  forgetStatuses()
  store.graph = next
}

function forgetStatuses() {
  for (const k of Object.keys(store.byRef)) delete store.byRef[k]
  for (const k of Object.keys(store.loading)) delete store.loading[k]
  store.error = ''
}

/** For tests: forget every status and the workflow. */
export function resetConnectionStatuses() {
  forgetStatuses()
  store.graph = null
}

/** The status of a ref ({ app, state, connected, account, connect, message }), or null until it is read. */
export const connectionOf = (ref) => (ref ? store.byRef[ref] || null : null)
export const connectionLoading = (ref) => !!(ref && store.loading[ref])
export const connectionsError = () => store.error
/** Whether the status asks the person to connect (or reconnect) its app. */
export const needsConnect = (status) => !!status && (status.state === 'not_connected' || status.state === 'reconnect')

/**
 * Read the statuses of `refs` the store does not hold yet (all of them with `force`). Never throws: a failed read is
 * in connectionsError() and the refs stay unread, so the server's own check still decides.
 */
export async function loadConnections(refs, { force = false } = {}) {
  const graph = store.graph
  if (!graph) return
  const want = [...new Set((refs || []).filter(Boolean))].filter((r) => !store.loading[r] && (force || !store.byRef[r]))
  if (!want.length) return
  for (const r of want) store.loading[r] = true
  try {
    const { data } = await api.getWorkflowConnections(graph, want)
    if (graph !== store.graph) return                       // the page moved to another workflow meanwhile
    for (const r of want) {
      const status = data?.refs?.[r]
      if (status) store.byRef[r] = status
    }
    store.error = ''
  } catch (e) {
    if (graph === store.graph) store.error = e?.response?.data?.error || 'The connections could not be read. Try again.'
  } finally {
    for (const r of want) delete store.loading[r]
  }
}

/** Read every held status again (after a sign-in: one app's connection is every one of its steps'). */
export function refreshConnections() {
  return loadConnections(Object.keys(store.byRef), { force: true })
}

/**
 * Connect the app of `status` in its own sign-in popup, then read the statuses again. Call it inside the click, before
 * any await: the popup opens synchronously. Resolves { ok } | { ok: false, cancelled } | { ok: false, error }.
 */
export async function connectFromStatus(status, { apiImpl = api } = {}) {
  const app = { name: status?.app?.name, kind: status?.app?.kind, connect: status?.connect }
  const result = await connectApp(apiImpl, app)
  if (result.ok) await refreshConnections()
  return result
}

/** The app steps of a workflow that run (an AI Agent's Tool nodes included), as [{ node, ref }]. */
function appSteps(nodes) {
  return (nodes || [])
    .filter((n) => n && CALLS_AN_APP.includes(n.type) && n.data?.disabled !== true)
    .map((n) => ({ node: n, ref: stepConnectionRef(n.type, n.data) }))
    .filter((s) => s.ref)
}

/**
 * Keep the statuses of a workflow's app steps loaded: the page calls it once with the workflow id and its nodes. A
 * step added or changed is read; coming back to the page reads them all again.
 */
export function useStepConnections(graphId, nodes) {
  const read = () => {
    setConnectionsGraph(typeof graphId === 'function' ? graphId() : graphId)
    return loadConnections(appSteps(typeof nodes === 'function' ? nodes() : nodes?.value).map((s) => s.ref))
  }
  watch(() => [typeof graphId === 'function' ? graphId() : graphId,
    appSteps(typeof nodes === 'function' ? nodes() : nodes?.value).map((s) => s.ref).join('|')], read, { immediate: true })
  let last = 0
  const onFocus = () => {
    if (Date.now() - last < FOCUS_REFRESH_MS) return
    last = Date.now()
    refreshConnections()
  }
  if (typeof window !== 'undefined') window.addEventListener('focus', onFocus)
  if (getCurrentScope()) onScopeDispose(() => { if (typeof window !== 'undefined') window.removeEventListener('focus', onFocus) })
}

/** A refusal item for a step whose app is not connected, as the server writes it. */
function finding(node, status) {
  const reconnect = status.state === 'reconnect'
  const name = status.app?.name || 'Its app'
  const label = node.data?.label || node.id
  return {
    node_id: node.id,
    path: `nodes.${node.id}.data.${String(stepConnectionRef(node.type, node.data)).startsWith('mcp.') ? 'server_id' : 'tool'}`,
    code: reconnect ? RECONNECT : NOT_CONNECTED,
    message: reconnect
      ? `The step '${label}' uses ${name}, whose sign-in expired or was revoked. Reconnect ${name}, then run again.`
      : `The step '${label}' uses ${name}, which is not connected for you in this workspace. Connect ${name}, then run again.`,
    service_id: status.connect?.service_id ?? null,
    app: status.app?.key || null,
    app_name: name,
    app_kind: status.app?.kind || null,
    auth: status.connect?.auth || null,
  }
}

/**
 * What a run or publish would be refused for, known before the request: each app step (of `scope`, a Set of node ids,
 * when given; an AI Agent's Tool node counts when its agent, `agentOf(node id)`, is in it) whose app is not connected.
 * Steps whose status cannot be read are left to the server, and so is a database Tool node (the server names a
 * connection it cannot use database.unknown_connection, not an app to connect).
 */
export async function precheckConnections({ nodes = [], scope = null, agentOf = () => null } = {}) {
  if (!store.graph) return []
  const inScope = (n) => !scope || scope.has(n.id) || (n.type === ATTACHED_TOOL && scope.has(agentOf(n.id)))
  const steps = appSteps(nodes).filter((s) => inScope(s.node) && !s.ref.startsWith('database.'))
  await loadConnections(steps.map((s) => s.ref))
  return steps.filter((s) => needsConnect(connectionOf(s.ref))).map((s) => finding(s.node, connectionOf(s.ref)))
}

/** Whether a refusal item for an app step still holds: the step still uses that app and it is still not connected. */
export function connectionStillMissing(error, nodes) {
  const n = (nodes || []).find((x) => x.id === error?.node_id)
  if (!n || !CALLS_AN_APP.includes(n.type) || n.data?.disabled === true) return false
  const status = connectionOf(stepConnectionRef(n.type, n.data))
  if (!status) return true                                   // not read yet: the server's word stands
  return needsConnect(status) && (!error.app || status.app?.key === error.app)
}

/** The ref of the step a refusal item names, for the dialog's live status. */
export function refOfFinding(error, nodes) {
  const n = (nodes || []).find((x) => x.id === error?.node_id)
  return n ? stepConnectionRef(n.type, n.data) : (error?.app || null)
}
