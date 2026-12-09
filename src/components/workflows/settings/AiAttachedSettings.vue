<!--
  The settings of an AI Agent's attached node (ADM-1471 part A, aiAttach.js), one place for the three kinds:

    Model   the model this AI Agent step runs on (LlmModelField). Empty: a saved agent's own model, else the platform
            default.
    Memory  AiMemorySettings.
    Tool    AiToolSettings.

  A node that is not plugged into an AI Agent says so first: it is not used until it is.

    <AiAttachedSettings />   (NodeSettings, for ai.model, ai.memory and ai.tool)
-->
<template>
  <div class="aa">
    <p v-if="!agent" class="aa-warn" role="alert">
      <Icon icon="lucide:unplug" aria-hidden="true" />
      <span>Not used yet: connect this node's top handle to an AI Agent's {{ port?.label || '' }} port, or add it from the agent's + under that port.</span>
    </p>
    <p v-else class="aa-note"><Icon icon="lucide:bot" aria-hidden="true" /><span>Plugged into <strong>{{ agentTitle }}</strong> ({{ port?.label }}).</span></p>

    <FieldShell v-if="type === 'ai.model'" :id="`${uid}-model`" title="Model" group :errors="errorsAt('data.model_id')">
      <LlmModelField :empty-text="modelEmpty" :clear-text="modelClear" />
    </FieldShell>
    <AiMemorySettings v-else-if="type === 'ai.memory'" />
    <AiToolSettings v-else-if="type === 'ai.tool'" />
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'
import FieldShell from './FieldShell.vue'
import LlmModelField from './LlmModelField.vue'
import AiMemorySettings from './AiMemorySettings.vue'
import AiToolSettings from './AiToolSettings.vue'
import { useNodeEditor } from './nodeEditor'
import { agentOf, portOfType } from '../aiAttach'
import { nodeTitle } from '../wfNodeData'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const editor = useNodeEditor()
const uid = `aa-${useId()}`
const type = computed(() => editor.type.value)
const port = computed(() => portOfType(type.value))
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)
const agent = computed(() => {
  const id = editor.node.value ? agentOf(editor.node.value.id, editor.doc.edges.value) : null
  return id ? editor.doc.nodes.value.find((n) => n.id === id) || null : null
})
const agentTitle = computed(() => (agent.value ? nodeTitle(agent.value.type, agent.value.data) : ''))
const savedAgent = computed(() => !!agent.value && agent.value.data?.agent_source !== 'here')
const modelEmpty = computed(() => (savedAgent.value
  ? 'Empty: the agent\'s own model is used. Choose one to run this step on another model.'
  : 'Empty: the platform default model is used.'))
const modelClear = computed(() => (savedAgent.value ? 'Use the agent\'s own model' : 'Use the platform default'))
</script>

<style scoped>
.aa { display: grid; gap: 14px; min-width: 0; }
.aa-warn, .aa-note { display: flex; gap: 6px; align-items: flex-start; margin: 0; padding: 7px 9px; border-radius: 6px; font-size: 12px; line-height: 1.5; }
.aa-warn { background: var(--vm-red-soft); color: var(--vm-red-ink); }
.aa-note { background: var(--vm-surface-soft); color: var(--vm-ink-soft); }
.aa-warn :deep(svg), .aa-note :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; margin-top: 2px; }
</style>
