<!--
  The AI builder side panel of the Workflow Builder (ADM-1333 plan §3.4 and D6; side panel ADM-1413 plan §10.1). A
  panel on the left of the canvas, opened and closed from the left header card.

  THE ONE CHAT (owner, 2026-12-02; ADM-1419). The conversation IS the main chat, embedded (chat/EmbeddedChat.vue: the
  shared store, ChatMessageList with the Work timeline, HITLModal inline, ChatTaskList, ChatComposer). Nothing of a chat
  is built here. The panel gives it this workflow's context (`workflow_context`) and takes the `workflow_proposal` frames
  through the store's surface hook.

  CONVERSATION FIRST (ADM-1471, owner 2026-12-07: "not easy to chat and work"). The person's messages and the agent's
  replies are the panel; everything else is small and sits in the conversation where it happened:
    • the proposed changes: ONE card under the reply that proposed them ("9 changes: 5 steps, 4 connections" with
      Review, Reject all, Accept all; WfAiChanges.vue), one line once decided;
    • the agent's progress: one line under its current reply ("Testing the workflow · 2 of 3"), the list on a click;
    • the test runs it started (WORKFLOW_TEST_RUN, ADM-1467): a compact card under the reply that ran them, opening
      the run in the builder's console;
    • an answer's memories used and tokens and cost: folded under "Details".
  The composer is the box, the mic and Send. The builder turn always runs the built-in Workflow Agent (ADM-1523: one shared
  platform agent made for building workflows, acting as the person) with this workflow's
  context, so the panel has no Chat/Work switch and no agent picker; the model is in the header's settings button.
  The panel is resized by dragging its right edge (or with the arrow keys on it); its width is kept in this browser.

  What is the builder's own: a greeting with the person's first name, "Get ideas" (the templates) and "Ask how something
  works", the conversation of THIS workflow (its id remembered in this browser), Explain's answer (from the bottom bar),
  and the proposed changes, each accepted or rejected here or on the canvas. The agent never saves: accepting changes
  the draft (and can be undone), and the person saves.

  A test run card is drawn from the tool's result frame; a later WORKFLOW_RUN_LOG of the same run updates it. A
  conversation opened again draws its cards from the results the server recorded for it
  (GET /conversations/<id>/tool-results/), through the same card builder; those carry no reply to sit under, so they
  close the conversation. Its newest proposal comes back the same way while changes of it are still waiting (ADM-1582).

    <WfAgentBar v-model:open="aiOpen" :doc="doc" :history="history" :proposal="proposal" :graph-id="graphId"
                :explain="{ status, text, error }" @ideas="openTemplates" @explain-retry="explain" @open-run="openRun" />

  `proposal` is useWorkflowProposal(doc, history), shared with the canvas that draws its marks and ghosts. The panel
  stays mounted while closed, so its conversation survives closing it.
