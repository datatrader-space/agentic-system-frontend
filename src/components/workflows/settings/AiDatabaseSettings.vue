<!--
  An AI Agent's database Tool node (ADM-1471, aiAttach.RESOURCE_TOOLS): one of the workflow's workspace's database
  connections (dataLists.loadConnections) and the tables of it the agent may use (its schema, dataLists.loadSchema),
  ticked in a list, with "Allow writes" off unless the person turns it on. Written as
  { connection_id, connection_name, engine, tables: [<name as the schema lists it>], allow_writes }.
  - Only an engine with tables can be given (STEP_ENGINES['ai.tool']: PostgreSQL, MySQL, SQL Server, MongoDB); a Redis
    connection is listed, disabled, with the reason.
  - Choosing another connection clears the tables and turns writes off.
  - A Read only connection cannot write: the switch is off and disabled, with that reason.
  - Its status (WfConnectionStatus, `database.<id>`): usable or not, read only or read and write.
  The server's findings show at their field: database.unknown_connection, database.unknown_table.
-->
<template>
  <div class="ad">
    <FieldShell :id="`${uid}-conn`" title="Connection" required :errors="errorsAt('data.connection_id')" help="The agent works with this connection's own credentials.">
      <select
        :id="`${uid}-conn`" class="ad-in" name="connection" :value="connectionId" :disabled="ro || !conns.items"
        :aria-describedby="`${uid}-conn-help`" @change="pickConnection($event.target.value)"
      >
        <option value="" disabled>{{ conns.loading ? 'Loading the connections…' : 'Choose a connection…' }}</option>
        <option v-if="connectionGone" :value="connectionId">{{ data.connection_name || 'This connection' }} (not found)</option>
        <option v-for="o in options" :key="o.value" :value="o.value" :disabled="o.disabled">{{ o.label }}</option>
      </select>
    </FieldShell>
    <p v-if="conns.error" class="ad-warn" role="alert">
      <Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ conns.error }}</span>
      <button type="button" class="ad-btn" @click="reloadConnections">Try again</button>
    </p>
    <p v-else-if="connectionGone" class="ad-warn" role="alert">
      <Icon icon="lucide:triangle-alert" aria-hidden="true" />
      <span>This connection is no longer one you can use (it was deleted or is not shared with you). Choose another.</span>
    </p>
    <p v-else-if="noneUsable" class="ad-note">
      <Icon icon="lucide:database" aria-hidden="true" />
      <span>No PostgreSQL, MySQL, SQL Server or MongoDB connection in this workspace yet. Add one under Connectors, Databases.</span>
    </p>
    <p v-if="hasRedis" class="ad-note"><Icon icon="lucide:info" aria-hidden="true" /><span>{{ REDIS_REASON }}</span></p>

    <AiToolConnectionField :tool="data" :read-only="ro" />

    <FieldShell
      v-if="connection" :id="`${uid}-tables`" :title="mongo ? 'Collections' : 'Tables'" required group
      :errors="errorsAt('data.tables')" :help="help"
    >
      <p v-if="schema.loading && !schema.items" class="ad-note" role="status">
        <Icon icon="lucide:loader-circle" class="ad-spin" aria-hidden="true" />Reading the {{ nouns }}…
      </p>
      <p v-else-if="schema.error" class="ad-warn" role="alert">
        <Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ schema.error }}</span>
        <button type="button" class="ad-btn" @click="refreshSchema">Try again</button>
      </p>
      <template v-else-if="schema.items">
        <p v-if="!tableItems.length && !chosenTables.length" class="ad-note">The connection's user sees no {{ nouns }} in this database.</p>
        <AiCheckList
          v-else :id="`${uid}-list`" :items="tableItems" :model-value="chosenTables" :noun="mongo ? 'collection' : 'table'"
          :labelled-by="`${uid}-tables-title`" :described-by="`${uid}-tables-help`" :disabled="ro" @update:model-value="pickTables"
        />
        <button type="button" class="ad-btn ad-again" :disabled="schema.loading" @click="refreshSchema">
          <Icon icon="lucide:refresh-cw" aria-hidden="true" />{{ schema.loading ? `Reading the ${nouns}…` : `Read the ${nouns} again` }}
        </button>
      </template>
    </FieldShell>

    <div v-if="connection" class="ad-writes">
      <label class="ad-switch" :class="{ 'is-off': !writable }">
        <input
          type="checkbox" role="switch" :checked="writable && !!data.allow_writes" :disabled="ro || !writable"
          :aria-describedby="`${uid}-writes-help`" @change="editor.set('allow_writes', $event.target.checked)"
        >
        <span>Allow writes</span>
      </label>
      <p :id="`${uid}-writes-help`" class="ad-help">{{ writesHelp }}</p>
    </div>
  </div>
</template>

