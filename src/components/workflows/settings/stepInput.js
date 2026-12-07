// "Input from earlier steps" (ADM-1470): a Model call (llm.call) or Run agent (agent.run) step's `input`, a template
// the step reads besides its prompt. A line between two steps only sets the order; this says what the step reads.
//
// When such a step is connected after another (a connection drawn, or the step added after one) and has no `input`
// yet, it is filled with the previous step's main output: `{{nodes.<prev>.output.result}}` after a Tool step, else
// `{{nodes.<prev>.output.text}}`. The person sees it in the step's settings and may change or clear it; a cleared
// input is saved as "" and is never filled again.
import { isAttachEdge, isAttachedType } from '../aiAttach'

export const STEP_INPUT_TYPES = Object.freeze(['agent.run', 'llm.call'])

export const STEP_INPUT_HELP = 'What this step reads from the steps before it. A line between steps only sets the order.'

// The field as the Model call's registry-driven form draws it, under its prompt (StepInputField draws the control).
export const STEP_INPUT_FIELD = Object.freeze({ key: 'input', type: 'step-input', title: 'Input from earlier steps', help: STEP_INPUT_HELP })

/** The fields with "Input from earlier steps" right after the prompt (unless the registry already declares `input`). */
export function withStepInputField(fields) {
  const list = Array.isArray(fields) ? fields : []
  if (list.some((f) => f?.key === 'input')) return list
  const at = list.findIndex((f) => f?.key === 'prompt')
  return at === -1 ? [...list, STEP_INPUT_FIELD] : [...list.slice(0, at + 1), STEP_INPUT_FIELD, ...list.slice(at + 1)]
}

/** The input a step reads from `prev`: a Tool step's parsed result, any other step's text. */
export function inputTokenFor(prev) {
  return prev?.type === 'action.tool' ? `{{nodes.${prev.id}.output.result}}` : `{{nodes.${prev.id}.output.text}}`
}

const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k)

/**
 * `ops` (one history entry: add_node / add_edge ...) with each connected Model call or Run agent step's `input` filled
 * from the step it now follows, when it has none: a step added in the same entry takes it in its own data (its empty
 * default counts as none), a step already on the canvas an update_node in the same entry, so one undo takes both back.
 * A connection from a step's "on error" output, an AI Agent's attachment, and anything from an attached node (a Model,
 * Memory or Tool node: it never runs, so it has no output) fill nothing.
 */
export function withInputPrefill(ops, nodes) {
  const added = new Map()
  const out = (ops || []).map((op) => {
    if (op?.op !== 'add_node' || !op.node) return op
    const copy = { ...op, node: { ...op.node, data: { ...(op.node.data || {}) } } }
    added.set(copy.node.id, copy.node)
    return copy
  })
  const find = (id) => added.get(id) || (nodes || []).find((n) => n.id === id) || null
  const filled = new Set()
  const extra = []
  for (const op of out) {
    // An AI Agent's attachment (a Model, Memory or Tool node, ADM-1471) is not an earlier step's output.
    if (op?.op !== 'add_edge' || !op.edge || op.edge.sourceHandle === 'error' || isAttachEdge(op.edge)) continue
    const target = find(op.edge.target)
    const source = find(op.edge.source)
    // An attached node never runs and has no output, so no step reads it, whatever connects it.
    if (!target || !source || isAttachedType(source.type) || !STEP_INPUT_TYPES.includes(target.type) || filled.has(target.id)) continue
    const fresh = added.has(target.id)
    const absent = fresh ? !has(target.data, 'input') || target.data.input === '' || target.data.input == null : !has(target.data, 'input')
    if (!absent) continue
    filled.add(target.id)
    if (fresh) target.data.input = inputTokenFor(source)
    else extra.push({ op: 'update_node', id: target.id, data: { input: inputTokenFor(source) } })
  }
  return [...out, ...extra]
}
