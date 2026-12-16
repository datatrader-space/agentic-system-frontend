// Workflow Builder — pure node-presentation logic, unit-testable: no DOM, no Vue. Derives a node's config preview,
// configured-ness, visual state, colour and accessible name from its type, its data and its RUN STATE.
//
// The run state is never read from the node's data (D1 rule 1): the caller passes the status from useWorkflowRun's
// `nodeStates`, in the engine's own words (contract C2), and whether validation marked the node invalid.
import { WF_CATEGORIES, wfCategory, wfDef } from '../config/wfNodeDefinitions'
import { scheduleConfigured, scheduleSummary } from '../components/workflows/wfSchedule'
import { presetConfigured } from '../components/workflows/agentPresets'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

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
  // A camera event's camera and event name are both optional (blank = any camera of the workspace, any event; plan
  // §10.4, ADM-1448): the trigger is ready as it is dropped.
  'trigger.training.stream_event': () => true,
  // A built-in agent step (ADM-1471) runs its built-in agent: it needs its task and its project instead. An AI Agent
  // is a saved agent (agent_id) or built here (agent_source "here": its model and instructions on the step).
  'agent.run': (d) => (d.preset ? presetConfigured(d) : !!((d.agent_source === 'here' || d.agent_id) && (d.prompt || '').trim())),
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
  // A camera's program (ADM-1448, plan §10.3, §10.4): the detections each step works on, its zone or line drawn (3 or
  // more points, or 2), and what each event-workflow step needs.
  'vision.motion': (d) => isSet(d.image) && (!d.zone || shapeDrawn(d.zone, 3)),
  'vision.track': (d) => isSet(d.detections),
  'vision.zone': (d) => isSet(d.detections) && shapeDrawn(d.zone, 3),
  'vision.time_in_zone': (d) => isSet(d.detections) && shapeDrawn(d.zone, 3),
  'vision.line_counter': (d) => isSet(d.detections) && shapeDrawn(d.line, 2, 2),
  'vision.count': (d) => isSet(d.detections),
  'logic.stays': (d) => Number(d.seconds) > 0 && Array.isArray(d.condition?.filters) && d.condition.filters.some((f) => isSet(f?.left)),
  'logic.only_every': (d) => Number(d.seconds) > 0 && (!d.per_track || isSet(d.detections)),
  'logic.schedule_window': (d) => Array.isArray(d.days) && d.days.length > 0 && isSet(d.start) && isSet(d.end) && d.start !== d.end,
  'vision.event': (d) => isSet(d.name),
  'output.frame': (d) => isSet(d.picture) || isSet(d.detections),
  'action.alert': (d) => (d.who === 'members' ? /\d/.test(String(d.members ?? '')) : ['managers', 'everyone', 'me'].includes(d.who)),
  'action.camera_device': (d) => isSet(d.endpoint),
  // ADM-1448 Phase 2 (plan §11.2). A model step needs its picture (and a model where there is no default: Classify,
  // Find keypoints); Classify by a vision model needs two classes or more, a project model none. A drawing needs what
  // it draws; Object removed its zone; Left behind's zone is optional (the whole frame); Record clip its event.
  'vision.classify': (d) => isSet(d.image) && isSet(d.model) && (String(d.model).startsWith('project:') || listItems(d.classes).length >= 2),
  'vision.ask': (d) => isSet(d.image) && isSet(d.prompt) && (d.answer !== 'class' || listItems(d.classes).length >= 2),
  'vision.read_text': (d) => isSet(d.image),
  'vision.read_codes': (d) => isSet(d.image),
  'vision.faces': (d) => isSet(d.image),
  'vision.sounds': () => true,
  'vision.keypoints': (d) => isSet(d.image) && isSet(d.model),
  'vision.find_like': (d) => isSet(d.image) && isSet(d.model) && Array.isArray(d.examples) && d.examples.length > 0,
  'vision.draw_masks': (d) => isSet(d.detections),
  'vision.draw_labels': (d) => isSet(d.detections) && isSet(d.text),
  'vision.draw_shapes': (d) => isSet(d.image),
  'vision.draw_keypoints': (d) => isSet(d.detections),
  'vision.write_text': (d) => isSet(d.image) && isSet(d.text),
  'vision.blur': (d) => isSet(d.detections),
  'vision.object_removed': (d) => isSet(d.detections) && shapeDrawn(d.zone, 3),
  'vision.left_behind': (d) => isSet(d.detections) && (!d.zone || shapeDrawn(d.zone, 3)),
  'action.record_clip': (d) => isSet(d.event),
  // ADM-1448 Phase 3: Custom code (frame) needs its code and the picture it is given.
  'action.frame_code': (d) => isSet(d.code) && isSet(d.image),
  // ADM-1490 (Phase 1): the tracked objects each works on; Action recognition two actions or more; Aggregate a value
  // with its name and what it totals.
  'vision.action': (d) => isSet(d.detections) && listItems(d.actions).length >= 2,
  // A road area once started (ADM-1490) needs its four corners and its real width and length, as the server checks.
  'vision.speed': (d) => isSet(d.detections) && (!roadStarted(d.road) || (shapeDrawn(d.road, 4, 4) && Number(d.road_width) > 0 && Number(d.road_length) > 0)),
  'vision.heatmap': (d) => isSet(d.detections),
  'vision.stabilize': (d) => isSet(d.detections),
  'logic.aggregate': (d) => Array.isArray(d.values) && d.values.length > 0 && d.values.every((v) => isSet(v?.name) && isSet(v?.value)),
  // ADM-1491 (Phase 2).
  'vision.distance': (d) => isSet(d.detections) && isSet(d.from_classes),
  'vision.overlap': (d) => isSet(d.detections) && isSet(d.classes) && isSet(d.with_classes),
  'vision.ppe': (d) => isSet(d.detections) && isSet(d.required),
  'vision.tampering': (d) => isSet(d.image),
  'vision.behaviour': (d) => isSet(d.detections),
  'vision.reid': (d) => isSet(d.detections) && isSet(d.model),
  'vision.content_safety': (d) => isSet(d.image),
  // ADM-1492 (Phase 3).
  'vision.inspect': (d) => isSet(d.detections) && isSet(d.model),
  'vision.slice': (d) => isSet(d.image) && isSet(d.model),
  'vision.find_similar': (d) => isSet(d.model) && (listItems(d.words).length > 0 || isSet(d.example)),
  'vision.attributes': (d) => isSet(d.detections) && (!Array.isArray(d.attributes) || d.attributes.length === 0 || isSet(d.model)),
  'vision.depth': (d) => isSet(d.image) && isSet(d.model),
  'vision.evidence': (d) => isSet(d.image),
  'vision.measure': (d) => isSet(d.detections) && (d.scale === 'reference' ? isSet(d.reference_class) && Number(d.reference_cm) > 0 : Number(d.metres_across) > 0),
  'vision.feeding': (d) => isSet(d.detections) && shapeDrawn(d.zone, 3),
  'vision.scene_change': (d) => isSet(d.image),
  'vision.consensus': (d) => Array.isArray(d.sources) && d.sources.filter((s) => isSet(s?.detections)).length >= 2,
  'vision.rows': (d) => isSet(d.detections),
  'vision.gaze': (d) => isSet(d.detections) && (!d.zone || shapeDrawn(d.zone, 3)),
  // ADM-1493 (Phase 4).
  'vision.enhance': (d) => isSet(d.image),
  'vision.floor_map': (d) => isSet(d.detections) && Array.isArray(d.points) && d.points.length === 4 && d.points.every((p) => ['x', 'y', 'map_x', 'map_y'].every((k) => isSet(p?.[k]))),
  'vision.geo': (d) => isSet(d.detections) && (d.source !== 'corners' || ['north', 'south', 'east', 'west'].every((k) => isSet(d[k]))),
  'logic.only_changed': (d) => isSet(d.value),
  'logic.rate_limit': (d) => Number(d.times) > 0 && Number(d.seconds) > 0,
  'action.mqtt': (d) => isSet(d.host) && isSet(d.topic),
  'action.modbus': (d) => isSet(d.host) && isSet(d.address),
  'action.opcua': (d) => String(d.url ?? '').trim().startsWith('opc.tcp://') && isSet(d.node),
  'action.ptz_follow': (d) => isSet(d.detections) && isSet(d.ptz_url),
  'action.sensor_save': (d) => isSet(d.sensor) && isSet(d.value),
  'data.sensor': (d) => isSet(d.sensor),
  'action.report': (d) => isSet(d.table) && isSet(d.to),
  // Data (ADM-1363): a table, or a connection and what it reads (the server's check says the rest on Validate).
  'data.table': (d) => isSet(d.table),
  'trigger.table': (d) => isSet(d.table),
  'data.sql': (d) => isSet(d.connection) && (d.operation === 'query' ? isSet(d.query) : isSet(d.table)),
  'data.mongo': (d) => isSet(d.connection) && isSet(d.collection),
  'data.redis': (d) => isSet(d.connection) && (d.operation === 'scan' || isSet(d.key)),
  'trigger.database': (d) => isSet(d.connection) && isSet(d.table) && isSet(d.cursor_column),
}

