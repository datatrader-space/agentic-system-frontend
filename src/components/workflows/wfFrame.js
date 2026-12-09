// A frame workflow (ADM-1351 phase 2, VISION_WORKFLOWS_PLAN.md §5.2): a workflow that starts with "Each camera frame"
// (`trigger.frame`). A stream in Training Data runs its published version on each frame, in memory; the server refuses
// a Run of it (409 `frame_trigger`) and refuses to start a stream with a version holding any step whose registry entry
// is not `frame_mode` (the builder reads it as `frameMode`). A Test of the draft stays possible: a photo stands in for
// the frame, as `{{trigger.image}}`.
//
// Pure, so the page, the picker and the node window read the same rules and they are tested without a DOM.
import { WF_PALETTE_ORDER, wfDef } from '@/config/wfNodeDefinitions'

export const FRAME_TRIGGER = 'trigger.frame'

/**
 * The camera trigger's note on the canvas: where the workflow runs, and that it is tested here. Run, Ctrl/⌘+Enter and
 * "Test up to here" open the builder's Run panel (WfRunPanel.vue, ADM-1517): a frame workflow has no run of its own.
 */
export const FRAME_RUN_NOTE = 'Runs on each frame of a camera stream in Training Data. Test it here: Run opens the Run panel.'

/** True when the workflow starts with "Each camera frame". */
export function isFrameWorkflow(nodes) {
  return (nodes || []).some((n) => n?.type === FRAME_TRIGGER)
}

/**
 * Why `type` cannot be added to a frame workflow, or '' when it can. A frame workflow has one trigger: the frame.
 * Any other step the registry does not mark `frameMode` is refused by the stream when it starts.
 */
export function frameRefusal(type) {
  const def = wfDef(type)
  if (!def) return ''
  if (def.trigger) return 'This workflow already starts on each camera frame.'
  if (!def.frameMode) return 'A stream cannot run this step on a camera frame.'
  return ''
}

/** The steps that may follow "Each camera frame", by their names, in the registry's order (enumerated, not a category).
 *  Only steps a person can add (the palette): a retired step (Condition, For-each, ADM-1413) still runs on a frame in
 *  an old workflow but is never offered, so the note does not name it. */
export function frameStepLabels() {
  return WF_PALETTE_ORDER.filter((t) => wfDef(t)?.frameMode && !wfDef(t).trigger).map((t) => wfDef(t).label)
}

/**
 * What a run of the draft asks for before it starts: the manual trigger's inputs ({ key, type, default, required }),
 * or, for a frame workflow, one photo under `image` (its trigger declares no inputs, but its steps read
 * {{trigger.image}}).
 */
export function runInputs(nodes) {
  const list = nodes || []
  if (isFrameWorkflow(list)) return [{ key: 'image', type: 'image', default: '' }]
  const manual = list.find((n) => n?.type === 'trigger.manual')
  return (Array.isArray(manual?.data?.inputs) ? manual.data.inputs : []).filter((i) => i && i.key)
}

/** True when a manual input is marked Required (ADM-1466): a run with it empty is refused before it starts. */
export const isRequiredInput = (input) => input?.required === true

const blank = (v) => v === undefined || v === null || (typeof v === 'string' && !v.trim())

/** True when a run must ask for its inputs first: a photo (it has no default), or a required input with no default. */
export function inputsNeedAsking(inputs) {
  return (inputs || []).some((i) => i.type === 'image' || (isRequiredInput(i) && blank(i.default)))
}

/** The keys of the required TEXT inputs whose value in `values` is empty, in order (a photo is checked on its own). */
export function emptyRequiredInputs(inputs, values) {
  return (inputs || []).filter((i) => i.type !== 'image' && isRequiredInput(i) && blank(values?.[i.key])).map((i) => i.key)
}
