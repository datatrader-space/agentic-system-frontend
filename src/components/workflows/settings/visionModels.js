// The models a workflow's vision steps may use (ADM-1351; ADM-1448 Phase 2): GET /api/workflow-graphs/<id>/vision-models/,
// read once per workflow and kept for the page's session. A failed read is not kept, so Retry asks again. The lists
// are the server's, each named by the optionsKey of the step field that offers it:
//   visionModels    Find objects: the person's Training Data project models and the ready models   (answer `models`)
//   classifyModels  Classify: image classification project models, then the models that see images
//   askModels       Ask a vision model: the models that see images (`llm:<id>`) and hosted vision models (`camera:<key>`)
//   readModels      Read text: the same as askModels
//   soundModels     Sounds heard: the hosted sound models (bare keys)
//   poseModels      Find keypoints: the hosted pose models (bare keys; none today)
//   exemplarModels  Find objects like this: the hosted models that find objects like examples (bare keys; ADM-843)
//   appearanceModels Same object across cameras, Find similar: the hosted appearance models (`camera:<key>`; ADM-1491)
//   depthModels     Depth: the hosted depth models (`camera:<key>`; ADM-1492)
// and `soundLabels`, the sounds a Sounds heard step may listen for (plain strings, not options).
// One read gives every list: a workflow with Classify and Find keypoints asks the server once.
import { reactive } from 'vue'
import api from '@/services/api'

// optionsKey -> the answer's key.
const LIST_KEYS = Object.freeze({
  visionModels: 'models', classifyModels: 'classifyModels', askModels: 'askModels', readModels: 'readModels',
  soundModels: 'soundModels', poseModels: 'poseModels', exemplarModels: 'exemplarModels', appearanceModels: 'appearanceModels', depthModels: 'depthModels',
})
/** The optionsKeys this module loads. */
export const MODEL_LIST_KEYS = Object.freeze(Object.keys(LIST_KEYS))

// What a step's model field says when its list is loaded and empty, in place of an empty select.
export const EMPTY_MODEL_LIST = Object.freeze({
  visionModels: 'No model can find objects yet. Train a model in Training Data first.',
  classifyModels: 'No model can classify yet. Train an image classification model in Training Data, or ask your admin to turn on a model that sees images.',
  askModels: 'No model that sees images is turned on. Your default model is used.',
  readModels: 'No model that sees images is turned on. Your default model is used.',
  soundModels: 'No sound model runs yet. The step waits until AADML runs one.',
  poseModels: 'No pose model runs yet. The step waits until AADML runs one.',
  exemplarModels: 'No model that finds objects like examples runs yet. The step waits until AADML runs one.',
  appearanceModels: 'No appearance model runs yet. The step waits until AADML runs one.',
  depthModels: 'No depth model runs yet. The step waits until AADML runs one.',
})

// graphId -> { loading, error, models, lists: { <optionsKey>: [...] } | null, soundLabels: [...], pending }
const byGraph = reactive({})

function entry(graphId) {
  const key = String(graphId)
  if (!byGraph[key]) byGraph[key] = { loading: false, error: '', models: null, lists: null, soundLabels: [], pending: null }
  return byGraph[key]
}

const options = (list) => (Array.isArray(list) ? list : [])
  .filter((m) => m && m.value !== undefined && m.value !== null && m.value !== '')

/** The reactive state of a workflow's model lists (it starts empty and not loading). */
export function visionModelsState(graphId) { return entry(graphId) }

/** Load a workflow's model lists unless they are loaded or loading. Never throws: a failure is in `error`. */
export function loadVisionModels(graphId, { force = false } = {}) {
  const e = entry(graphId)
  if ((e.models && !force) || e.pending) return e.pending || Promise.resolve(e.models)
  e.loading = true
  e.error = ''
  e.pending = api.getWorkflowVisionModels(graphId).then(({ data }) => {
    if (!data || !Array.isArray(data.models)) throw new Error('The server sent the model list in a shape this page does not read.')
    e.lists = Object.fromEntries(Object.entries(LIST_KEYS).map(([k, answer]) => [k, options(data[answer])]))
    e.soundLabels = (Array.isArray(data.soundLabels) ? data.soundLabels : []).filter((x) => typeof x === 'string' && x.trim())
    e.models = e.lists.visionModels
    return e.models
  }).catch((err) => {
    const d = err?.response?.data
    e.error = (d && (d.error || d.detail)) || (err?.response ? `The models could not be loaded (error ${err.response.status}).` : (err?.message && !/network/i.test(err.message) ? err.message : 'The models could not be loaded. Check your connection.'))
    return null
  }).finally(() => { e.loading = false; e.pending = null })
  return e.pending
}

/** A loaded list as the select's [value, label] pairs ([] until it is loaded). */
export function modelOptions(state, key) {
  return (state?.lists?.[key] || []).map((m) => [m.value, m.label || String(m.value)])
}

/** The sounds a Sounds heard step listens for, as saved: "glass breaking, scream" -> ['glass breaking', 'scream']. */
export function soundsPicked(text) {
  return [...new Set(String(text ?? '').split(',').map((x) => x.trim()).filter(Boolean))]
}
/** The `sounds` text with `label` ticked or not, in the order of `all` (the server's list); others typed earlier stay last. */
export function toggleSound(text, label, on, all = []) {
  const now = new Set(soundsPicked(text))
  if (on) now.add(label)
  else now.delete(label)
  const known = all.filter((x) => now.has(x))
  const other = [...now].filter((x) => !all.includes(x))
  return [...known, ...other].join(', ')
}

/** For tests: forget every list. */
export function resetVisionModels() { for (const k of Object.keys(byGraph)) delete byGraph[k] }
