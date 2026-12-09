<!--
  A step's typed output fields (ADM-1470, ADM-1471): one row per field { name, type, required, enum?, description? },
  stored as a list in `data.output_schema`. The ONE editor for both AI steps: the AI Agent's "Typed fields" output
  (AgentRunSettings) and the Model call's "Structured" output (ModelCallOutput). The run checks the answer against
  these fields (required present, type, allowed values) and sends a failing answer back at most 2 times.

    <OutputFieldsEditor :help="'The model must answer with these fields…'" />

  Each row: the name, the type, Required, the allowed values (OutputFieldEnum) and Remove; under it an optional
  description the model is told. The list is written whole, into the step window's draft.
-->
<template>
  <fieldset class="of">
    <legend class="of-label">Output fields</legend>
    <div v-for="(f, i) in fields" :key="i" class="of-field">
      <div class="of-row">
        <input
          class="of-in mono" type="text" :name="`output-field-${i}`" placeholder="field…" :aria-label="`Field ${i + 1} name`" :value="f.name"
          autocomplete="off" spellcheck="false" :disabled="ro"
          @input="setField(i, { name: $event.target.value })"
        >
        <select class="of-in of-type" :aria-label="`Field ${i + 1} type`" :value="f.type || 'string'" :disabled="ro" @change="setField(i, { type: $event.target.value })">
          <option v-for="t in TYPES" :key="t">{{ t }}</option>
        </select>
        <label class="of-req"><input type="checkbox" :checked="!!f.required" :disabled="ro" @change="setField(i, { required: $event.target.checked })">Required</label>
        <OutputFieldEnum :index="i" />
        <button type="button" class="of-icon-btn" :aria-label="`Remove field ${i + 1}`" :disabled="ro" @click="removeField(i)">
          <Icon icon="lucide:x" aria-hidden="true" />
        </button>
      </div>
      <input
        class="of-in of-desc" type="text" :name="`output-field-${i}-description`" :value="f.description ?? ''"
        :aria-label="`Field ${i + 1} description`" placeholder="What this field holds (optional)…" autocomplete="off" :disabled="ro"
        @input="setField(i, { description: $event.target.value || undefined })"
      >
    </div>
    <button type="button" class="of-add" :disabled="ro" @click="addField"><Icon icon="lucide:plus" aria-hidden="true" />Add field</button>
    <p class="of-help">{{ help }} Later steps read them as <code translate="no">nodes.&lt;id&gt;.output.&lt;field&gt;</code>.</p>
  </fieldset>
</template>

<script setup>
import { computed } from 'vue'
import { Icon } from '@iconify/vue'
import { useNodeEditor } from './nodeEditor'
import OutputFieldEnum from './OutputFieldEnum.vue'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

defineProps({ help: { type: String, default: 'The agent must answer with these fields.' } })

const TYPES = ['string', 'number', 'boolean', 'object', 'array']
const editor = useNodeEditor()
const ro = computed(() => editor.readOnly.value)
const fields = computed(() => (Array.isArray(editor.data.value.output_schema) ? editor.data.value.output_schema : []))

const write = (next) => editor.set('output_schema', next, 'Output fields')
function setField(i, change) {
  write(fields.value.map((f, j) => {
    if (j !== i) return f
    const out = { ...f, ...change }
    for (const k of Object.keys(change)) if (change[k] === undefined) delete out[k]
    return out
  }))
}
function addField() { write([...fields.value, { name: '', type: 'string', required: false }]) }
function removeField(i) { write(fields.value.filter((_, j) => j !== i)) }
</script>

<style scoped>
.of { display: grid; gap: 8px; margin: 0; padding: 10px; border: 1px solid var(--vm-line); border-radius: 8px; min-width: 0; }
.of-label { font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.of-field { display: grid; gap: 4px; }
.of-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.of-in {
  width: 100%; min-height: 34px; padding: 6px 8px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.of-in.mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.of-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.of-in::placeholder { color: var(--vm-ink-faint); }
.of-row .of-in { flex: 1; min-width: 0; }
.of-row .of-type { flex: 0 0 110px; }
.of-desc { font-size: 12px; min-height: 30px; }
.of-req { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--vm-ink-soft); white-space: nowrap; cursor: pointer; }
.of-req input { accent-color: var(--vm-primary); }
.of-icon-btn {
  display: grid; place-items: center; width: 32px; height: 32px; border: 1px solid transparent; border-radius: 6px;
  background: none; color: var(--vm-ink-faint); cursor: pointer;
}
.of-icon-btn:hover:not(:disabled) { color: var(--vm-red-ink); background: var(--vm-red-soft); }
.of-icon-btn :deep(svg), .of-add :deep(svg) { width: 14px; height: 14px; }
.of-icon-btn:focus-visible, .of-add:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.of-add {
  justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 10px;
  border: 1px dashed var(--vm-line-2); border-radius: 6px; background: none; color: var(--vm-link); font: inherit; font-size: 12px; cursor: pointer;
}
.of-add:hover:not(:disabled) { background: var(--vm-primary-soft); border-color: var(--vm-primary-line); }
.of-help { margin: 0; font-size: 12px; color: var(--vm-ink-faint); }
.of-help code { font-family: var(--vm-font-mono, ui-monospace, monospace); }
@media (pointer: coarse) { .of-in, .of-add { min-height: 44px; } .of-icon-btn { width: 44px; height: 44px; } }
</style>
