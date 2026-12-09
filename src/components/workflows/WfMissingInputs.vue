<!--
  "Some steps are missing inputs" (ADM-1470, wfMissingInputs.js): opened when Run, Test, Test up to here or Publish is
  refused for a Tool step's required input with no value (by the server's 400 missing_inputs, or before the request
  when the builder can tell). Each row names the step, the input and the reason, with "Go to step", which selects and
  centres the step and opens its settings (the page does that on `go`). A step whose app is not connected
  (ADM-1471 C, app.not_connected / app.reconnect) shows the app and its Connect button (WfConnectionStatus). An AI
  Agent's knowledge base, database or MCP server Tool node that names what the person cannot use (kb.unknown,
  database.unknown_table …) shows what it names; its settings show the same finding at that field.

    <WfMissingInputs v-model:open="open" :errors="errors" :nodes="doc.nodes.value" @go="goToStep" />
-->
<template>
  <AppDialog :open="open" :title="title" :description="description" size="md" @update:open="$emit('update:open', $event)">
    <div class="wfb-root wfb-layer wfb-validate">
      <ul class="wfb-validate__list" :aria-label="listLabel">
        <li v-for="r in rows" :key="r.key" class="is-error wfb-missing">
          <span class="wfb-missing__text">
            <strong>{{ r.step }}</strong>
            <span class="wfb-missing__input" translate="no">{{ r.input }}</span>
            <span class="wfb-missing__msg">{{ r.message }}</span>
            <WfConnectionStatus v-if="r.isApp && r.connectionRef" :connection-ref="r.connectionRef" compact />
          </span>
          <button v-if="r.exists" type="button" class="wfb-link-btn" :aria-label="`Go to step ${r.step}`" @click="$emit('go', r.nodeId)">
            <Icon icon="lucide:locate-fixed" aria-hidden="true" />Go to step
          </button>
        </li>
      </ul>
    </div>
    <template #footer>
      <button type="button" class="wfb-btn" @click="$emit('update:open', false)">Close</button>
    </template>
  </AppDialog>
</template>

<script setup>
import { computed } from 'vue'
import { Icon } from '@iconify/vue'
import AppDialog from '@/components/common/AppDialog.vue'
import { nodeTitle } from './wfNodeData'
import { findingKey, inputLabel, isResourceCode, missingOnly, resourceLabel } from './wfMissingInputs'
import WfConnectionStatus from './WfConnectionStatus.vue'
import { isConnectionCode, refOfFinding } from './wfConnections'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  open: { type: Boolean, default: false },
  errors: { type: Array, default: () => [] },
  nodes: { type: Array, default: () => [] },
})
defineEmits(['update:open', 'go'])

const rows = computed(() => missingOnly(props.errors).map((e, i) => {
  const n = props.nodes.find((x) => x.id === e.node_id)
  const app = isConnectionCode(e.code)
  const resource = isResourceCode(e.code)
  let input = inputLabel(e.input)
  if (app) input = e.app_name || 'App'
  else if (resource) input = resourceLabel(e)
  return {
    key: `${findingKey(e)}|${i}`, nodeId: e.node_id, exists: !!n,
    step: n ? nodeTitle(n.type, n.data) : e.node_id, input, message: e.message || '',
    isApp: app, isResource: resource, connectionRef: app ? refOfFinding(e, props.nodes) : null,
  }
}))
const apps = computed(() => rows.value.filter((r) => r.isApp).length)
const resources = computed(() => rows.value.filter((r) => r.isResource).length)
const inputs = computed(() => rows.value.length - apps.value - resources.value)
const title = computed(() => {
  if (resources.value) return inputs.value || apps.value ? 'Some steps need attention' : 'Some agent tools name what you cannot use'
  if (apps.value && inputs.value) return 'Some steps need inputs or a connection'
  return apps.value ? 'Some apps are not connected' : 'Some steps are missing inputs'
})
const listLabel = computed(() => [inputs.value && `${inputs.value} missing ${inputs.value === 1 ? 'input' : 'inputs'}`,
  apps.value && `${apps.value} ${apps.value === 1 ? 'app' : 'apps'} not connected`,
  resources.value && `${resources.value} ${resources.value === 1 ? 'choice' : 'choices'} to change`].filter(Boolean).join(', '))
const description = computed(() => {
  const steps = new Set(rows.value.map((r) => r.nodeId)).size
  const who = steps === 1 ? 'One step needs' : `${steps} steps need`
  if (resources.value && !inputs.value && !apps.value) {
    return `${who} another choice before the workflow can run or be published: each names something that is gone or that you cannot use. Go to the step and choose again.`
  }
  if (resources.value) return `${who} a fix below before the workflow can run or be published.`
  if (apps.value && !inputs.value) return `${who} its app connected before the workflow can run or be published. Connect each app below.`
  if (apps.value) return `${who} a value for each input, or its app connected, before the workflow can run or be published.`
  return `${who} a value for each input below before the workflow can run or be published. Give one, or link it to an earlier step.`
})
</script>

<style scoped>
.wfb-missing { align-items: flex-start; }
.wfb-missing__text { display: grid; gap: 2px; min-width: 0; flex: 1 1 220px; }
.wfb-missing__input { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.wfb-missing__msg { font-size: 12.5px; line-height: 1.45; }
.wfb-link-btn :deep(svg) { width: 14px; height: 14px; }
.wfb-link-btn:focus-visible { outline: 2px solid var(--vm-focus, var(--wf-accent-ink)); outline-offset: 2px; }
</style>
