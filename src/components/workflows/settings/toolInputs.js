// A tool's inputs, the one source every part of the builder reads (ADM-1470, WORKFLOW_STEP_INPUT_CONTRACT_PLAN.md):
//   GET /api/workflow-graphs/tool-inputs/?tool=<NAME>
//   -> { tool, inputs: [{ name, type, required, description, enum, enum_labels, default, required_when, wrapper }] }
// 404 for a tool the person may not use. `enum` may be the person's own live list (a video `model`: the video models
// they can use, the platform default first), so the list is the ACTIVE workspace's: it is kept per workspace and tool,
// for the page's session (dataLists.js loader: a failed read is not kept, so Try again asks again).
//
// A connected service's tool (Jira, GitHub, Gmail...) takes its arguments in wrappers (path / query / headers / body).
// The server flattens them: the input "path.issueIdOrKey" has `wrapper: "path"`. The form shows the inner name under a
// Path / Query / Body / Headers heading and writes the value NESTED, so the stored params keep the tool's own shape:
//   { path: { issueIdOrKey: "ADM-1" }, query: { jql: "..." } }      (an empty wrapper is left out)
//
// The Tool step's form (ToolParamsSettings + ParamFields), Fill from previous step, Match the next step (an Agent step's
// output fields), the missing-inputs check before a run or a publish (wfMissingInputs.js) and the card's model all
// read these helpers.
import { reactive } from 'vue'
import api from '@/services/api'
import { loadList, peekList } from './dataLists'
import { activeWorkspaceKey } from './cameraLists'
import { WRAPPERS, paramValue, paramsOf } from './toolParams'

const byTool = reactive({})   // "<workspace>|<TOOL>" -> list state (items: the inputs)

export const TOOL_NOT_USABLE = 'This tool is not one you can use here. Check the name, or connect its app first.'

// An MCP tool is named by its server and the tool as that server lists it (`serverId`; an AI Agent's Tool node, ADM-1471):
// its name keeps its case, and the server is part of the key.
const hasServer = (serverId) => serverId !== null && serverId !== undefined && serverId !== ''
const toolKey = (tool, serverId = null) => (hasServer(serverId) ? String(tool || '').trim() : String(tool || '').trim().toUpperCase())
const cacheKey = (tool, serverId = null) => `${activeWorkspaceKey()}|${hasServer(serverId) ? `mcp:${serverId}|` : ''}${toolKey(tool, serverId)}`

/** The reactive state of a tool's inputs: { loading, error, items (the inputs, or null until loaded) }. */
export function toolInputsState(tool, serverId = null) { return peekList(byTool, cacheKey(tool, serverId)) }

/** Load a tool's inputs unless they are loaded or loading. Never throws: a failure is in the state's `error`. */
export function loadToolInputs(tool, { force = false, serverId = null } = {}) {
  if (!toolKey(tool, serverId)) return Promise.resolve(null)
  const fetcher = () => Promise.resolve().then(() => (hasServer(serverId)
    ? api.getWorkflowToolInputs(toolKey(tool, serverId), serverId)
    : api.getWorkflowToolInputs(toolKey(tool)))).catch((e) => {
    if (e?.response?.status === 404) throw new Error(TOOL_NOT_USABLE)
    throw e
  })
  return loadList(byTool, cacheKey(tool, serverId), fetcher, (d) => d?.inputs, 'tool\'s inputs', force)
}

/** For tests: forget every tool's inputs. */
export function resetToolInputs() { for (const k of Object.keys(byTool)) delete byTool[k] }

// ── one input ──

/** The wrapper of an input ("path", "query", "headers", "body") or null for a plain argument. */
export function wrapperOf(input) {
  const w = input?.wrapper
  return typeof w === 'string' && w ? w : null
}
/** The input's own name: "issueIdOrKey" for "path.issueIdOrKey" in the path wrapper. */
export function fieldName(input) {
  const name = String(input?.name || '')
  const w = wrapperOf(input)
  return w && name.startsWith(`${w}.`) ? name.slice(w.length + 1) : name
}
/** Whether a Tool step must give this input: `required`, or `required_when: "no_agent"` on a step with no agent. */
export function inputRequired(input, data) {
  if (input?.required_when === 'no_agent') return !(data?.agent_id || data?.agent)
  return input?.required === true
}

/**
 * The inputs as the form's parameters ({ name, type, required, default, description, choices, choiceLabels,
 * wrapper, field }): ParamFields draws them, and reads and writes each value at its nested place.
 */
export function inputsAsParameters(inputs, data) {
  return (Array.isArray(inputs) ? inputs : []).filter((i) => i && i.name).map((i) => ({
    name: String(i.name),
    type: i.type || 'string',
    required: inputRequired(i, data),
    default: i.default ?? null,
    description: i.description || '',
    choices: Array.isArray(i.enum) && i.enum.length ? i.enum : null,
    choiceLabels: i.enum_labels && typeof i.enum_labels === 'object' ? i.enum_labels : null,
    wrapper: wrapperOf(i),
    field: fieldName(i),
  }))
}

