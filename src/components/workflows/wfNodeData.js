// Workflow Builder: a node's stored data <-> the shape the builder edits, plus the card's one badge line (ADM-1333).
//
// `hydrateNode` / `serializeNode` are handed to useWorkflowDoc: the document holds nodes in the EDITED shape (JSON
// objects as text the node window edits), and saves them in the stored shape the engine reads. `serializeNode`
// throws WorkflowInputError naming the field when a JSON field does not parse, so a bad value is never saved.
//
// Run state is never part of a node's data (plan D1 rule 1): it lives in useWorkflowRun, keyed by node id.
import { hydrateMediaNode, serializeMediaNode } from '@/services/mediaWorkflowNode'
import { workflowJson } from '@/utils/workflowInput'
import { wfDef, wfIcon } from '@/config/wfNodeDefinitions'
import { nodeIsConfigured, nodeConfigPreview } from '@/utils/wfNodeView'
import { scheduleSummary } from './wfSchedule'
import { isTemplate, paramsOf } from './settings/toolParams'
import { PRESET_ICONS, presetBadge, presetOf } from './agentPresets'
import { attachedIcon } from './aiAttach'
import { connectorEventSummary } from './githubTrigger'
import 'virtual:icon-subset-logos' // the bundled app logos this file names (brandIcon), before their first render

// The node types that take retries, a timeout and an `on_error` choice: the reliability settings in the node window,
// and the same list decides which cards show the `error` output (plan §3.2). One list, used by both.
export const WF_RELIABILITY_TYPES = Object.freeze([
  'agent.run', 'action.channel', 'action.tool', 'action.http', 'action.script',
  'action.subworkflow', 'logic.foreach', 'logic.approval',
])
export function hasReliability(type) { return WF_RELIABILITY_TYPES.includes(type) }

// The steps whose JSON Schema is edited as text (`output_schema_json`): a Model call and an "Ask a vision model" step
// answering in JSON (ADM-1517, live 2026-12-11: the vision step's schema was dropped on save and the model answered in
// its own shape). The server parses the same list (workflow_graph/service.py _JSON_TEXT_FIELDS).
const SCHEMA_AS_TEXT = new Set(['llm.call', 'vision.ask'])

/** Stored node data -> the edited shape (JSON objects as text). */
export function hydrateNode(type, data) {
  if (type === 'media.generate') return hydrateMediaNode(data)
  const d = { ...(data || {}) }
  if (type === 'action.tool' || type === 'action.mcp_tool') d.params_json = JSON.stringify(d.params || {}, null, 2)
  // Empty rather than '{}' when there is no schema: a literal {} reads as "a schema requiring nothing". A Model call's
  // Structured output is a LIST of fields (ADM-1471, the shared OutputFieldsEditor), kept as it is: only a JSON Schema
  // object (the older form) is edited as text.
  if (SCHEMA_AS_TEXT.has(type) && !Array.isArray(d.output_schema)) d.output_schema_json = d.output_schema ? JSON.stringify(d.output_schema, null, 2) : ''
  if (type === 'action.http') d.json_text = d.json ? JSON.stringify(d.json, null, 2) : ''
  // Empty rather than '{}' when there are no filters: an empty filter set already means "every event".
  if (type === 'trigger.connector') {
    d.filters_json = (d.filters && Object.keys(d.filters).length) ? JSON.stringify(d.filters, null, 2) : ''
  }
  if (type === 'logic.foreach') {
    const inner = d.do || { type: 'action.channel', data: { kind: 'log', message: 'item {{item}}' } }
    const innerData = { ...(inner.data || {}) }
    if (inner.type === 'action.tool') innerData.params_json = JSON.stringify(innerData.params || {}, null, 2)
    d.do = { ...inner, data: innerData }
  }
  return d
}

