<!--
  A Set variable step's settings (ADM-1413 plan §5.5, data §9.1: { variables: [{ name, value }] }). Each row is a
  name (letters, digits and _, not starting with a digit: ^[A-Za-z_][A-Za-z0-9_]*$) and a mapped value. Later steps
  read {{vars.<name>}}; a name already in the workflow's variables is overwritten for the rest of the run. A name that
  cannot be saved is said under its row, and Save waits for it (the editor's problems).
-->
<template>
  <div class="sv">
    <FieldShell :id="`${uid}-rows`" title="Variables" required group :errors="issues">
      <div v-for="(row, i) in rows" :key="i" class="sv-row">
        <div class="sv-name">
          <input
            :id="`${uid}-n${i}`" class="sv-in sv-mono" type="text" :value="row.name" :disabled="ro" placeholder="name"
            autocomplete="off" spellcheck="false" :aria-label="`Variable ${i + 1} name`"
            :aria-invalid="problemOf(i) ? 'true' : undefined" :aria-describedby="problemOf(i) ? `${uid}-n${i}-err` : undefined"
            @input="setRow(i, { name: $event.target.value })"
          >
          <p v-if="problemOf(i)" :id="`${uid}-n${i}-err`" class="sv-err" role="alert">{{ problemOf(i) }}</p>
          <p v-else-if="row.name && overwrites(row.name)" class="sv-note">Replaces the workflow variable of this name for the rest of the run.</p>
        </div>
        <WfVarField
          :id="`${uid}-v${i}`" class="sv-val" :label="`Variable ${i + 1} value`" placeholder="{{nodes.<id>.output.total}}"
          :disabled="ro" :model-value="row.value" @update:model-value="(v) => setRow(i, { value: v })"
        />
        <button type="button" class="sv-icon" :disabled="ro" :aria-label="`Remove variable ${i + 1}`" @click="write(rows.filter((_, j) => j !== i))">
          <Icon icon="lucide:x" aria-hidden="true" />
        </button>
      </div>
      <button type="button" class="sv-add" :disabled="ro" @click="write([...rows, { name: '', value: '' }])"><Icon icon="lucide:plus" aria-hidden="true" />Add variable</button>
    </FieldShell>
    <p class="sv-help">Later steps read each one as <code translate="no">{{ example }}</code>. Inside an Iterator, the value is per item.</p>
  </div>
</template>

<script setup>
import { computed, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import WfVarField from '../WfVarField.vue'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import { varNameProblem } from './flowSteps'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const editor = useNodeEditor()
const uid = `sv-${useId()}`
const ro = computed(() => editor.readOnly.value)
const rows = computed(() => (Array.isArray(editor.data.value.variables) ? editor.data.value.variables : [])
  .map((r) => ({ name: r?.name ?? '', value: r?.value ?? '' })))
const issues = computed(() => (editor.issuesAt?.('data.variables') || []).map((i) => i.message))
const write = (next) => editor.set('variables', next)
function setRow(i, values) { write(rows.value.map((r, j) => (j === i ? { ...r, ...values } : r))) }
const problemOf = (i) => varNameProblem(rows.value[i].name, rows.value.filter((_, j) => j !== i).map((r) => r.name))
const graphVars = computed(() => Object.keys(editor.doc.vars.value || {}))
const overwrites = (name) => graphVars.value.includes(name)
const example = computed(() => `{{vars.${rows.value.find((r) => r.name && !varNameProblem(r.name))?.name || 'name'}}}`)

// Save waits while a name cannot be saved.
watch(() => rows.value.map((_, i) => problemOf(i)).find(Boolean) || null, (p) => editor.setProblem('variables', p), { immediate: true })
</script>

<style scoped>
.sv { display: grid; gap: 12px; min-width: 0; }
.sv-row { display: flex; gap: 6px; align-items: flex-start; min-width: 0; }
.sv-name { flex: 0 0 36%; display: grid; gap: 4px; min-width: 0; }
.sv-val { flex: 1; min-width: 0; }
.sv-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.sv-in[aria-invalid='true'] { border-color: var(--vm-red-ink); }
.sv-mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.sv-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.sv-err { margin: 0; font-size: 12px; line-height: 1.4; color: var(--vm-red-ink); }
.sv-note, .sv-help { margin: 0; font-size: 12px; line-height: 1.45; color: var(--vm-ink-faint); }
.sv-help code { font-family: var(--vm-font-mono, ui-monospace, monospace); color: var(--vm-ink-soft); }
.sv-icon {
  display: grid; place-items: center; flex-shrink: 0; width: 34px; height: 34px; border: 1px solid transparent; border-radius: 6px;
  background: none; color: var(--vm-ink-faint); cursor: pointer;
}
.sv-icon:hover:not(:disabled) { color: var(--vm-red-ink); background: var(--vm-red-soft); }
.sv-icon:focus-visible, .sv-add:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.sv-icon :deep(svg), .sv-add :deep(svg) { width: 14px; height: 14px; }
.sv-add {
  justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 10px;
  border: 1px dashed var(--vm-line-2); border-radius: 6px; background: none; color: var(--vm-link); font: inherit; font-size: 12px; cursor: pointer;
}
.sv-add:hover:not(:disabled) { background: var(--vm-primary-soft); border-color: var(--vm-primary-line); }
@media (pointer: coarse) { .sv-icon, .sv-add { min-width: 44px; min-height: 44px; } }
</style>
