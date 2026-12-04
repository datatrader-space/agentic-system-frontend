<!--
  The AI builder side panel of the Workflow Builder (ADM-1333 plan §3.4 and D6; side panel ADM-1413 plan §10.1). A
  panel on the left of the canvas, opened and closed from the left header card.

  THE ONE CHAT (owner, 2026-12-02; ADM-1419). The conversation IS the main chat, embedded (chat/EmbeddedChat.vue: the
  shared store, ChatMessageList with the Work timeline, HITLModal inline, ChatTaskList, ChatComposer). Nothing of a chat
  is built here. The panel gives it this workflow's context (`workflow_context`) and takes the `workflow_proposal` frames
  through the store's surface hook.

  What is the builder's own: a greeting with the person's first name, "Get ideas" (the templates) and "Ask how something
  works", the conversation of THIS workflow (its id remembered in this browser), Explain's answer (from the bottom bar),
  and the proposed changes, each accepted or rejected here or on the canvas. The agent never saves: accepting changes
  the draft (and can be undone), and the person saves.

  The test runs the agent starts (WORKFLOW_TEST_RUN, ADM-1467) are shown as compact cards (status, steps passed and failed,
  cost), each opening its run in the builder's console (`open-run`, the run's id). The card is drawn from the tool's
  result frame; a later WORKFLOW_RUN_LOG of the same run updates it. A conversation opened again draws its cards from
  the results the server recorded for it (GET /conversations/<id>/tool-results/), through the same card builder.

    <WfAgentBar v-model:open="aiOpen" :doc="doc" :history="history" :proposal="proposal" :graph-id="graphId"
                :explain="{ status, text, error }" @ideas="openTemplates" @explain-retry="explain" @open-run="openRun" />

  `proposal` is useWorkflowProposal(doc, history), shared with the canvas that draws its marks and ghosts. The panel
  stays mounted while closed, so its conversation survives closing it.