/** The edited shape -> stored node data. Throws WorkflowInputError when a JSON field does not parse. */
export function serializeNode(type, data) {
  if (type === 'media.generate') return serializeMediaNode(data)
  const { params_json, json_text, output_schema_json, filters_json, ...rest } = (data || {})
  if (type === 'action.tool' || type === 'action.mcp_tool') {
    rest.params = workflowJson(params_json, rest.params || {}, {}, 'Parameters')
  }
  if (type === 'action.http') {
    const body = workflowJson(json_text, rest.json, undefined, 'JSON body')
    if (body === undefined) delete rest.json
    else rest.json = body
  }
  if (type === 'trigger.connector') rest.filters = workflowJson(filters_json, rest.filters || {}, {}, 'Resource filters')
  if (SCHEMA_AS_TEXT.has(type) && !Array.isArray(rest.output_schema)) {
    const schema = workflowJson(output_schema_json, rest.output_schema, undefined, 'Output schema')
    if (schema === undefined) delete rest.output_schema
    else rest.output_schema = schema
  }
  if (type === 'logic.foreach' && rest.do) {
    const inner = { type: rest.do.type, data: { ...(rest.do.data || {}) } }
    if (inner.type === 'action.tool') {
      const pj = inner.data.params_json
      inner.data.params = workflowJson(pj, inner.data.params || {}, {}, 'Inner tool parameters')
      delete inner.data.params_json
    }
    rest.do = inner
  }
  return rest
}

const TRIGGER_KIND = {
  'trigger.manual': () => 'Manual',
  'trigger.schedule': (d) => (scheduleSummary(d) ? `Schedule · ${scheduleSummary(d)}` : 'Schedule'),
  'trigger.webhook': () => 'Webhook',
  'trigger.channel': (d) => [d.platform ? d.platform[0].toUpperCase() + d.platform.slice(1) : 'Channel', d.channel].filter(Boolean).join(' · '),
  'trigger.connector': (d) => [d.provider || 'Connector', connectorEventSummary(d)].filter(Boolean).join(' · '),
  'trigger.training.stream_event': (d) => ['Camera', d.source_name || (d.source ? `#${d.source}` : '')].filter(Boolean).join(' · '),
}

/** The model a Tool step names in its params (a video tool's `model`), or '' when it has none or links it. */
export function toolModel(data) {
  const m = paramsOf(data).model
  return typeof m === 'string' && m.trim() && !isTemplate(m) ? m.trim() : ''
}

/**
 * The card's ONE badge line (plan §3.2): the model, the trigger kind, the tool, or "Needs setup".
 * Returns { text, needsSetup }. `modelLabel(tool, model)` names a Tool step's chosen model (ADM-1470: the label the
 * tool's inputs give it, "GENERATE_VIDEO · Veo 3"); without it the model's id is shown.
 */
export function nodeBadge(type, data, { modelLabel = null } = {}) {
  const d = data || {}
  // ADM-1487: a step imported from n8n, Make or Zapier that still needs setting up (data.interop.needs_setup).
  if (d.interop?.needs_setup === true || type === 'action.needs_setup') {
    return { text: `Imported from ${interopPlatform(d.interop?.from)} · needs setup`, needsSetup: true }
  }
  if (!nodeIsConfigured(type, d)) return { text: 'Needs setup', needsSetup: true }
  if (type === 'action.tool' && toolModel(d)) {
    const model = toolModel(d)
    return { text: `${d.tool} · ${(modelLabel && modelLabel(d.tool, model)) || model}`, needsSetup: false }
  }
  if (TRIGGER_KIND[type]) return { text: TRIGGER_KIND[type](d), needsSetup: false }
  if (type === 'llm.call') return { text: d.model_id || 'Default model', needsSetup: false }
  // A built-in agent step (ADM-1471): its agent and the choice that matters most.
  if (presetOf(type, d)) return { text: presetBadge(presetOf(type, d), d), needsSetup: false }
  if (type === 'agent.run') {
    // The workflows the step gives its agent (ADM-1399), counted on the chip.
    const n = Array.isArray(d.workflows) ? d.workflows.length : 0
    const who = d.agent_source === 'here' ? 'Built here' : (d.agent_name || 'Unnamed agent')

    return { text: n ? `${who} · ${n} workflow${n === 1 ? '' : 's'}` : who, needsSetup: false }
  }
  if (type === 'logic.condition') return { text: 'true / false', needsSetup: false }
  if (type === 'logic.approval') return { text: 'Waits for approval', needsSetup: false }
  if (type === 'media.generate') return { text: d.operation ? `Media · ${d.operation}` : 'Media', needsSetup: false }
  const preview = nodeConfigPreview(type, d)
  return { text: preview || wfDef(type)?.sub || type, needsSetup: false }
}

/** The name of the platform a step was imported from (ADM-1487). */
export function interopPlatform(from) {
  return { n8n: 'n8n', make: 'Make.com', zapier: 'Zapier', aadml: 'AADML' }[from] || 'another platform'
}

/** The card's title: the person's label, else the registry's name for the type. */
export function nodeTitle(type, data) {
  // A Skill node (ADM-1549) is titled by its skill's name until it is renamed.
  const skillName = type === 'ai.skill' ? String(data?.name || '').trim() : ''
  return (data && data.label) || skillName || presetOf(type, data)?.label || wfDef(type)?.label || type
}

