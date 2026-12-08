<!--
  An event workflow's Camera device step (ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §10.4): calls a device of the
  workflow's workspace (a siren, a light, a relay, a gate), through the camera integrations. Data, exactly:
    { endpoint: <CameraEndpoint id>, payload: text }
  The devices are the workspace's device actions (Training Data, Workplace, "Outside AADML", each with its own body); the server checks the id
  again when the workflow is saved and when it runs, and the workflow's approval rules apply.
-->
<template>
  <div class="cds">
    <FieldShell :id="`${uid}-dev`" title="Device" required :help="help" :errors="errorsAt('data.endpoint')">
      <select :id="`${uid}-dev`" class="cds-in" :value="current" :disabled="ro || foreign" :aria-describedby="`${uid}-dev-help`" @change="choose($event.target.value)">
        <option value="">{{ list.loading ? 'Loading the devices…' : 'Choose a device' }}</option>
        <option v-for="d in options" :key="d.id" :value="String(d.id)">{{ d.label }}</option>
      </select>
    </FieldShell>
    <p v-if="foreign" class="cds-msg" role="status">{{ OTHER_WORKSPACE_TEXT }}</p>
    <p v-else-if="list.error" class="cds-msg cds-msg--err" role="alert">
      {{ list.error }} <button type="button" class="cds-link" @click="loadEndpoints({ force: true })">Try again</button>
    </p>

    <FieldShell :id="`${uid}-payload`" title="Payload" help="Optional. Empty sends the body saved with the device.">
      <WfVarField
        :id="`${uid}-payload`" label="Payload" multiline mono :rows="3" placeholder='{"action": "on"}'
        :model-value="data.payload ?? ''" :disabled="ro" @update:model-value="(v) => editor.set('payload', v)"
      />
    </FieldShell>
  </div>
</template>

<script setup>
import { computed, onMounted, useId } from 'vue'
import WfVarField from '../WfVarField.vue'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import { OTHER_WORKSPACE_TEXT, deviceEndpoints, endpointsState, loadEndpoints, otherWorkspace } from './cameraLists'

const editor = useNodeEditor()
const uid = `cds-${useId()}`
const ro = computed(() => editor.readOnly.value)
const data = computed(() => editor.data.value)
const foreign = computed(() => otherWorkspace(editor.doc.meta))
const list = computed(() => endpointsState())
const current = computed(() => (data.value.endpoint === null || data.value.endpoint === undefined ? '' : String(data.value.endpoint)))
const options = computed(() => {
  const out = (foreign.value ? [] : deviceEndpoints(list.value.items)).map((e) => ({ id: e.id, label: e.active === false ? `${e.name} (turned off)` : String(e.name || `Device ${e.id}`) }))
  if (current.value && !out.some((d) => String(d.id) === current.value)) out.push({ id: current.value, label: `Device #${current.value} (not found in this workspace)` })
  return out
})
const help = computed(() => (list.value.items && !deviceEndpoints(list.value.items).length && !foreign.value
  ? 'This workspace has no device yet. Add one in Training Data: Workplace, Outside AADML, a device action.'
  : 'A device action of this workspace: a siren, a light, a relay or a gate.'))
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)

function choose(value) { editor.set('endpoint', value === '' ? null : String(value)) }   // the endpoint's UUID (ADM-1452)

onMounted(() => { if (!foreign.value) loadEndpoints() })
</script>

<style scoped>
.cds { display: grid; gap: 14px; min-width: 0; }
.cds-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.cds-in:focus-visible, .cds-link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.cds-msg { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-soft); }
.cds-msg--err { color: var(--vm-red-ink); }
.cds-link { padding: 0; border: 0; background: none; color: var(--vm-link); font: inherit; text-decoration: underline; cursor: pointer; }
@media (pointer: coarse) { .cds-in { min-height: 44px; } }
</style>