-->
<template>
  <aside v-show="open" :id="panelId" class="wfab" data-test="wf-agent-bar" :aria-labelledby="`${panelId}-title`" @keydown.esc.stop="onEscape">
    <p class="sr-only" aria-live="polite" aria-atomic="true" data-test="wfab-announce">{{ announcement }}</p>

      <section
        class="wfab-panel"
        data-test="wfab-panel"
      >
        <header class="wfab-head">
          <h2 :id="`${panelId}-title`" class="wfab-title">
            <Icon icon="lucide:sparkles" class="wfab-title-ic" aria-hidden="true" />
            Build with AI
          </h2>
          <span v-if="pendingCount" class="wfab-count" data-test="wfab-pending-count">{{ pendingCount }} waiting</span>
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

        <EmbeddedChat
          ref="chatRef"
          class="wfab-chat"
          super-agent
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
              <h3 id="wfab-explain-title" class="wfab-proposal-title"><Icon icon="lucide:message-square-text" aria-hidden="true" />What this workflow does</h3>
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

          <template #after>
          <section v-if="testRuns.length" class="wfab-tests" aria-label="Test runs the agent started" data-test="wfab-tests">
            <article v-for="t in testRuns" :key="t.id" class="wfab-test" :class="`is-${t.tone}`" :data-test="`wfab-test-${t.id}`">
              <Icon :icon="t.icon" class="wfab-test-ic" :class="{ 'wfab-spin': t.tone === 'running' }" aria-hidden="true" />
              <span class="wfab-test-body">
                <span class="wfab-test-title">Test run #{{ t.id }}: {{ t.statusWord }}</span>
                <span class="wfab-test-meta" data-test="wfab-test-meta">{{ t.meta }}</span>
              </span>
              <button type="button" class="wfab-btn" :aria-label="`Open test run ${t.id} in the console`" :data-test="`wfab-test-open-${t.id}`" @click="onOpenRun(t)">
                Open in console
              </button>
            </article>
          </section>
          <section v-if="hunks.length" class="wfab-proposal" aria-labelledby="wfab-proposal-title" data-test="wfab-proposal">
            <div class="wfab-proposal-head">
              <h3 id="wfab-proposal-title" class="wfab-proposal-title">
                Proposed changes
                <span class="wfab-proposal-sub">{{ proposalSummary }}</span>
              </h3>
              <div class="wfab-proposal-actions">
                <button type="button" class="wfab-btn" :disabled="!pendingCount" data-test="wfab-reject-all" @click="onRejectAll">
                  Reject all
                </button>
                <button type="button" class="wfab-btn wfab-btn--primary" :disabled="!pendingCount" data-test="wfab-accept-all" @click="onAcceptAll">
                  Accept all
                </button>
              </div>
            </div>
            <ul class="wfab-hunks">
              <li
                v-for="h in hunks"
                :key="`${proposalKey}-${h.index}`"
                class="wfab-hunk"
                :class="[`is-${h.state}`, `mark-${h.mark}`]"
                :data-test="`wfab-hunk-${h.index}`"
              >
                <span class="wfab-mark" :aria-label="markWord(h.mark)" role="img">
                  <Icon v-if="h.mark === 'add'" icon="lucide:plus" aria-hidden="true" />
                  <Icon v-else-if="h.mark === 'remove'" icon="lucide:minus" aria-hidden="true" />
                  <Icon v-else icon="lucide:pencil" aria-hidden="true" />
                </span>
                <span class="wfab-hunk-body">
                  <span class="wfab-hunk-text">{{ h.summary }}</span>
                  <span v-if="h.state === 'refused'" class="wfab-hunk-refused" data-test="wfab-refused">
                    <Icon icon="lucide:ban" aria-hidden="true" /> Refused: {{ h.error?.message || 'This change cannot be applied.' }}
                  </span>
                  <span v-else-if="h.state !== 'pending'" class="wfab-hunk-state">{{ h.state === 'accepted' ? 'Accepted' : 'Rejected' }}</span>
                </span>
                <span v-if="h.state === 'pending'" class="wfab-hunk-actions">
                  <button
                    type="button"
                    class="wfab-icon-btn wfab-icon-btn--ok"
                    :aria-label="`Accept: ${h.summary}`"
                    title="Accept"
                    :data-test="`wfab-accept-${h.index}`"
                    @click="onAccept(h)"
                  >
                    <Icon icon="lucide:check" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="wfab-icon-btn wfab-icon-btn--no"
                    :aria-label="`Reject: ${h.summary}`"
                    title="Reject"
                    :data-test="`wfab-reject-${h.index}`"
                    @click="onReject(h)"
                  >
                    <Icon icon="lucide:x" aria-hidden="true" />
                  </button>
                </span>
              </li>
            </ul>
            <p v-if="acceptedUnsaved" class="wfab-saved-note" data-test="wfab-unsaved">
              Accepted changes are in the draft, not saved yet. Save the workflow to keep them.
              <button v-if="canUndoAgent" type="button" class="wfab-link-btn" data-test="wfab-undo" @click="onUndo">
                Undo {{ undoLabel.toLowerCase() }}
              </button>
            </p>
            <div v-if="issues.length" class="wfab-issues" data-test="wfab-issues">
              <p class="wfab-issues-title">The workflow with these changes still has problems:</p>
              <ul>
                <li v-for="(x, i) in issues" :key="i">{{ x.node_id ? `${x.node_id}: ` : '' }}{{ x.message || x.code }}</li>
              </ul>
            </div>
          </section>
          </template>
        </EmbeddedChat>
      </section>
  </aside>
</template>

<script setup>
import { ref, computed, nextTick, onMounted, useId, unref, watch } from 'vue'
import api from '@/services/api'
import { Icon } from '@iconify/vue'
import { useChatStore } from '@/stores/useChatStore'
import EmbeddedChat from '@/components/chat/EmbeddedChat.vue'
import { renderUntrustedMarkdown } from '@/utils/safeMarkdown'

const props = defineProps({
  open: { type: Boolean, default: false },
  doc: { type: Object, required: true },
  history: { type: Object, required: true },
  proposal: { type: Object, required: true },
  graphId: { type: [Number, String], required: true },
  // Explain's answer, from the page: { status: 'idle' | 'loading' | 'done' | 'error', text, error }.
  explain: { type: Object, default: null },
})
const emit = defineEmits(['update:open', 'ideas', 'explain-retry', 'open-run'])

