// "Start from an example" (ADM-1448 Phase 4, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §3.5, D3): the pure logic of the
// examples gallery (WfExamplesDialog.vue). The server's catalog (GET /api/workflow-graphs/examples/) is
//   {examples: [{key, name, description, group, requires: {need: sentence}, workflows: [{role, name, description,
//                steps: [labels in layout order], node_count}]}]}
// and one example (GET /api/workflow-graphs/examples/<key>/) adds each workflow's `graph` {nodes, edges} and
// `to_set` [{node, field, need}]: the fields left empty on purpose, which the person sets after the copy.
// ADM-1553 G4: an example may also ask `setup` [{need, kind: 'code_project' | 'text', label, help, placeholder?,
// default?}] BEFORE the copy; the server checks each value, fills it in, and with every one set turns the set on.
import { serverSentence } from '../../utils/workflowAccess'

// The groups in the order the server's examples module names them; a group it adds later is shown after these.
export const EXAMPLE_GROUPS = Object.freeze(['Getting started', 'Security', 'Counting', 'Operations', 'People', 'Privacy'])

// The trigger each workflow of an example starts from, as the builder names it.
export const ROLE_LABELS = Object.freeze({ frame: 'Each camera frame', event: 'On the event' })
export const roleLabel = (role) => ROLE_LABELS[role] || 'Workflow'

/** The examples by group: [{group, examples}], groups in EXAMPLE_GROUPS order, examples in the server's order. */
export function groupExamples(examples) {
  const rows = Array.isArray(examples) ? examples.filter((e) => e && e.key && e.name) : []
  const byGroup = new Map()
  for (const e of rows) {
    const g = typeof e.group === 'string' && e.group.trim() ? e.group.trim() : 'Other'
    if (!byGroup.has(g)) byGroup.set(g, [])
    byGroup.get(g).push(e)
  }
  const known = EXAMPLE_GROUPS.filter((g) => byGroup.has(g))
  const rest = [...byGroup.keys()].filter((g) => !EXAMPLE_GROUPS.includes(g))
  return [...known, ...rest].map((group) => ({ group, examples: byGroup.get(group) }))
}

/**
 * The examples that match a search: every word of `query` is in the example's name, description, group, or one of its
 * workflows' names or steps (case ignored). An empty search keeps them all.
 */
