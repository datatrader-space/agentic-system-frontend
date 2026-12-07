// Steps missing a required input (ADM-1470, WORKFLOW_STEP_INPUT_CONTRACT_PLAN.md §4). The server refuses a run (real,
// test, test up to a step) and a publish of a workflow whose Tool step leaves a required input with no value and no
// reference:
//   400 { error: "missing_inputs", message, errors: [{ node_id, path, code: "tool.missing_input", input, message }] }
// and Validate lists the same items. The builder says it in a dialog (WfMissingInputs.vue) with "Go to step", marks the
// cards, and shows each finding under the input it names in the step's settings.
//
// The same check runs BEFORE the request when the builder can tell (precheckMissing): from each Tool step's inputs
// (settings/toolInputs.js, the list the server checks against) and from the last Validate's findings that still hold.
// The server checks again either way; this only saves a refused request.
import { ancestorIds } from '@/utils/wfVarExpr'
import { nodeIsOff } from './wfNodeData'
import { inputStillMissing, loadToolInputs, missingRequired, toolInputsState } from './settings/toolInputs'
import { WRAPPER_TITLES } from './settings/toolParams'
import { connectionStillMissing, isConnectionCode, precheckConnections } from './wfConnections'
import { agentDecides, agentOf, missingFixed, toolRef } from './aiAttach'

export const MISSING_INPUT = 'tool.missing_input'

/** The missing-input findings among a list of validation errors, an app step's missing connection included (ADM-1471 C). */
export const missingOnly = (errors) => (Array.isArray(errors) ? errors : []).filter((e) => e && (e.code === MISSING_INPUT || isConnectionCode(e.code)) && e.node_id)

/** The findings of a server refusal ({ error: "missing_inputs", errors }), or null when it is another refusal. */
export function missingFromResponse(data) {
  return data && data.error === 'missing_inputs' ? missingOnly(data.errors) : null
}

/** The canvas marks ({ nodeId: message }): a step missing several inputs says each. */
export function issueMap(errors) {
  const out = {}
  for (const e of missingOnly(errors)) out[e.node_id] = out[e.node_id] ? `${out[e.node_id]} ${e.message}` : e.message
  return out
}

/** An input's name as the person reads it: "issueIdOrKey (Path)" for "path.issueIdOrKey". */
export function inputLabel(input) {
  const name = String(input || '')
  const [w, ...rest] = name.split('.')
  return rest.length && WRAPPER_TITLES[w] ? `${rest.join('.')} (${WRAPPER_TITLES[w]})` : name
}

const toolOf = (n) => String(n?.data?.tool || '').trim()
// An AI Agent's Tool node (ADM-1471, aiAttach.js): the tool it names, and its loaded inputs.
const agentToolInputs = (n) => { const r = toolRef(n?.data); return r.tool ? toolInputsState(r.tool, r.serverId).items : null }

/**
 * The findings that still hold in the current draft: each one whose step is still a Tool step (or an AI Agent's Tool
 * node that fixes the input) and whose input still has no value (read from the tool's loaded inputs, nested at its
 * wrapper).
 */
export function stillMissing(errors, nodes) {
  return missingOnly(errors).filter((e) => {
    if (isConnectionCode(e.code)) return connectionStillMissing(e, nodes)
    const n = (nodes || []).find((x) => x.id === e.node_id)
    if (n?.type === 'ai.tool') {
      const inputs = agentToolInputs(n)
      return !agentDecides(inputs, n.data).has(e.input) && inputStillMissing(inputs, n.data, e.input)
    }
    return !!n && n.type === 'action.tool' && !nodeIsOff(n.data) && inputStillMissing(toolInputsState(toolOf(n)).items, n.data, e.input)
  })
}

/**
 * What a run or publish would be refused for, known before the request: every Tool step (up to `untilNode` and the
 * steps before it, for a test up to a step) whose required inputs have no value, plus the last Validate's findings that
 * still hold. A tool whose inputs cannot be read is left to the server. Resolves [{ node_id, path, code, input, message }].
 */
export async function precheckMissing({ nodes = [], edges = [], untilNode = null, validationErrors = [] } = {}) {
  const scope = untilNode ? new Set([untilNode, ...ancestorIds(untilNode, edges)]) : null
  const steps = (nodes || []).filter((n) => n.type === 'action.tool' && toolOf(n) && !nodeIsOff(n.data) && (!scope || scope.has(n.id)))
  await Promise.all([...new Set(steps.map(toolOf))].map((t) => loadToolInputs(t)))
  const out = []
  const key = new Set()
  const add = (e) => { const k = `${e.node_id}|${e.input}`; if (!key.has(k)) { key.add(k); out.push(e) } }
  for (const n of steps) {
    const inputs = toolInputsState(toolOf(n)).items
    if (!inputs) continue
    for (const m of missingRequired(inputs, n.data)) {
      add({
        node_id: n.id, path: `data.params.${m.input}`, code: MISSING_INPUT, input: m.input,
        message: `"${inputLabel(m.input)}" is required: give it a value or link it to an earlier step.`,
      })
    }
  }
  // An AI Agent's Tool nodes (ADM-1471): a required input they fix but leave empty, for an agent in scope.
  const agentTools = (nodes || []).filter((n) => {
    if (n.type !== 'ai.tool' || !toolRef(n.data).tool) return false
    const agent = agentOf(n.id, edges)
    return !!agent && (!scope || scope.has(agent))
  })
  await Promise.all(agentTools.map((n) => { const r = toolRef(n.data); return loadToolInputs(r.tool, { serverId: r.serverId }) }))
  for (const n of agentTools) {
    const inputs = agentToolInputs(n)
    if (!inputs) continue
    for (const m of missingFixed(inputs, n.data)) {
      add({
        node_id: n.id, path: `data.params.${m.input}`, code: MISSING_INPUT, input: m.input,
        message: `"${inputLabel(m.input)}" is required: give it a value, or let the agent decide it.`,
      })
    }
  }
  for (const e of stillMissing(validationErrors, [...steps, ...agentTools])) add(e)
  // ADM-1471 C: an app not connected (an AI Agent's Tool node's too, for an agent in scope).
  for (const e of await precheckConnections({ nodes, scope, agentOf: (id) => agentOf(id, edges) })) add(e)
  return out
}