const chat = useChatStore()
const uid = useId()
const panelId = `wfab-panel-${uid}`
const chatRef = ref(null)
const announcement = ref('')
const workflowContext = computed(() => ({ graph_id: Number(props.graphId) }))

// The proposal's refs are read with unref, so the parent may pass useWorkflowProposal()'s object as is or reactive().
const hunks = computed(() => unref(props.proposal.hunks) || [])
const issues = computed(() => unref(props.proposal.issues) || [])
const pendingCount = computed(() => hunks.value.filter((h) => h.state === 'pending').length)
const proposalKey = computed(() => unref(props.proposal.proposalId) || 'p')
const proposalSummary = computed(() => {
  const refused = hunks.value.filter((h) => h.state === 'refused').length
  const parts = [`${pendingCount.value} waiting`]
  if (refused) parts.push(`${refused} refused`)
  return parts.join(', ')
})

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
const markWord = (mark) => ({ add: 'Added', remove: 'Removed' }[mark] || 'Changed')

function closePanel() { emit('update:open', false) }
// Esc closes the panel; the canvas does not also act on it (it would clear the selection).
function onEscape() { closePanel() }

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
function readSaved() { try { return localStorage.getItem(historyKey.value) || '' } catch { return '' } }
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

// ── the builder's own frames, through the store's surface hook (the chat draws every other frame) ──
// The agent may change this workflow's settings, folder or labels itself (WORKFLOW_SETTINGS, WORKFLOW_ORGANIZE): the
// builder then reads them again, so its Settings panel and header never show the old values.
const SETTINGS_TOOLS = new Set(['WORKFLOW_SETTINGS', 'WORKFLOW_ORGANIZE'])
const TEST_RUN_TOOL = 'WORKFLOW_TEST_RUN'
const RUN_LOG_TOOL = 'WORKFLOW_RUN_LOG'
function onBuilderFrame(msg) {
  if (msg?.type === 'workflow_proposal') {
    if (Number(msg.graph_id) === Number(props.graphId)) onProposal(msg)
    return true
  }
  const tool = msg?.tool_name || msg?.tool
  if (msg?.type === 'tool_result' && msg.success !== false && SETTINGS_TOOLS.has(tool)) {
    props.doc.refreshSettings?.()
  }
  if (msg?.type === 'tool_result' && msg.success !== false && (tool === TEST_RUN_TOOL || tool === RUN_LOG_TOOL)) {
    onRunResult(tool, msg.output)
  }
  return false
}

// ── the test runs the agent started (ADM-1467): one card each, opened in the console ──
const testRuns = ref([])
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
function onRunResult(tool, raw, { quiet = false } = {}) {
  const out = readOutput(raw)
  if (!out || Number(out.graph_id) !== Number(props.graphId)) return
  const card = runCard(out)
  if (!card) return
  const at = testRuns.value.findIndex((c) => String(c.id) === String(card.id))
  if (at >= 0) testRuns.value.splice(at, 1, card)
  else if (tool === TEST_RUN_TOOL && card.test) testRuns.value.push(card)
  else return
  if (!quiet) say(`Test run ${card.id} ${card.statusWord}: ${card.meta}.`)
}

// A conversation opened (again): its cards come from the results recorded for it, oldest first, through the same
// builder, so a later read of a run updates its card as it did live. A conversation the person left meanwhile is
// not drawn; one whose results cannot be read shows no cards (its runs are in the console).
async function loadSavedRuns(id) {
  testRuns.value = []
  if (!id) return
  let results = []
  try {
    const { data } = await api.getConversationToolResults(id, [TEST_RUN_TOOL, RUN_LOG_TOOL])
    results = Array.isArray(data?.results) ? data.results : []
  } catch { return }
  if (String(chat.conversationId ?? '') !== String(id)) return
  for (const r of results) if (r && r.output != null) onRunResult(r.tool, r.output, { quiet: true })
}
watch(() => chat.conversationId, (id, before) => {
  if (String(id ?? '') !== String(before ?? '')) loadSavedRuns(id)
})
function onOpenRun(t) { emit('open-run', t.id) }

