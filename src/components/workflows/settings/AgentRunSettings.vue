<!--
  A "Run agent" step's settings (ADM-1333): the agent, the prompt, the workflows the agent may run in this step (ADM-1399),
  and the output (text, a JSON object, or typed schema fields that downstream steps pick as nodes.<id>.output.<field>).
  The step window (ADM-1413 plan §4.2) shows it in two places: `section="agent"` on the Agent tab (the agent, the
  workflows it may use, and its Code workspace: ADM-1466, CodeWorkspaceField), `section="settings"` on the Settings tab (the prompt and the output). Changes go into the
  window's draft; the schema rows and the workflow list are written as a whole list.
-->
<template>
  <div class="ar">
    <div v-if="section === 'agent'" class="ar-field">
      <label class="ar-label" :for="`${uid}-agent`">Agent<span class="ar-star" aria-hidden="true">*</span><span class="ar-sr"> (required)</span></label>
      <select :id="`${uid}-agent`" class="ar-in" :value="agentIndex" @change="pickAgent($event.target.value)">
        <option v-if="agentIndex === ''" value="" disabled>{{ editor.data.value.agent_id ? `Saved agent #${editor.data.value.agent_id} (not in your list)` : 'Choose an agent…' }}</option>
        <option v-for="(a, i) in agents" :key="a.id" :value="String(i)">{{ a.name }}</option>
      </select>
      <p v-if="editor.doc.agentsError.value" class="ar-warn" role="alert">{{ editor.doc.agentsError.value }}</p>
    </div>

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

    <div v-if="section === 'settings'" class="ar-field">
      <label class="ar-label" :for="`${uid}-mode`">Output</label>
      <select :id="`${uid}-mode`" class="ar-in" :value="mode" @change="editor.set('output_mode', $event.target.value, 'Output')">
        <option value="text">Text</option>
        <option value="json">JSON object</option>
        <option value="schema">Typed fields (JSON schema)</option>
      </select>
    </div>
    <MatchNextStep v-if="section === 'settings'" />

    <fieldset v-if="section === 'settings' && mode === 'schema'" class="ar-schema">
      <legend class="ar-label">Output fields</legend>
      <div v-for="(f, i) in schema" :key="i" class="ar-row">
        <input
          class="ar-in mono" type="text" placeholder="field" :aria-label="`Field ${i + 1} name`" :value="f.name"
          autocomplete="off" spellcheck="false"
          @input="setField(i, { name: $event.target.value })"
        >
        <select class="ar-in ar-type" :aria-label="`Field ${i + 1} type`" :value="f.type || 'string'" @change="setField(i, { type: $event.target.value })">
          <option v-for="t in TYPES" :key="t">{{ t }}</option>
        </select>
        <label class="ar-req"><input type="checkbox" :checked="!!f.required" @change="setField(i, { required: $event.target.checked })">Required</label>
        <OutputFieldEnum :index="i" />
        <button type="button" class="ar-icon-btn" :aria-label="`Remove field ${i + 1}`" @click="removeField(i)">
          <Icon icon="lucide:x" aria-hidden="true" />
        </button>
      </div>
      <button type="button" class="ar-add" @click="addField"><Icon icon="lucide:plus" aria-hidden="true" />Add field</button>
      <p class="ar-help">The agent must answer with these fields; later steps read them as <code translate="no">nodes.&lt;id&gt;.output.&lt;field&gt;</code>.</p>
    </fieldset>
  </div>
</template>

<script setup>
import { computed, ref, useId } from 'vue'
import { Icon } from '@iconify/vue'
import WfVarField from '../WfVarField.vue'
import CodeWorkspaceField from './CodeWorkspaceField.vue'
import { useNodeEditor } from './nodeEditor'
import StepInputField from './StepInputField.vue'
import MatchNextStep from './MatchNextStep.vue'
import OutputFieldEnum from './OutputFieldEnum.vue'

defineProps({ section: { type: String, default: 'settings', validator: (v) => ['agent', 'settings'].includes(v) } })

const TYPES = ['string', 'number', 'boolean', 'object', 'array']
const editor = useNodeEditor()
const uid = `ar-${useId()}`
const agents = computed(() => editor.lists.value.agents)
const mode = computed(() => editor.data.value.output_mode || 'text')
const schema = computed(() => (Array.isArray(editor.data.value.output_schema) ? editor.data.value.output_schema : []))

const agentIndex = computed(() => {
  const i = agents.value.findIndex((a) => String(a.id) === String(editor.data.value.agent_id))
  return i === -1 ? '' : String(i)
})
function pickAgent(index) {
  const a = agents.value[Number(index)]
  if (a) editor.patch({ agent_id: a.id, agent_name: a.name }, 'Agent')
}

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

const writeSchema = (next) => editor.set('output_schema', next, 'Output fields')
function setField(i, change) { writeSchema(schema.value.map((f, j) => (j === i ? { ...f, ...change } : f))) }
function addField() { writeSchema([...schema.value, { name: '', type: 'string', required: false }]) }
function removeField(i) { writeSchema(schema.value.filter((_, j) => j !== i)) }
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
.ar-in.mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.ar-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.ar-warn { margin: 0; font-size: 12px; color: var(--vm-amber-ink); }
.ar-schema { display: grid; gap: 8px; margin: 0; padding: 10px; border: 1px solid var(--vm-line); border-radius: 8px; }
.ar-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.ar-row .ar-in { flex: 1; min-width: 0; }
.ar-row .ar-type { flex: 0 0 110px; }
.ar-req { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--vm-ink-soft); white-space: nowrap; cursor: pointer; }
.ar-req input { accent-color: var(--vm-primary); }
.ar-icon-btn {
  display: grid; place-items: center; width: 32px; height: 32px; border: 1px solid transparent; border-radius: 6px;
  background: none; color: var(--vm-ink-faint); cursor: pointer;
}
.ar-icon-btn:hover { color: var(--vm-red-ink); background: var(--vm-red-soft); }
.ar-icon-btn :deep(svg), .ar-add :deep(svg) { width: 14px; height: 14px; }
.ar-icon-btn:focus-visible, .ar-add:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.ar-add {
  justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 10px;
  border: 1px dashed var(--vm-line-2); border-radius: 6px; background: none; color: var(--vm-link); font: inherit; font-size: 12px; cursor: pointer;
}
.ar-add:hover { background: var(--vm-primary-soft); border-color: var(--vm-primary-line); }
.ar-help { margin: 0; font-size: 12px; color: var(--vm-ink-faint); }
.ar-wf-list { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; max-height: 200px; overflow-y: auto; }
.ar-wf { display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 4px 6px; border-radius: 6px; font-size: 13px; color: var(--vm-ink); cursor: pointer; }
.ar-wf:hover { background: var(--vm-primary-soft); }
.ar-wf input { accent-color: var(--vm-primary); }
.ar-wf input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.ar-wf-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ar-wf-tag { flex: none; padding: 1px 6px; border-radius: 999px; background: var(--vm-amber-soft, #FEF3C7); color: var(--vm-amber-ink); font-size: 11px; font-weight: 600; }
.ar-help code { font-family: var(--vm-font-mono, ui-monospace, monospace); }
@media (pointer: coarse) { .ar-in, .ar-add, .ar-wf { min-height: 44px; } .ar-icon-btn { width: 44px; height: 44px; } }
</style>