const isSet = (v) => v !== null && v !== undefined && String(v).trim() !== ''
// A step's drawn zone or line: at least `least` points (and at most `most`).
const shapeDrawn = (shape, least, most = 50) => {
  const n = Array.isArray(shape?.points) ? shape.points.length : 0
  return n >= least && n <= most
}
// Speed and direction's road area is in use once it is anything but empty, as the server reads it.
const roadStarted = (road) => road !== null && road !== undefined && road !== '' && !(typeof road === 'object' && !Object.keys(road).length)

// The items of a comma-separated setting ("full, half, empty").
const listItems = (v) => String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean)
// What Read text reads, in a word or two for the card (the registry's labels are long sentences).
const READ_KINDS = { text: 'text', plate: 'number plates', badge: 'badge numbers' }

// Custom code (frame) on its card: "Python code · missing, people · objects · picture" (its declared outputs, then what
// else it returns); nothing while there is no code, so the card says "Needs setup".
function frameCodePreview(d) {
  if (!isSet(d.code)) return ''
  const outs = (Array.isArray(d.outputs) ? d.outputs : []).map((o) => String(o?.name ?? '').trim()).filter(Boolean)
  return ['Python code', outs.join(', '), d.returns_detections ? 'objects' : '', d.returns_image ? 'picture' : '']
    .filter(Boolean).join(' · ')
}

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
      const name = String(d.event_name ?? '').trim()
      return [d.source_name || (d.source ? `camera ${d.source}` : 'any camera'), name ? `"${name}"` : 'any event'].join(' · ')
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
    if (type === 'action.script') return d.script_id ? 'saved script' : (String(d.code ?? '').trim() ? 'Python code' : '')
    if (type === 'action.channel') return [d.kind, d.slack_channel || d.url].filter(Boolean).join(' · ')
    if (type === 'logic.condition') {
      const rules = conditionRules(d)
      if (!rules.length) return d.expression || ''
      const join = String(d.join || 'AND').toUpperCase() === 'OR' ? ' or ' : ' and '
      return rules.map((r) => `${r.field} ${r.operator || '='} ${r.value ?? ''}`.trim()).join(join)
    }
    if (type === 'logic.delay') return d.seconds != null ? `wait ${d.seconds}s` : ''
    if (type === 'logic.foreach') return d.items_template || (Array.isArray(d.items) ? `${d.items.length} items` : '')
    if (type === 'action.subworkflow') return d.graph_name || (d.graph_id ? 'a workflow' : '')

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
    if (type === 'vision.zone' || type === 'vision.time_in_zone') {
      const zone = String(d.zone?.name ?? '').trim()
      const extra = type === 'vision.time_in_zone' ? (Number(d.min_seconds) > 0 ? `at least ${d.min_seconds}s` : '') : optionLabel(type, 'keep', d.keep || 'inside')
      return [zone ? `in ${zone}` : '', extra].filter(Boolean).join(' · ')
    }
    if (type === 'vision.line_counter') return String(d.line?.name ?? '').trim() ? `across ${String(d.line.name).trim()}` : ''
    if (type === 'vision.motion') {
      return [optionLabel(type, 'sensitivity', d.sensitivity || 'medium'), String(d.zone?.name ?? '').trim() ? `in ${String(d.zone.name).trim()}` : 'whole picture']
        .filter(Boolean).join(' · ')
    }
    if (type === 'vision.count') return isSet(d.classes) ? `count ${String(d.classes).trim()}` : 'every class'
    if (type === 'vision.track') return Number(d.max_gap_seconds) > 0 ? `forget after ${d.max_gap_seconds}s` : ''
    if (type === 'logic.stays') return `${d.mode === 'absent' ? 'absent' : 'stays'} ${Number(d.seconds) || 0}s`
    if (type === 'logic.only_every') return `once every ${Number(d.seconds) || 0}s${d.per_track ? ' per object' : ''}`
    if (type === 'logic.schedule_window') return isSet(d.start) && isSet(d.end) ? `${d.start}–${d.end}${isSet(d.tz) ? ` ${d.tz}` : ''}` : ''
    if (type === 'vision.event') return isSet(d.name) ? `"${String(d.name).trim()}"` : ''
    if (type === 'action.alert') {
      const named = d.who === 'members' ? String(d.members ?? '').split(',').filter((x) => x.trim()).length : 0
      const who = d.who === 'members' ? `${named} ${named === 1 ? 'person' : 'people'}` : optionLabel(type, 'who', d.who || 'managers')
      return [who, d.critical ? 'critical' : ''].filter(Boolean).join(' · ')
    }
    if (type === 'action.camera_device') return isSet(d.endpoint) ? `device #${d.endpoint}` : ''
    if (type === 'vision.classify') return listItems(d.classes).length ? `one of ${listItems(d.classes).join(', ')}` : ''
    if (type === 'vision.ask') return optionLabel(type, 'answer', d.answer || 'yes_no')
    if (type === 'vision.read_text') return `read ${READ_KINDS[d.kind] || READ_KINDS.text}`
    if (type === 'vision.read_codes') return isSet(d.formats) ? String(d.formats).trim() : 'every code'
    if (type === 'vision.sounds') return isSet(d.sounds) ? String(d.sounds).trim() : 'every sound'
    if (type === 'vision.draw_labels') return isSet(d.text) ? String(d.text).trim() : ''
    if (type === 'vision.write_text') return optionLabel(type, 'position', d.position || 'top_left')
    if (type === 'vision.blur') return isSet(d.classes) ? `blur ${String(d.classes).trim()}` : 'every object'
    if (type === 'vision.object_removed') {
      const zone = String(d.zone?.name ?? '').trim()
      return [zone ? `from ${zone}` : '', Number(d.gone_seconds) > 0 ? `gone ${d.gone_seconds}s` : ''].filter(Boolean).join(' · ')
    }
    if (type === 'vision.left_behind') {
      const zone = String(d.zone?.name ?? '').trim()
      return [d.zone && zone ? `in ${zone}` : 'whole picture', Number(d.stay_seconds) > 0 ? `alone ${d.stay_seconds}s` : ''].filter(Boolean).join(' · ')
    }
    if (type === 'action.frame_code') return frameCodePreview(d)
    if (type === 'vision.action') return isSet(d.alert_on) ? `alert on ${String(d.alert_on).trim()}` : (isSet(d.actions) ? String(d.actions).trim() : '')
    if (type === 'vision.speed') {
      const unit = roadStarted(d.road) ? 'km/h · road area' : Number(d.metres_across) > 0 ? 'km/h' : '%/s'
      return [unit, Number(d.too_fast) > 0 ? `too fast > ${d.too_fast}` : '', isSet(d.direction) ? `right way ${d.direction}°` : '']
        .filter(Boolean).join(' · ')
    }
    if (type === 'vision.heatmap') return optionLabel(type, 'show', d.show || 'both')
    if (type === 'vision.stabilize') return `seen ${Number(d.appear_frames) || 3} frames · hold ${Number(d.hold_seconds ?? 1)}s`
    if (type === 'vision.distance') {
      const to = isSet(d.to_classes) ? String(d.to_classes).trim() : String(d.from_classes ?? '').trim()
      return [`${String(d.from_classes ?? '').trim()} to ${to}`, Number(d.too_close) > 0 ? `too close < ${d.too_close}${Number(d.metres_across) > 0 ? ' m' : '%'}` : '']
        .filter(Boolean).join(' · ')
    }
    if (type === 'vision.overlap') return `${String(d.classes ?? '').trim()} ${optionLabel(type, 'mode', d.mode || 'inside').split(' (')[0].toLowerCase()} ${String(d.with_classes ?? '').trim()}`
    if (type === 'vision.ppe') return isSet(d.required) ? `must wear ${String(d.required).trim()}` : ''
    if (type === 'vision.tampering') return `wrong for ${Number(d.seconds) || 10}s`
    if (type === 'vision.behaviour') return `learn ${Number(d.learn_minutes) || 10} min · still ${Number(d.still_seconds) || 60}s`
    if (type === 'vision.reid') return isSet(d.classes) ? `follow ${String(d.classes).trim()}` : 'follow person'
    if (type === 'vision.content_safety') return isSet(d.categories) ? String(d.categories).trim() : 'nudity, violence, weapon …'
    if (type === 'vision.inspect') return isSet(d.find) ? `find ${String(d.find).trim()}` : (isSet(d.classes) ? `each ${String(d.classes).trim()}` : 'each object')
    if (type === 'vision.slice') return `${Number(d.tiles) || 3}×${Number(d.tiles) || 3} tiles${isSet(d.find) ? ` · ${String(d.find).trim()}` : ''}`
    if (type === 'vision.find_similar') return isSet(d.words) ? `like ${String(d.words).trim()}` : 'like the example'
    if (type === 'vision.attributes') {
      const names = (Array.isArray(d.attributes) ? d.attributes : []).map((a) => String(a?.name ?? '').trim()).filter(Boolean)
      return ['colour', ...names].join(', ')
    }
    if (type === 'vision.depth') return 'near 0 · far 1'
    if (type === 'vision.evidence') return `keep at most every ${Number(d.every_seconds) || 60}s`
    if (type === 'vision.measure') {
      const scale = d.scale === 'reference' ? `by ${String(d.reference_class ?? '').trim() || 'reference'}` : (Number(d.metres_across) > 0 ? `${d.metres_across} m across` : '')
      return [scale, Number(d.weight_a) > 0 ? 'weight' : ''].filter(Boolean).join(' · ')
    }
    if (type === 'vision.feeding') return `stop at ${Number(d.stop_at ?? 5)} uneaten`
    if (type === 'vision.scene_change') return `sensitivity ${Number(d.sensitivity ?? 0.5)}`
    if (type === 'vision.consensus') return optionLabel(type, 'mode', d.mode || 'most')
    if (type === 'vision.rows') return `rows ${d.direction === 'horizontal' ? 'across' : 'up and down'}`
    if (type === 'vision.gaze') return String(d.zone?.name ?? '').trim() ? `looking at ${String(d.zone.name).trim()}` : 'head direction'
    if (type === 'vision.enhance') return d.preset && d.preset !== 'none' ? optionLabel(type, 'preset', d.preset).split(' (')[0] : 'fix-up'
    if (type === 'vision.floor_map') return 'to the plan, in metres'
    if (type === 'vision.geo') return d.source === 'corners' ? 'from its corners' : 'from its GPS'
    if (type === 'logic.only_changed') return Number(d.by_at_least) > 0 ? `changed by ${d.by_at_least}` : 'on any change'
    if (type === 'logic.rate_limit') return `at most ${Number(d.times) || 1} in ${Number(d.seconds) || 60}s`
    if (type === 'action.mqtt') return isSet(d.topic) ? `to ${String(d.topic).trim()}` : ''
    if (type === 'action.opcua') return isSet(d.node) ? String(d.node).trim() : ''
    if (type === 'action.modbus') return isSet(d.address) ? `${d.kind || 'coil'} ${d.address}` : ''
    if (type === 'action.ptz_follow') return isSet(d.classes) ? `follow ${String(d.classes).trim()}` : 'follow'
    if (type === 'action.sensor_save' || type === 'data.sensor') return isSet(d.sensor) ? String(d.sensor).trim() : ''
    if (type === 'action.report') return `the last ${Number(d.days) || 7} days`
    if (type === 'logic.aggregate') {
      const names = (Array.isArray(d.values) ? d.values : []).map((v) => String(v?.name ?? '').trim()).filter(Boolean)
      return [optionLabel(type, 'window', d.window || 'hour'), names.join(', ')].filter(Boolean).join(' · ')
    }
    if (type === 'action.record_clip') return `${Number(d.before_seconds) || 0}s before · ${Number(d.after_seconds) || 0}s after`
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