export function filterExamples(examples, query) {
  const rows = Array.isArray(examples) ? examples : []
  const words = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return rows
  return rows.filter((e) => {
    const wfs = Array.isArray(e?.workflows) ? e.workflows : []
    const hay = [e?.name, e?.description, e?.group, ...wfs.flatMap((w) => [w?.name, ...(Array.isArray(w?.steps) ? w.steps : [])])]
      .filter((x) => typeof x === 'string').join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}

/** `requires` ({need: sentence}) as a checklist: [{need, text}], in the server's order. */
export function requiresList(requires) {
  if (!requires || typeof requires !== 'object' || Array.isArray(requires)) return []
  return Object.entries(requires)
    .filter(([, text]) => typeof text === 'string' && text.trim())
    .map(([need, text]) => ({ need, text: text.trim() }))
}

/** A graph's nodes in the order they are laid out: left to right, then top to bottom (the server's `steps` order). */
export function orderedNodes(graph) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes.filter((n) => n && n.id != null) : []
  const pos = (n) => [Number(n.position?.x) || 0, Number(n.position?.y) || 0]
  return nodes.map((n, i) => ({ n, i })).sort((a, b) => {
    const [ax, ay] = pos(a.n)
    const [bx, by] = pos(b.n)
    return ax - bx || ay - by || a.i - b.i
  }).map(({ n }) => n)
}

const humanize = (key) => {
  const s = String(key || '').replace(/[_.-]+/g, ' ').trim()
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''
}

/**
 * The steps of one workflow of the example, in layout order: [{id, type, label, toSet}]. The label is the step
 * registry's (`stepDef(type)?.label`), else the catalog's label at the same place (`steps`, the same order), else the
 * type. `toSet` is true for a step with a field the person sets after the copy.
 */
export function previewSteps(workflow, { stepDef = () => null, catalogSteps = [] } = {}) {
  const open = new Set((Array.isArray(workflow?.to_set) ? workflow.to_set : []).map((t) => String(t?.node)))
  return orderedNodes(workflow?.graph).map((n, i) => ({
    id: String(n.id),
    type: n.type,
    label: stepDef(n.type)?.label || catalogSteps[i] || n.type || 'Step',
    toSet: open.has(String(n.id)),
  }))
}

/**
 * "What to set after you copy it": one row per `to_set` item, naming the step (by its label) and the field (by the
 * registry field's title), with the `requires[need]` sentence: [{key, step, field, text}].
 */
export function toSetRows(workflow, requires, { stepDef = () => null, catalogSteps = [] } = {}) {
  const items = Array.isArray(workflow?.to_set) ? workflow.to_set : []
  const steps = previewSteps(workflow, { stepDef, catalogSteps })
  const nodes = new Map(orderedNodes(workflow?.graph).map((n) => [String(n.id), n]))
  return items.filter((t) => t && t.node != null && t.field).map((t) => {
    const node = nodes.get(String(t.node))
    const fields = Array.isArray(stepDef(node?.type)?.fields) ? stepDef(node?.type).fields : []
    const f = fields.find((x) => x && x.key === t.field)
    const sentence = requires && typeof requires[t.need] === 'string' ? requires[t.need].trim() : ''
    return {
      key: `${t.node}:${t.field}`,
      step: steps.find((s) => s.id === String(t.node))?.label || humanize(t.node),
      field: (f && (f.title || f.label)) || humanize(t.field),
      text: sentence,
    }
  })
}

/** The steps of a catalog workflow as one sentence for a screen reader: "Each camera frame, then Find objects, …". */
export const stepsSentence = (steps) => (Array.isArray(steps) ? steps.filter(Boolean).join(', then ') : '')

/**
 * The workflows a copy made (each row names its `role`), the one to open first: the first row with role "frame" (the
 * camera's workflow) moved to the front, the rest in the server's order. No row with role "frame": the server's order.
 */
export function frameFirst(workflows) {
  const rows = Array.isArray(workflows) ? workflows.filter((w) => w && w.id != null) : []
  const at = rows.findIndex((w) => w.role === 'frame')
  return at > 0 ? [rows[at], ...rows.slice(0, at), ...rows.slice(at + 1)] : rows
}

/**
 * The notification after a copy: how many workflows were made, their names, and where the second one is. A set the
 * server turned on (`published`) says so; one it could not turn on says why, and that they are drafts.
 */
export function copiedMessage(example, workflows, { published = false, publishErrors = [] } = {}) {
  const rows = Array.isArray(workflows) ? workflows.filter((w) => w && w.id != null) : []
  const from = example?.name ? ` from the example “${example.name}”` : ''
  if (!rows.length) return ''
  const names = rows.map((w) => `“${w.name}”`).join(', ')
  if (published) return `Set up${from} and turned on: ${names}.`
  const why = (Array.isArray(publishErrors) ? publishErrors : [])
    .map((x) => (typeof x === 'string' ? x : x?.message || x?.error || '')).filter((x) => x && x.trim())
  if (why.length) return `Made ${names}${from} as drafts: they could not be turned on. ${why.join(' ')}`
  if (rows.length === 1) return `Made 1 workflow${from}: “${rows[0].name}”. Set what it asks for, then publish it.`
  const others = rows.slice(1).map((w) => `“${w.name}”`).join(', ')
  return `Made ${rows.length} workflows${from}: “${rows[0].name}” is open now, and ${others} is in your Workflows list. `
    + 'Set what each asks for, then publish them.'
}

/**
 * After a copy (the gallery's copied event): the notification naming every workflow made, then the first one (the
 * frame workflow) opens in the builder. Both hosts of the gallery call this, so they say and do the same.
 */
export function openCopiedExample({ example, workflows, published = false, publishErrors = [] }, { router, notify }) {
  const rows = Array.isArray(workflows) ? workflows.filter((w) => w && w.id != null) : []
  if (!rows.length) return
  const text = copiedMessage(example, rows, { published, publishErrors })
  const opts = rows.length > 1 ? { timeout: 10000 } : undefined
  if (!published && publishErrors?.length && notify.warning) notify.warning(text, opts)
  else notify.success(text, opts)
  router.push(`/dashboard/workflow-builder/${rows[0].id}`)
}

/** The example's setup fields (what is asked before the copy), [] when it asks nothing. */
export function setupFields(example) {
  const rows = Array.isArray(example?.setup) ? example.setup : []
  return rows.filter((f) => f && typeof f.need === 'string' && f.need && typeof f.label === 'string')
}

/** The form's first values: each field's default, else empty. */
export function setupStart(fields) {
  return Object.fromEntries(fields.map((f) => [f.need, typeof f.default === 'string' ? f.default : '']))
}

/** What is sent: the fields with a value, trimmed (an empty one is not sent: the server leaves that field open). */
export function setupPayload(fields, values) {
  const out = {}
  for (const f of fields) {
    const v = typeof values?.[f.need] === 'string' ? values[f.need].trim() : ''
    if (v) out[f.need] = v
  }
  return out
}

/** Every field has a value: the copy also turns the workflows on. */
export const setupComplete = (fields, values) => fields.length > 0
  && fields.every((f) => typeof values?.[f.need] === 'string' && values[f.need].trim() !== '')

/**
 * A Let's Code project as the setup form offers it (codeProjects.projectOptions' rows): named with its GitHub
 * repository, the one the workflows will watch; one with no GitHub repository cannot be chosen (the server refuses it).
 */
export const setupProjectChoice = (p) => ({
  id: p.id,
  label: p.repository ? `${p.name} (${p.repository})` : `${p.name} (no GitHub repository)`,
  disabled: !p.repository,
})

/** The field a refused setup value names (`setup_invalid`), else ''. */
export const setupErrorField = (e) => {
  const d = e?.response?.data || {}
  return d.code === 'setup_invalid' && typeof d.field === 'string' ? d.field : ''
}

/** A copy that failed, in the server's words where they fit. */
export function copyErrorText(e) {
  const status = e?.response?.status
  const d = e?.response?.data || {}
  // A role that cannot make workflows: the copy's own 403 sentence (workflow_example_views.copy_example) says so.
  if (status === 403 || d.code === 'forbidden_role') {
    return typeof d.error === 'string' && d.error.trim()
      ? d.error.trim()
      : 'Your role in this workspace cannot make workflows. Ask an owner or an editor for the editor role.'
  }
  if (status === 404) {
    return typeof d.error === 'string' && d.error.trim()
      ? d.error.trim()
      : 'This example or this workspace could not be found. Reload the page and try again.'
  }
  const base = serverSentence(e, 'The example could not be copied')
  const details = (Array.isArray(d.errors) ? d.errors : [])
    .map((x) => (typeof x === 'string' ? x : x?.message || x?.error || ''))
    .filter((x) => typeof x === 'string' && x.trim())
  return details.length ? `${base} ${details.join(' ')}` : base
}

/** Any read that failed (the catalog, one example), in the server's words where it sent some. */
export const loadErrorText = (e, what) => serverSentence(e, `${what} could not be loaded`)
