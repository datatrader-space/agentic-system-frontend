// Custom code (frame) (action.frame_code, ADM-1448 Phase 3; backend frame_code.py, frame_code_examples.py): the
// examples the registry sends, and what choosing one writes into the step. Pure, no Vue.

// The keys an example fills (frame_code_examples.py: "its code, outputs, values, returns_detections and
// returns_image"). `detections` of an example is not one of them: it says which step to put before it.
export const EXAMPLE_KEYS = Object.freeze(['code', 'outputs', 'values', 'returns_detections', 'returns_image'])

/** The step's examples from the registry entry (wfNodeDefinitions `examples`). */
export function frameCodeExamples(def) {
  return (Array.isArray(def?.examples) ? def.examples : []).filter((e) => e && e.name && typeof e.code === 'string')
}

/** The values an example writes into the step, copied (the rows are edited later, never the registry's own). */
export function exampleValues(example) {
  const rows = (v) => (Array.isArray(v) ? v.map((r) => ({ ...r })) : [])
  return {
    code: String(example?.code ?? ''),
    outputs: rows(example?.outputs),
    values: rows(example?.values),
    returns_detections: !!example?.returns_detections,
    returns_image: !!example?.returns_image,
  }
}

/** True when choosing an example would replace code the person has (so the page asks first). */
export function exampleOverwrites(data) {
  return String(data?.code ?? '').trim() !== ''
}

/** The step's outputs as rows for the help ("<name>": each output you declared ...), in the registry's words. */
export function outputRows(def) {
  return Object.entries(def?.outputs || {}).map(([name, o]) => ({ name, kind: o?.kind || '', text: o?.description || '' }))
}
