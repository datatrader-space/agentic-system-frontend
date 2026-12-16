import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)
import { labelStep } from './runDrawing.js'
// The Run panel of a frame workflow (ADM-1448 Phase 4, ADM-1517; agentic-docs/WORKFLOW_BUILDER_LIVE_RUN_PANEL_PLAN.md,
// contract WORKFLOW_BUILDER_LIVE_RUN_CONTRACT.md; backend agent/services/workflow_graph/preview.py and
// view_handlers/workflow_preview_views.py). Pure, so WfRunPanel.vue reads the same rules its tests check without a DOM.
//
// A test runs the DRAFT on screen (the builder sends the whole graph) through the same frame engine a stream runs, and
// answers each frame as { frame, t, wall, objects, values, steps: { <node id>: output }, cost_usd }: a photo at once;
// a video, a camera and the webcam over the test's socket as each frame is answered. A picture in a step's output is
// { kind: 'image', width, height, picture }. A test raises no event and writes nothing but what the person saves
// (pause and draw); its model calls are charged to the person testing.

/** The four sources a test reads, in order. */
export const SOURCES = [
  { id: 'photo', label: 'Photo', icon: 'lucide:image' },
  { id: 'video', label: 'Video', icon: 'lucide:file-video' },
  { id: 'webcam', label: 'Webcam', icon: 'lucide:webcam' },
  { id: 'camera', label: 'Camera', icon: 'lucide:cctv' },
]
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime']
export const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov']
// The server's limits (contract §1): it checks again and says why.
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024
// A video goes to the Asset Library first, in parts straight to storage (ADM-1556): up to 20 GB.
export const VIDEO_MAX_BYTES = 20 * 1024 * 1024 * 1024
// A video's rates, and a live camera's or the webcam's (5 pre-selected, never forced, ADM-843 O4; at most 10 minutes,
// O1): the server's lists (GET preview/cameras/: video_fps, fps), these only when it sent none (src/live/streamChoices.js,
// ADM-1531). The picture size the models look at is chosen the same way (frame_sizes).
export { VIDEO_RATES, LIVE_RATES, LIVE_DEFAULT_RATE } from '@/live/streamChoices.js'
export const LIVE_MAX_SECONDS = 600
export const NOT_RAISED = 'test: events are not raised'
const ACTIVE = ['queued', 'running']

/** Whether a source plays live (a camera or the webcam): it has a rate, a time limit and the running cost. */
export const isLiveSource = (source) => source === 'camera' || source === 'webcam'

/** What a chosen file is: 'photo', 'video', or '' with the reason in `problem`. */
export function fileKind(file) {
  if (!file) return { kind: '', problem: 'Choose a photo or a video.' }
  const type = String(file.type || '').toLowerCase()
  const ext = String(file.name || '').split('.').pop().toLowerCase()
  if (PHOTO_TYPES.includes(type)) {
    return file.size > PHOTO_MAX_BYTES ? { kind: '', problem: 'A test photo is at most 2 MB. Choose a smaller one.' } : { kind: 'photo', problem: '' }
  }
  if (type.startsWith('video/') || VIDEO_EXTENSIONS.includes(ext)) {
    if (!VIDEO_EXTENSIONS.includes(ext) && !VIDEO_TYPES.includes(type)) return { kind: '', problem: 'Choose an MP4, WebM or MOV video.' }
    return file.size > VIDEO_MAX_BYTES ? { kind: '', problem: 'A video is at most 20 GB. Choose a smaller one.' } : { kind: 'video', problem: '' }
  }
  return { kind: '', problem: 'Choose a JPEG, PNG or WebP photo, or an MP4, WebM or MOV video.' }
}

/** Whether the draft listens (a Sounds heard step that is on): a test of a camera then asks the listening consent. */
export function draftListens(nodes) {
  return (nodes || []).some((n) => n?.type === 'vision.sounds' && n?.data?.disabled !== true)
}

/** Whether a test of a video or a camera is still running. */
export function testActive(test) { return !!test && ACTIVE.includes(test.state) }

