<!--
  A list or object value edited as rows, with a JSON view switch (ADM-1413 plan §4.3: a tool's array and object
  parameters).

    <ParamRows :id="id" label="Labels" kind="list" :model-value="['bug']" @update:model-value="write" />

  kind 'list': one row per item. kind 'object': one row per key and value. Each value is a mappable WfVarField; a value
  that reads as a number, true/false, null or JSON is saved as that (rowValue). The JSON view edits the whole value as
  JSON: text that does not parse is not saved, and the field says why (and tells the editor, so Save waits).
  An empty value (no rows) is saved as undefined, so the tool's own default applies.
-->
<template>
  <div class="pr">
    <div class="pr-bar">
      <label class="pr-json">
        <input type="checkbox" role="switch" :checked="jsonView" :disabled="disabled" :aria-label="`Edit ${label} as JSON`" @change="setJsonView($event.target.checked)">
        JSON view
      </label>
    </div>
    <template v-if="jsonView">
      <textarea
        :id="id" class="pr-in pr-mono" rows="5" :value="text" :disabled="disabled" spellcheck="false" autocomplete="off"
        :aria-invalid="problem ? 'true' : undefined" :aria-describedby="[describedby, problem ? `${id}-json-err` : ''].filter(Boolean).join(' ') || undefined"
        :placeholder="kind === 'list' ? '[&quot;a&quot;, &quot;b&quot;]' : '{ &quot;key&quot;: &quot;value&quot; }'"
        @input="onJson($event.target.value)"
      />
      <p v-if="problem" :id="`${id}-json-err`" class="pr-err" role="alert">{{ problem }}</p>
    </template>
    <template v-else>
      <p v-if="!rows.length" class="pr-empty">{{ kind === 'list' ? 'No items.' : 'No keys.' }}</p>
      <div v-for="(row, i) in rows" :key="i" class="pr-row">
        <input
          v-if="kind === 'object'" class="pr-in pr-mono pr-key" type="text" :value="row[0]" :disabled="disabled"
          :aria-label="`${label} ${i + 1}: key`" placeholder="key" autocomplete="off" spellcheck="false"
          @input="setKey(i, $event.target.value)"
        >
        <WfVarField
          :id="i === 0 ? id : `${id}-${i}`" class="pr-val" :label="`${label} ${i + 1}`" :model-value="rowText(kind === 'list' ? row : row[1])"
          :disabled="disabled" placeholder="value"
          @update:model-value="(v) => setValue(i, v)"
        />
        <button type="button" class="pr-icon" :disabled="disabled" :aria-label="`Remove ${label} ${i + 1}`" @click="remove(i)">
          <Icon icon="lucide:x" aria-hidden="true" />
        </button>
      </div>
      <button type="button" class="pr-add" :disabled="disabled" @click="add">
        <Icon icon="lucide:plus" aria-hidden="true" />{{ kind === 'list' ? 'Add item' : 'Add key' }}
      </button>
    </template>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import WfVarField from '../WfVarField.vue'
import { useOptionalNodeEditor } from './nodeEditor'
import { parseJsonParam, rowText, rowValue, rowsOf } from './toolParams'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  id: { type: String, required: true },
  label: { type: String, required: true },
  kind: { type: String, default: 'list', validator: (v) => ['list', 'object'].includes(v) },
  modelValue: { type: null, default: undefined },
  disabled: { type: Boolean, default: false },
  describedby: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue'])
const editor = useOptionalNodeEditor()

const rows = computed(() => rowsOf(props.modelValue, props.kind))
const jsonView = ref(false)
const text = ref('')
const problem = ref('')
const problemKey = computed(() => `rows:${props.id}`)
function report(message) {
  problem.value = message
  editor?.setProblem?.(problemKey.value, message || null)
}
function setJsonView(on) {
  jsonView.value = on
  if (on) text.value = props.modelValue === undefined ? '' : JSON.stringify(props.modelValue, null, 2)
  else report('')
}
watch(() => props.modelValue, (v) => {
  if (!jsonView.value || problem.value) return
  const parsed = parseJsonParam(text.value, props.kind)
  if (JSON.stringify(parsed.value) !== JSON.stringify(v)) text.value = v === undefined ? '' : JSON.stringify(v, null, 2)
})
function onJson(value) {
  text.value = value
  const parsed = parseJsonParam(value, props.kind)
  if (parsed.problem) { report(parsed.problem); return }
  report('')
  emit('update:modelValue', parsed.value)
}

function put(nextRows) {
  if (!nextRows.length) { emit('update:modelValue', undefined); return }
  emit('update:modelValue', props.kind === 'list' ? nextRows : Object.fromEntries(nextRows))
}
function add() { put([...rows.value, props.kind === 'list' ? '' : ['', '']]) }
function remove(i) { put(rows.value.filter((_, j) => j !== i)) }
function setValue(i, v) {
  put(rows.value.map((r, j) => (j !== i ? r : props.kind === 'list' ? rowValue(v) : [r[0], rowValue(v)])))
}
function setKey(i, k) { put(rows.value.map((r, j) => (j === i ? [k, r[1]] : r))) }
</script>

<style scoped>
.pr { display: grid; gap: 6px; min-width: 0; }
.pr-bar { display: flex; justify-content: flex-end; }
.pr-json { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--vm-ink-faint); cursor: pointer; }
.pr-json input { width: 14px; height: 14px; accent-color: var(--vm-primary); }
.pr-row { display: flex; gap: 6px; align-items: flex-start; min-width: 0; }
.pr-key { flex: 0 0 34%; }
.pr-val { flex: 1; min-width: 0; }
.pr-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.pr-mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.pr-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.pr-empty { margin: 0; font-size: 12px; color: var(--vm-ink-faint); }
.pr-err { margin: 0; font-size: 12px; color: var(--vm-red-ink); }
.pr-icon {
  display: grid; place-items: center; flex-shrink: 0; width: 34px; height: 34px; border: 1px solid transparent; border-radius: 6px;
  background: none; color: var(--vm-ink-faint); cursor: pointer;
}
.pr-icon:hover:not(:disabled) { color: var(--vm-red-ink); background: var(--vm-red-soft); }
.pr-icon:focus-visible, .pr-add:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.pr-icon :deep(svg), .pr-add :deep(svg) { width: 14px; height: 14px; }
.pr-add {
  justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 10px;
  border: 1px dashed var(--vm-line-2); border-radius: 6px; background: none; color: var(--vm-link); font: inherit; font-size: 12px; cursor: pointer;
}
.pr-add:hover:not(:disabled) { background: var(--vm-primary-soft); border-color: var(--vm-primary-line); }
@media (pointer: coarse) { .pr-icon, .pr-add { min-width: 44px; min-height: 44px; } }
</style>
