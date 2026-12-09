<!--
  An AI Agent's Tool node (ADM-1471 part A, aiAttach.js): an app's action, an MCP tool or a sub-workflow the agent may
  call in this step, granted for this step only. A whole resource has its own settings: a knowledge base
  (AiKnowledgeSettings), a database (AiDatabaseSettings), an MCP server (AiMcpServerSettings).

  - The tool: an app's action by name (the tool list's names offered), an MCP server's tool (chosen in the apps picker),
    or the workflow a sub-workflow tool runs (the agent passes it its input).
  - The connection it calls with: the person's own, in the workflow's workspace (AiToolConnectionField: part C's status
    and Connect button).
  - Its inputs, from the one source of a tool's inputs (GET /api/workflow-graphs/tool-inputs/, settings/toolInputs.js),
    each with a "Set here" switch: on, the value set here is sent (a fixed value or a {{ }} reference to an earlier
    step) and the agent never sees that input; off, the agent fills it when it calls the tool. Which inputs are set
    here follows the server's rule (aiAttach.agentDecides): every input not in `agent_decides`, or, with no list, every
    input that has a value. Wrapped inputs (path / query / headers / body) are read and written nested, with
    toolParams.paramValue / withParam, as a Tool step's are. A required input the
    person fixes must have a value (tool.missing_input). Values are written where a Tool step keeps them, `data.params`
    (ParamFields); the agent's inputs in `data.agent_decides`.
-->
<template>
  <div class="at">
    <AiKnowledgeSettings v-if="kind === 'kb'" />
    <AiDatabaseSettings v-else-if="kind === 'database'" />
    <AiMcpServerSettings v-else-if="kind === 'mcp_server'" />
    <template v-else-if="kind === 'action.subworkflow'">
      <FieldShell :id="`${uid}-wf`" title="Workflow" required :errors="errorsAt('data.workflow_id')" help="The agent runs this workflow's published version, with the input it gives.">
        <select :id="`${uid}-wf`" class="at-in" name="workflow" :value="data.workflow_id ?? ''" :disabled="ro" @change="pickWorkflow($event.target.value)">
          <option value="" disabled>Choose a workflow…</option>
          <option v-for="w in workflows" :key="w.id" :value="w.id">{{ w.name }}{{ w.published ? '' : ' (draft)' }}</option>
        </select>
      </FieldShell>
    </template>

    <template v-else>
      <FieldShell v-if="kind === 'action.mcp_tool'" :id="`${uid}-tool`" title="Tool" :errors="errorsAt('data.tool_name')">
        <p :id="`${uid}-tool`" class="at-fixed" translate="no">{{ data.server_name || 'MCP' }}: {{ data.tool_name || 'Not set' }}</p>
      </FieldShell>
      <FieldShell v-else :id="`${uid}-tool`" title="Tool" required :errors="errorsAt('data.tool')" :help="toolHelp">
        <input
          :id="`${uid}-tool`" class="at-in at-mono" type="text" :list="`${uid}-tools`" :value="data.tool ?? ''" name="tool"
          placeholder="JIRA_SEARCH_ISSUES…" autocomplete="off" spellcheck="false" :disabled="ro"
          @input="editor.set('tool', $event.target.value)"
        >
        <datalist :id="`${uid}-tools`"><option v-for="n in toolNames" :key="n" :value="n" /></datalist>
      </FieldShell>

      <AiToolConnectionField
        :tool="data" :read-only="ro"
      />

      <p v-if="inputsState.loading" class="at-note" role="status"><Icon icon="lucide:loader-circle" class="at-spin" aria-hidden="true" />Loading the tool's inputs…</p>
      <p v-else-if="inputsState.error" class="at-warn" role="alert">
        <Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ inputsState.error }}</span>
        <button type="button" class="at-btn" @click="load(true)">Try again</button>
      </p>

      <fieldset v-if="parameters.length" class="at-inputs">
        <legend class="at-label">Inputs</legend>
        <p class="at-help">Set here: the value you give below is sent, and the agent never sees the input. Off: the agent fills it when it calls the tool.</p>
        <ul class="at-list">
          <li v-for="p in parameters" :key="p.name" class="at-row">
            <span class="at-name">
              <span translate="no">{{ p.field || p.name }}</span>
              <span v-if="p.wrapper" class="at-tag">{{ WRAPPER_TITLES[p.wrapper] || p.wrapper }}</span>
              <span v-if="p.required" class="at-req">required</span>
              <span v-if="decides.has(p.name)" class="at-tag at-tag--agent">The agent decides</span>
            </span>
            <label class="at-switch">
              <input
                type="checkbox" role="switch" :checked="!decides.has(p.name)" :disabled="ro"
                :aria-label="`Set ${p.field || p.name} here`" @change="setDecides(p, !$event.target.checked)"
              >
              <span>Set here</span>
            </label>
          </li>
        </ul>
      </fieldset>
      <p v-else-if="inputsState.items && !parameters.length" class="at-note">This tool takes no inputs.</p>

      <section v-if="fixed.length" class="at-fixed-set" aria-label="Values set here">
        <h4 class="at-label">Values set here</h4>
        <ParamFields :parameters="fixed" />
      </section>
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import FieldShell from './FieldShell.vue'
import ParamFields from './ParamFields.vue'
import AiToolConnectionField from './AiToolConnectionField.vue'
import AiKnowledgeSettings from './AiKnowledgeSettings.vue'
import AiDatabaseSettings from './AiDatabaseSettings.vue'
import AiMcpServerSettings from './AiMcpServerSettings.vue'
import { useNodeEditor } from './nodeEditor'
import { WRAPPER_TITLES, findTool } from './toolParams'
import { loadToolInputs, toolInputsState } from './toolInputs'
import { agentDecides, agentDecidesPatch, toolParameters, toolRef } from '../aiAttach'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const editor = useNodeEditor()
const uid = `at-${useId()}`
const ro = computed(() => editor.readOnly.value)
const data = computed(() => editor.data.value)
const kind = computed(() => data.value.tool_type || 'action.tool')
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)

