<!--
  The card's small mark for an app step whose app is not connected, or must be reconnected (ADM-1471 C,
  wfConnections.js). Nothing for a connected app, an app with nothing to connect, or a status not read yet. The
  status itself is loaded for every app step by the page (useStepConnections); the card only reads it.

    <WfConnectionMark :type="type" :data="data" />
-->
<template>
  <span v-if="needs" class="wf-node__conn" :class="`is-${status.state}`" role="img" :aria-label="status.message" :title="status.message">
    <Icon :icon="status.state === 'reconnect' ? 'lucide:triangle-alert' : 'lucide:unplug'" aria-hidden="true" />
  </span>
</template>

<script setup>
import { computed } from 'vue'
import { Icon } from '@iconify/vue'
import { connectionOf, needsConnect, stepConnectionRef } from './wfConnections'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  type: { type: String, required: true },
  data: { type: Object, default: () => ({}) },
})
const status = computed(() => connectionOf(stepConnectionRef(props.type, props.data)))
const needs = computed(() => needsConnect(status.value))
</script>

<style scoped>
.wf-node__conn {
  display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 16px; height: 16px; margin-right: 4px;
  border-radius: 4px; background: var(--vm-amber-soft); color: var(--vm-amber-ink); vertical-align: middle;
}
.wf-node__conn :deep(svg) { width: 12px; height: 12px; }
</style>