/** The frames shown, by frame number, a newer copy of a frame replacing the older; never cut short. */
export function mergeFrames(list, incoming) {
  const by = new Map((list || []).map((f) => [Number(f.frame), f]))
  for (const f of incoming || []) if (f && Number.isFinite(Number(f.frame))) by.set(Number(f.frame), f)
  return [...by.values()].sort((a, b) => Number(a.frame) - Number(b.frame))
}

/** The highest frame number read so far (the poll's `after`), or null before any. */
export function lastFrame(list) {
  return list?.length ? Number(list[list.length - 1].frame) : null
}

/** A refusal of the server, in its words: { text, step, field, code, status }. `titleOf` names the step on the canvas. */
export function previewError(e, titleOf = (id) => id) {
  const status = e?.response?.status || 0
  const d = e?.response?.data || {}
  const step = d.step || ''
  let text = typeof d === 'object' ? (d.error || d.detail || '') : ''
  if (!text) {
    if (!e?.response) text = e?.message && !/^Request failed/.test(e.message) ? e.message : 'No answer from AADML. Check your connection, then try again.'
    else if (status === 402) text = 'Your balance cannot pay for this test. Add funds, then try again.'
    else if (status === 429) text = 'Too many tests at once. Wait a moment, then try again.'
    else text = `The test did not run (error ${status}). Try again.`
  }
  if (step) text = `${titleOf(step)}: ${text}`
  return { text, step, field: d.field || '', code: d.code || '', status }
}

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 })
/** The cost so far in words. */
export function costText(usd) {
  const n = Number(usd)
  return Number.isFinite(n) ? money.format(n) : money.format(0)
}

/** A time in the video, in words: "0:07.5". */
export function clockText(t) {
  const s = Math.max(0, Number(t) || 0)
  const m = Math.floor(s / 60)
  const rest = s - m * 60
  return `${m}:${rest < 10 ? '0' : ''}${rest.toFixed(rest % 1 ? 1 : 0)}`
}

function isPicture(v) { return !!v && typeof v === 'object' && v.kind === 'image' }

/** One value of a step's output as the panel shows it: { key, kind, text, picture }. */
export function shownValue(key, value) {
  if (isPicture(value)) return { key, kind: 'picture', picture: value.picture || '', width: value.width || null, height: value.height || null, text: value.picture ? '' : 'The picture is no longer kept.' }
  if (value === null || value === undefined || value === '') return { key, kind: 'empty', text: 'empty' }
  if (typeof value === 'number') return { key, kind: 'number', text: Number.isInteger(value) ? String(value) : String(Math.round(value * 1000) / 1000) }
  if (typeof value === 'boolean') return { key, kind: 'text', text: value ? 'yes' : 'no' }
  if (typeof value === 'string') return { key, kind: 'text', text: value }
  let json = ''
  try { json = JSON.stringify(value, null, 2) } catch { json = String(value) }
  const size = Array.isArray(value) ? value.length : (value && typeof value === 'object' ? Object.keys(value).length : 0)
  return { key, kind: 'json', text: json, summary: Array.isArray(value) ? `${size} item${size === 1 ? '' : 's'}` : `${size} field${size === 1 ? '' : 's'}` }
}

/**
 * Every step's output of one frame, in the canvas's order (the nodes as the builder holds them): [{ id, title, failed,
 * values: [shownValue] }]. A step that did not run on this frame is left out; the one that failed is marked.
 */
export function stepRows(frame, nodes, titleOf = (id) => id) {
  const steps = frame?.steps || {}
  const order = (nodes || []).map((n) => n.id)
  const ids = [...order.filter((id) => id in steps), ...Object.keys(steps).filter((id) => !order.includes(id))]
  const rows = ids.map((id) => {
    const out = steps[id]
    const values = out && typeof out === 'object' && !Array.isArray(out)
      ? Object.entries(out).map(([k, v]) => shownValue(k, v))
      : [shownValue('output', out)]
    return { id, title: titleOf(id), failed: !!frame?.error && frame?.step === id, values }
  })
  if (frame?.error && frame?.step && !(frame.step in steps)) rows.push({ id: frame.step, title: titleOf(frame.step), failed: true, values: [] })
  return rows
}

