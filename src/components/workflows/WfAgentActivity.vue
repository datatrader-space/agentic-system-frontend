<!--
  The Console's Agent tab (ADM-1588): what each agent step of the shown run did, drawn on the chat's own Work rail
  (WorkTimeline.vue, the Claude Code style): what the agent wrote, each tool call with its IN and OUT, its answer. One
  section per turn of an agent step (a step that ran again, after a retry or a loop back, has one per pass), newest
  open. While a turn runs it is read again every few seconds, so the rail grows as the agent works.

  The server sends the rows already in WorkTimeline's shape (`agent/services/workflow_graph/agent_activity.py`). A long
  IN or OUT comes as its first lines and a ref; WorkTimeline loads the whole text on expand from the turn's chat.
-->
<template>
  <div class="wfb-agent" data-test="wf-agent-activity">
    <p v-if="!runId" class="wfb-console__empty">Run the workflow, or open a run from the Runs tab, to see what its agent steps do here.</p>
    <p v-else-if="error" class="wfb-console__error" role="alert">{{ error }} <button type="button" class="wfb-btn is-small" @click="loadTurns">Try again</button></p>
    <p v-else-if="loading && !turns.length" class="wfb-console__empty" role="status">Loading…</p>
    <p v-else-if="loaded && !turns.length" class="wfb-console__empty">No agent step has run in this run{{ moving ? ' yet' : '' }}.</p>
    <ol v-else class="wfb-agent__turns">
      <li v-for="t in turns" :key="t.id" class="wfb-agent__turn">
        <button type="button" class="wfb-agent__head" :aria-expanded="isOpen(t) ? 'true' : 'false'"
                :aria-controls="`wfb-agent-${t.id}`" data-test="wf-agent-turn" @click="toggle(t)">
          <Icon :icon="t.running ? 'lucide:loader-circle' : (t.failed ? 'lucide:circle-alert' : 'lucide:bot')"
                :class="{ 'wf-spin': t.running, 'is-failed': t.failed, 'is-running': t.running }" aria-hidden="true" />
          <span class="wfb-agent__title">{{ titleOf(t.node_id) }}</span>
          <span v-if="t.pass > 1" class="wfb-agent__pass">pass {{ t.pass }}</span>
          <span class="wfb-agent__who">{{ t.agent }}</span>
          <span class="wfb-agent__state">{{ t.running ? 'working…' : fmtTime(t.started_at) }}</span>
          <Icon :icon="isOpen(t) ? 'lucide:chevron-down' : 'lucide:chevron-right'" aria-hidden="true" />
        </button>
        <div v-if="isOpen(t)" :id="`wfb-agent-${t.id}`" class="wfb-agent__body">
          <p v-if="detail[t.id]?.error" class="wfb-console__error" role="alert">{{ detail[t.id].error }}</p>
          <p v-else-if="!detail[t.id]?.steps" class="wfb-console__empty" role="status">Loading…</p>
          <p v-else-if="!detail[t.id].steps.length" class="wfb-console__empty">{{ t.running ? 'The agent is starting…' : 'This turn did nothing that is recorded.' }}</p>
          <WorkTimeline v-else :steps="detail[t.id].steps" :finished="!t.running" :running="t.running"
                        :status-label="t.running ? (detail[t.id].status || 'Working') : ''"
                        :conversation-id="t.id" />
        </div>
      </li>
    </ol>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import WorkTimeline from '@/components/chat/WorkTimeline.vue'
import defaultApi from '@/services/api'
import { serverSentence } from '@/utils/workflowAccess'
import { runStopKind } from '@/utils/workflowRunPolling'

const props = defineProps({
  runId: { type: [String, Number], default: '' },
  // The run's status: while it moves, the turns are read again (POLL_MS).
  status: { type: String, default: '' },
  titleOf: { type: Function, default: (id) => id },
  api: { type: Object, default: () => defaultApi },
})