// The apps' own coloured logos (owner 2026-12-09): a Tool step, an AI Agent's Tool and an app trigger show the logo of
// the app they use, read from the tool's name prefix (JIRA_ADDISSUECOMMENT) or the trigger's provider.
const BRAND_ICONS = {
  jira: 'logos:jira', github: 'logos:github-icon', slack: 'logos:slack-icon', gmail: 'logos:google-gmail',
  google: 'logos:google-icon', googledrive: 'logos:google-drive', 
  notion: 'logos:notion-icon', airtable: 'logos:airtable', hubspot: 'logos:hubspot', stripe: 'logos:stripe',
  twilio: 'logos:twilio-icon', telegram: 'logos:telegram', discord: 'logos:discord-icon', shopify: 'logos:shopify',
  openai: 'logos:openai-icon', anthropic: 'logos:anthropic-icon', claude: 'logos:claude-icon', gemini: 'logos:google-gemini',
  supabase: 'logos:supabase-icon', vercel: 'logos:vercel-icon', sentry: 'logos:sentry-icon', linear: 'logos:linear-icon',
  trello: 'logos:trello', asana: 'logos:asana-icon', salesforce: 'logos:salesforce', dropbox: 'logos:dropbox',
  zoom: 'logos:zoom-icon', whatsapp: 'logos:whatsapp-icon', aws: 'logos:aws',
}
/** The coloured logo of the app a step uses, or ''. */
export function brandIcon(type, data) {
  const d = data || {}
  const tool = String(d.tool || d.tool_name || '').toLowerCase()
  const key = type === 'trigger.connector' ? String(d.provider || '').toLowerCase() : tool.split('_')[0]
  return BRAND_ICONS[key] || ''
}

/** The card's icon: a built-in agent step's own, a resource Tool node's (ADM-1471), the app's logo, else its type's. */
export function nodeIcon(type, data) {
  const preset = presetOf(type, data)
  return (preset && PRESET_ICONS[preset.id]) || attachedIcon(type, data) || brandIcon(type, data) || wfIcon(type)
}

// The keys of password fields (bot tokens): never written to the system clipboard.
export function secretKeys(type) {
  return (wfDef(type)?.fields || []).filter((f) => f.type === 'password').map((f) => f.key)
}

// ── turning a step off (ADM-1343) ──
// A turned-off step carries `data.disabled: true`. The engine skips it ("turned off") and the steps after it run as
// if it had passed on what the one step before it produced. The server's validation decides what may be off (a
// trigger, a branching step, a step with two inputs or a step whose output another step reads may not); the page
// only leaves the control off a trigger, which can never be off.

/** True when the person turned this step off. Exactly `true`: the engine reads nothing else as off. */
export function nodeIsOff(data) { return data?.disabled === true }

/** Whether the off/on control is offered for a step of this type: a trigger starts the run, so it cannot be off. */
// An AI Agent's attached node (ADM-1471) never runs on its own: it is detached, never turned off.
export function canTurnOff(type) { return !String(type || '').startsWith('trigger.') && !String(type || '').startsWith('ai.') }

/** What an off step does, as the card's tooltip says it. An approval step says that nobody is asked. */
export const OFF_EXPLAINED = Object.freeze({
  default: 'Runs skip this step and pass on what the step before it produced.',
  'logic.approval': 'Runs go on without asking anyone for approval.',
})

/** The off/on control's tooltip, with its shortcut. */
export function offButtonTitle(type, off) {
  if (off) return 'Turn step on (D)'
  return type === 'logic.approval' ? 'Turn step off (D): runs go on without asking for approval' : 'Turn step off (D)'
}

/**
 * The operations that turn `nodes` off, or on: when any of them is on, all are turned off; when all are off, all are
 * turned on. Turning on removes the key, so the step's data is as it was before. Triggers are left out.
 * Returns { ops, off } where `off` says which way it went; `ops` is empty when nothing can change.
 */
export function toggleOffOps(nodes) {
  const list = (nodes || []).filter((n) => n && canTurnOff(n.type))
  const off = list.some((n) => !nodeIsOff(n.data))
  const ops = list.filter((n) => nodeIsOff(n.data) !== off)
    .map((n) => ({ op: 'update_node', id: n.id, data: { disabled: off ? true : undefined } }))
  return { ops, off }
}
