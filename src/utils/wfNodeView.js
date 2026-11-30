// Workflow Builder — pure node-presentation logic, unit-testable: no DOM, no Vue. Derives a node's config preview,
// configured-ness, visual state, colour and accessible name from its type, its data and its RUN STATE.
//
// The run state is never read from the node's data (D1 rule 1): the caller passes the status from useWorkflowRun's
// `nodeStates`, in the engine's own words (contract C2), and whether validation marked the node invalid.
import { WF_CATEGORIES, wfCategory, wfDef } from '../config/wfNodeDefinitions'
import { scheduleConfigured, scheduleSummary } from '../components/workflows/wfSchedule'

// A node is "configured" when its key fields are set (drives the idle vs configured indicator).
const CONFIGURED = {
  'media.generate': d => !!(d.operation && d.route_id),
  'trigger.manual': () => true,
  'trigger.schedule': (d) => scheduleConfigured(d),
  'trigger.webhook': () => true,
  'trigger.channel': (d) => !!d.platform,
  // A connector binding needs its provider (its signed URL verifies deliveries against it). The connected account,
  // the event type and the filters are optional: the binding's own URL receives deliveries, no event type means every
  // event, no filters mean every resource. Same rule as the server's Validate (compile.py, ADM-1399).
  'trigger.connector': (d) => !!String(d.provider ?? '').trim(),
  // A camera event knows which camera; a rule is optional (no rule = any rule of the camera).
  'trigger.training.stream_event': (d) => Number(d.source) > 0,
  'agent.run': (d) => !!(d.agent_id && (d.prompt || '').trim()),
  'action.tool': (d) => !!d.tool,
  'action.mcp_tool': (d) => !!(d.agent_id && d.server_id && d.tool_name),
  // Code typed in the step or a saved script (the engine runs either, executor `_run_script`). Only script_id was
  // read, so a step with its own code showed "Needs setup" while it ran (ADM-1399 live test).
  'action.script': (d) => !!(d.script_id || String(d.code ?? '').trim()),
  'action.channel': (d) => !!(d.message || '').trim(),
  'action.http': (d) => !!(d.url || '').trim(),
  // The engine reads rules (`conditions`) first, else one `expression` (executor.py `_run_condition`). F3: the
  // check read only `expression`, so a step built from rules always showed "Needs setup".
  'logic.condition': (d) => conditionRules(d).length > 0 || !!(d.expression || '').trim(),
  'logic.delay': (d) => d.seconds != null,
  'logic.approval': (d) => !!(d.message || '').trim(),
  'logic.foreach': (d) => !!(d.items_template || '').trim() || Array.isArray(d.items),
  'action.subworkflow': (d) => !!d.graph_id,
  // Vision (ADM-1351): Find objects needs an image and a model; the steps after it need the detections they work on.
  'vision.model': (d) => !!(String(d.image ?? '').trim() && String(d.model ?? '').trim()),
  'vision.filter': (d) => !!String(d.detections ?? '').trim(),
  'vision.crop': (d) => !!String(d.detections ?? '').trim(),
  'vision.draw': (d) => !!String(d.detections ?? '').trim(),
  // Data (ADM-1363): a table, or a connection and what it reads (the server's check says the rest on Validate).
  'data.table': (d) => isSet(d.table),
  'trigger.table': (d) => isSet(d.table),
  'data.sql': (d) => isSet(d.connection) && (d.operation === 'query' ? isSet(d.query) : isSet(d.table)),
  'data.mongo': (d) => isSet(d.connection) && isSet(d.collection),
  'data.redis': (d) => isSet(d.connection) && (d.operation === 'scan' || isSet(d.key)),
  'trigger.database': (d) => isSet(d.connection) && isSet(d.table) && isSet(d.cursor_column),
}

const isSet = (v) => v !== null && v !== undefined && String(v).trim() !== ''

// A condition's rules that name something to test.
function conditionRules(d) {
  return (Array.isArray(d?.conditions) ? d.conditions : []).filter((c) => String(c?.field || '').trim())
}

export function nodeIsConfigured(type, data) {
  const f = CONFIGURED[type]
  return f ? !!f(data || {}) : true
}

// Contract C2: the engine's node statuses, used as they arrive.
const RUN_STATES = ['queued', 'running', 'waiting', 'succeeded', 'failed', 'skipped', 'cancelled']

// Visual state: run status > invalid (validation problem) > configured / idle.
//   status   the node's status from useWorkflowRun().nodeStates (or null)
//   invalid  true when validation or a save marked the node (useWorkflowDoc().issues)
export function nodeStatusState(type, data, { status = null, invalid = false } = {}) {
  if (status && RUN_STATES.includes(status)) return status
  if (invalid) return 'invalid'
  return nodeIsConfigured(type, data || {}) ? 'configured' : 'idle'
}

export const NODE_STATUS_LABELS = {
  idle: 'Needs setup', configured: 'Ready', queued: 'Queued', running: 'Running', waiting: 'Waiting',
  succeeded: 'Succeeded', failed: 'Failed', skipped: 'Skipped', cancelled: 'Cancelled', invalid: 'Invalid settings',
}
// Colour is never the only signal (plan §3.2): every state also has an icon.
export const NODE_STATUS_ICONS = {
  idle: 'lucide:circle-dashed', configured: 'lucide:circle', queued: 'lucide:clock', running: 'lucide:loader-circle',
  waiting: 'lucide:hand', succeeded: 'lucide:circle-check', failed: 'lucide:circle-alert', skipped: 'lucide:circle-slash',
  cancelled: 'lucide:ban', invalid: 'lucide:circle-alert',
}

