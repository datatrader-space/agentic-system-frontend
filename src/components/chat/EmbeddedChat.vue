<!--
  THE MAIN CHAT, EMBEDDED IN A PAGE (ADM-1419, agentic-docs/ONE_CHAT_EVERYWHERE_PLAN.md). Every chat outside the chat
  page is this one: the shared chat store (its socket, turn state, history) drawn by the main chat's own
  ChatMessageList (the Work timeline, the answer, its files and cards), HITLModal inline (questions, approvals, a plan),
  ChatTaskList and ChatComposer. A page adds only its context and its own extras in the slots; it never draws a chat.

  While mounted it holds the store for its page, as the Studio and Let's Code do: it remembers what the store had, starts
  clean on the agent socket, sets the page's agent and context, and gives everything back when the page closes. A turn
  still running when it closes keeps going on its own socket.

    <EmbeddedChat :agent-id="7" | super-agent  :conversation-id="savedId"  :workflow-context="{ graph_id }"
                  :page-context="{ label, text }"  :surface-handler="fn"  :limits="{ types, max, maxBytes, words }"
                  :allow-attachments="true"  placeholder="…"  label="Conversation with …"
                  @conversation="id => …"  @settled="…"  @empty="bool => …"  @open-failed="…">
      <template #before />   above the conversation (always)       <template #intro />  while it is empty
      <template #after />    under the conversation (always)        <template #below />  under the box, while empty
      <template #after-message="{ message, latest }" />   a page's own cards under one message, where they happened
    </EmbeddedChat>

  The conversation scrolls in the main chat's own list (ChatMessageList): it follows the newest text while the person is
  at the end, leaves them alone when they scroll up to read, and offers a jump back. The page's slots scroll with it.

  A narrow page panel may also ask for (the Workflow Builder's AI panel):
    minimal-composer   the box, the mic and Send only (ChatComposer `minimal`): the page runs one agent one way
    fold-details       each answer's memories used and tokens and cost folded under "Details"
    tasks-inline       the task list as one line under the agent's current reply (ChatTaskList `line`), not above the box

  A slot's content is the page's own (.ec-page): on a page outside AADML the chat's base never reaches it
  (src/styles/embedded-chat.css).
-->
<template>
  <div ref="rootEl" class="ec" :class="empty ? 'ec--empty' : 'ec--talking'" :aria-label="label || undefined" data-test="embedded-chat">
    <div class="ec-thread" data-test="ec-thread">
      <ChatMessageList ref="listRef" :fold-details="foldDetails">
        <template #before>
          <div v-if="$slots.before" class="ec-page ec-flow"><slot name="before" /></div>
          <div v-if="empty" class="ec-intro ec-page"><slot name="intro" /></div>
        </template>
        <!-- A WORK turn's approvals and questions go on its rail, under its last row (ADM-1302), as in Chat. -->
        <template v-if="chat.latestTurnIsWork && chat.hitlRequests.length" #rail-pending>
          <HITLModal inline :requests="chat.hitlRequests" :show-stop="true" @respond="chat.respondHitl"
                     @dismiss="chat.dismissHitl" @skip="chat.skipHitl" @stop="chat.stop" />
        </template>
        <template #after-message="{ message, latest }">
          <div v-if="tasksInline && latest && hasTasks" class="ec-tasks-line" data-test="ec-tasks-line">
            <ChatTaskList :todos="chat.todos" :running="chat.isStreaming" line />
          </div>
          <div v-if="$slots['after-message']" class="ec-page ec-flow"><slot name="after-message" :message="message" :latest="latest" /></div>
        </template>
        <template #after>
          <!-- No reply yet to put the task list under: it ends the thread. -->
          <div v-if="tasksInline && hasTasks && !hasReply" class="ec-tasks-line" data-test="ec-tasks-line">
            <ChatTaskList :todos="chat.todos" :running="chat.isStreaming" line />
          </div>
          <!-- Every other question or approval, inline: a modal over the page would hide what it is about. -->
          <HITLModal v-if="chat.hitlRequests.length && !chat.latestTurnIsWork" inline :requests="chat.hitlRequests"
                     :show-stop="true" @respond="chat.respondHitl" @dismiss="chat.dismissHitl" @skip="chat.skipHitl"
                     @stop="chat.stop" />
          <p v-if="chat.error" class="ec-error" role="alert" data-test="ec-error">
            <Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ chat.error }}</span>
          </p>
          <div v-if="$slots.after" class="ec-page ec-flow"><slot name="after" /></div>
        </template>
      </ChatMessageList>
    </div>

    <div class="ec-foot">
      <!-- The connection (ADM-1484): the piece every chat shares, offline said plainly, and the shared Reconnect now. -->
      <p v-if="conn.showNote.value" class="ec-note is-lost" role="status" aria-live="polite" data-test="ec-connection">
        <Icon icon="lucide:wifi-off" aria-hidden="true" /> {{ conn.offline.value ? conn.OFFLINE_MESSAGE : conn.CONNECTION_LOST_MESSAGE }}
        <ReconnectNowButton v-if="conn.canReconnect.value" />
      </p>
      <p v-if="agentError" class="ec-note is-lost" role="alert" data-test="ec-agent-error">
        <Icon icon="lucide:circle-alert" aria-hidden="true" /> {{ agentError }}
      </p>
      <div v-if="hasTasks && !tasksInline" class="ec-tasks"><ChatTaskList :todos="chat.todos" :running="chat.isStreaming" compact /></div>
      <ChatComposer
        ref="composerRef"
        :minimal="minimalComposer"
        :placeholder="placeholder"
        :streaming="chat.isBusy"
        :attachments="chat.pendingAttachments"
        :agent-id="chat.selectedAgentId"
        :conversation-id="chat.conversationId"
        :run-mode="chat.currentAgent && chat.currentAgent.agent_run_mode"
        :has-image-model="!!(chat.currentAgent && chat.currentAgent.image_model)"
        :is-shared-agent="chat.isSharedAgent"
        :allow-attachments="allowAttachments"
        :limits="limits"
        @send="onSend"
        @voice-note="onVoiceNote"
        @stop="onStop"
        @mode-change="onModeChange"
        @attach="chat.addAttachments"
        @remove-attach="chat.removeAttachment"
      />
      <div v-if="empty && $slots.below" class="ec-below ec-page"><slot name="below" /></div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import { useChatStore } from '../../stores/useChatStore'