/**
 * The canvas's state of each step on one tested frame (ADM-1517, owner 2026-12-11: "which node running, wires data
 * traveling ... like in the workflow builder"), in the shape a run's node states have (useWorkflowRun `nodeStates`):
 * a step with an answer on the frame `succeeded`, the step the frame failed at `failed` with its error, and on a frame
 * that went through, a step with no answer `skipped` (a branch not taken). After a failure the steps not reached stay
 * unmarked. No frame: no states.
 */
export function frameStepStates(frame, nodeIds = []) {
  if (!frame) return {}
  const steps = frame.steps || {}
  const out = {}
  for (const id of Object.keys(steps)) out[id] = { status: 'succeeded' }
  if (frame.error && frame.step) out[frame.step] = { status: 'failed', error: String(frame.error) }
  if (!frame.error) for (const id of nodeIds || []) if (!(id in out)) out[id] = { status: 'skipped' }
  return out
}

/** The frame's answer in a line: what was found, or why it failed. */
export function frameSummary(frame, titleOf = (id) => id, objectsOf = (f) => f.objects || []) {
  if (!frame) return ''
  if (frame.error) return `${frame.step ? `${titleOf(frame.step)} failed` : 'Failed'}: ${frame.error}`
  // The objects of the step chosen in "Show results of" (the boxes drawn), not always the workflow's output: a photo's
  // Steady detections finds nothing while its Find objects step found 4 people (live check, 2026-12-09).
  const objects = objectsOf(frame) || []
  if (!objects.length) return 'Nothing found.'
  const counts = {}
  for (const o of objects) counts[o.class || 'object'] = (counts[o.class || 'object'] || 0) + 1
  return Object.entries(counts).map(([c, n]) => `${n} ${c}`).join(', ')
}

/** Where a test stands, in words, for the live region. */
export function testStateText(test) {
  if (!test) return ''
  if (test.state === 'queued') return 'Waiting for the test to start…'
  if (test.state === 'running') return `Testing: ${test.frames || 0} frame${test.frames === 1 ? '' : 's'} so far…`
  if (test.state === 'done') return `Done: ${test.frames || 0} frame${test.frames === 1 ? '' : 's'}.`
  if (test.state === 'cancelled') return `Stopped after ${test.frames || 0} frame${test.frames === 1 ? '' : 's'}.`
  if (test.state === 'failed') return `The test failed${test.error ? `: ${test.error}` : '.'}`
  return test.state || ''
}

/**
 * The window over which a live test's answered rate is measured: 15 s, so a slow model (OWLv2 at 0.3 a second on a
 * small GPU, live 2026-12-10) still has the two answers a rate needs.
 */
export const RATE_WINDOW_MS = 15000

/**
 * Frames answered a second over the last RATE_WINDOW_MS, from the moments the answers came (epoch ms): null until
 * two answers 1 s apart are known, so the first answer does not read as a rate.
 */
export function answeredRate(times, now = Date.now(), windowMs = RATE_WINDOW_MS) {
  const recent = (times || []).filter((t) => now - t <= windowMs)
  if (recent.length < 2) return null
  const span = (now - recent[0]) / 1000
  if (span < 1) return null
  return (recent.length - 1) / span
}

/**
 * A live test's real rate in words (ADM-1517, live 2026-12-10: 5 a second chosen, 0.45 answered, and nothing said so).
 * At or near the chosen rate: just the rate; below it: how far, and that the model and the connection set the pace
 * (the upload from the person's PC can take longer than the model).
 */
export function liveRateText(rate, chosen) {
  if (rate == null || !Number.isFinite(rate)) return ''
  const shown = rate >= 10 ? String(Math.round(rate)) : rate.toFixed(1).replace(/\.0$/, '')
  if (!chosen || rate >= chosen * 0.9) return `${shown} frame${shown === '1' ? '' : 's'} a second answered`
  return `${shown} of ${chosen} frames a second answered: as fast as the model and the connection allow`
}

// ── ADM-1517: the Run panel's player, step picker, rate and pause and draw ──

/**
 * A frame as the player's timeline takes it ({ type: 'frame', wall, ... }), on the clock its picture plays:
 *   video  its time in the video (t), matched against the player's currentTime;
 *   camera the moment the server read it (wall, epoch s) against the live video's delay;
 *   webcam the moment this browser sent it (sent_at, epoch ms), its own clock;
 *   photo  0 (one picture).
 * Null when the frame does not say its moment.
 */
