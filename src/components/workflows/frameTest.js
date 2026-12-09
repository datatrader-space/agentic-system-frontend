import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)
// The run panel of a frame workflow (ADM-1448 Phase 4, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §3.4; backend
// agent/services/workflow_graph/preview.py and view_handlers/workflow_preview_views.py). Pure, so WfFrameTest.vue reads
// the same rules its tests check without a DOM.
//
// A test runs the DRAFT on screen (the builder sends the whole graph) through the same frame engine a stream runs, and
// answers each frame as { frame, t, error, step, objects, values, steps: { <node id>: output } }. A picture in a step's
// output is { kind: 'image', width, height, picture }: a data: URL for a photo or a webcam frame, an /api/ path for a
// test of a video or a camera (read with the session cookie, kept 30 minutes). A test raises no event and writes
// nothing ("test: events are not raised"); its model calls are charged to the person testing.

/** The three ways to test, in order (File: a photo or a video; Webcam: this browser's camera; Stream: a camera). */
export const TEST_TABS = [
  { id: 'file', label: 'File', icon: 'lucide:file-image' },
  { id: 'webcam', label: 'Webcam', icon: 'lucide:webcam' },
  { id: 'stream', label: 'Stream', icon: 'lucide:cctv' },
]
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime']
export const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov']
// The server's limits (preview.py FRAME_BYTES; streaming.py UPLOAD_BYTES, FPS_CHOICES): it checks again and says why.
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024
export const VIDEO_MAX_BYTES = 100 * 1024 * 1024
export const FPS_CHOICES = [1, 2]
export const NOT_RAISED = 'test: events are not raised'
// How often a test of a video or a camera is read while it runs.
export const POLL_MS = 1500
const ACTIVE = ['queued', 'running']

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
    return file.size > VIDEO_MAX_BYTES ? { kind: '', problem: 'A test video is at most 100 MB. Choose a shorter one.' } : { kind: 'video', problem: '' }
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

/** The frame's answer in a line: what was found, or why it failed. */
export function frameSummary(frame, titleOf = (id) => id) {
  if (!frame) return ''
  if (frame.error) return `${frame.step ? `${titleOf(frame.step)} failed` : 'Failed'}: ${frame.error}`
  const objects = frame.objects || []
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
  if (test.state === 'done') return `Done: ${test.frames || 0} frame${test.frames === 1 ? '' : 's'}${test.ended_because ? ` (${test.ended_because})` : ''}.`
  if (test.state === 'cancelled') return `Stopped after ${test.frames || 0} frame${test.frames === 1 ? '' : 's'}.`
  if (test.state === 'failed') return `The test failed${test.error ? `: ${test.error}` : '.'}`
  return test.state || ''
}
