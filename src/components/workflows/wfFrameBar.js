// The builder's frame (ADM-1413 plan §10.1): the pure rules behind the header cards and the bottom bar. No DOM, no Vue.
//   triggerChip     the trigger's summary for the chip ("Every 15 minutes", "Webhook", "Manual", "Table row", ...)
//   activeState     the Active switch: on, off, or not offered yet (a draft must be published first)
//   findSteps       the steps a canvas search matches
//   workflowJson    the draft as portable JSON (Export, Copy to clipboard), secrets left out
//   readWorkflowJson  the graph out of an exported, copied or template JSON text (Import, Paste)
import { wfDef } from '@/config/wfNodeDefinitions'
import { nodeTitle, secretKeys } from './wfNodeData'
import { SCHEDULE_TYPE, scheduleChip } from './wfSchedule'
import { connectorEventSummary } from './githubTrigger'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

// The server's placeholder for a secret variable's value (schemas.py SECRET_PLACEHOLDER).
export const SECRET_PLACEHOLDER = '__redacted__'
export const EXPORT_FORMAT = 'workflow-graph/v1'

const isTrigger = (n) => String(n?.type || '').startsWith('trigger.')

// Each trigger type's words on the chip, and its Lucide icon (the registry's icon when it has one).
const TRIGGER_WORDS = {
  'trigger.manual': () => 'Manual',
  'trigger.webhook': () => 'Webhook',
  'trigger.table': () => 'Table row',
  'trigger.database': () => 'Database row',
  'trigger.frame': () => 'Each camera frame',
  'trigger.training.stream_event': () => 'Camera event',
  'trigger.channel': (d) => (d.platform ? `${d.platform[0].toUpperCase()}${d.platform.slice(1)} message` : 'Channel message'),
  'trigger.connector': (d) => [d.provider ? `${d.provider[0].toUpperCase()}${d.provider.slice(1)}` : 'App event', connectorEventSummary(d)].filter(Boolean).join(' · '),
  [SCHEDULE_TYPE]: (d) => scheduleChip(d) || 'Schedule not set',
}

/**
 * The chip for the workflow's triggers: { nodeId, text, icon, more } for the first trigger (`more` = how many other
 * triggers there are), or null when the workflow has no trigger yet.
 */
export function triggerChip(nodes) {
  const triggers = (nodes || []).filter(isTrigger)
  if (!triggers.length) return null
  const first = triggers[0]
  const words = TRIGGER_WORDS[first.type]
  return {
    nodeId: first.id,
    text: words ? words(first.data || {}) : (wfDef(first.type)?.label || first.type),
    icon: wfDef(first.type)?.icon || 'lucide:zap',
    more: triggers.length - 1,
  }
}

/**
 * The Active switch (plan §10.1): `on` = published and its triggers active; `off` = paused; `draft` = never published,
 * so the switch is not offered until it is ("Publish it first").
 */
export function activeState(status, publishedVersionId) {
  if (status === 'published') return 'on'
  if (status === 'paused') return 'off'
  // A published workflow edited since is a draft whose published version still serves its triggers: it is ACTIVE
  // (live 2026-12-09: it showed Inactive while its Jira trigger ran). Only a never-published draft has nothing running.
  return publishedVersionId ? 'on' : 'draft'
}

/** The steps whose name, id or type name holds `query` (case-insensitive), in canvas order. Every match is listed. */
export function findSteps(nodes, query) {
  const q = String(query || '').trim().toLowerCase()
  if (!q) return []
  return (nodes || []).filter((n) => [nodeTitle(n.type, n.data), n.id, wfDef(n.type)?.label || n.type]
    .some((s) => String(s || '').toLowerCase().includes(q)))
    .map((n) => ({ id: n.id, title: nodeTitle(n.type, n.data), type: wfDef(n.type)?.label || n.type, icon: wfDef(n.type)?.icon || 'lucide:box' }))
}

