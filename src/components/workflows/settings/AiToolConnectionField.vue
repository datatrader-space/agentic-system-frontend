<!--
  The connection an AI Agent's Tool node calls its app with (ADM-1471): the person's own connection to that app in the
  workflow's workspace, the one part C judges for every app step. It shows part C's status (WfConnectionStatus:
  "Jira: connected as <account>", Connect, Reconnect), read for the node's tool or MCP server (`stepConnectionRef`
  of an `ai.tool` node), or its database connection (`database.<id>`: usable or not, read only or read and write).
  Nothing is stored on the node: there is one connection per app and workspace to use. A workflow or a knowledge base
  joined as a tool calls no app and shows nothing.

    <AiToolConnectionField :tool="data" :read-only="readOnly" />
-->
<template>
  <div v-if="connectionRef" class="ac" role="group" :aria-labelledby="`${uid}-title`">
    <span :id="`${uid}-title`" class="ac-title">Connection</span>
    <WfConnectionStatus :connection-ref="connectionRef" :read-only="readOnly" />
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import WfConnectionStatus from '../WfConnectionStatus.vue'
import { stepConnectionRef } from '../wfConnections'

const props = defineProps({
  tool: { type: Object, default: () => ({}) },          // the Tool node's data: tool_type, tool / server_id / connection_id
  readOnly: { type: Boolean, default: false },
})

const uid = `ac-${useId()}`
const connectionRef = computed(() => stepConnectionRef('ai.tool', props.tool) || '')
</script>

<style scoped>
.ac { display: grid; gap: 4px; min-width: 0; }
.ac-title { font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
</style>
