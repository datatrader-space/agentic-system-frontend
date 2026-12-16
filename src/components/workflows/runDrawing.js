// What the Run panel's player draws as the workflow draws it (owner 2026-12-16: "why box not showing speeds"; the
// player "like" Roboflow's, its zones and lines on the video). The rules are the server's own Draw steps
// (agentic-system-backend agent/services/workflow_graph/draw_steps.py), so the video in the panel matches the
// annotated video the workflow makes:
//   Draw labels            each object's label from the step's template: {{class}}, {{speed}}, {{track}}, {{score}} (a
//                          percentage), {{in_zone_seconds}} (the longest stay, {{in_zone_seconds.Door}} one zone's) or
//                          any field of the object; {{nodes.<step>.<field>}} reads that step's answer on the frame.
//   Draw zones and lines   the zones and lines of the steps it names (none named: every zone and line step), in the
//                          server's colours, each with its count ("Cars: in 0 / out 5"), a line with an arrow to its
//                          "in" side.

const on = (n) => n?.data?.disabled !== true

/** The steps whose shape Draw zones and lines draws: their kind of shape and the data field holding it (SHAPE_STEPS). */
export const SHAPE_STEPS = {
  'vision.zone': ['zone', 'zone'], 'vision.time_in_zone': ['zone', 'zone'], 'vision.line_counter': ['line', 'line'],
  'vision.object_removed': ['zone', 'zone'], 'vision.left_behind': ['zone', 'zone'], 'vision.feeding': ['zone', 'zone'],
  // Speed and direction's road area (ADM-1490), when one is drawn.
  'vision.speed': ['zone', 'road'],
}
/** The server's shape colours, in its order (vision._COLOURS). */
export const SHAPE_COLOURS = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#9333ea', '#0891b2', '#db2777', '#65a30d', '#4f46e5', '#0d9488']
const WORKFLOW_ROOTS = new Set(['trigger', 'vars', 'nodes', 'node', 'run', 'item', 'inputs'])
const FIELD = /\{\{\s*([^{}]+?)\s*\}\}/g

/** The workflow's Draw labels step (the last one switched on): { id, template, source } or null. ``source`` is the
 * step whose objects it labels ({{nodes.<id>.…detections}}), '' when it names none. */
export function labelStep(nodes) {
  const list = (nodes || []).filter((n) => n?.type === 'vision.draw_labels' && on(n) && String(n.data?.text || '').trim())
  const step = list[list.length - 1]
  if (!step) return null
  const named = /\{\{\s*nodes\.([A-Za-z0-9_-]+)\./.exec(String(step.data?.detections || ''))
  return { id: step.id, template: String(step.data.text), source: named ? named[1] : '' }
}

/** A value as a label shows it (draw_steps._shown): whole numbers without .0, one decimal otherwise, lists joined. */
export function shownValue(value) {
  if (value === null || value === undefined || (typeof value === 'object' && !Array.isArray(value))) return ''
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return ''
    if (Number.isInteger(value)) return String(value)
    return Math.abs(value - Math.round(value)) < 0.05 ? String(Math.round(value)) : value.toFixed(1)
  }
  if (Array.isArray(value)) return value.filter((v) => v !== null && v !== undefined).map(shownValue).join(', ')
  return String(value)
}

function read(value, path) {
  let at = value
  for (const part of path) at = at && typeof at === 'object' ? at[part] : undefined
  return at
}

/** One object's label from the template (draw_steps._object_text), the workflow's {{nodes.*}} read from ``frame``. */
export function objectText(template, object, frame) {
  return String(template || '').replace(FIELD, (_whole, raw) => {
    const [root, ...rest] = raw.trim().split('.')
    if (WORKFLOW_ROOTS.has(root)) {
      if (root !== 'nodes' || !rest.length) return ''
      const [step, ...field] = rest
      const answer = frame?.steps?.[step]
      const path = field[0] === 'output' ? field.slice(1) : field
      return shownValue(read(answer, path))
    }
    let value = object && typeof object === 'object' ? object[root] : undefined
    if (root === 'score' && !rest.length) {
      const n = Number(value)
      return value === null || value === undefined || !Number.isFinite(n) ? '' : `${Math.round(n * 100)}%`
    }
    if (rest.length) value = value && typeof value === 'object' && !Array.isArray(value) ? value[rest.join('.')] : undefined
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      const numbers = Object.values(value).filter((v) => typeof v === 'number' && Number.isFinite(v))
      value = numbers.length ? Math.max(...numbers) : null
    }
    return shownValue(value)
  })
}

/** The objects of a frame with the Draw labels step's text on each (``drawn_label``; '' draws the box alone). */
export function labelled(objects, label, frame) {
  if (!label) return objects
  return (objects || []).map((o) => ({ ...o, drawn_label: objectText(label.template, o, frame).trim() }))
}

/** The workflow's Draw zones and lines step (the last one switched on): what it draws, or null.
 * [{ id, kind: 'zone'|'line', name, points, colour, type }] and whether the counts are written. */
export function shapePlan(nodes) {
  const list = (nodes || []).filter((n) => n?.type === 'vision.draw_shapes' && on(n))
  const step = list[list.length - 1]
  if (!step) return null
  const raw = step.data?.steps
  const named = [...new Set((Array.isArray(raw) ? raw : String(raw || '').split(',')).map((s) => String(s).trim()).filter(Boolean))]
  const byId = new Map((nodes || []).map((n) => [n?.id, n]))
  const wanted = named.length ? named : (nodes || []).filter((n) => SHAPE_STEPS[n?.type]).map((n) => n.id)
  const shapes = []
  wanted.forEach((id, index) => {
    const node = byId.get(id)
    if (!node || !SHAPE_STEPS[node.type]) return
    const [kind, key] = SHAPE_STEPS[node.type]
    const shape = node.data?.[key]
    const points = Array.isArray(shape?.points) ? shape.points.filter((p) => Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1]))).map((p) => [Number(p[0]), Number(p[1])]) : []
    if ((kind === 'zone' && points.length < 3) || (kind === 'line' && points.length !== 2)) return
    const name = String(shape?.name || '').split(/\s+/).filter(Boolean).join(' ').slice(0, 60) || (kind === 'zone' ? 'Zone' : 'Line')
    shapes.push({ id, type: node.type, kind, name, points, colour: SHAPE_COLOURS[index % SHAPE_COLOURS.length] })
  })
  const counts = ![false, 'false', 0, '0'].includes(step.data?.counts)
  return shapes.length ? { shapes, counts } : null
}

/** A shape step's count as the server writes it (draw_steps._count_text). */
function countText(type, output) {
  const out = output && typeof output === 'object' ? output : {}
  if (type === 'vision.line_counter') {
    if (!('in' in out) && !('out' in out)) return ''
    return `in ${shownValue(out.in || 0)} / out ${shownValue(out.out || 0)}`
  }
  const field = ['vision.object_removed', 'vision.left_behind'].includes(type) ? 'watched' : 'count'
  return out[field] === null || out[field] === undefined ? '' : shownValue(out[field])
}

/** The shapes to draw on a frame, each with its text ("Cars: in 0 / out 5" when the counts are written). */
export function frameShapes(plan, frame) {
  if (!plan) return []
  return plan.shapes.map((s) => {
    const number = plan.counts ? countText(s.type, frame?.steps?.[s.id]) : ''
    return { kind: s.kind, points: s.points, colour: s.colour, text: number ? `${s.name}: ${number}` : s.name }
  })
}