export function timelineFrame(frame, source) {
  if (!frame || typeof frame !== 'object') return null
  let wall = null
  if (source === 'video') wall = Number.isFinite(Number(frame.t)) ? Number(frame.t) : null
  else if (source === 'camera') wall = Number.isFinite(frame.wall) ? frame.wall : null
  else if (source === 'webcam') wall = Number.isFinite(Number(frame.sent_at)) ? Number(frame.sent_at) / 1000 : null
  else if (source === 'photo') wall = 0
  if (wall === null) return null
  // A webcam frame's moment is this browser's own clock: no server clock to correct by (`sent` is left out).
  const { sent, ...rest } = frame
  return source === 'camera' ? { ...rest, sent, type: 'frame', wall } : { ...rest, type: 'frame', wall }
}

// The steps that find or track objects (their output is drawn on the picture).
// Speed and direction and the zone steps hand their objects on with their own fields (speed, time in zone): owner
// 2026-12-16, the boxes say the speed.
export const FINDING_TYPES = ['vision.model', 'vision.find_like', 'vision.keypoints', 'vision.faces', 'vision.track', 'vision.filter', 'vision.stabilize',
  'vision.speed', 'vision.zone', 'vision.time_in_zone']
const ZONE_FILTERS = ['vision.zone', 'vision.time_in_zone']
const on = (n) => n?.data?.disabled !== true

/** The steps whose results may be shown on the picture, in the canvas's order: [{ id, type }]. */
export function findingSteps(nodes) {
  return (nodes || []).filter((n) => FINDING_TYPES.includes(n?.type) && on(n))
}

/** "Show results of": the objects the workflow's Draw labels step labels (the boxes say what the workflow says), else
 * the last step that finds or tracks objects, else '' (the Outputs step's objects). */
export function defaultShownStep(nodes) {
  const list = findingSteps(nodes)
  const label = labelStep(nodes)
  if (label?.source && list.some((n) => n.id === label.source)) return label.source
  // A zone step keeps only the objects inside its zone: chosen by the person, never by default.
  const whole = list.filter((n) => !ZONE_FILTERS.includes(n.type))
  return whole.length ? whole[whole.length - 1].id : ''
}

// The steps that make a picture (a blur, a crop, a drawing): "Show results of" may show that picture instead of the boxes.
export const PICTURE_TYPES = ['vision.blur', 'vision.crop', 'vision.draw', 'vision.draw_masks', 'vision.draw_labels', 'vision.draw_shapes',
  'vision.draw_keypoints', 'vision.write_text', 'vision.heatmap']
export const pictureSteps = (nodes) => (nodes || []).filter((n) => PICTURE_TYPES.includes(n?.type) && on(n))

/** The Find objects like this steps (a drawn box becomes their example), the zone steps and the line steps. */
export const findLikeSteps = (nodes) => (nodes || []).filter((n) => n?.type === 'vision.find_like' && on(n))
export const zoneSteps = (nodes) => (nodes || []).filter((n) => ['vision.zone', 'vision.time_in_zone'].includes(n?.type) && on(n))
export const lineSteps = (nodes) => (nodes || []).filter((n) => n?.type === 'vision.line_counter' && on(n))
/** The Speed and direction steps, whose road area (four corners) is drawn on the paused frame (ADM-1490). */
export const speedSteps = (nodes) => (nodes || []).filter((n) => n?.type === 'vision.speed' && on(n))

const fraction = (v, size) => (size > 0 ? v / size : v)
/** A step's detections ({ kind: 'detections', size: [w, h], items } in pixels) as objects with fractions. */
export function detectionObjects(value) {
  if (!value || typeof value !== 'object' || value.kind !== 'detections' || !Array.isArray(value.items)) return null
  const [w, h] = Array.isArray(value.size) ? value.size.map(Number) : [0, 0]
  return value.items.filter((o) => o && typeof o === 'object').map((o) => {
    const out = { ...o }
    if (Array.isArray(o.box) && o.box.length === 4) out.box = [fraction(o.box[0], w), fraction(o.box[1], h), fraction(o.box[2], w), fraction(o.box[3], h)]
    if (Array.isArray(o.keypoints)) out.keypoints = o.keypoints.map((p) => (Array.isArray(p) ? [fraction(p[0], w), fraction(p[1], h), p[2]] : p))
    return out
  })
}