-->
<template>
  <aside
    v-show="open"
    :id="panelId"
    ref="rootEl"
    class="wfab"
    :style="{ width: `${width}px` }"
    data-test="wf-agent-bar"
    :aria-labelledby="`${panelId}-title`"
    @keydown.esc="onEscape"
  >
    <p class="sr-only" aria-live="polite" aria-atomic="true" data-test="wfab-announce">{{ announcement }}</p>

    <section class="wfab-panel" data-test="wfab-panel">
      <header class="wfab-head">
        <h2 :id="`${panelId}-title`" class="wfab-title">
          <Icon icon="lucide:sparkles" class="wfab-title-ic" aria-hidden="true" />
          Build with AI
        </h2>
        <span v-if="pendingCount" class="wfab-count" data-test="wfab-pending-count">{{ pendingCount }} waiting</span>
        <!-- The model this builder runs on: the shared model menu (AgentModelPicker), behind a small settings button. -->
        <AgentModelPicker v-if="chat.selectedAgentId && chat.isSharedAgent" icon placement="down" :agent-id="chat.selectedAgentId"
                          data-test="wfab-settings" />
        <button
          type="button"
          class="wfab-icon-btn"
          aria-label="New conversation"
          title="New conversation"
          :disabled="!chat.messages.length || chat.isBusy"
          data-test="wfab-new"
          @click="onNewConversation"
        >
          <Icon icon="lucide:message-square-plus" aria-hidden="true" />
        </button>
        <button type="button" class="wfab-icon-btn" aria-label="Close the AI builder" title="Close (Esc)" data-test="wfab-close" @click="closePanel">
          <Icon icon="lucide:x" aria-hidden="true" />
        </button>
      </header>

      <p v-if="!builderAgentId" class="wfab-note" :role="builderAgentError ? 'alert' : 'status'" data-test="wfab-agent-state">
        {{ builderAgentError || 'Opening the Workflow Agent…' }}
        <button v-if="builderAgentError" type="button" class="wfab-link-btn" @click="loadBuilderAgent">Try again</button>
      </p>
      <EmbeddedChat
        v-else
        ref="chatRef"
        class="wfab-chat"
        :agent-id="builderAgentId"
        minimal-composer
        fold-details
        tasks-inline
        :conversation-id="savedId"
        :workflow-context="workflowContext"
        :surface-handler="onBuilderFrame"
        placeholder="Describe what to build or change…"
        label="Conversation with the AI builder"
        @conversation="onConversation"
        @open-failed="onOpenFailed"
        @sent="say('Sent to the agent.')"
      >
        <template #before>
          <p v-if="historyError" class="wfab-note" role="status" data-test="wfab-history-error">{{ historyError }}</p>
          <section v-if="explain && explain.status !== 'idle'" class="wfab-explain" aria-labelledby="wfab-explain-title" data-test="wfab-explain">
            <h3 id="wfab-explain-title" class="wfab-explain-title"><Icon icon="lucide:message-square-text" aria-hidden="true" />What this workflow does</h3>
            <p v-if="explain.status === 'loading'" class="wfab-thinking"><Icon icon="lucide:loader-circle" class="wfab-spin" aria-hidden="true" />Explaining the workflow…</p>
            <div v-else-if="explain.status === 'error'" class="wfab-error" role="alert">
              <Icon icon="lucide:circle-alert" class="wfab-error-ic" aria-hidden="true" /><span>{{ explain.error }}</span>
              <button type="button" class="wfab-link-btn" @click="emit('explain-retry')">Try again</button>
            </div>
            <!-- eslint-disable-next-line vue/no-v-html -- renderUntrustedMarkdown sanitises the model's text -->
            <div v-else class="wfab-md" v-html="render(explain.text)" />
          </section>
        </template>

        <template #intro>
          <div v-if="!hunks.length" class="wfab-hello" data-test="wfab-hello">
            <p class="wfab-greet">{{ firstName ? `Hi ${firstName}, what should this workflow do?` : 'What should this workflow do?' }}</p>
            <p class="wfab-empty">
              Describe it, or what to change. The agent reads the draft and proposes changes; nothing is saved until you
              accept them and save.
            </p>
            <div class="wfab-chips">
              <button type="button" class="wfab-chip" data-test="wfab-ideas" @click="emit('ideas')"><Icon icon="lucide:lightbulb" aria-hidden="true" />Get ideas</button>
              <button type="button" class="wfab-chip" data-test="wfab-ask" @click="askHow"><Icon icon="lucide:circle-help" aria-hidden="true" />Ask how something works</button>
            </div>
          </div>
        </template>

        <!-- Under the reply where they happened: the changes it proposed and the test runs it started. -->
        <template #after-message="{ message }">
          <WfAiChanges
            v-if="hunks.length && proposalAnchor === message.id"
            :hunks="hunks" :issues="issues" :unsaved="acceptedUnsaved" :undo-label="canUndoAgent ? undoLabel : ''"
            @accept="onAccept" @reject="onReject" @accept-all="onAcceptAll" @reject-all="onRejectAll" @undo="onUndo"
          />
          <article v-for="t in runsUnder(message.id)" :key="t.id" class="wfab-test" :class="`is-${t.tone}`" :data-test="`wfab-test-${t.id}`">
            <Icon :icon="t.icon" class="wfab-test-ic" :class="{ 'wfab-spin': t.tone === 'running' }" aria-hidden="true" />
            <span class="wfab-test-body">
              <span class="wfab-test-title">Test run #{{ t.id }} {{ t.statusWord }}</span>
              <span class="wfab-test-meta" data-test="wfab-test-meta">{{ t.meta }}</span>
            </span>
            <button type="button" class="wfab-btn" :aria-label="`Open test run ${t.id} in the console`" :data-test="`wfab-test-open-${t.id}`" @click="onOpenRun(t)">
              Open in console
            </button>
          </article>
        </template>

        <!-- With no reply of this conversation to sit under (a proposal kept from an earlier one, runs read again). -->
        <template #after>
          <WfAiChanges
            v-if="hunks.length && !proposalPlaced"
            :hunks="hunks" :issues="issues" :unsaved="acceptedUnsaved" :undo-label="canUndoAgent ? undoLabel : ''"
            @accept="onAccept" @reject="onReject" @accept-all="onAcceptAll" @reject-all="onRejectAll" @undo="onUndo"
          />
          <article v-for="t in loneRuns" :key="t.id" class="wfab-test" :class="`is-${t.tone}`" :data-test="`wfab-test-${t.id}`">
            <Icon :icon="t.icon" class="wfab-test-ic" :class="{ 'wfab-spin': t.tone === 'running' }" aria-hidden="true" />
            <span class="wfab-test-body">
              <span class="wfab-test-title">Test run #{{ t.id }} {{ t.statusWord }}</span>
              <span class="wfab-test-meta" data-test="wfab-test-meta">{{ t.meta }}</span>
            </span>
            <button type="button" class="wfab-btn" :aria-label="`Open test run ${t.id} in the console`" :data-test="`wfab-test-open-${t.id}`" @click="onOpenRun(t)">
              Open in console
            </button>
          </article>
        </template>
      </EmbeddedChat>
    </section>

    <!-- The right edge: drag it, or focus it and use the arrow keys (Home and End for the smallest and largest);
         a double click goes back to the usual width. -->
    <div
      class="wfab-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the AI builder"
      :aria-controls="panelId"
      :aria-valuenow="width"
      :aria-valuemin="MIN_W"
      :aria-valuemax="MAX_W"
      tabindex="0"
      title="Drag to resize"
      data-test="wfab-resize"
      @pointerdown="startResize"
      @keydown="onResizeKey"
      @dblclick="resetWidth"
    />
  </aside>
