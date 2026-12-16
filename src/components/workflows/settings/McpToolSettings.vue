<!--
  An MCP tool step's settings (ADM-1333): the agent whose credentials and assigned tools the call runs with, the server
  and tool (chosen when the step was added, shown here), and the call's parameters. The output is { text, result, … }:
  `result` keeps the tool's structure (backend B10), so later steps read nodes.<id>.output.result.<path>.

  The parameters (ADM-1413 plan §4.3) are the MCP tool's `input_schema` properties drawn as real fields (ParamFields,
  toolParams.paramsFromSchema), found in the catalog's MCP list by server id and tool name (raw or MCP_<SLUG>_<RAW>).
  They are saved in `data.params`, which the engine reads (executor.py `_run_mcp_tool`). A tool with no schema is
  edited as key and value rows.
-->
<template>
  <div class="mt">
    <div class="mt-field">
      <label class="mt-label" :for="`${uid}-agent`">Agent</label>
      <select :id="`${uid}-agent`" class="mt-in" :value="agentIndex" :aria-describedby="`${uid}-agent-help`" @change="pickAgent($event.target.value)">
        <option v-if="agentIndex === ''" value="" disabled>Choose an agent…</option>
        <option v-for="(a, i) in agents" :key="a.id" :value="String(i)">{{ a.name }}</option>
      </select>
      <p :id="`${uid}-agent-help`" class="mt-help">The call runs with this agent's connections and assigned tools.</p>
    </div>
    <dl class="mt-facts">
      <div><dt>MCP server</dt><dd translate="no">{{ editor.data.value.server_name || (editor.data.value.server_id ? 'Unnamed server' : 'Not set')
 }}</dd></div>
      <div><dt>Tool</dt><dd translate="no">{{ editor.data.value.tool_name || 'Not set' }}</dd></div>
    </dl>
    <WfConnectionStatus :connection-ref="stepConnectionRef('action.mcp_tool', editor.data.value) || ''" :read-only="editor.readOnly.value" />
    <p v-if="mcpTool?.description" class="mt-help">{{ mcpTool.description }}</p>
    <p v-if="catalogError" class="mt-warn" role="alert">{{ catalogError }}</p>
    <ParamFields :parameters="declared" :empty-help="emptyHelp" />
    <p class="mt-help">One direct MCP call, no model. It runs on the workflow's own authorization, within the chosen agent's tools: to have a person approve first, put an Approval step before it.</p>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import ParamFields from './ParamFields.vue'
import WfConnectionStatus from '../WfConnectionStatus.vue'
import { stepConnectionRef } from '../wfConnections'
import { findMcpTool, paramsFromSchema } from './toolParams'
import { useNodeEditor } from './nodeEditor'

const editor = useNodeEditor()
const uid = `mt-${useId()}`
const agents = computed(() => editor.lists.value.agents)
const mcpTool = computed(() => findMcpTool(editor.catalog?.mcp?.value?.servers, editor.data.value.server_id, editor.data.value.tool_name))
const declared = computed(() => paramsFromSchema(mcpTool.value?.input_schema))
const catalogError = computed(() => editor.catalog?.mcpError?.value || '')
const emptyHelp = computed(() => (mcpTool.value
  ? 'This tool declares no parameters. Give any it takes as keys and values.'
  : 'This tool is not in the MCP list yet, so its parameters cannot be listed. Give them as keys and values.'))
const agentIndex = computed(() => {
  const i = agents.value.findIndex((a) => String(a.id) === String(editor.data.value.agent_id))
  return i === -1 ? '' : String(i)
})
function pickAgent(index) {
  const a = agents.value[Number(index)]
  if (a) editor.patch({ agent_id: a.id, agent_name: a.name }, 'Agent')
}
</script>

<style scoped>
.mt { display: grid; gap: 14px; }
.mt-field { display: grid; gap: 5px; }
.mt-label { font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.mt-in {
  width: 100%; min-height: 34px; padding: 6px 8px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.mt-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.mt-warn { margin: 0; padding: 7px 9px; border-radius: 6px; background: var(--vm-red-soft); color: var(--vm-red-ink); font-size: 12px; }
.mt-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.mt-facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 8px; margin: 0; }
.mt-facts div { padding: 8px 10px; border: 1px solid var(--vm-line); border-radius: 6px; background: var(--vm-surface-soft); }
.mt-facts dt { font-size: 11px; font-weight: 600; color: var(--vm-ink-faint); }
.mt-facts dd { margin: 2px 0 0; font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; color: var(--vm-ink); overflow-wrap: anywhere; }
@media (pointer: coarse) { .mt-in { min-height: 44px; } }
</style>