// ── what a Tool step leaves without a value ──

/** Whether a value counts as given: a fixed value or a {{ }} reference (the server's rule). Empty text does not. */
export function hasValue(v) {
  if (v === undefined || v === null) return false
  if (typeof v === 'string') return v.trim() !== ''
  return true
}

/** The required inputs a Tool step leaves without a value: [{ input, field, wrapper }] (empty when all are given). */
export function missingRequired(inputs, data) {
  const params = paramsOf(data)
  return inputsAsParameters(inputs, data)
    .filter((p) => p.required && !hasValue(paramValue(params, p)))
    .map((p) => ({ input: p.name, field: p.field, wrapper: p.wrapper }))
}

/** Whether the Tool step's `input` (a flattened name, "path.issueIdOrKey") still has no value in its data. */
export function inputStillMissing(inputs, data, inputName) {
  const p = inputsAsParameters(inputs, data).find((x) => x.name === inputName)
  // An input the list no longer has (or a list not loaded): read it by its flattened name, nested at its wrapper.
  const where = p || (() => {
    const [w, ...rest] = String(inputName || '').split('.')
    return rest.length && WRAPPERS.includes(w) ? { name: inputName, wrapper: w, field: rest.join('.') } : { name: inputName }
  })()
  return !hasValue(paramValue(paramsOf(data), where))
}

// ── Fill from previous step ──

/**
 * The steps feeding `nodeId` (its incoming connections, in order) with the fields their output has, from the node
 * editor's sources (the last run's output, else the step's declared sample; an Agent step's typed output fields always
 * count): [{ label, base, fields: [name] }]. A trigger feeds `trigger.<field>`.
 */
export function previousSteps(nodeId, { nodes = [], edges = [], sources = [] }) {
  const out = []
  const seen = new Set()
  for (const e of edges || []) {
    if (e?.target !== nodeId || seen.has(e.source)) continue
    seen.add(e.source)
    const n = (nodes || []).find((x) => x.id === e.source)
    if (!n) continue
    const trigger = String(n.type || '').startsWith('trigger.')
    const src = (sources || []).find((s) => (trigger ? s.id === 'trigger' : s.nodeId === n.id))
    if (!src) continue
    const v = src.value
    const fields = new Set(v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v) : [])
    if (n.type === 'agent.run' && Array.isArray(n.data?.output_schema)) for (const f of n.data.output_schema) if (f?.name) fields.add(f.name)
    out.push({ nodeId: n.id, label: src.label || n.id, base: src.base, fields: [...fields] })
  }
  return out
}

/**
 * The links Fill from previous step makes: each parameter whose own name is a field of a step feeding this one
 * (the first such step) -> { param, token: "{{<base>.<field>}}", current (the value it has now) }.
 */
export function fillLinks(parameters, params, previous) {
  const out = []
  for (const p of parameters || []) {
    const name = p.field || p.name
    const step = (previous || []).find((s) => s.fields.includes(name))
    if (step) out.push({ param: p, token: `{{${step.base}.${name}}}`, current: paramValue(params, p), step })
  }
  return out
}

// ── the model a Tool step renders on (the canvas card) ──

/** The label of a choice, from the inputs' enum_labels (the model's name), or the value itself. */
export function choiceLabel(inputs, name, value) {
  const input = (inputs || []).find((i) => i?.name === name)
  const label = input?.enum_labels && typeof input.enum_labels === 'object' ? input.enum_labels[value] : null
  return typeof label === 'string' && label ? label : String(value)
}

// ── an Agent step's output fields from a tool's inputs (Match the next step) ──

const FIELD_TYPE = {
  string: 'string', str: 'string', path: 'string', choice: 'string', text: 'string',
  int: 'number', integer: 'number', number: 'number', float: 'number',
  bool: 'boolean', boolean: 'boolean', list: 'array', array: 'array', dict: 'object', object: 'object',
}
/** An input's type as an output field's type (string, number, boolean, object, array). */
export const outputType = (t) => FIELD_TYPE[String(t || 'string').toLowerCase()] || 'string'

/**
 * The output fields an Agent step must answer with so a Tool step after it gets every input:
 * { name (the inner name), type, required (as the Tool step needs it), enum?, description? } per input.
 */
export function outputFieldsFor(inputs, toolData) {
  return inputsAsParameters(inputs, toolData).map((p) => {
    const f = { name: p.field, type: outputType(p.type), required: p.required }
    if (p.choices) f.enum = [...p.choices]
    if (p.description) f.description = p.description
    return f
  })
}