</template>

<script setup>
import { ref, computed, nextTick, onMounted, useId, unref, watch } from 'vue'
import api from '@/services/api'
import { Icon } from '@iconify/vue'
import { useChatStore } from '@/stores/useChatStore'
import EmbeddedChat from '@/components/chat/EmbeddedChat.vue'
import AgentModelPicker from '@/components/agent/AgentModelPicker.vue'
import WfAiChanges from './WfAiChanges.vue'
import { useEdgeResize } from '@/composables/useEdgeResize'
import { renderUntrustedMarkdown } from '@/utils/safeMarkdown'
import { storedPublicId } from '@/utils/publicId'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  open: { type: Boolean, default: false },
  doc: { type: Object, required: true },
  history: { type: Object, required: true },
  proposal: { type: Object, required: true },
  graphId: { type: [Number, String], required: true },
  // () => ({ selectedNode, consoleRun }): the step selected on the canvas and the run open in the console (ADM-1522).
  builderState: { type: Function, default: null },
  // Explain's answer, from the page: { status: 'idle' | 'loading' | 'done' | 'error', text, error }.
  explain: { type: Object, default: null },
})
const emit = defineEmits(['update:open', 'ideas', 'explain-retry', 'open-run'])

const chat = useChatStore()
const uid = useId()
const panelId = `wfab-panel-${uid}`
const rootEl = ref(null)
const chatRef = ref(null)
// The built-in Workflow Agent the panel chats with (ADM-1523, GET /workflow-graphs/builder-agent/): one shared agent
// made for building workflows, acting as the person (their model, connectors, budget and approvals).
const builderAgentId = ref(null)
const builderAgentError = ref('')
async function loadBuilderAgent() {
  builderAgentError.value = ''
  try {
    const { data } = await api.getWorkflowBuilderAgent()
    builderAgentId.value = data?.agent_id || null
    if (!builderAgentId.value) builderAgentError.value = 'The Workflow Agent is not available, so this chat cannot send.'
  } catch {
    builderAgentError.value = 'The Workflow Agent could not be loaded, so this chat cannot send. Check your connection and try again.'
  }
}
onMounted(loadBuilderAgent)
const announcement = ref('')
// What is open in the builder, read when a message is SENT (ADM-1522): the workflow, the canvas when it has unsaved
// changes (else the server reads the saved draft), the selected step and the run open in the console. The server
// checks the person may open the workflow before any of it is used.
function liveContext() {
  const ctx = { graph_id: String(props.graphId) }
  if (props.doc?.dirty?.value) {
    try { ctx.canvas = props.doc.currentGraph() } catch { /* a step with invalid input: the step shows it; the saved draft is read */ }
  }
  const extra = (typeof props.builderState === 'function' ? props.builderState() : null) || {}
  if (extra.selectedNode) ctx.selected_node = String(extra.selectedNode)
  if (extra.consoleRun) ctx.console_run = String(extra.consoleRun)
  return ctx
}
const workflowContext = computed(() => (props.graphId == null ? null : liveContext))

// ── the panel's width: dragged or keyed on its right edge, kept in this browser ──
const WIDTH_KEY = 'aadml.workflow.builderPanelWidth'
const DEFAULT_W = 440
const MIN_W = 340
const MAX_W = 760
function readWidth() {
  try {
    const n = Number(localStorage.getItem(WIDTH_KEY))
    return Number.isFinite(n) && n > 0 ? Math.min(MAX_W, Math.max(MIN_W, Math.round(n))) : DEFAULT_W
  } catch { return DEFAULT_W }
}
const width = ref(readWidth())
function saveWidth() {
  try { localStorage.setItem(WIDTH_KEY, String(width.value)) } catch { /* storage refused: the width is kept for this visit */ }
}
// Never wider than the canvas leaves room for (the page keeps 120 px of canvas beside it).
function maxWidth() {
  const room = (rootEl.value?.parentElement?.clientWidth || window.innerWidth) - 120
  return Math.max(MIN_W, Math.min(MAX_W, room))
}
const { start: startResize, onKey: onResizeKey } = useEdgeResize({
  size: () => width.value, set: (v) => { width.value = v }, min: MIN_W, max: maxWidth, axis: 'x', grow: 1, commit: saveWidth,
})
function resetWidth() { width.value = DEFAULT_W; saveWidth() }