// "Agent node, Summarise, succeeded" (plan §3.6).
export function nodeAriaLabel(type, data, state) {
  const category = WF_CATEGORIES[wfCategory(type)]
  const kind = category ? category.label.replace(/s$/, '') : 'Workflow'
  const title = (data && data.label) || wfDef(type)?.label || type
  // A turned-off step (ADM-1343, `data.disabled`) says so: the card's fade and "Off" badge are not read out.
  const off = data && data.disabled === true ? ', turned off' : ''
  return `${kind} step, ${title}, ${(NODE_STATUS_LABELS[state] || state || '').toLowerCase()}${off}`
}

/** The label the registry gives a step's enum value (an operation's "Get rows"), else the value itself. */
export function optionLabel(type, key, value) {
  const field = (wfDef(type)?.fields || []).find((f) => f.key === key)
  const opt = (field?.options || []).find((o) => (Array.isArray(o) ? String(o[0]) === String(value) : String(o) === String(value)))
  if (opt === undefined) return value == null ? '' : String(value)
  return Array.isArray(opt) ? String(opt[1]) : String(opt)
}

// Compact one-line config preview shown on the node (truncated by CSS).
export function nodeConfigPreview(type, data) {
  const d = data || {}
  try {
    if (type === 'trigger.schedule') return scheduleSummary(d)
    if (type === 'trigger.channel') return [d.platform, d.channel].filter(Boolean).join(' · ')
    if (type === 'trigger.webhook') return 'inbound HTTP'
    if (type === 'trigger.training.stream_event') {
      return [d.source_name || (d.source ? `camera ${d.source}` : ''), d.rule ? `rule ${d.rule}` : ''].filter(Boolean).join(' · ')
    }
    if (type === 'trigger.connector') {
      const n = Object.keys(d.filters || {}).length
      return [d.provider, d.event_type, n ? `${n} filter${n > 1 ? 's' : ''}` : '']
        .filter(Boolean).join(' · ')
    }
    if (type === 'agent.run') return d.output_mode && d.output_mode !== 'text' ? `output: ${d.output_mode}` : ''
    if (type === 'action.http') {
      if (!d.url) return ''
      let u = d.url
      try { const x = new URL(d.url); u = x.host + (x.pathname === '/' ? '' : x.pathname) } catch { /* templated */ }
      return `${d.method || 'GET'} ${u}`
    }
    if (type === 'action.tool') return d.tool || ''
    if (type === 'action.mcp_tool') return d.tool_name ? `${d.server_name || '?'}.${d.tool_name}` : ''
    if (type === 'action.script') return d.script_id ? `script #${d.script_id}` : (String(d.code ?? '').trim() ? 'Python code' : '')
    if (type === 'action.channel') return [d.kind, d.slack_channel || d.url].filter(Boolean).join(' · ')
    if (type === 'logic.condition') {
      const rules = conditionRules(d)
      if (!rules.length) return d.expression || ''
      const join = String(d.join || 'AND').toUpperCase() === 'OR' ? ' or ' : ' and '
      return rules.map((r) => `${r.field} ${r.operator || '='} ${r.value ?? ''}`.trim()).join(join)
    }
    if (type === 'logic.delay') return d.seconds != null ? `wait ${d.seconds}s` : ''
    if (type === 'logic.foreach') return d.items_template || (Array.isArray(d.items) ? `${d.items.length} items` : '')
    if (type === 'action.subworkflow') return d.graph_name || (d.graph_id ? `graph #${d.graph_id}` : '')
    if (type === 'logic.approval') return d.message || ''
    if (type === 'vision.model') {
      return [isSet(d.classes) ? `find ${String(d.classes).trim()}` : '', isSet(d.threshold) ? `min ${d.threshold}` : ''].filter(Boolean).join(' · ')
    }
    if (type === 'vision.filter') {
      return [isSet(d.classes) ? `keep ${String(d.classes).trim()}` : '', isSet(d.min_score) ? `min ${d.min_score}` : '', isSet(d.zone) ? `zone ${d.zone}` : '']
        .filter(Boolean).join(' · ')
    }
    if (type === 'vision.crop') return isSet(d.max) ? `up to ${d.max} crops${Number(d.padding) > 0 ? ` · ${d.padding}% padding` : ''}` : ''
    if (type === 'vision.draw') return d.labels === false ? 'boxes only' : 'boxes and labels'
    if (type === 'data.table') return d.operation === 'exists' ? 'exists / missing' : optionLabel(type, 'operation', d.operation || 'insert')
    if (type === 'trigger.table') return optionLabel(type, 'on', d.on || 'added')
    if (type === 'data.sql') {
      if (d.operation === 'query') return 'Run a query'
      return [optionLabel(type, 'operation', d.operation || 'select'), isSet(d.table) ? String(d.table) : ''].filter(Boolean).join(' · ')
    }
    if (type === 'data.mongo') return [optionLabel(type, 'operation', d.operation || 'find'), isSet(d.collection) ? String(d.collection) : ''].filter(Boolean).join(' · ')
    if (type === 'data.redis') {
      const op = optionLabel(type, 'operation', d.operation || 'get')
      return d.operation === 'scan' ? `${op} ${d.pattern || '*'}` : [op, isSet(d.key) ? String(d.key) : ''].filter(Boolean).join(' · ')
    }
    if (type === 'trigger.database') {
      return [isSet(d.table) ? String(d.table) : '', isSet(d.every) ? `every ${d.every} min` : ''].filter(Boolean).join(' · ')
    }
  } catch { /* defensive */ }
  return ''
}

// The node's category colour as a CSS value: the `--wf-cat-<category>` token (light and dark), from the registry's
// category, so `llm.call` is an AI node and `media.generate` a media node without any alias table.
export function nodeAccent(type) {
  return `var(${WF_CATEGORIES[wfCategory(type)].token})`
}