/** `graph` with every secret variable's value and every password field left out, as the server's own export does. */
export function redactGraph(graph) {
  const g = JSON.parse(JSON.stringify(graph || {}))
  for (const [k, decl] of Object.entries(g.vars || {})) {
    if (!decl || typeof decl !== 'object' || decl.secret !== true) continue
    for (const f of ['default', 'value']) if (f in decl && decl[f] !== null && decl[f] !== '') g.vars[k][f] = SECRET_PLACEHOLDER
  }
  for (const n of g.nodes || []) for (const key of secretKeys(n.type)) if (n.data && key in n.data) delete n.data[key]
  return g
}

/** The portable JSON text of a workflow (the server's export format), secrets left out. */
export function workflowJson(name, graph, description = '') {
  return JSON.stringify({ format: EXPORT_FORMAT, name, description, graph: redactGraph(graph) }, null, 2)
}

/**
 * The workflow in an exported, copied or template JSON text: { name, graph }. Accepts the export format, a bare
 * { graph } and a bare graph { nodes, edges }. Throws an Error saying why it is not a workflow.
 */
export function readWorkflowJson(text) {
  let v
  try { v = JSON.parse(String(text || '')) } catch { throw new Error('This is not a workflow file: it is not valid JSON.') }
  const graph = v && typeof v === 'object' && v.graph && typeof v.graph === 'object' ? v.graph : v
  if (!graph || !Array.isArray(graph.nodes)) throw new Error('This is not a workflow: it has no list of steps.')
  return { name: typeof v.name === 'string' ? v.name : '', graph: { ...graph, edges: Array.isArray(graph.edges) ? graph.edges : [] } }
}

/**
 * The imported graph's variables with each secret placeholder put back from the draft's own variable of that name,
 * so importing a file that had its secrets left out keeps the values this workflow already has.
 */
export function keepSecrets(importedVars, currentVars) {
  const out = JSON.parse(JSON.stringify(importedVars || {}))
  for (const [k, decl] of Object.entries(out)) {
    const mine = (currentVars || {})[k]
    if (!decl || typeof decl !== 'object' || !mine || typeof mine !== 'object') continue
    for (const f of ['default', 'value']) if (decl[f] === SECRET_PLACEHOLDER && f in mine) decl[f] = mine[f]
  }
  return out
}

/** The id of a new canvas note (notes are keyed by UUID). */
export function newNoteId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // Older browsers: an RFC 4122 v4 UUID from Math.random (a note id is not a secret).
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16)
    return (c === 'x' ? r : (r % 4) + 8).toString(16)
  })
}

// Explain's refusals (the backend's explain.py ExplainError: `{ error: <code>, detail: <sentence> }`), said in words
// when the server sends none.
const EXPLAIN_CODE_TEXT = {
  summary_model_unavailable: 'No summary model is set up, so the workflow cannot be explained yet. An administrator sets it in the platform model defaults.',
  budget_unavailable: 'Your budget could not be checked, so nothing was spent. Try again in a moment.',
  model_failed: 'The summary model did not answer. Try again.',
  empty: 'There is nothing to explain yet: add some steps first.',
}
const isCode = (s) => /^[a-z][a-z0-9_]*$/.test(s)

/** The sentence for a failed Explain: the server's `detail` / `message`, a sentence in `error`, else the code's words. */
export function explainErrorText(e) {
  const d = e?.response?.data || {}
  for (const v of [d.detail, d.message]) if (typeof v === 'string' && v.trim()) return v.trim()
  if (typeof d.error === 'string' && d.error.trim() && !isCode(d.error.trim())) return d.error.trim()
  const code = typeof d.error === 'string' ? d.error.trim() : (typeof d.code === 'string' ? d.code : '')
  if (EXPLAIN_CODE_TEXT[code]) return EXPLAIN_CODE_TEXT[code]
  if (e?.response?.status) return `The workflow could not be explained (error ${e.response.status}${code ? `, ${code}` : ''}).`
  return e?.message || 'The workflow could not be explained. Check your connection and try again.'
}
