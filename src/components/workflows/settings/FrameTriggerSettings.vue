<!--
  "Each camera frame" (trigger.frame) settings (ADM-1448 Phase 4; backend frame_inputs.py). Its Inputs are named values
  set when a stream starts, by a batch, the endpoint or the run panel's Parameters; a step reads one as
  {{trigger.inputs.<name>}}. Each row is typed: the default field follows the type (a number field, a yes / no box, a
  comma-separated list or text). Saved as the trigger's `data.inputs`: [{ name, type, default }] (the server types the
  default again and names any problem). The note and help are the registry's (SchemaForm); only the rows are drawn here.
-->
<template>
  <SchemaForm v-if="fields" :fields="fields">
    <template #field-inputs="{ id }">
      <div :id="id" class="fti">
        <p v-if="!rows.length" class="fti-empty">No inputs. Add one to set it per stream or per test.</p>
        <div v-for="(row, ri) in rows" :key="ri" class="fti-row" role="group" :aria-label="`Input ${ri + 1}`">
          <div class="fti-cell">
            <label class="fti-label" :for="`${id}-n${ri}`">Name</label>
            <input
              :id="`${id}-n${ri}`" class="fti-in mono" type="text" :value="row.name" placeholder="classes…" autocomplete="off" spellcheck="false"
              maxlength="40" :disabled="readOnly" :aria-invalid="problems.rows[ri]?.name ? 'true' : undefined"
              :aria-describedby="problems.rows[ri]?.name ? `${id}-n${ri}-err` : undefined" @input="setCell(ri, 'name', $event.target.value)"
            >
          </div>
          <div class="fti-cell">
            <label class="fti-label" :for="`${id}-t${ri}`">Type</label>
            <select :id="`${id}-t${ri}`" class="fti-in" :value="row.type" :disabled="readOnly" @change="setType(ri, $event.target.value)">
              <option v-for="t in INPUT_TYPES" :key="t" :value="t">{{ INPUT_TYPE_LABELS[t] }}</option>
            </select>
          </div>
          <div class="fti-cell fti-cell--wide">
            <label class="fti-label" :for="`${id}-d${ri}`">Default</label>
            <label v-if="row.type === 'boolean'" class="fti-check">
              <input :id="`${id}-d${ri}`" type="checkbox" :checked="row.default === true" :disabled="readOnly" @change="setCell(ri, 'default', $event.target.checked)">
              <span>{{ row.default === true ? 'Yes' : 'No' }}</span>
            </label>
            <input
              v-else :id="`${id}-d${ri}`" class="fti-in" type="text" :inputmode="row.type === 'number' ? 'decimal' : undefined"
              :value="row.default" :placeholder="PLACEHOLDERS[row.type]" autocomplete="off" :disabled="readOnly"
              :aria-invalid="problems.rows[ri]?.default ? 'true' : undefined"
              :aria-describedby="problems.rows[ri]?.default ? `${id}-d${ri}-err` : undefined" @input="setCell(ri, 'default', $event.target.value)"
            >
          </div>
          <button v-if="!readOnly" type="button" class="fti-del" :aria-label="`Remove input ${row.name || ri + 1}`" @click="remove(ri)">
            <Icon icon="lucide:x" aria-hidden="true" />
          </button>
          <p v-if="problems.rows[ri]?.name" :id="`${id}-n${ri}-err`" class="fti-err" role="alert">{{ problems.rows[ri].name }}</p>
          <p v-if="problems.rows[ri]?.default" :id="`${id}-d${ri}-err`" class="fti-err" role="alert">{{ problems.rows[ri].default }}</p>
          <p v-if="row.name && !problems.rows[ri]?.name" class="fti-use">Read it as <code translate="no">{{ `\{\{trigger.inputs.${row.name}\}\}` }}</code></p>
        </div>
        <p v-if="problems.list" class="fti-err" role="alert">{{ problems.list }}</p>
        <button v-if="!readOnly" type="button" class="fti-add" :disabled="rows.length >= MAX_INPUTS" @click="add">
          <Icon icon="lucide:plus" aria-hidden="true" />Add input
        </button>
      </div>
    </template>
  </SchemaForm>
</template>