// ── the tool ──
const tools = computed(() => editor.catalog?.tools?.value || [])
const toolNames = computed(() => editor.catalog?.toolNames?.value || [])
const catalogTool = computed(() => (kind.value === 'action.tool' ? findTool(tools.value, data.value.tool) : null))
const toolHelp = computed(() => catalogTool.value?.description || 'An app\'s action the agent may call in this step.')
const workflows = computed(() => editor.lists.value.workflows || [])
function pickWorkflow(id) {
  const w = workflows.value.find((x) => x.id === id)
  editor.patch({ workflow_id: id || null, workflow_name: w ? w.name : '' })
}

// ── its inputs ──
const named = computed(() => toolRef(data.value))
const inputsState = computed(() => (named.value.tool ? toolInputsState(named.value.tool, named.value.serverId) : { loading: false, error: '', items: null }))
function load(force = false) { if (named.value.tool) loadToolInputs(named.value.tool, { serverId: named.value.serverId, force }) }
let timer = null
watch(() => `${named.value.serverId ?? ''}|${named.value.tool}`, (_now, before) => {
  clearTimeout(timer)
  if (before === undefined) load()
  else timer = setTimeout(() => load(), 350)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(timer))
const parameters = computed(() => toolParameters(inputsState.value.items))
const decides = computed(() => agentDecides(inputsState.value.items, data.value))
const fixed = computed(() => parameters.value.filter((p) => !decides.value.has(p.name)))
function setDecides(p, on) {
  editor.patch(agentDecidesPatch(inputsState.value.items, data.value, p, on))
  editor.announce(on ? `The agent decides ${p.field || p.name}.` : `Set ${p.field || p.name} here.`)
}
</script>

<style scoped>
.at { display: grid; gap: 14px; min-width: 0; }
.at-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.at-mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.at-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.at-fixed { margin: 0; font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; color: var(--vm-ink); overflow-wrap: anywhere; }
.at-label { margin: 0; padding: 0; font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.at-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.at-note { display: flex; gap: 6px; align-items: center; margin: 0; font-size: 12px; color: var(--vm-ink-soft); }
.at-warn { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 0; padding: 7px 9px; border-radius: 6px; background: var(--vm-red-soft); color: var(--vm-red-ink); font-size: 12px; }
.at-note :deep(svg), .at-warn :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; }
.at-spin { animation: at-spin 1s linear infinite; }
@keyframes at-spin { to { transform: rotate(360deg); } }
.at-btn { min-height: 28px; padding: 3px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 12px; cursor: pointer; }
.at-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.at-inputs { display: grid; gap: 8px; margin: 0; padding: 10px; border: 1px solid var(--vm-line); border-radius: 8px; min-width: 0; }
.at-list { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
.at-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 36px; padding: 2px 4px; border-radius: 6px; }
.at-row:hover { background: var(--vm-surface-soft); }
.at-name { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; color: var(--vm-ink); overflow-wrap: anywhere; }
.at-tag, .at-req { padding: 0 6px; border-radius: 999px; font-family: inherit; font-size: 11px; line-height: 16px; }
.at-tag { border: 1px solid var(--vm-line-2); color: var(--vm-ink-soft); }
.at-tag--agent { border-color: transparent; background: var(--vm-primary-soft); color: var(--vm-ink); }
.at-req { background: var(--vm-red-soft); color: var(--vm-red-ink); font-weight: 600; }
.at-switch { display: inline-flex; flex: none; align-items: center; gap: 6px; min-height: 28px; font-size: 12px; color: var(--vm-ink-soft); cursor: pointer; }
.at-switch input { width: 15px; height: 15px; accent-color: var(--vm-primary); }
.at-switch input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.at-fixed-set { display: grid; gap: 8px; }
@media (prefers-reduced-motion: reduce) { .at-spin { animation: none; } }
@media (pointer: coarse) { .at-in, .at-btn, .at-switch, .at-row { min-height: 44px; } }
</style>
