<!--
  A Model call's output (ADM-1471 part A, WORKFLOW_AI_STEPS_PLAN.md "1. Model call"): Text, or Structured.

    Text        the answer as text (nodes.<id>.output.text).
    Structured  `output_mode: "schema"` with `output_schema` a LIST of fields { name, type, required, enum?, description? },
                edited with the same OutputFieldsEditor as the AI Agent's typed fields. The server asks the model for the
                shape natively where the model supports it, else in its instructions; it checks the answer and sends a
                failing one back at most 2 times, then the step fails naming the fields.

  OLDER STEPS keep working as they are: "JSON object" (`output_mode: "json"`) and a JSON Schema OBJECT in
  `output_schema` (edited as text, `output_schema_json`, wfNodeData.js) are offered only on a step that already uses
  them, with their JSON Schema box.

    <ModelCallOutput />   (NodeSettings, a Model call's Settings tab)
-->
<template>
  <div class="mo">
    <div class="mo-field">
      <label class="mo-label" :for="`${uid}-mode`">Output</label>
      <select :id="`${uid}-mode`" class="mo-in" name="output" :value="choice" :disabled="ro" :aria-describedby="`${uid}-mode-help`" @change="choose($event.target.value)">
        <option value="text">Text</option>
        <option value="schema">Structured</option>
        <option v-if="usesJson" value="json">JSON object (older)</option>
        <option v-if="legacySchema" value="legacy">JSON Schema (older)</option>
      </select>
      <p :id="`${uid}-mode-help`" class="mo-help">{{ HELP[choice] }}</p>
    </div>

    <OutputFieldsEditor v-if="choice === 'schema'" :help="FIELDS_HELP" />

    <div v-if="choice === 'legacy' || (choice === 'json' && legacySchema)" class="mo-field">
      <label class="mo-label" :for="`${uid}-schema`">Output schema (JSON Schema)</label>
      <textarea
        :id="`${uid}-schema`" class="mo-in mo-mono" rows="6" name="output-schema" spellcheck="false" :disabled="ro"
        :value="editor.data.value.output_schema_json ?? ''" @input="editor.set('output_schema_json', $event.target.value)"
      />
    </div>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { useNodeEditor } from './nodeEditor'
import OutputFieldsEditor from './OutputFieldsEditor.vue'

const HELP = Object.freeze({
  text: 'The answer as text: later steps read nodes.<id>.output.text.',
  schema: 'The answer as the fields below. A reply that misses a field is sent back to the model at most 2 times, then the step fails naming the field.',
  json: 'Any one JSON object. A reply that does not parse fails the step.',
  legacy: 'The answer must match this JSON Schema. A reply that does not parse, or misses a required field, fails the step.',
})
const FIELDS_HELP = 'The model must answer with these fields.'

const editor = useNodeEditor()
const uid = `mo-${useId()}`
const ro = computed(() => editor.readOnly.value)
const data = computed(() => editor.data.value)
const mode = computed(() => String(data.value.output_mode || 'text').toLowerCase())
/** An older step: a JSON Schema object, edited as text (wfNodeData.hydrateNode). */
const legacySchema = computed(() => !Array.isArray(data.value.output_schema)
  && typeof data.value.output_schema_json === 'string' && data.value.output_schema_json.trim() !== '')
const usesJson = computed(() => mode.value === 'json')
const choice = computed(() => {
  if (mode.value === 'json') return 'json'
  if (mode.value === 'schema') return legacySchema.value ? 'legacy' : 'schema'
  return 'text'
})

function choose(value) {
  if (value === 'text') editor.patch({ output_mode: 'text' })
  else if (value === 'json') editor.patch({ output_mode: 'json' })
  else if (value === 'legacy') editor.patch({ output_mode: 'schema' })
  else {
    // Structured: a list of fields; an older JSON Schema is left behind (the list replaces it when saved).
    const list = Array.isArray(data.value.output_schema) ? data.value.output_schema : []
    editor.patch({ output_mode: 'schema', output_schema: list, output_schema_json: undefined })
  }
}
</script>

<style scoped>
.mo { display: grid; gap: 14px; min-width: 0; }
.mo-field { display: grid; gap: 5px; min-width: 0; }
.mo-label { font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.mo-in {
  width: 100%; min-height: 34px; padding: 6px 8px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px; resize: vertical;
}
.mo-mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.mo-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.mo-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
@media (pointer: coarse) { .mo-in { min-height: 44px; } }
</style>
