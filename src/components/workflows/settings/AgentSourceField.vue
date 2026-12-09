<!--
  Where an AI Agent step's agent comes from (ADM-1471 part A, WORKFLOW_AI_STEPS_PLAN.md "2. AI Agent"):

    Saved agent   one of the person's agents (AgentRunPicker below this): its model, instructions and tools.
    Build here    no saved agent: the step's own Instructions, and the model of the Model node plugged into the agent's
                  Model port (none: the platform default). Its tools are the Tool nodes plugged into its Tools port.

  `data.agent_source` is "saved" or "here"; absent is "saved" (older steps name their agent in agent_id). The saved
  agent's id is kept when the person builds here, so switching back restores it. Instructions (`data.instructions`) are
  the agent's own instructions when built here, and extra instructions for this step with a saved agent.

    <AgentSourceField />   (AgentRunSettings, the Agent tab)
-->
<template>
  <div class="as">
    <fieldset class="as-set">
      <legend class="as-label">Agent</legend>
      <div class="as-seg" role="radiogroup" aria-label="Agent">
        <label v-for="o in OPTIONS" :key="o.value" class="as-opt" :class="{ 'is-on': source === o.value }">
          <input type="radio" :name="`${uid}-source`" :value="o.value" :checked="source === o.value" :disabled="ro" @change="setSource(o.value)">
          <Icon :icon="o.icon" aria-hidden="true" /><span>{{ o.label }}</span>
        </label>
      </div>
      <p class="as-help">{{ source === 'here' ? HERE_HELP : SAVED_HELP }}</p>
    </fieldset>

    <div class="as-field">
      <label class="as-label" :for="`${uid}-instructions-text`">{{ source === 'here' ? 'Instructions' : 'Extra instructions for this step (optional)' }}</label>
      <WfVarField
        :id="`${uid}-instructions-text`" :label="source === 'here' ? 'Instructions' : 'Extra instructions'" multiline :rows="5"
        :placeholder="source === 'here' ? 'You triage support emails. Answer in one short paragraph…' : 'Only for this step: answer in French…'"
        v-bind="editor.bindText('instructions')"
      />
    </div>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'
import WfVarField from '../WfVarField.vue'
import { useNodeEditor } from './nodeEditor'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const OPTIONS = Object.freeze([
  { value: 'saved', label: 'Saved agent', icon: 'lucide:bot' },
  { value: 'here', label: 'Build here', icon: 'lucide:pencil-ruler' },
])
const SAVED_HELP = 'The agent\'s own model, instructions and tools. Tool nodes plugged into this step add tools for this step only; a Model node overrides its model here.'
const HERE_HELP = 'An agent made for this step: its instructions here, its model from the Model node (none: the platform default), its tools from the Tool nodes.'

const editor = useNodeEditor()
const uid = `as-${useId()}`
const ro = computed(() => editor.readOnly.value)
const source = computed(() => (editor.data.value.agent_source === 'here' ? 'here' : 'saved'))

/** The person picks where the agent comes from. */
function setSource(value) { editor.set('agent_source', value === 'here' ? 'here' : 'saved') }
</script>

<style scoped>
.as { display: grid; gap: 14px; }
.as-set { display: grid; gap: 6px; min-width: 0; margin: 0; padding: 0; border: 0; }
.as-field { display: grid; gap: 5px; min-width: 0; }
.as-label { padding: 0; font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.as-seg { display: inline-flex; gap: 2px; justify-self: start; padding: 2px; border: 1px solid var(--vm-line-2); border-radius: 8px; background: var(--vm-surface-soft); }
.as-opt {
  position: relative; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 4px 12px; border-radius: 6px;
  color: var(--vm-ink-soft); font-size: 13px; cursor: pointer; transition: background-color .15s, color .15s;
}
.as-opt input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.as-opt :deep(svg) { width: 14px; height: 14px; }
.as-opt:hover { color: var(--vm-ink); }
.as-opt.is-on { background: var(--vm-surface); color: var(--vm-ink); font-weight: 600; box-shadow: 0 1px 2px var(--vm-line-2); }
.as-opt:focus-within { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.as-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
@media (pointer: coarse) { .as-opt { min-height: 44px; } }
@media (prefers-reduced-motion: reduce) { .as-opt { transition: none; } }
</style>