// The proposal's refs are read with unref, so the parent may pass useWorkflowProposal()'s object as is or reactive().
const hunks = computed(() => unref(props.proposal.hunks) || [])
const issues = computed(() => unref(props.proposal.issues) || [])
const pendingCount = computed(() => hunks.value.filter((h) => h.state === 'pending').length)

// After an accept: the draft is unsaved (the person saves), and the agent's last change can be undone from here too.
const acceptedUnsaved = computed(() => !!unref(props.doc.dirty) && hunks.value.some((h) => h.state === 'accepted'))
const undoLabel = computed(() => unref(props.history.undoLabel) || '')
const canUndoAgent = computed(() => !!unref(props.history.canUndo) && /^Agent change/.test(undoLabel.value))
function onUndo() {
  const label = undoLabel.value
  if (props.history.undo()) say(`Undone: ${label}.`)
}

function say(text) {
  // Re-set even when the text repeats, so a screen reader reads it again.
  announcement.value = ''
  nextTick(() => { announcement.value = text })
}

function render(text) { return renderUntrustedMarkdown(text || '') }

function closePanel() { emit('update:open', false) }
// Esc closes the panel; the canvas does not also act on it (it would clear the selection). An Esc meant for the model
// menu (its button or its list) closes that menu instead.
function onEscape(e) {
  if (e.target?.closest?.('.amp')) return
  e.stopPropagation()
  closePanel()
}

// "Ask how something works": the composer gets the start of a question, for the person to finish.
function askHow() {
  chatRef.value?.restoreDraft?.('How does ')
  chatRef.value?.focus?.()
}

// ── the person's first name for the greeting (GET /api/auth/me, read once per page) ──
const firstName = ref('')
let nameAsked = null
function loadFirstName() {
  if (!nameAsked) nameAsked = api.getCurrentUser().then(({ data }) => String(data?.first_name || data?.user?.first_name || '').trim()).catch(() => '')
  nameAsked.then((n) => { firstName.value = n })
}

// ── this workflow's builder conversation, kept across visits (its id in this browser; its messages on the server) ──
const historyKey = computed(() => `aadml.workflow.builderChat.${props.graphId}`)
const historyError = ref('')
// A conversation kept from before ADM-1452 is named by a number, which names nothing now: it is not opened.
function readSaved() { try { return storedPublicId(localStorage.getItem(historyKey.value)) || '' } catch { return '' } }
function writeSaved(id) {
  try {
    if (id) localStorage.setItem(historyKey.value, String(id))
    else localStorage.removeItem(historyKey.value)
  } catch { /* storage refused: the conversation is kept for this visit only */ }
}
const savedId = readSaved() || null
function onConversation(id) { if (id) writeSaved(id) }
function onOpenFailed() {
  // A conversation that is gone (deleted, or no longer this person's) starts fresh, said once.
  writeSaved('')
  historyError.value = 'The earlier conversation of this workflow could not be read. A new one starts with your next message.'
}
function onNewConversation() {
  chatRef.value?.newChat?.()
  testRuns.value = []
  writeSaved('')
  historyError.value = ''
  say('New conversation started.')
}

// ── where a card sits: under the agent's reply that was being written when it arrived ──
function currentReplyId() {
  const list = chat.messages || []
  for (let i = list.length - 1; i >= 0; i--) if (list[i] && list[i].role === 'assistant') return list[i].id
  return null
}
const shownIds = computed(() => new Set((chat.messages || []).map((m) => m && m.id)))

// ── the builder's own frames, through the store's surface hook (the chat draws every other frame) ──
// The agent may change this workflow's settings, folder or labels itself (WORKFLOW_SETTINGS, WORKFLOW_ORGANIZE): the
// builder then reads them again, so its Settings panel and header never show the old values.
const SETTINGS_TOOLS = new Set(['WORKFLOW_SETTINGS', 'WORKFLOW_ORGANIZE'])
const TEST_RUN_TOOL = 'WORKFLOW_TEST_RUN'
const RUN_LOG_TOOL = 'WORKFLOW_RUN_LOG'
function onBuilderFrame(msg) {
  if (msg?.type === 'workflow_proposal') {
    if (String(msg.graph_id ?? '') === String(props.graphId)) onProposal(msg)
    return true
  }
  const tool = msg?.tool_name || msg?.tool
  if (msg?.type === 'tool_result' && msg.success !== false && SETTINGS_TOOLS.has(tool)) {
    props.doc.refreshSettings?.()
  }
  if (msg?.type === 'tool_result' && msg.success !== false && (tool === TEST_RUN_TOOL || tool === RUN_LOG_TOOL)) {
    onRunResult(tool, msg.output, { anchor: currentReplyId() })
  }
  return false
}

