<!--
  The connection an AI Agent's Tool node calls its app with (ADM-1471 part A): `data.connection` of an `ai.tool` node.
  ONE self-contained place for it. Part C of ADM-1471 (connections, WORKFLOW_AI_STEPS_PLAN.md "Connections") EXTENDS THIS
  COMPONENT with the connection's status ("Jira: connected as <account>"), a picker when the person has several, and
  Connect (the service's own sign-in, as on the Connectors page); nothing else in the Tool node's settings needs to change.

    <AiToolConnectionField :app-name="'Jira'" :tool="{ tool_type, tool, server_id, tool_name }"
                           :model-value="data.connection" :disabled="readOnly" @update:model-value="(v) => set('connection', v)" />

  Props: `appName` (the app the tool belongs to, as the person reads it), `tool` (the node's tool reference),
  `modelValue` (the stored connection reference: null = the person's own connection to that app in the active
  workspace), `disabled`. Emits `update:modelValue` with the new reference (null to go back to the default).
  For now it says which connection is used; it stores nothing until a choice exists.
-->
<template>
  <div class="ac" role="group" :aria-labelledby="`${uid}-title`">
    <span :id="`${uid}-title`" class="ac-title">Connection</span>
    <p class="ac-line">
      <Icon icon="lucide:plug" aria-hidden="true" />
      <span>{{ line }}</span>
    </p>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'

const props = defineProps({
  appName: { type: String, default: '' },
  tool: { type: Object, default: () => ({}) },
  modelValue: { type: [Object, String, Number], default: null },
  disabled: { type: Boolean, default: false },
})
defineEmits(['update:modelValue'])

const uid = `ac-${useId()}`
const line = computed(() => (props.appName
  ? `Uses your connection to ${props.appName} in this workspace.`
  : 'Uses your connection to this tool\'s app in this workspace.'))
</script>

<style scoped>
.ac { display: grid; gap: 4px; min-width: 0; }
.ac-title { font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.ac-line { display: flex; gap: 6px; align-items: center; margin: 0; padding: 7px 9px; border: 1px solid var(--vm-line); border-radius: 6px; font-size: 12px; color: var(--vm-ink-soft); background: var(--vm-surface-soft); }
.ac-line :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; }
.ac-line span { min-width: 0; overflow-wrap: anywhere; }
</style>
