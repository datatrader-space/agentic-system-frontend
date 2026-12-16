<template>
  <AppDialog :open="open" :title="title" :description="description" size="md" :initial-focus="searchEl" @update:open="emit('update:open', $event)">
    <form id="wfb-ticket-pick" class="wfb-ticket" @submit.prevent="start">
      <label class="wfb-field">
        <span class="wfb-field__label">Search</span>
        <input ref="searchEl" v-model="q" class="wfb-input" type="search" name="ticket-search" autocomplete="off"
          spellcheck="false" :placeholder="hint" :aria-describedby="error ? 'wfb-ticket-error' : undefined" @input="searchSoon" />
      </label>
      <p v-if="error" id="wfb-ticket-error" class="wfb-ticket__error" role="alert">{{ error }}</p>
      <p v-else-if="loading && !tickets.length" class="wfb-ticket__note" role="status" aria-live="polite">Loading {{ word }}s…</p>
      <p v-else-if="!tickets.length" class="wfb-ticket__note" role="status">
        No {{ word }}s match{{ q.trim() ? ` "${q.trim()}"` : ' the trigger' }}.<template v-if="typed"> You can still start on {{ typed }}.</template>
      </p>
      <ul v-if="tickets.length" class="wfb-ticket__list" role="radiogroup" :aria-label="`${providerName} ${word}s`">
        <li v-for="t in tickets" :key="t.key">
          <button type="button" role="radio" class="wfb-ticket__row" :class="{ 'is-picked': picked === t.key }"
            :aria-checked="picked === t.key" @click="picked = t.key" @dblclick="picked = t.key; start()">
            <span class="wfb-ticket__key">{{ t.key }}</span>
            <span class="wfb-ticket__title">{{ t.title || '(no title)' }}</span>
            <span class="wfb-ticket__meta">
              <span v-if="t.status" class="wfb-ticket__status">{{ t.status }}</span>
              <span v-for="l in t.labels" :key="l" class="wfb-ticket__label">{{ l }}</span>
            </span>
          </button>
        </li>
      </ul>
      <button v-if="nextCursor" type="button" class="wfb-btn wfb-ticket__more" :disabled="loading" @click="load(true)">
        {{ loading ? 'Loading…' : 'Load more' }}
      </button>
    </form>
    <template #footer>
      <button v-if="dryRun" type="button" class="wfb-btn wfb-ticket__skip" @click="emit('without')">Test without {{ aWord }}</button>
      <button type="button" class="wfb-btn" @click="emit('update:open', false)">Cancel</button>
      <button type="submit" form="wfb-ticket-pick" class="wfb-btn is-primary" :disabled="!chosen || busy">
        {{ chosen ? `${dryRun ? 'Test' : 'Run'} on ${chosen}` : (dryRun ? 'Start test' : 'Start run') }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup>
// ADM-1581: the Run of a workflow that starts on a Jira, GitHub or Linear ticket asks which ticket, the way a person
// would otherwise have to change one in the service to start it. The server reads the ticket fresh and builds the
// event the trigger would have received (agent/services/workflow_graph/ticket_runs.py).
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import AppDialog from '@/components/common/AppDialog.vue'
import api from '@/services/api'
import { PROVIDER_NAME, listError, mergeTickets, searchHint, ticketWord, typedKey } from './wfTicket'

const props = defineProps({
  open: { type: Boolean, default: false },
  graphId: { type: String, required: true },
  provider: { type: String, required: true },
  nodeId: { type: String, default: '' },
  dryRun: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
})
const emit = defineEmits(['update:open', 'pick', 'without'])

const searchEl = ref(null)
const q = ref('')
const tickets = ref([])
const nextCursor = ref('')
const loading = ref(false)
const error = ref('')
const picked = ref('')
let timer = null
let seq = 0

const word = computed(() => ticketWord(props.provider))
const aWord = computed(() => (word.value === 'issue' ? 'an issue' : 'a ticket'))
const providerName = computed(() => PROVIDER_NAME[props.provider] || props.provider)
const hint = computed(() => searchHint(props.provider))
const title = computed(() => `${props.dryRun ? 'Test' : 'Run'} on a ${providerName.value} ${word.value}`)
const description = computed(() => `This workflow starts when a ${providerName.value} ${word.value} changes. Choose the ${word.value} to ${props.dryRun ? 'test' : 'run'} it on.`)
const typed = computed(() => typedKey(q.value))
// A picked row wins; else a key typed in the box (the server reads it and says when there is no such ticket).
const chosen = computed(() => picked.value || typed.value)

async function load(more = false) {
  const mine = ++seq
  loading.value = true
  error.value = ''
  try {
    const params = { q: q.value.trim() }
    if (props.nodeId) params.node = props.nodeId
    if (props.dryRun) params.dry_run = 1
    if (more && nextCursor.value) params.cursor = nextCursor.value
    const { data } = await api.workflowGraphTickets(props.graphId, params)
    if (mine !== seq) return
    tickets.value = more ? mergeTickets(tickets.value, data?.tickets) : mergeTickets([], data?.tickets)
    nextCursor.value = data?.next_cursor || ''
  } catch (e) {
    if (mine !== seq) return
    if (!more) tickets.value = []
    nextCursor.value = ''
    error.value = listError(e, props.provider)
  } finally {
    if (mine === seq) loading.value = false
  }
}
function searchSoon() {
  picked.value = ''
  clearTimeout(timer)
  timer = setTimeout(() => load(false), 300)
}
function start() {
  if (chosen.value && !props.busy) emit('pick', chosen.value)
}
watch(() => props.open, (now) => {
  clearTimeout(timer)
  if (!now) return
  q.value = ''
  picked.value = ''
  tickets.value = []
  nextCursor.value = ''
  load(false)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.wfb-ticket{display:flex;flex-direction:column;gap:10px}
.wfb-ticket__note{margin:0;color:var(--wf-muted)}
.wfb-ticket__error{margin:0;color:var(--wf-danger, #b42318)}
.wfb-ticket__list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;max-height:min(50dvh,420px);overflow:auto;overscroll-behavior:contain}
.wfb-ticket__row{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;width:100%;text-align:left;padding:8px 10px;border:1px solid var(--wf-line-2);border-radius:8px;background:var(--wf-surface);color:var(--wf-ink);font:inherit;cursor:pointer;touch-action:manipulation}
.wfb-ticket__row:hover{border-color:var(--wf-focus)}
.wfb-ticket__row:focus-visible{outline:2px solid var(--wf-focus);outline-offset:1px}
.wfb-ticket__row.is-picked{border-color:var(--wf-focus);box-shadow:inset 0 0 0 1px var(--wf-focus)}
.wfb-ticket__key{font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
.wfb-ticket__title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wfb-ticket__meta{grid-column:2;display:flex;flex-wrap:wrap;gap:4px;color:var(--wf-muted);font-size:.85em}
.wfb-ticket__status,.wfb-ticket__label{padding:0 6px;border-radius:999px;border:1px solid var(--wf-line-2)}
.wfb-ticket__more{align-self:flex-start}
.wfb-ticket__skip{margin-right:auto}
@media (prefers-reduced-motion: reduce){.wfb-ticket__row{transition:none}}
</style>