// ── the test runs the agent started (ADM-1467): one card each, under the reply that ran it, opened in the console ──
const testRuns = ref([])
const runsUnder = (id) => testRuns.value.filter((t) => t.anchor != null && t.anchor === id)
const loneRuns = computed(() => testRuns.value.filter((t) => t.anchor == null || !shownIds.value.has(t.anchor)))
const RUN_LOOK = {
  success: { word: 'passed', tone: 'ok', icon: 'lucide:circle-check' },
  failed: { word: 'failed', tone: 'no', icon: 'lucide:circle-x' },
  dead: { word: 'failed', tone: 'no', icon: 'lucide:circle-x' },
  cancelled: { word: 'cancelled', tone: 'muted', icon: 'lucide:circle-slash' },
  queued: { word: 'running', tone: 'running', icon: 'lucide:loader-circle' },
  running: { word: 'running', tone: 'running', icon: 'lucide:loader-circle' },
}
function readOutput(raw) {
  if (raw && typeof raw === 'object') return raw
  try { return JSON.parse(raw) } catch { return null }
}
function money(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return ''
  // Cents for a dollar or more; a model test costs fractions of a cent, so up to four places below a dollar.
  return `$${n >= 1 ? n.toFixed(2) : n.toFixed(4).replace(/(\.\d\d\d??)0+$/, '$1')}`
}
function runCard(out) {
  const run = out?.run
  if (!run || run.id == null) return null
  const look = RUN_LOOK[run.status] || { word: String(run.status || 'unknown'), tone: 'warn', icon: 'lucide:circle-pause' }
  const s = out.summary || {}
  const meta = [`${s.steps_passed ?? 0} passed`, `${s.steps_failed ?? 0} failed`]
  if (s.steps_skipped) meta.push(`${s.steps_skipped} skipped`)
  const cost = money(s.cost_usd)
  if (cost) meta.push(`cost ${cost}`)
  if (run.until_node) meta.push(`up to ${run.until_node}`)
  if (run.unsaved_draft) meta.push('with proposed changes')
  return { id: run.id, test: !!run.test, statusWord: look.word, tone: look.tone, icon: look.icon, meta: meta.join(' · ') }
}
function onRunResult(tool, raw, { quiet = false, anchor = null } = {}) {
  const out = readOutput(raw)
  if (!out || String(out.graph_id ?? '') !== String(props.graphId)) return

  const card = runCard(out)
  if (!card) return
  const at = testRuns.value.findIndex((c) => String(c.id) === String(card.id))
  // A later read of the same run updates its card where it is.
  if (at >= 0) testRuns.value.splice(at, 1, { ...card, anchor: testRuns.value[at].anchor })
  else if (tool === TEST_RUN_TOOL && card.test) testRuns.value.push({ ...card, anchor })
  else return
  if (!quiet) say(`Test run ${card.id} ${card.statusWord}: ${card.meta}.`)
}

// A conversation opened (again): its cards come from the results recorded for it, oldest first, through the same
// builder, so a later read of a run updates its card as it did live. A conversation the person left meanwhile is
// not drawn; one whose results cannot be read shows no cards (its runs are in the console). Its newest proposal comes
// back too when a change of it is still waiting (ADM-1582: a reload dropped the card, its buttons and the ghost steps).
async function loadSavedRuns(id) {
  testRuns.value = []
  if (!id) return
  await Promise.all([readSavedRuns(id), restoreProposal(id)])
}
async function readSavedRuns(id) {
  let results = []
  try {
    const { data } = await api.getConversationToolResults(id, [TEST_RUN_TOOL, RUN_LOG_TOOL])
    results = Array.isArray(data?.results) ? data.results : []
  } catch { return }
  if (String(chat.conversationId ?? '') !== String(id)) return
  for (const r of results) {
    if (r && r.output != null) onRunResult(r.tool, r.output, { quiet: true })
  }
}

