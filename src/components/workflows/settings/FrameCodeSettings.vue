<!--
  Custom code (frame) (action.frame_code, ADM-1448 Phase 3; plan §3.2 Custom code, D8). The person's Python runs on each
  frame in one sandbox per stream (backend frame_code.py), never on AADML's servers.

  - "Start from an example": the registry's `examples` (frame_code_examples.py: E4 safety gear, E5 fill level).
    Choosing one fills the step's code, outputs, values, Returns objects and Returns a picture, in one change, and shows
    which step to put before it (the example's `detections`). Code already typed is replaced only after the person
    says so (the app's confirm dialog, never a native one).
  - "What your code sees and returns": the code field's own help and the step's outputs, in the registry's words,
    in a section that opens and closes. The code field itself is the same editor as Run script's (SchemaForm's
    textarea: WfVarField, monospace), and every other setting is the registry's field, drawn by SchemaForm.
-->
<template>
  <div class="fc">
    <div v-if="examples.length" class="fc-ex">
      <label class="fc-label" :for="`${uid}-ex`">Start from an example</label>
      <select
        :id="`${uid}-ex`" class="fc-in" :value="chosen" :disabled="editor.readOnly.value"
        :aria-describedby="picked ? `${uid}-ex-hint` : undefined" @change="choose($event)"
      >
        <option value="">Choose an example…</option>
        <option v-for="e in examples" :key="e.name" :value="e.name">{{ e.title || e.name }}</option>
      </select>
      <p v-if="picked && picked.detections" :id="`${uid}-ex-hint`" class="fc-hint">
        <Icon icon="lucide:info" aria-hidden="true" /><span>Put before it: {{ picked.detections }}.</span>
      </p>
    </div>

    <details v-if="seesText || outRows.length" class="fc-how">
      <summary>What your code sees and returns</summary>
      <p v-if="seesText">{{ seesText }}</p>
      <template v-if="outRows.length">
        <p class="fc-how-h">This step gives the next steps:</p>
        <ul class="fc-outs">
          <li v-for="o in outRows" :key="o.name"><code translate="no">{{ o.name }}</code> {{ o.text }}</li>
        </ul>
      </template>
    </details>

    <SchemaForm v-if="formFields" :fields="formFields" />
  </div>
</template>

<script setup>
import { computed, ref, useId } from 'vue'
import { Icon } from '@iconify/vue'
import { WF_NODE_DEFS } from '@/config/wfNodeDefinitions'
import { confirm } from '@/composables/useConfirm'
import SchemaForm from '../SchemaForm.vue'
import { useNodeEditor } from './nodeEditor'
import { exampleOverwrites, exampleValues, frameCodeExamples, outputRows } from './frameCode'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const editor = useNodeEditor()
const uid = `fc-${useId()}`
const def = computed(() => WF_NODE_DEFS[editor.type.value] || null)
const examples = computed(() => frameCodeExamples(def.value))
const codeField = computed(() => (def.value?.fields || []).find((f) => f.key === 'code') || null)
// The code field's help is long (what `frame` holds, what to return): it is shown in the section that opens, not
// under the editor, so the editor keeps its place.
const seesText = computed(() => codeField.value?.help || '')
const formFields = computed(() => {
  const fields = def.value?.fields
  if (!fields) return null
  return fields.map((f) => (f.key === 'code' ? { ...f, help: '' } : f))
})
const outRows = computed(() => outputRows(def.value))

const chosen = ref('')
const picked = computed(() => examples.value.find((e) => e.name === chosen.value) || null)

async function choose(event) {
  const name = event.target.value
  const example = examples.value.find((e) => e.name === name)
  if (!example) { chosen.value = ''; return }
  if (exampleOverwrites(editor.data.value)) {
    const ok = await confirm({
      title: 'Replace your code?',
      message: `"${example.title || example.name}" replaces the code, outputs and values this step has now.`,
      confirmText: 'Replace',
      danger: true,
    })
    if (!ok) {
      // Put the picker back on what it showed before.
      event.target.value = chosen.value
      return
    }
  }
  editor.patch(exampleValues(example))
  chosen.value = name
  editor.announce?.(`Filled from the example: ${example.title || example.name}.`)
}
</script>

<style scoped>
.fc { display: grid; gap: 16px; min-width: 0; }
.fc-ex { display: grid; gap: 5px; min-width: 0; }
.fc-label { font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.fc-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px; cursor: pointer;
}
.fc-in:focus-visible, .fc-how summary:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.fc-hint { display: flex; gap: 6px; align-items: flex-start; margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-soft); }
.fc-hint :deep(svg) { width: 14px; height: 14px; margin-top: 2px; flex-shrink: 0; }
.fc-how { font-size: 12px; line-height: 1.5; color: var(--vm-ink-soft); }
.fc-how summary { cursor: pointer; width: fit-content; color: var(--vm-link); }
.fc-how p { margin: 6px 0; }
.fc-how-h { font-weight: 600; }
.fc-outs { display: grid; gap: 3px; margin: 0; padding-left: 18px; }
.fc-how code { font-family: var(--vm-font-mono, ui-monospace, monospace); color: var(--vm-ink); }
@media (pointer: coarse) { .fc-in, .fc-how summary { min-height: 44px; } .fc-how summary { display: flex; align-items: center; } }
</style>