async function onProposal(frame) {
  emit('update:open', true)
  const shown = await props.proposal.receive(frame)
  if (!shown) return
  const all = hunks.value.length
  const refused = hunks.value.filter((h) => h.state === 'refused').length
  say(`The agent proposed ${all} change${all === 1 ? '' : 's'}${refused ? `, ${refused} refused` : ''}. Accept or reject them, then save the workflow.`)
  chatRef.value?.scrollDown?.()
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
  gap: 6px;
  width: min(380px, calc(100% - 24px));
  padding: 8px;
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
}
.wfab-chip:hover { border-color: var(--ab-accent); color: var(--ab-accent-ink); }
.wfab-chip:focus-visible { outline: 2px solid var(--ab-focus); outline-offset: 2px; }
.wfab-explain { display: grid; gap: 6px; margin-bottom: 12px; padding: 10px 12px; border: 1px solid var(--ab-line); border-radius: 10px; background: var(--ab-soft); }

/* ── the panel ─────────────────────────────────────────────────────────────────────────────────── */
.wfab-panel {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
.wfab-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 8px 8px 14px;
  border-bottom: 1px solid var(--ab-line);
}
.wfab-title { display: flex; flex: 1; align-items: center; gap: 6px; min-width: 0; margin: 0; font-size: 13px; font-weight: 600; }
.wfab-title-ic { color: var(--ab-accent-ink); }
.wfab-count {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--ab-accent-soft);
  color: var(--ab-accent-ink);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
/* The embedded main chat fills the panel under its header (chat/EmbeddedChat.vue scrolls and fits itself). */
.wfab-chat { flex: 1; min-height: 0; padding: 10px 14px 12px; }
.wfab-empty { margin: 4px 0 8px; color: var(--ab-ink-soft); font-size: 13px; line-height: 1.5; }

.wfab-md { color: var(--ab-ink); overflow-wrap: anywhere; }
.wfab-md :deep(p) { margin: 0 0 6px; }
.wfab-md :deep(p:last-child) { margin-bottom: 0; }
.wfab-md :deep(ul), .wfab-md :deep(ol) { margin: 0 0 6px; padding-left: 18px; }
.wfab-md :deep(code) { padding: 1px 4px; border-radius: 4px; background: var(--ab-soft); font-size: .9em; }
.wfab-md :deep(pre) { padding: 8px 10px; border-radius: 8px; background: var(--ab-soft); overflow-x: auto; }
.wfab-md :deep(a) { color: var(--ab-accent-ink); text-decoration: underline; }