// ── the person's answer to a proposal, kept on the server (ADM-1582) ──
// Each change's state (pending, accepted, rejected, refused) is saved for the proposal, so the answer is the same on
// every browser and device and a reload brings back only a proposal with a change still waiting. `saved` is what the
// server holds for the proposal on the card; a change of any state sends the whole list. One request at a time: a
// change made while one is in flight is sent, as it then stands, when it returns. A failed save keeps the card working.
const saved = { proposalId: null, states: '' }
let saving = false
function statesOf() { return hunks.value.map((h) => h.state) }
// What the server wrote when the tool proposed: an operation with its own error (`operations[<i>]`) refused, else
// pending (backend workflow_builder_tools.initial_decisions).
function proposedStates(frame) {
  const refused = new Set()
  for (const err of Array.isArray(frame?.errors) ? frame.errors : []) {
    const m = /^operations\[(\d+)\]$/.exec(String(err?.path || ''))
    if (m) refused.add(Number(m[1]))
  }
  return (frame?.operations || []).map((_, i) => (refused.has(i) ? 'refused' : 'pending'))
}
function holds(proposalId, states) {
  saved.proposalId = proposalId
  saved.states = states.join(',')
}
async function saveDecisions(proposalId, states) {
  if (saving) return
  saving = true
  try {
    await api.saveWorkflowProposalDecisions(props.graphId, proposalId, states)
    if (saved.proposalId === proposalId) saved.states = states.join(',')
  } catch (e) {
    console.warn('[workflow agent] the answer to the proposal could not be saved', e)
    saving = false
    return
  }
  saving = false
  const now = statesOf()
  if (unref(props.proposal.proposalId) === proposalId && now.join(',') !== saved.states) saveDecisions(proposalId, now)
}
watch(() => [unref(props.proposal.proposalId), statesOf().join(',')], ([proposalId, states]) => {
  if (proposalId && proposalId === saved.proposalId && states !== saved.states) saveDecisions(proposalId, statesOf())
})

// The workflow's own steps must be on the canvas before the proposal is compared with them.
function docLoaded() {
  if (!unref(props.doc?.loading)) return Promise.resolve()
  return new Promise((resolve) => {
    const stop = watch(() => unref(props.doc?.loading), (loading) => { if (!loading) { stop(); resolve() } })
  })
}
async function restoreProposal(id) {
  let waiting = null
  try {
    const { data } = await api.getWaitingWorkflowProposal(props.graphId, id)
    waiting = data?.proposal || null
  } catch (e) {
    console.warn('[workflow agent] the waiting proposal could not be read', e)
    return
  }
  if (!waiting?.proposal_id || !Array.isArray(waiting.operations)) return
  if (waiting.graph_id != null && String(waiting.graph_id) !== String(props.graphId)) return
  await docLoaded()
  if (String(chat.conversationId ?? '') !== String(id)) return
  const frame = { type: 'workflow_proposal', graph_id: String(props.graphId), proposal_id: waiting.proposal_id,
    operations: waiting.operations, errors: Array.isArray(waiting.errors) ? waiting.errors : [] }
  const decisions = Array.isArray(waiting.decisions) ? waiting.decisions : []
  // Every change already answered here or in the saved workflow: the server is told, so it stops offering it.
  const settled = (states) => {
    if (states.join(',') === decisions.join(',')) return
    api.saveWorkflowProposalDecisions(props.graphId, waiting.proposal_id, states)
      .catch((e) => console.warn('[workflow agent] the answer to the proposal could not be saved', e))
  }
  if (!(await props.proposal.receive(frame, { restored: true, decisions, settled }))) return
  holds(waiting.proposal_id, decisions)
  proposalAnchor.value = null
  const left = hunks.value.filter((h) => h.state === 'pending').length
  say(`${left} proposed change${left === 1 ? ' is' : 's are'} still waiting. Review them, accept or reject, then save the workflow.`)
}
watch(() => chat.conversationId, (id, before) => {
  if (String(id ?? '') !== String(before ?? '')) loadSavedRuns(id)
})
function onOpenRun(t) { emit('open-run', t.id) }

// ── the proposed changes: one card under the reply that proposed them ──
const proposalAnchor = ref(null)
const proposalPlaced = computed(() => proposalAnchor.value != null && shownIds.value.has(proposalAnchor.value))
async function onProposal(frame) {
  emit('update:open', true)
  // Kept the earlier proposal: the new one is saved as answered (all rejected), so a reload shows the kept one.
  const kept = (states) => {
    api.saveWorkflowProposalDecisions(props.graphId, frame.proposal_id, states)
      .catch((e) => console.warn('[workflow agent] the declined proposal could not be saved', e))
  }
  const shown = await props.proposal.receive(frame, { kept })
  if (!shown) return
  holds(frame.proposal_id, proposedStates(frame))
  proposalAnchor.value = currentReplyId()
  const all = hunks.value.length
  const refused = hunks.value.filter((h) => h.state === 'refused').length
  say(`The agent proposed ${all} change${all === 1 ? '' : 's'}${refused ? `, ${refused} can’t be applied` : ''}. Review them, accept or reject, then save the workflow.`)
}

function onAccept(h) {
  if (props.proposal.accept(h.index)) say(`Accepted: ${h.summary}. Save the workflow to keep it.`)
}
function onReject(h) {
  if (props.proposal.reject(h.index)) say(`Rejected: ${h.summary}.`)
}
function onAcceptAll() {
  const n = props.proposal.acceptAll()
  if (n) say(`Accepted ${n} change${n === 1 ? '' : 's'}. Save the workflow to keep them.`)
}
function onRejectAll() {
  const n = props.proposal.rejectAll()
  if (n) say(`Rejected ${n} change${n === 1 ? '' : 's'}.`)
}

