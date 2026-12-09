<!--
  An AI Agent's MCP server Tool node (ADM-1471, aiAttach.RESOURCE_TOOLS): one MCP server the agent may call, with all of
  its tools (`tools: 'all'`, every tool the server has when the run starts) or only the ticked ones (`tools: [<the
  server's own tool name>]`). The servers and their tools are the apps picker's (catalog.apps, kind 'mcp', key
  `mcp.<server id>`); a tool switched off on the Tools page is listed, disabled. Its connection is part C's status for
  `mcp.<server id>` (Connect / Reconnect, as for an MCP step).
  The server's findings show at their field: mcp.unknown_server, mcp.unknown_tool, app.not_connected.
-->
<template>
  <div class="am">
    <FieldShell :id="`${uid}-srv`" title="MCP server" required :errors="errorsAt('data.server_id')">
      <select
        :id="`${uid}-srv`" class="am-in" name="mcp-server" :value="serverKey" :disabled="ro || (!servers.length && !serverGone)"
        @change="pickServer($event.target.value)"
      >
        <option value="" disabled>{{ catalogLoading ? 'Loading the MCP servers…' : 'Choose an MCP server…' }}</option>
        <option v-if="serverGone" :value="serverKey">{{ data.server_name || `Server ${serverKey}` }} (not found)</option>
        <option v-for="s in servers" :key="s.key" :value="String(s.serverId)">{{ s.name }}</option>
      </select>
    </FieldShell>
    <p v-if="catalogError" class="am-warn" role="alert">
      <Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ catalogError }}</span>
      <button type="button" class="am-btn" @click="editor.catalog?.load()">Try again</button>
    </p>
    <p v-else-if="serverGone" class="am-warn" role="alert">
      <Icon icon="lucide:triangle-alert" aria-hidden="true" />
      <span>This MCP server is no longer one you can use (it was removed or is not shared with you). Choose another.</span>
    </p>
    <div v-else-if="catalogLoaded && !servers.length" class="am-note">
      <Icon icon="lucide:server" aria-hidden="true" />
      <span>You have no MCP servers yet. Add one on the Connectors page.</span>
      <a class="am-btn" :href="CONNECTORS_PATH" target="_blank" rel="noopener"><Icon icon="lucide:external-link" aria-hidden="true" />Open Connectors</a>
    </div>

    <AiToolConnectionField :tool="data" :read-only="ro" />

    <fieldset v-if="hasServer" class="am-tools" :aria-describedby="`${uid}-tools-help`">
      <legend :id="`${uid}-tools-legend`" class="am-label">Tools</legend>
      <label class="am-radio">
        <input type="radio" :name="`${uid}-mode`" value="all" :checked="allTools" :disabled="ro" @change="editor.set('tools', 'all')">
        <span>All tools<span class="am-sub">Every tool the server has when the run starts, new ones included</span></span>
      </label>
      <label class="am-radio">
        <input type="radio" :name="`${uid}-mode`" value="some" :checked="!allTools" :disabled="ro" @change="editor.set('tools', [])">
        <span>Only these tools<span class="am-sub">The agent sees only the tools you tick</span></span>
      </label>
      <p :id="`${uid}-tools-help`" class="am-help">The agent decides which of these tools to call, and with what, as it works.</p>
      <ul v-if="errorsAt('data.tools').length" class="am-errs" role="alert">
        <li v-for="e in errorsAt('data.tools')" :key="e"><Icon icon="lucide:circle-alert" aria-hidden="true" />{{ e }}</li>
      </ul>
      <template v-if="!allTools">
        <p v-if="server && !toolItems.length" class="am-note">This server lists no tools yet.</p>
        <AiCheckList
          v-else :id="`${uid}-list`" :items="toolItems" :model-value="chosenTools" noun="tool"
          :labelled-by="`${uid}-tools-legend`" :disabled="ro" @update:model-value="(v) => editor.set('tools', v)"
        />
      </template>
    </fieldset>
  </div>
</template>

<script setup>
import { computed, onMounted, useId } from 'vue'
import { Icon } from '@iconify/vue'
import FieldShell from './FieldShell.vue'
import AiCheckList from './AiCheckList.vue'
import AiToolConnectionField from './AiToolConnectionField.vue'
import { useNodeEditor } from './nodeEditor'
import { SWITCHED_OFF_REASON, appActions, readApps } from '../picker/wfApps'
import { CONNECTORS_PATH } from '../wfConnections'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const editor = useNodeEditor()
const uid = `am-${useId()}`
const ro = computed(() => editor.readOnly.value)
const data = computed(() => editor.data.value)
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)