const POLL_MS = 3000
const turns = ref([])
const loading = ref(false)
const loaded = ref(false)
const error = ref('')
const detail = reactive({})
const open = reactive({})
const moving = computed(() => !!props.status && !runStopKind(props.status))
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })
const fmtTime = (iso) => { try { return iso ? timeFmt.format(new Date(iso)) : '' } catch { return '' } }

// A turn is open when the person opened it, else when it is the one running, else when it is the newest.
function isOpen(t) {
  if (open[t.id] != null) return open[t.id]
  const running = turns.value.find((x) => x.running)
  return running ? running.id === t.id : turns.value[turns.value.length - 1]?.id === t.id
}
function toggle(t) {
  open[t.id] = !isOpen(t)
  if (open[t.id]) loadTurn(t)
}

async function loadTurns() {
  if (!props.runId) return
  loading.value = true
  error.value = ''
  try {
    const { data } = await props.api.getWorkflowRunAgentActivity(props.runId)
    if (!data || !Array.isArray(data.turns)) throw new Error('The server sent the agent activity in a shape this page does not read.')
    turns.value = data.turns
    loaded.value = true
    await Promise.all(turns.value.filter((t) => isOpen(t) && (t.running || !detail[t.id]?.steps)).map(loadTurn))
  } catch (e) {
    error.value = e?.response ? serverSentence(e, 'Could not load what the agent steps did') : (e?.message || 'Could not load what the agent steps did.')
  } finally {
    loading.value = false
  }
}

async function loadTurn(t) {
  try {
    const { data } = await props.api.getWorkflowRunAgentActivity(props.runId, { turn: t.id })
    if (!data || !Array.isArray(data.steps)) throw new Error('The server sent this agent step in a shape this page does not read.')
    detail[t.id] = { steps: data.steps, status: data.status || '' }
  } catch (e) {
    detail[t.id] = { error: e?.response ? serverSentence(e, 'Could not load this agent step') : (e?.message || 'Could not load this agent step.') }
  }
}

let timer = null
function stop() { if (timer) { clearInterval(timer); timer = null } }
function schedule() {
  stop()
  if (moving.value) timer = setInterval(() => { if (!document.hidden) loadTurns() }, POLL_MS)
}
watch(() => props.runId, () => {
  turns.value = []
  loaded.value = false
  for (const k of Object.keys(detail)) delete detail[k]
  for (const k of Object.keys(open)) delete open[k]
  loadTurns()
  schedule()
}, { immediate: true })
// The run ended: one last read, so the turns show how they ended, then no more polling.
watch(moving, (now, before) => {
  schedule()
  if (before && !now) loadTurns()
})
onBeforeUnmount(stop)
</script>

<style scoped>
.wfb-agent { display: flex; flex-direction: column; gap: 0.25rem; }
.wfb-agent__turns { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.25rem; }
.wfb-agent__turn { border: 1px solid var(--wf-border, #e5e7eb); border-radius: 8px; background: var(--wf-surface, #fff); }
.wfb-agent__head {
  display: flex; align-items: center; gap: 0.5rem; width: 100%; padding: 0.45rem 0.6rem; background: none; border: 0;
  font: inherit; text-align: left; cursor: pointer; min-height: 36px;
}
.wfb-agent__head:focus-visible { outline: 2px solid var(--wf-accent, #4f46e5); outline-offset: -2px; border-radius: 8px; }
.wfb-agent__title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.wfb-agent__pass, .wfb-agent__who { font-size: 0.75rem; color: var(--wf-muted, #6b7280); white-space: nowrap; }
.wfb-agent__state { margin-left: auto; font-size: 0.75rem; color: var(--wf-muted, #6b7280); white-space: nowrap; font-variant-numeric: tabular-nums; }
.wfb-agent__body { padding: 0.25rem 0.75rem 0.75rem; }
.is-running { color: var(--wf-accent, #4f46e5); }
.is-failed { color: var(--wf-danger, #dc2626); }
@media (prefers-reduced-motion: reduce) { .wf-spin { animation: none; } }
</style>