onMounted(loadFirstName)

defineExpose({ focus: () => chatRef.value?.focus?.() })
</script>

<style scoped>
.wfab {
  --ab-surface: var(--wf-surface, var(--vm-surface));
  --ab-soft: var(--wf-surface-soft, var(--vm-surface-soft));
  --ab-ink: var(--wf-ink, var(--vm-ink));
  --ab-ink-soft: var(--wf-ink-soft, var(--vm-ink-soft));
  --ab-muted: var(--wf-muted, var(--vm-ink-faint));
  --ab-line: var(--wf-line, var(--vm-line));
  --ab-accent: var(--wf-accent, var(--vm-primary));
  --ab-accent-strong: var(--wf-accent-strong, var(--vm-primary-d));
  --ab-accent-ink: var(--wf-accent-ink, var(--vm-link));
  --ab-accent-soft: var(--wf-accent-soft, var(--vm-primary-soft));
  --ab-accent-line: var(--wf-accent-line, var(--vm-primary));
  --ab-on-accent: var(--wf-on-accent, #FFFFFF);
  --ab-focus: var(--wf-focus, var(--vm-focus));
  --ab-ok-ink: var(--wf-success-ink, var(--vm-green-ink));
  --ab-ok-soft: var(--wf-success-soft, var(--vm-green-soft));
  --ab-no-ink: var(--wf-danger-ink, var(--vm-red-ink));
  --ab-no-soft: var(--wf-danger-soft, var(--vm-red-soft));
  --ab-warn-ink: var(--wf-warn-ink, var(--vm-amber-ink));
  --ab-warn-soft: var(--wf-warn-soft, var(--vm-amber-soft));
  --ab-shadow: var(--wf-shadow-tint, rgb(15 23 42 / .08));
  position: absolute;
  top: 72px;
  left: 12px;
  bottom: 12px;
  z-index: 30;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  max-width: calc(100% - 24px);
  padding: 4px 4px 8px;
  border: 1px solid var(--ab-line);
  border-radius: 14px;
  background: var(--ab-surface);
  box-shadow: 0 12px 32px var(--ab-shadow), 0 2px 6px var(--ab-shadow);
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
  color: var(--ab-ink);
}
.wfab-hello { display: grid; gap: 8px; margin-bottom: 10px; }
.wfab-greet { margin: 4px 0 0; font-size: 16px; font-weight: 600; line-height: 1.35; color: var(--ab-ink); text-wrap: balance; }
.wfab-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.wfab-chip {
  display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 4px 10px; border: 1px solid var(--ab-line);
  border-radius: 999px; background: var(--ab-soft); color: var(--ab-ink); font: inherit; font-size: 12.5px; cursor: pointer;
  transition: border-color .15s ease, color .15s ease;
}
.wfab-chip:hover { border-color: var(--ab-accent); color: var(--ab-accent-ink); }
.wfab-chip:focus-visible { outline: 2px solid var(--ab-focus); outline-offset: 2px; }
.wfab-explain { display: grid; gap: 6px; margin-bottom: 12px; padding: 10px 12px; border: 1px solid var(--ab-line); border-radius: 10px; background: var(--ab-soft); }
.wfab-explain-title { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 13px; font-weight: 600; }

/* ── the panel ─────────────────────────────────────────────────────────────────────────────────── */
.wfab-panel { display: flex; flex: 1; flex-direction: column; min-height: 0; }
.wfab-head {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px 4px 4px 12px;
  border-bottom: 1px solid var(--ab-line);
}
.wfab-title { display: flex; flex: 1; align-items: center; gap: 6px; min-width: 0; margin: 0; font-size: 13.5px; font-weight: 600; }
.wfab-title-ic { color: var(--ab-accent-ink); }
.wfab-count {
  margin-right: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--ab-accent-soft);
  color: var(--ab-accent-ink);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
/* The embedded main chat fills the panel under its header; its list scrolls and follows the newest text. */
.wfab-chat { flex: 1; min-height: 0; padding: 8px 10px 0 14px; }
.wfab-chat :deep(.composer-shell) { padding: 0 4px 4px 0; }
.wfab-empty { margin: 4px 0 8px; color: var(--ab-ink-soft); font-size: 13px; line-height: 1.5; }

.wfab-md { color: var(--ab-ink); overflow-wrap: anywhere; }
.wfab-md :deep(p) { margin: 0 0 6px; }
.wfab-md :deep(p:last-child) { margin-bottom: 0; }
.wfab-md :deep(ul), .wfab-md :deep(ol) { margin: 0 0 6px; padding-left: 18px; }
.wfab-md :deep(code) { padding: 1px 4px; border-radius: 4px; background: var(--ab-soft); font-size: .9em; }
.wfab-md :deep(pre) { padding: 8px 10px; border-radius: 8px; background: var(--ab-soft); overflow-x: auto; }
.wfab-md :deep(a) { color: var(--ab-accent-ink); text-decoration: underline; }

.wfab-thinking, .wfab-note { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 4px 0 8px; color: var(--ab-ink-soft); }

.wfab-error {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 6px;
  margin-top: 6px;
  padding: 7px 10px;
  border-radius: 8px;
  background: var(--ab-no-soft);
  color: var(--ab-no-ink);
  overflow-wrap: anywhere;
}
.wfab-error-ic { flex: none; margin-top: 3px; }
.wfab-error > span { flex: 1; min-width: 0; }
.wfab-link-btn {
  padding: 0;
  border: 0;
  background: none;
  color: var(--ab-accent-ink);
  font: inherit;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}

/* ── a test run the agent started: one row under the reply that ran it ─────────────────────────── */
.wfab-test {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 12px 30px;
  padding: 6px 6px 6px 10px;
  border: 1px solid var(--ab-line);
  border-radius: 10px;
  background: var(--ab-surface);
  font-size: 12.5px;
}
.wfab-test-ic { flex: none; font-size: 16px; color: var(--ab-ink-soft); }
.wfab-test.is-ok .wfab-test-ic { color: var(--ab-ok-ink); }
.wfab-test.is-no { border-color: color-mix(in srgb, var(--ab-no-ink) 35%, transparent); }
.wfab-test.is-no .wfab-test-ic { color: var(--ab-no-ink); }
.wfab-test.is-warn .wfab-test-ic { color: var(--ab-warn-ink); }
.wfab-test.is-running .wfab-test-ic { color: var(--ab-accent-ink); }
.wfab-test-body { display: flex; flex: 1; flex-direction: column; gap: 1px; min-width: 0; }
.wfab-test-title { font-weight: 600; overflow-wrap: anywhere; }
.wfab-test-meta { color: var(--ab-ink-soft); font-size: 12px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }

/* ── buttons ──────────────────────────────────────────────────────────────────────────────────── */
.wfab-icon-btn, .wfab-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid transparent;
  cursor: pointer;
  touch-action: manipulation;
  transition: background-color .15s ease, color .15s ease, border-color .15s ease;
}
.wfab-icon-btn {
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: transparent;
  color: var(--ab-ink-soft);
  font-size: 16px;
}
.wfab-icon-btn:hover:not(:disabled) { background: var(--ab-soft); color: var(--ab-ink); }
.wfab-btn {
  flex: none;
  min-height: 30px;
  padding: 0 10px;
  border-color: var(--ab-line);
  border-radius: 8px;
  background: var(--ab-surface);
  color: var(--ab-ink);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
}
.wfab-btn:hover:not(:disabled) { background: var(--ab-soft); }
.wfab-icon-btn:disabled, .wfab-btn:disabled { opacity: .45; cursor: not-allowed; }
.wfab-icon-btn:focus-visible, .wfab-btn:focus-visible, .wfab-link-btn:focus-visible {
  outline: 2px solid var(--ab-focus);
  outline-offset: 2px;
}