/** The objects drawn of a frame for the chosen step ('' = the Outputs step's `objects`); [] when it found none. */
export function stepObjects(frame, stepId) {
  if (!frame) return []
  if (!stepId) return Array.isArray(frame.objects) ? frame.objects : []
  const out = frame.steps?.[stepId]
  if (!out || typeof out !== 'object') return []
  const direct = detectionObjects(out)
  if (direct) return direct
  for (const value of Object.values(out)) {
    const found = detectionObjects(value)
    if (found) return found
  }
  return []
}

/** A picture the chosen step made on this frame (a blur, a crop, a drawing): { picture, width, height } or null. */
export function stepPicture(frame, stepId) {
  const out = stepId ? frame?.steps?.[stepId] : null
  if (!out || typeof out !== 'object') return null
  const values = out.kind === 'image' ? [out] : Object.values(out)
  const pic = values.find((v) => v && typeof v === 'object' && v.kind === 'image' && v.picture)
  return pic ? { picture: pic.picture, width: pic.width || null, height: pic.height || null } : null
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
/**
 * What an hour costs at `fps`, from the workflow's frame price (GET stream-workflows/<id>/cost/): its `live_rates`
 * (the server's own hourly price for 2, 5 and 10 a second), else the frame price x fps x 3600. Null when unknown.
 */
export function hourlyUsd(cost, fps) {
  if (!cost || typeof cost !== 'object') return null
  const rate = (Array.isArray(cost.live_rates) ? cost.live_rates : []).find((r) => Number(r?.fps) === Number(fps))
  const hour = Number(rate?.hour_usd)
  if (Number.isFinite(hour)) return hour
  const frame = Number(cost.floor_usd)
  return Number.isFinite(frame) ? frame * Number(fps) * 3600 : null
}
/** "at least $1.80 an hour" for the rate picker, or '' when the price is not known. */
export function hourlyText(cost, fps) {
  const hour = hourlyUsd(cost, fps)
  return hour === null ? '' : `at least ${usd.format(hour)} an hour`
}

/** Why a test ended, in words. A whole-video analysis (`whole`) that reached its last frame analysed the whole video. */
export function endedText(body) {
  const why = body?.ended_because || ''
  if (body?.state === 'failed') return body.error ? `The test failed: ${body.error}` : 'The test failed.'
  if (why === 'cap') return body?.whole ? 'The whole video was analysed.' : 'The test reached its time limit and ended.'
  if (why === 'balance') return 'The test ended: your balance cannot pay for more frames.'
  if (why === 'left') return 'The test ended when the panel was left.'
  if (why === 'stopped' || body?.state === 'cancelled') return 'Stopped.'
  if (why === 'failures') return 'The test ended: too many frames failed in a row.'
  return 'The test ended.'
}

/** Minutes and seconds left of a live test, from its end time ("9:41 left"), or ''. */
export function timeLeftText(endsAt, now = Date.now()) {
  const end = Date.parse(endsAt || '')
  if (!Number.isFinite(end)) return ''
  const left = Math.max(0, Math.round((end - now) / 1000))
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`
}

/** The frame's JSON as the viewer shows and downloads it (pictures inline as data: URLs are shortened). */
export function frameJson(frame) {
  if (!frame) return ''
  const { type, ...rest } = frame
  void type
  return JSON.stringify(rest, (key, value) => (typeof value === 'string' && value.startsWith('data:') ? `${value.slice(0, 32)}… (a picture)` : value), 2)
}

/** A file name for a frame's JSON download. */
export function frameFileName(frame, name = 'workflow') {
  const slug = String(name || 'workflow').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'workflow'
  return `${slug}-frame-${Number.isFinite(Number(frame?.frame)) ? Number(frame.frame) + 1 : 'x'}.json`
}

/** The socket path of a test or a webcam session (contract §3); '' for anything else, so no other address is opened. */
export function testSocketPath(graphId, id) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  const session = /^[0-9a-f]{32}$/i
  if (!uuid.test(String(graphId)) || !(uuid.test(String(id)) || session.test(String(id)))) return ''
  return `/ws/workflow-graphs/${graphId}/tests/${id}/`
}