<script setup>
import { computed, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import FieldShell from './FieldShell.vue'
import AiCheckList from './AiCheckList.vue'
import AiToolConnectionField from './AiToolConnectionField.vue'
import { useNodeEditor } from './nodeEditor'
import { STEP_ENGINES, connectionOptions, connectionsState, findConnection, loadConnections, loadSchema, schemaState } from './dataLists'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const ENGINES = STEP_ENGINES['ai.tool']
const REDIS_REASON = 'A Redis connection cannot be given to an agent: it has no tables to choose.'

const editor = useNodeEditor()
const uid = `ad-${useId()}`
const ro = computed(() => editor.readOnly.value)
const data = computed(() => editor.data.value)
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)

// ── the connection: the workflow's workspace's ──
const workspace = computed(() => editor.doc.meta.workspace ?? null)
watch(workspace, (ws) => loadConnections(ws), { immediate: true })
function reloadConnections() { loadConnections(workspace.value, { force: true }) }
const conns = computed(() => connectionsState(workspace.value))
const connectionId = computed(() => (data.value.connection_id === null || data.value.connection_id === undefined ? '' : String(data.value.connection_id)))
const connection = computed(() => findConnection(workspace.value, connectionId.value))
const loaded = computed(() => Array.isArray(conns.value.items) && !conns.value.loading)
const connectionGone = computed(() => loaded.value && connectionId.value !== '' && !connection.value)
const usable = (c) => ENGINES.includes(c.engine)
const noneUsable = computed(() => loaded.value && !(conns.value.items || []).some(usable))
const hasRedis = computed(() => (conns.value.items || []).some((c) => c.engine === 'redis'))
// Every connection, by its label ("Orders DB (PostgreSQL, read only)"); one without tables is disabled.
const options = computed(() => {
  const all = conns.value.items || []
  return connectionOptions(all, null).map(([value, label]) => {
    const c = all.find((x) => x.id === value)
    return usable(c) ? { value: String(value), label, disabled: false } : { value: String(value), label: `${label}: no tables`, disabled: true }
  })
})
function pickConnection(id) {
  const c = findConnection(workspace.value, id)
  if (!c || !usable(c)) return
  editor.patch({ connection_id: String(c.id), connection_name: c.name || '', engine: c.engine || '', tables: [], allow_writes: false })
}

// ── its tables ──
const mongo = computed(() => (connection.value?.engine || data.value.engine) === 'mongodb')
const nouns = computed(() => (mongo.value ? 'collections' : 'tables'))
watch(() => (connection.value ? connectionId.value : ''), (id) => { if (id) loadSchema(id) }, { immediate: true })
function refreshSchema() { if (connectionId.value) loadSchema(connectionId.value, { fresh: true }) }
const schema = computed(() => schemaState(connectionId.value))
const tableItems = computed(() => (schema.value.items || []).filter((t) => t && t.name)
  .map((t) => ({ value: t.name, label: t.name, hint: t.kind === 'view' ? 'View' : '' })))
const chosenTables = computed(() => (Array.isArray(data.value.tables) ? data.value.tables : []))
function pickTables(names) { editor.set('tables', names) }

// ── writes ──
const writable = computed(() => connection.value?.access === 'read_write')
const help = computed(() => (mongo.value
  ? 'The agent may find, count and aggregate only in the ticked collections. It inserts, updates and deletes documents only when Allow writes is on.'
  : 'The agent may read only the ticked tables (select). It inserts, updates, upserts and deletes only when Allow writes is on. It cannot send a raw SQL query, which could reach any table.'))
const writesHelp = computed(() => (writable.value
  ? 'Off: the agent only reads. On: it may also change rows in the ticked tables.'
  : 'This connection is read only, so the agent can only read. Writes need a Read and write connection.'))
</script>

<style scoped>
.ad { display: grid; gap: 14px; min-width: 0; }
.ad-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.ad-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.ad-note, .ad-warn { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 0; font-size: 12px; line-height: 1.5; }
.ad-note { color: var(--vm-ink-soft); }
.ad-warn { padding: 7px 9px; border-radius: 6px; background: var(--vm-red-soft); color: var(--vm-red-ink); }
.ad-note :deep(svg), .ad-warn :deep(svg), .ad-btn :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; }
.ad-btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 3px 9px; border: 1px solid var(--vm-line-2);
  border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 12px; cursor: pointer;
}
.ad-btn:hover:not(:disabled) { background: var(--vm-surface-soft); }
.ad-btn:disabled { opacity: .55; cursor: not-allowed; }
.ad-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.ad-again { justify-self: start; }
.ad-writes { display: grid; gap: 4px; padding: 10px; border: 1px solid var(--vm-line); border-radius: 8px; }
.ad-switch { display: inline-flex; align-items: center; gap: 8px; min-height: 28px; font-size: 12.5px; font-weight: 600; color: var(--vm-ink); cursor: pointer; }
.ad-switch.is-off { color: var(--vm-ink-soft); cursor: not-allowed; }
.ad-switch input { width: 15px; height: 15px; accent-color: var(--vm-primary); cursor: inherit; }
.ad-switch input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.ad-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.ad-spin { animation: ad-spin 1s linear infinite; }
@keyframes ad-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ad-spin { animation: none; } }
@media (pointer: coarse) { .ad-in, .ad-btn, .ad-switch { min-height: 44px; } }
</style>