<script setup>
import { computed } from 'vue'
import { Icon } from '@iconify/vue'
import { WF_NODE_DEFS } from '@/config/wfNodeDefinitions'
import { INPUT_TYPES, INPUT_TYPE_LABELS, MAX_INPUTS, editableRow, inputRowProblems } from '@/utils/frameInputs'
import SchemaForm from '../SchemaForm.vue'
import { useNodeEditor } from './nodeEditor'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const PLACEHOLDERS = { text: 'a value…', number: '0.5', list: 'person, car…' }

const editor = useNodeEditor()
const fields = computed(() => WF_NODE_DEFS[editor.type.value]?.fields || null)
const readOnly = computed(() => !!editor.readOnly.value)
const rows = computed(() => (Array.isArray(editor.data.value.inputs) ? editor.data.value.inputs : []).map(editableRow))
const problems = computed(() => inputRowProblems(rows.value))

function save(next) { editor.set('inputs', next) }
function setCell(ri, key, value) { save(rows.value.map((r, i) => (i === ri ? { ...r, [key]: value } : r))) }
// A new type keeps a default that still reads as it, else starts empty (no for yes / no).
function setType(ri, type) {
  save(rows.value.map((r, i) => {
    if (i !== ri) return r
    const keep = type === 'boolean' ? false : (typeof r.default === 'boolean' ? '' : r.default)
    return { ...r, type, default: keep }
  }))
}
function add() { save([...rows.value, { name: '', type: 'text', default: '' }]) }
function remove(ri) { save(rows.value.filter((_, i) => i !== ri)) }
</script>

<style scoped>
.fti { display: grid; gap: 10px; min-width: 0; }
.fti-empty { margin: 0; font-size: 12px; color: var(--vm-ink-faint); }
.fti-row {
  display: grid; grid-template-columns: minmax(0, 1fr) 110px minmax(0, 1.2fr) auto; gap: 6px 8px; align-items: end;
  padding: 8px; border: 1px solid var(--vm-line); border-radius: 8px; background: var(--vm-surface-soft);
}
.fti-cell { display: grid; gap: 3px; min-width: 0; }
.fti-label { font-size: 11.5px; font-weight: 600; color: var(--vm-ink-soft); }
.fti-in {
  width: 100%; min-height: 34px; padding: 6px 8px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.fti-in.mono { font-family: var(--vm-font-mono, ui-monospace, monospace); }
.fti-in[aria-invalid='true'] { border-color: var(--vm-danger, #c0394c); }
.fti-in:focus-visible, .fti-del:focus-visible, .fti-add:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.fti-check { display: flex; align-items: center; gap: 8px; min-height: 34px; font-size: 13px; color: var(--vm-ink-soft); cursor: pointer; }
.fti-check input { width: 16px; height: 16px; accent-color: var(--vm-primary); }
.fti-check:focus-within { outline: 2px solid var(--vm-focus); outline-offset: 1px; border-radius: 4px; }
.fti-del, .fti-add {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 34px; border: 1px solid var(--vm-line-2);
  border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink-soft); font: inherit; font-size: 12.5px; cursor: pointer;
}
.fti-del { width: 34px; padding: 0; }
.fti-add { justify-self: start; padding: 0 12px; }
.fti-del:hover, .fti-add:hover:not(:disabled) { color: var(--vm-ink); border-color: var(--vm-line-3, var(--vm-line-2)); }
.fti-add:disabled { opacity: .55; cursor: not-allowed; }
.fti-err, .fti-use { grid-column: 1 / -1; margin: 0; font-size: 12px; line-height: 1.45; }
.fti-err { color: var(--vm-danger, #c0394c); }
.fti-use { color: var(--vm-ink-faint); }
.fti-use code { font-family: var(--vm-font-mono, ui-monospace, monospace); color: var(--vm-ink-soft); overflow-wrap: anywhere; }
@media (max-width: 520px) { .fti-row { grid-template-columns: minmax(0, 1fr) 110px auto; } .fti-cell--wide { grid-column: 1 / -2; } }
@media (pointer: coarse) { .fti-in, .fti-del, .fti-add, .fti-check { min-height: 44px; } .fti-del { width: 44px; } }
</style>