import ChatMessageList from './ChatMessageList.vue'
import ChatComposer from './ChatComposer.vue'
import ChatTaskList from './ChatTaskList.vue'
import ReconnectNowButton from './ReconnectNowButton.vue'
import { useChatConnectionState } from '../../composables/useChatConnectionState'
import HITLModal from '../HITLModal.vue'

const props = defineProps({
  // Who answers: an agent by id, or the person's Super Agent.
  agentId: { type: [String, Number], default: null },
  superAgent: { type: Boolean, default: false },
  // The conversation to open (one this page remembered or made itself); none starts a new one with the first message.
  conversationId: { type: [String, Number], default: null },
  // The page's context on every message: a workflow ({ graph_id }) and/or the page's own text ({ label, text }).
  // An object, or a function read at send time (ADM-1522: the Workflow Builder's live canvas).
  workflowContext: { type: [Object, Function], default: null },
  pageContext: { type: Object, default: null },
  // The page's own frames (returning true takes the frame from the chat), e.g. the builder's `workflow_proposal`.
  surfaceHandler: { type: Function, default: null },
  placeholder: { type: String, default: 'Message your agent…' },
  label: { type: String, default: '' },
  allowAttachments: { type: Boolean, default: true },
  limits: { type: Object, default: null },
  // A conversation the page makes itself before the first message (a model's Try: its own agent, bound to the model):
  // async () => ({ conversation_id, agent_id }). Without it the first message makes one, as in Chat.
  startConversation: { type: Function, default: null },
  // A narrow page panel (see the header): only the box, the mic and Send; each answer's details folded; the task list
  // as one line under the agent's current reply.
  minimalComposer: { type: Boolean, default: false },
  foldDetails: { type: Boolean, default: false },
  tasksInline: { type: Boolean, default: false },
})
// open-failed: the conversation it was given could not be opened (gone, or no longer this person's); it starts fresh.
// started: a new conversation was made by this chat (the page lists it).
const emit = defineEmits(['conversation', 'settled', 'empty', 'sent', 'open-failed', 'started'])

const chat = useChatStore()
const rootEl = ref(null)
const listRef = ref(null)
// The connection under the message box (ADM-1484): offline, or the socket lost (the piece every chat shares).
const conn = useChatConnectionState(chat)
const composerRef = ref(null)
const agentError = ref('')
const empty = computed(() => !chat.messages.length)
const hasTasks = computed(() => !!(chat.todos && chat.todos.length))
const hasReply = computed(() => (chat.messages || []).some((m) => m && m.role === 'assistant'))

// To the end of the conversation, whatever the person was reading (they sent, or the agent waits on them). The list
// follows new text by itself only while they are at the end.
function scrollDown() { nextTick(() => listRef.value?.scrollToBottom?.()) }
function focus() { nextTick(() => rootEl.value?.querySelector('textarea')?.focus()) }
function restoreDraft(text) { composerRef.value?.restoreDraft?.(text) }
function setDraft(text) { composerRef.value?.setDraft?.(text) }

// ── sending: the main chat's own send ──
const starting = ref(false)
async function onSend(text) {
  // The page's own conversation first, when it makes one (its agent and the conversation, then the message in it).
  if (props.startConversation && !chat.conversationId) {
    if (starting.value) return
    starting.value = true
    try {
      const made = await props.startConversation()
      if (made?.agent_id != null) chat.setAgent(String(made.agent_id))
      if (made?.conversation_id != null) await chat.openConversation(String(made.conversation_id))
    } catch (e) {
      chat.error = e?.message || 'The conversation could not be started. Try again.'
      restoreDraft(text)
      return
    } finally {
      starting.value = false
    }
  }
  const sent = await chat.sendMessage(text)
  if (sent === false) restoreDraft(text)
  else emit('sent', text)
  scrollDown()
}
const onVoiceNote = (note) => chat.sendMessage('', { voiceNote: note })
function onStop() { chat.stop() }
// The mode the person picks in the composer, shown at once (as Chat does).
function onModeChange(patch) { if (chat.currentAgent) chat.currentAgent.agent_run_mode = patch.agent_run_mode }

