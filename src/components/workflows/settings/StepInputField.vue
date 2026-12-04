<!--
  "Input from earlier steps" (ADM-1470, settings/stepInput.js): a Run agent or Model call step's `input`, a template
  with the {{ insert and the mapping panel. Filled when the step is connected after another; the person may change or
  clear it (a cleared input is saved as "", never filled again).

    <StepInputField />                      a field of its own (Run agent, under the prompt)
    <StepInputField bare :id="id" />        only the control, inside a shell that has the label (the Model call's form)
-->
<template>
  <FieldShell v-if="!bare" :id="fieldId" :title="STEP_INPUT_FIELD.title" :help="STEP_INPUT_HELP">
    <WfVarField v-bind="control" @update:model-value="write" />
  </FieldShell>
  <WfVarField v-else v-bind="control" @update:model-value="write" />
</template>

<script setup>
import { computed, useId } from 'vue'
import WfVarField from '../WfVarField.vue'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import { STEP_INPUT_FIELD, STEP_INPUT_HELP } from './stepInput'

const props = defineProps({
  bare: { type: Boolean, default: false },
  id: { type: String, default: '' },
})
const PLACEHOLDER = 'Type {{ to pick an earlier step\'s output'
const editor = useNodeEditor()
const own = `si-${useId()}`
const fieldId = computed(() => props.id || own)
const control = computed(() => ({
  id: fieldId.value, label: STEP_INPUT_FIELD.title, multiline: true, rows: 2, placeholder: PLACEHOLDER,
  describedby: `${fieldId.value}-help`, modelValue: editor.data.value.input ?? '', disabled: editor.readOnly.value,
}))
// Cleared is "" (kept as the person's choice), never removed: a removed input would be filled again on a new connection.
function write(v) { editor.set('input', v ?? '') }
</script>
