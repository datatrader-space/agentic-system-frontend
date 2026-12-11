<!--
  A "Run agent" step's settings (ADM-1333): the agent, the prompt, the workflows the agent may run in this step (ADM-1399),
  and the output (text, a JSON object, or typed schema fields that downstream steps pick as nodes.<id>.output.<field>).
  The step window (ADM-1413 plan §4.2) shows it in two places: `section="agent"` on the Agent tab (the agent, chosen or
  made in AgentRunPicker (ADM-1465), the workflows it may use, and its Code workspace: ADM-1466, CodeWorkspaceField),
  `section="settings"` on the Settings tab (the task of this step only: the prompt and the output; the window adds
  the notes). Nothing of the agent is set per step. Changes go into the window's draft; the schema rows and the
  workflow list are written as a whole list.
-->
<template>
  <div class="ar">
    <!-- A saved agent or one built here (ADM-1471, AgentSourceField); the picker only for a saved one. -->
    <AgentSourceField v-if="section === 'agent'" />
    <AgentRunPicker v-if="section === 'agent' && !builtHere" />

    <div v-if="section === 'settings'" class="ar-field">
      <label class="ar-label" :for="`${uid}-prompt`">Prompt<span class="ar-star" aria-hidden="true">*</span><span class="ar-sr"> (required)</span></label>
      <WfVarField
        :id="`${uid}-prompt`" label="Prompt" multiline :rows="6"
        placeholder="What should the agent do? Type {{ to insert a value from an earlier step."
        v-bind="editor.bindText('prompt')"
      />
    </div>
    <StepInputField v-if="section === 'settings'" />

    <fieldset v-if="section === 'agent'" class="ar-schema" :aria-describedby="`${uid}-wf-help`">
      <legend class="ar-label">Workflows this agent may use</legend>
      <input
        v-if="workflowChoices.length > 6" v-model="workflowFilter" class="ar-in" type="search"
        placeholder="Search workflows…" aria-label="Search workflows" autocomplete="off"
      >
      <p v-if="!workflowChoices.length" class="ar-help">No other workflows yet. Build and publish one to give it to this agent.</p>
      <ul v-else class="ar-wf-list">
        <li v-for="w in shownWorkflows" :key="w.id">
          <label class="ar-wf">
            <input type="checkbox" :checked="pickedWorkflows.includes(w.id)" @change="toggleWorkflow(w.id, $event.target.checked)">
            <span class="ar-wf-name">{{ w.name }}</span>
            <span v-if="w.missing" class="ar-wf-tag">not found</span>
            <span v-else-if="!w.published" class="ar-wf-tag">draft</span>
          </label>
        </li>
      </ul>
      <p :id="`${uid}-wf-help`" class="ar-help">
        Besides the agent's own assigned workflows. Picking one here is your approval: the agent runs its published
        version in this step without asking.
      </p>
    </fieldset>

    <CodeWorkspaceField v-if="section === 'agent'" />
    <!-- ADM-1548: with a project, Full or Read only (a QA step reads and runs tests, never edits) -->
    <CodeAccessField v-if="section === 'agent' && editor.data.value.code_workspace" />

    <div v-if="section === 'settings'" class="ar-field">
      <label class="ar-label" :for="`${uid}-mode`">Output</label>
      <select :id="`${uid}-mode`" class="ar-in" :value="mode" @change="editor.set('output_mode', $event.target.value, 'Output')">
        <option value="text">Text</option>
        <option value="json">JSON object</option>
        <option value="schema">Typed fields (JSON schema)</option>
      </select>
    </div>
    <MatchNextStep v-if="section === 'settings'" />

    <!-- The typed fields: the editor the Model call's Structured output shares (ADM-1471). -->
    <OutputFieldsEditor v-if="section === 'settings' && mode === 'schema'" />
  </div>
</template>

<script setup>
import { computed, ref, useId } from 'vue'
import WfVarField from '../WfVarField.vue'
import AgentRunPicker from './AgentRunPicker.vue'
import CodeWorkspaceField from './CodeWorkspaceField.vue'
import CodeAccessField from './CodeAccessField.vue'
import { useNodeEditor } from './nodeEditor'
import StepInputField from './StepInputField.vue'
import MatchNextStep from './MatchNextStep.vue'
import OutputFieldsEditor from './OutputFieldsEditor.vue'
import AgentSourceField from './AgentSourceField.vue'

defineProps({ section: { type: String, default: 'settings', validator: (v) => ['agent', 'settings'].includes(v) } })

const editor = useNodeEditor()
const uid = `ar-${useId()}`
const mode = computed(() => editor.data.value.output_mode || 'text')
const builtHere = computed(() => editor.data.value.agent_source === 'here')

// Workflows (ADM-1399): stored as public ids in data.workflows. One that is no longer listed (deleted, or no longer
// shared) still shows, marked, so it can be unticked; Publish refuses it.
const workflowFilter = ref('')
const pickedWorkflows = computed(() => (Array.isArray(editor.data.value.workflows) ? editor.data.value.workflows.map(String) : []))
const workflowChoices = computed(() => {
  const listed = editor.lists.value.workflows || []
  const known = new Set(listed.map((w) => w.id))
  const missing = pickedWorkflows.value.filter((id) => !known.has(id)).map((id) => ({ id, name: id, published: false, missing: true }))
  return [...missing, ...listed]
})
const shownWorkflows = computed(() => {
  const q = workflowFilter.value.trim().toLowerCase()
  return q ? workflowChoices.value.filter((w) => w.name.toLowerCase().includes(q) || pickedWorkflows.value.includes(w.id)) : workflowChoices.value
})
function toggleWorkflow(id, on) {
  const rest = pickedWorkflows.value.filter((x) => x !== id)
  editor.set('workflows', on ? [...rest, id] : rest, 'Workflows')
}
</script>

<style scoped>
.ar { display: grid; gap: 14px; }
.ar-field { display: grid; gap: 5px; min-width: 0; }
.ar-label { font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.ar-star { margin-left: 2px; color: var(--vm-red-ink); }
.ar-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; }
.ar-in {
  width: 100%; min-height: 34px; padding: 6px 8px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.ar-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.ar-schema { display: grid; gap: 8px; margin: 0; padding: 10px; border: 1px solid var(--vm-line); border-radius: 8px; }
.ar-help { margin: 0; font-size: 12px; color: var(--vm-ink-faint); }
.ar-wf-list { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; max-height: 200px; overflow-y: auto; }
.ar-wf { display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 4px 6px; border-radius: 6px; font-size: 13px; color: var(--vm-ink); cursor: pointer; }
.ar-wf:hover { background: var(--vm-primary-soft); }
.ar-wf input { accent-color: var(--vm-primary); }
.ar-wf input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.ar-wf-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ar-wf-tag { flex: none; padding: 1px 6px; border-radius: 999px; background: var(--vm-amber-soft, #FEF3C7); color: var(--vm-amber-ink); font-size: 11px; font-weight: 600; }
.ar-help code { font-family: var(--vm-font-mono, ui-monospace, monospace); }
@media (pointer: coarse) { .ar-in, .ar-wf { min-height: 44px; } }
</style>