// ── the conversation ──
function newChat() { chat.reset(); focus() }
let opening = false
async function openConversation(id) {
  if (!id) { chat.reset(); return true }
  opening = true
  try { await chat.openConversation(String(id)) } finally { opening = false }
  const ok = String(chat.conversationId) === String(id) && !chat.error
  scrollDown()
  return ok
}

// ── the page's signals ──
let mounted = false
watch(() => chat.conversationId, (id, before) => {
  if (!mounted) return
  emit('conversation', id ?? null)
  if (id && !before && !opening) emit('started', id)
})
watch(empty, (now) => emit('empty', now), { immediate: true })
watch(() => chat.isBusy, (now, before) => { if (mounted && before && !now) emit('settled') })
// A question or approval card the agent waits on is scrolled into view. (A new message: the list follows it itself, and
// leaves a person reading further up alone.)
watch(() => chat.hitlRequests.length, (n, before) => { if (n > (before || 0)) scrollDown() })
watch(() => props.workflowContext, (v) => { if (mounted) chat.workflowContext = v || null }, { deep: true })
watch(() => props.pageContext, (v) => { if (mounted) chat.pageContext = v || null }, { deep: true })

// ── taking the shared chat for this page, and giving it back ──
let previous = null
async function useAgent() {
  agentError.value = ''
  if (props.superAgent) {
    const card = await chat.ensureSuperAgent()
    if (!card || card.id == null) {
      agentError.value = 'Your Super Agent could not be loaded, so this chat cannot send. Check your connection and try again.'
      return false
    }
    chat.setAgent(String(card.id))
    return true
  }
  if (props.agentId == null || props.agentId === '') return false
  await chat.ensureAgent?.(props.agentId)
  chat.setAgent(String(props.agentId))
  return true
}
watch(() => props.agentId, (id, before) => { if (mounted && String(id) !== String(before)) { chat.reset(); useAgent() } })

onMounted(async () => {
  previous = { repoId: chat.repoId, agentId: chat.selectedAgentId }
  chat.reset()
  chat.repoId = 0                                   // the agent socket (ws/chat/agent/), not a project's
  chat.workflowContext = props.workflowContext || null
  chat.pageContext = props.pageContext || null
  if (props.surfaceHandler) chat.surfaceHandler = props.surfaceHandler
  mounted = true
  if (!(await useAgent()) || !mounted) return
  if (props.conversationId && !(await openConversation(props.conversationId))) { chat.reset(); emit('open-failed') }
})
onBeforeUnmount(() => {
  mounted = false
  if (props.surfaceHandler && chat.surfaceHandler === props.surfaceHandler) chat.surfaceHandler = null
  chat.workflowContext = null
  chat.pageContext = null
  chat.reset()                                      // a turn still running keeps going on its own socket
  if (previous) { chat.repoId = previous.repoId || 0; if (previous.agentId) chat.selectedAgentId = previous.agentId }
})

defineExpose({ newChat, openConversation, focus, restoreDraft, setDraft, scrollDown })
</script>

<style scoped>
/* The main chat fitted to the page's column: the same list, timeline, cards and composer, with the chat page's margins
   and widths made for a narrow column (as the Studio fits it). */
.ec { display: flex; flex-direction: column; min-width: 0; min-height: 0; flex: 1; gap: 8px; }
/* The list is the scroller (ChatMessageList: follow at the end, jump back when scrolled up); it fills what the box leaves. */
.ec-thread { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; overflow-wrap: anywhere; }
.ec-thread > :deep(.msg-list-wrap) { flex: 1; height: auto; min-height: 0; }
.ec-thread :deep(.msg-list-inner) { padding: 4px 0 8px; }
.ec-thread :deep(.msg) { max-width: none; margin: 0 0 14px; padding: 0; gap: 8px; }
.ec-thread :deep(.avatar) { width: 22px; height: 22px; }
.ec-thread :deep(.user-col) { max-width: 92%; }
.ec-thread :deep(.bubble.user) { padding: 8px 11px; font-size: 13px; line-height: 1.55; }
.ec-thread :deep(.bubble.assistant) { margin-top: 4px; font-size: 13.5px; line-height: 1.6; }
.ec-foot { display: flex; flex-direction: column; gap: 8px; flex-shrink: 0; }
.ec-foot :deep(.composer-shell) { max-width: none; margin: 0; }
.ec-note, .ec-error { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0; color: var(--vm-ink-soft); font-size: 12.5px; }
.ec-note.is-lost, .ec-error { color: var(--vm-red-ink); }
.ec-tasks { flex-shrink: 0; }
.ec-tasks-line { min-width: 0; }
.ec-below { flex-shrink: 0; }
.ec-flow { display: contents; }
</style>