/* ── the resize edge: a wide invisible grip on the panel's right border, a line when hovered or focused ── */
.wfab-resize {
  position: absolute;
  top: 12px;
  right: -5px;
  bottom: 12px;
  z-index: 2;
  width: 10px;
  cursor: ew-resize;
  touch-action: none;
}
.wfab-resize::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 4px;
  width: 2px;
  border-radius: 2px;
  background: transparent;
  transition: background-color .15s ease;
}
.wfab-resize:hover::after, .wfab-resize:active::after { background: var(--ab-accent-line); }
.wfab-resize:focus-visible { outline: none; }
.wfab-resize:focus-visible::after { left: 3px; width: 4px; background: var(--ab-focus); }

/* ── motion ───────────────────────────────────────────────────────────────────────────────────── */
.wfab-spin { animation: wfab-spin 1s linear infinite; }
@keyframes wfab-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .wfab-spin { animation: none; }
  .wfab-icon-btn, .wfab-btn, .wfab-chip, .wfab-resize::after { transition: none; }
}

/* Touch: 44px targets. */
@media (pointer: coarse) {
  .wfab-icon-btn { width: 44px; height: 44px; }
  .wfab-btn { min-height: 44px; }
}
/* A phone: the panel takes the screen; nothing to resize. */
@media (max-width: 640px) {
  .wfab { top: 8px; left: 8px; right: 8px; bottom: 8px; width: auto !important; max-width: none; z-index: 45; }
  .wfab-resize { display: none; }
}
</style>