// ── the servers: the apps picker's MCP apps ──
onMounted(() => editor.catalog?.load?.())
const catalogLoading = computed(() => !!editor.catalog?.loading?.value)
const catalogLoaded = computed(() => !catalogLoading.value && !!editor.catalog?.loaded?.value)
const catalogError = computed(() => editor.catalog?.appsError?.value || '')
/** The server id of an MCP app: its actions', else its key's (`mcp.<id>`). */
function serverIdOf(app) {
  const fromAction = appActions(app).find((a) => a.kind === 'mcp' && a.serverId !== null && a.serverId !== undefined)?.serverId
  if (fromAction !== undefined) return fromAction
  const raw = String(app.key).startsWith('mcp.') ? app.key.slice(4) : ''
  return raw !== '' ? raw : null                  // the server's UUID (ADM-1452), kept as the string it is

}
const servers = computed(() => readApps(editor.catalog?.apps?.value).filter((a) => a.kind === 'mcp')
  .map((app) => ({ key: app.key, name: app.name, serverId: serverIdOf(app), app }))
  .filter((s) => s.serverId !== null)
  .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })))
const hasServer = computed(() => !(data.value.server_id === null || data.value.server_id === undefined || data.value.server_id === ''))
const serverKey = computed(() => (hasServer.value ? String(data.value.server_id) : ''))
const server = computed(() => servers.value.find((s) => String(s.serverId) === serverKey.value) || null)
const serverGone = computed(() => hasServer.value && catalogLoaded.value && !catalogError.value && !server.value)
function pickServer(id) {
  const s = servers.value.find((x) => String(x.serverId) === String(id))
  if (s) editor.patch({ server_id: s.serverId, server_name: s.name, tools: 'all' })
}

// ── its tools ──
const allTools = computed(() => !Array.isArray(data.value.tools))
const chosenTools = computed(() => (Array.isArray(data.value.tools) ? data.value.tools : []))
// The server's own tool names (an action's `tool_name`), as the server reads them.
const toolItems = computed(() => (server.value ? appActions(server.value.app) : [])
  .filter((a) => a.kind === 'mcp' && a.toolName)
  .map((a) => ({
    value: a.toolName, label: a.label && a.label !== a.toolName ? `${a.label} (${a.toolName})` : a.toolName,
    hint: a.enabled ? a.description : SWITCHED_OFF_REASON, disabled: !a.enabled,
  })))
</script>

<style scoped>
.am { display: grid; gap: 14px; min-width: 0; }
.am-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.am-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.am-note, .am-warn { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 0; font-size: 12px; line-height: 1.5; }
.am-note { color: var(--vm-ink-soft); }
.am-warn { padding: 7px 9px; border-radius: 6px; background: var(--vm-red-soft); color: var(--vm-red-ink); }
.am-note :deep(svg), .am-warn :deep(svg), .am-btn :deep(svg), .am-errs :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; }
.am-btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 3px 9px; border: 1px solid var(--vm-line-2);
  border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 12px; text-decoration: none; cursor: pointer;
}
.am-btn:hover { background: var(--vm-surface-soft); }
.am-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.am-tools { display: grid; gap: 8px; margin: 0; padding: 10px; border: 1px solid var(--vm-line); border-radius: 8px; min-width: 0; }
.am-label { margin: 0; padding: 0; font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.am-radio { display: flex; align-items: flex-start; gap: 8px; min-height: 28px; font-size: 12.5px; color: var(--vm-ink); cursor: pointer; }
.am-radio input { flex: none; width: 15px; height: 15px; margin: 2px 0 0; accent-color: var(--vm-primary); }
.am-radio input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.am-sub { display: block; font-size: 11.5px; line-height: 1.45; color: var(--vm-ink-faint); }
.am-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.am-errs { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.am-errs li { display: flex; gap: 6px; align-items: flex-start; font-size: 12px; line-height: 1.45; color: var(--vm-red-ink); }
@media (pointer: coarse) { .am-in, .am-btn, .am-radio { min-height: 44px; } }
</style>
