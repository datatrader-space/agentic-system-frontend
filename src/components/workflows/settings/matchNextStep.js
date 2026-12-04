// "Match the next step" (ADM-1470): an Agent step whose output feeds a Tool step answers with exactly the inputs that
// tool takes. The button sets the step's Output to Typed fields and fills the fields from the tool's inputs
// (settings/toolInputs.js: name, type, required, allowed values, description), so the run checks the agent's answer
// against them and the Tool step can link each input to the field of the same name (Fill from previous step).
//
//   const match = useMatchNextStep(editor)
//   match.nextTools.value      // [{ node, tool, label, state }] the Tool steps right after this one
//   await match.apply(item)    // { ok, added, updated } or { ok: false, error }
import { computed, watch } from 'vue'
import { loadToolInputs, outputFieldsFor, toolInputsState } from './toolInputs'

/**
 * The output fields after matching: the tool's inputs first (a field of the same name takes the input's type,
 * required and allowed values), then the fields the step had that the tool does not take, kept as they were (a later
 * step may read them).
 */
export function mergeOutputFields(current, fromTool) {
  const have = Array.isArray(current) ? current.filter((f) => f && typeof f === 'object') : []
  const names = new Set(fromTool.map((f) => f.name))
  const merged = fromTool.map((f) => {
    const old = have.find((x) => x.name === f.name)
    if (!old) return f
    // The person's own description is kept when the tool has none.
    return { ...f, ...(f.description || !old.description ? {} : { description: old.description }) }
  })
  return [...merged, ...have.filter((f) => !names.has(f.name))]
}

export function useMatchNextStep(editor) {
  const nextTools = computed(() => {
    const id = editor.node.value?.id
    const nodes = editor.doc.nodes.value || []
    const seen = new Set()
    const out = []
    for (const e of editor.doc.edges.value || []) {
      if (e?.source !== id || e.sourceHandle === 'error' || seen.has(e.target)) continue
      const n = nodes.find((x) => x.id === e.target)
      if (!n || n.type !== 'action.tool' || !String(n.data?.tool || '').trim()) continue
      seen.add(n.id)
      out.push({ node: n, tool: String(n.data.tool).trim(), label: n.data?.label || n.data.tool, state: toolInputsState(n.data.tool) })
    }
    return out
  })
  watch(() => nextTools.value.map((t) => t.tool).join('|'), () => { for (const t of nextTools.value) loadToolInputs(t.tool) }, { immediate: true })

  async function apply(item) {
    let inputs = toolInputsState(item.tool).items
    if (!inputs) inputs = await loadToolInputs(item.tool, { force: true })
    if (!inputs) return { ok: false, error: toolInputsState(item.tool).error || 'The tool\'s inputs could not be read.' }
    const fromTool = outputFieldsFor(inputs, item.node.data)
    if (!fromTool.length) return { ok: false, error: `${item.label} takes no inputs to match.` }
    const before = Array.isArray(editor.data.value.output_schema) ? editor.data.value.output_schema : []
    const names = new Set(before.map((f) => f?.name))
    editor.patch({ output_mode: 'schema', output_schema: mergeOutputFields(before, fromTool) })
    return { ok: true, added: fromTool.filter((f) => !names.has(f.name)).length, updated: fromTool.filter((f) => names.has(f.name)).length }
  }

  return { nextTools, apply }
}