.wfab-thinking, .wfab-note { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 4px 0 0; color: var(--ab-ink-soft); }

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
.wfab-link, .wfab-link-btn {
  color: var(--ab-accent-ink);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
.wfab-link-btn { padding: 0; border: 0; background: none; font: inherit; }
.wfab-error .wfab-link { color: inherit; }

/* ── the agent's test runs ─────────────────────────────────────────────────────────────────────── */
.wfab-tests { display: grid; gap: 6px; margin-top: 12px; }
.wfab-test {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 8px 8px 10px;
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
.wfab-test-body { display: flex; flex: 1; flex-direction: column; gap: 2px; min-width: 0; }
.wfab-test-title { font-weight: 600; overflow-wrap: anywhere; }
.wfab-test-meta { color: var(--ab-ink-soft); font-size: 12px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }

/* ── proposal ─────────────────────────────────────────────────────────────────────────────────── */
.wfab-proposal { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--ab-line); }
.wfab-proposal-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.wfab-proposal-title { display: flex; flex-direction: column; margin: 0; font-size: 13px; font-weight: 600; }
.wfab-proposal-sub { color: var(--ab-ink-soft); font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; }
.wfab-proposal-actions { display: flex; gap: 6px; }
.wfab-hunks { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
.wfab-hunk {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 6px 6px 6px 8px;
  border: 1px solid var(--ab-line);
  border-radius: 9px;
  font-size: 12.5px;
}
.wfab-hunk.is-accepted, .wfab-hunk.is-rejected { color: var(--ab-ink-soft); background: var(--ab-soft); }
.wfab-hunk.is-refused { border-color: color-mix(in srgb, var(--ab-no-ink) 35%, transparent); }
.wfab-mark {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin-top: 1px;
  border-radius: 6px;
}
.mark-add .wfab-mark { background: var(--ab-ok-soft); color: var(--ab-ok-ink); }
.mark-change .wfab-mark { background: var(--ab-warn-soft); color: var(--ab-warn-ink); }
.mark-remove .wfab-mark { background: var(--ab-no-soft); color: var(--ab-no-ink); }
.wfab-hunk-body { display: flex; flex: 1; flex-direction: column; gap: 2px; min-width: 0; padding-top: 2px; }
.wfab-hunk-text { overflow-wrap: anywhere; }
.wfab-hunk.is-rejected .wfab-hunk-text { text-decoration: line-through; }
.wfab-hunk-state { color: var(--ab-ink-soft); font-size: 12px; }
.wfab-hunk-refused { display: flex; align-items: flex-start; gap: 4px; color: var(--ab-no-ink); font-size: 12px; overflow-wrap: anywhere; }
.wfab-hunk-refused :deep(svg) { flex: none; margin-top: 2px; }
.wfab-hunk-actions { display: flex; flex: none; gap: 2px; }
.wfab-saved-note { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 8px 0 0; color: var(--ab-ink-soft); font-size: 12.5px; }
.wfab-issues { margin-top: 8px; padding: 8px 10px; border-radius: 8px; background: var(--ab-warn-soft); color: var(--ab-warn-ink); font-size: 12.5px; }
.wfab-issues-title { margin: 0 0 4px; font-weight: 600; }
.wfab-issues ul { margin: 0; padding-left: 18px; overflow-wrap: anywhere; }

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
  position: relative;
  flex: none;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: transparent;
  color: var(--ab-ink-soft);
  font-size: 16px;
}
.wfab-icon-btn:hover:not(:disabled) { background: var(--ab-soft); color: var(--ab-ink); }
.wfab-icon-btn--ok:hover:not(:disabled) { background: var(--ab-ok-soft); color: var(--ab-ok-ink); }
.wfab-icon-btn--no:hover:not(:disabled) { background: var(--ab-no-soft); color: var(--ab-no-ink); }
.wfab-btn {
  min-height: 32px;
  padding: 0 12px;
  border-color: var(--ab-line);
  border-radius: 8px;
  background: var(--ab-surface);
  color: var(--ab-ink);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
}
.wfab-btn:hover:not(:disabled) { background: var(--ab-soft); }
.wfab-btn--primary { border-color: var(--ab-accent); background: var(--ab-accent); color: var(--ab-on-accent); }
.wfab-btn--primary:hover:not(:disabled) { border-color: var(--ab-accent-strong); background: var(--ab-accent-strong); }
.wfab-icon-btn:disabled, .wfab-btn:disabled { opacity: .45; cursor: not-allowed; }
.wfab-icon-btn:focus-visible, .wfab-btn:focus-visible,
.wfab-link:focus-visible, .wfab-link-btn:focus-visible {
  outline: 2px solid var(--ab-focus);
  outline-offset: 2px;
}

/* ── the bar ──────────────────────────────────────────────────────────────────────────────────── */

/* ── motion ───────────────────────────────────────────────────────────────────────────────────── */
.wfab-spin { animation: wfab-spin 1s linear infinite; }
@keyframes wfab-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .wfab-spin { animation: none; }
  .wfab-icon-btn, .wfab-btn { transition: none; }
}

/* Touch: 44px targets. */
@media (pointer: coarse) {
  .wfab-icon-btn { width: 44px; height: 44px; }
  .wfab-btn { min-height: 44px; }
}
@media (max-width: 640px) {
  .wfab { top: 8px; left: 8px; right: 8px; bottom: 8px; width: auto; z-index: 45; }
}
</style>
