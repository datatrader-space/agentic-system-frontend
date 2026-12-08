<template>
  <transition name="hw">
    <section v-if="open" class="hw" role="dialog" aria-label="Help Assistant">
      <header class="hw-head">
        <div class="hw-title">
          <span class="hw-spark"><Icon icon="lucide:sparkles" /></span>
          <div><strong>Help Assistant</strong><small>Ask anything about the platform</small></div>
        </div>
        <button class="hw-x" @click="close" aria-label="Close"><Icon icon="lucide:x" /></button>
      </header>

      <div ref="threadEl" class="hw-thread">
        <div v-if="!turns.length" class="hw-hint">
          <p v-if="available === false">The assistant isn't set up yet. An administrator chooses the agent that answers here.</p>
          <template v-else>
            <p>Ask anything about agents, knowledge bases, integrations, workflows, or billing.</p>
            <div class="hw-examples">
              <button v-for="ex in examples" :key="ex" @click="send(ex)">{{ ex }}</button>
            </div>
          </template>
        </div>

        <template v-for="(t, i) in turns" :key="i">
          <!-- user -->
          <div v-if="t.role === 'user'" class="msg user"><p>{{ t.content }}</p></div>
          <!-- assistant -->
          <div v-else class="msg bot">
            <div class="bot-answer">
              <div class="answer md" v-html="renderMd(t.payload?.answer)"></div>
              <div v-if="t.payload?.sources?.length" class="cites">
                <button v-for="(s, j) in t.payload.sources" :key="j" class="cite" @click="openSource(s)">
                  <span class="c-num">{{ s.n || j + 1 }}</span>
                  <span class="c-text">{{ s.content_title }}<template v-if="s.section_heading"> › {{ s.section_heading }}</template></span>
                  <Icon icon="lucide:arrow-up-right" />
                </button>
              </div>
            </div>
          </div>
        </template>

        <div v-if="loading" class="msg bot"><div class="typing"><span /><span /><span /></div></div>
        <div v-if="error" class="msg bot err"><p>{{ error }}</p></div>
      </div>

      <form class="hw-input" @submit.prevent="send()">
        <textarea ref="inputEl" v-model="input" rows="1" placeholder="Ask a question…"
                  :disabled="available === false"
                  @keydown.enter.exact.prevent="send()"></textarea>
        <button type="submit" class="hw-send" :disabled="loading || !input.trim() || available === false">
          <Icon :icon="loading ? 'lucide:loader-2' : 'lucide:arrow-up'" :class="{ spin: loading }" />
        </button>
      </form>
    </section>
  </transition>
</template>

<script setup>
// The help widget runs the agent an administrator put in the AI Assistant slot, on the shared chat engine
// (/ws/chat/agent/). There is no built-in Help Assistant and no other path (ADM-1403): an empty slot says so,
// and a failed answer says so instead of trying another way.
import { ref, reactive, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { Icon } from '@iconify/vue'
import { renderUntrustedMarkdown } from '../../utils/safeMarkdown'
import api from '../../services/api'
import { applyAssistantWsEvent, turnsFromMessages } from '../../utils/assistantStream'
import { reconnectingSocket } from '../../utils/reconnectingSocket'
import { socketUrl } from '../../services/activeWorkspace'
import { chatAuthProtocols } from '../../utils/wsAuth'
import { isPublicId } from '../../utils/publicId'

// Render the (possibly still-streaming) markdown answer to HTML. Same engine + markdown as New Chat.
function renderMd(text) {
  if (!text) return ''
  try { return renderUntrustedMarkdown(String(text)) } catch (e) { return String(text) }
}

const props = defineProps({
  open: { type: Boolean, default: false },
  initialQuestion: { type: String, default: '' },
})
const emit = defineEmits(['update:open'])

const router = useRouter()

const FAILED = 'Something went wrong. Try again.'
const UNAVAILABLE = "The assistant isn't set up yet."

const turns = ref([])            // {role:'user'|'assistant', content?, payload?}
const input = ref('')
const loading = ref(false)
const error = ref('')
const available = ref(null)      // null = not checked yet; true / false from /api/assistant/config
const threadEl = ref(null)
const inputEl = ref(null)

let streamCtx = null             // { turn, resolve, reject } for the in-flight answer
let engineConvId = null          // the conversation the slot agent keeps between questions
let slotAgentId = null           // the agent in the AI Assistant slot (from /api/assistant/config)

// The conversation survives a page reload (ADM-1408): its id is kept in this browser with the agent it belongs to,
// and an empty panel reads its messages back. Another agent in the slot, or a conversation the server no longer
// has for this person, starts afresh.
const SAVED_KEY = 'aadml.helpWidget.conversation'
// Kept from before ADM-1452, the agent and the conversation are numbers, which name nothing now: dropped, never sent.
function readSaved() {
  let saved = null
  try { saved = JSON.parse(localStorage.getItem(SAVED_KEY) || 'null') } catch (e) { return null }
  if (!saved) return null
  if (isPublicId(saved.convId) && isPublicId(saved.agentId)) return saved
  forget()
  return null
}

function remember(convId) {
  try { localStorage.setItem(SAVED_KEY, JSON.stringify({ agentId: slotAgentId, convId })) } catch (e) { /* storage off */ }
}
function forget() { try { localStorage.removeItem(SAVED_KEY) } catch (e) { /* storage off */ } }
let restoring = false
async function restoreConversation() {
  const saved = readSaved()
  if (restoring || turns.value.length || !saved || !saved.convId || saved.agentId !== slotAgentId) return
  restoring = true
  try {
    const { data } = await api.getConversationMessages(saved.convId, { limit: 50 })
    if (turns.value.length || unmounted) return
    turns.value = turnsFromMessages(data && data.results)
    engineConvId = saved.convId
    scrollDown()
  } catch (e) {
    if (e && e.response && e.response.status === 404) forget()
  } finally { restoring = false }
}
let unmounted = false
// Watchdog: an answer that goes silent (no event at all) for this long is ended, so the typing dots and the
// disabled Send can never last forever on a socket that stays open but stops talking.
const WS_IDLE_MS = 90000
let idleTimer = null
function clearIdle() { if (idleTimer) { clearTimeout(idleTimer); idleTimer = null } }
function armIdle() {
  clearIdle()
  idleTimer = setTimeout(() => {
    idleTimer = null
    if (streamCtx) { const r = streamCtx.reject; streamCtx = null; r(new Error('ws-timeout')) }
  }, WS_IDLE_MS)
}

const examples = ['How do I connect GitHub?', 'How do I add a knowledge base?', 'How does billing work?']

function close() { emit('update:open', false) }
function scrollDown() { nextTick(() => { if (threadEl.value) threadEl.value.scrollTop = threadEl.value.scrollHeight }) }

// Once open the socket reconnects by itself after a drop between answers (with a fresh token each time), so
// the next question does not wait for a new socket. Closed with the panel and on unmount. A close mid-answer
// rejects the in-flight turn.
function endStreamOnClose() { if (streamCtx) { const r = streamCtx.reject; streamCtx = null; r(new Error('ws-closed')) } }
const socket = reconnectingSocket({ onMessage: (e) => handleWsEvent(e.data), onClose: endStreamOnClose })

function closeSocket() {
  clearIdle()
  socket.close()
  endStreamOnClose()
}

// The slot agent's transport with a fresh short-lived token, or null when no agent is in the slot.
async function fetchTransport() {
  const { data } = await api.getAssistantConfig()
  available.value = !!data?.available
  slotAgentId = data?.available ? (data.agent_id ?? null) : null
  const t = data?.transport
  return (data?.available && t?.mode === 'websocket' && t.token) ? t : null
}

// Every (re)connect fetches a fresh token (the previous one may have expired). The token goes in a
// subprotocol, never the URL (security S5): a URL is kept in access logs and the browser history.
async function socketTarget() {
  const t = await fetchTransport()
  if (!t) return null
  // socketUrl carries the ACTIVE workspace (ADM-1418): the assistant answers inside it, never another one.
  return { url: socketUrl(t.ws_url || '/ws/chat/agent/'), protocols: chatAuthProtocols(t.token) }
}

// Open (or reuse) the socket. Resolves once OPEN; one that fails or does not open within 15 s rejects.
async function ensureSocket() {
  if (socket.isOpen) return socket.socket
  if (!socket.active) socket.connect(socketTarget)
  return await socket.whenOpen(15000)
}

function handleWsEvent(raw) {
  let ev
  try { ev = JSON.parse(raw) } catch (e) { return }
  if (!ev || ev.type === 'ping') return
  const ctx = streamCtx
  if (!ctx) return
  const res = applyAssistantWsEvent(ctx.turn.payload, ev)
  if (res.convId) { engineConvId = res.convId; remember(res.convId) }
  if (streamCtx === ctx) armIdle()             // any event proves the answer is still alive
  if (res.done) { clearIdle(); const r = ctx.resolve; streamCtx = null; r(true) }
  else if (res.error) { clearIdle(); const r = ctx.reject; streamCtx = null; r(new Error(res.error)) }
  scrollDown()
}

async function sendViaWs(text, assistantTurn) {
  const sock = await ensureSocket()
  return await new Promise((resolve, reject) => {
    streamCtx = { turn: assistantTurn, resolve, reject }
    armIdle()
    try {
      sock.send(JSON.stringify({ type: 'chat_message', message: text, ...(engineConvId ? { conversation_id: engineConvId } : {}) }))
    } catch (e) { clearIdle(); streamCtx = null; reject(e) }
  })
}

async function send(preset) {
  const text = (preset || input.value).trim()
  if (!text || loading.value || available.value === false) return
  input.value = ''
  turns.value.push({ role: 'user', content: text })
  loading.value = true; error.value = ''
  scrollDown()

  // reactive() so per-chunk mutations of payload.answer re-render.
  const assistantTurn = reactive({ role: 'assistant', payload: { answer: '', sources: [] } })
  turns.value.push(assistantTurn)
  try {
    await sendViaWs(text, assistantTurn)
  } catch (e) {
    if (unmounted) return
    // Part of the answer arrived before it went silent or dropped: keep what arrived and end the turn.
    const partial = !!assistantTurn.payload.answer
    if (!partial) {
      const idx = turns.value.indexOf(assistantTurn)
      if (idx !== -1) turns.value.splice(idx, 1)
      error.value = available.value === false ? UNAVAILABLE : FAILED
    }
    if (e?.message === 'ws-timeout') closeSocket()
  } finally {
    if (!unmounted) { loading.value = false; scrollDown() }
  }
}

function openSource(s) { close(); if (s.url) router.push(s.url) }

async function detectMode() {
  try { await fetchTransport() } catch (e) { available.value = null; return }
  if (available.value) await restoreConversation()
}

const lastAsked = ref('')
watch(() => props.open, async (v) => {
  if (v) {
    await detectMode()
    await nextTick(); inputEl.value?.focus()
    // Seed question on open (global panel stays mounted, so guard on last-asked rather
    // than an empty thread — a new question still sends, a repeat/blank open does not).
    if (props.initialQuestion && props.initialQuestion !== lastAsked.value) {
      lastAsked.value = props.initialQuestion
      send(props.initialQuestion)
    }
  } else {
    closeSocket()
  }
})
onMounted(() => { if (props.open) detectMode() })
onBeforeUnmount(() => {
  unmounted = true
  if (streamCtx) { const r = streamCtx.reject; streamCtx = null; r(new Error('unmounted')) }
  closeSocket()
})

// Imperative entry for the global launcher: open (if needed) and ask a question now,
// regardless of the open-transition timing.
async function ask(q) {
  const text = (q || '').trim()
  if (!text) return
  await detectMode()
  send(text)
}
defineExpose({ ask })
</script>

<style scoped>
.hw {
  position: fixed; right: 22px; bottom: 92px; z-index: 90;
  width: 380px; max-width: calc(100vw - 32px); height: min(620px, calc(100vh - 130px));
  display: flex; flex-direction: column; background: var(--vm-surface); border: 1px solid var(--vm-line-2);
  border-radius: 16px; box-shadow: 0 24px 60px rgba(15, 23, 42, .26); overflow: hidden;
}
.hw-head { flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; padding: 14px 16px; border-bottom: 1px solid var(--vm-line-2); }
.hw-title { display: flex; align-items: center; gap: 11px; }
.hw-spark { display: grid; width: 34px; height: 34px; place-items: center; border-radius: 10px; background: linear-gradient(135deg, #6366f1, #8b5cf6); color: #fff; }
.hw-spark svg { width: 17px; height: 17px; }
.hw-title strong { display: block; font-size: 14px; font-weight: 850; }
.hw-title small { color: var(--vm-ink-faint); font-size: 11px; }
.hw-x { border: 0; background: transparent; color: var(--vm-ink-faint); cursor: pointer; } .hw-x svg { width: 18px; height: 18px; }
.hw-thread { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
.hw-hint { color: var(--vm-ink-faint); font-size: 13px; } .hw-hint p { margin: 0 0 12px; }
.hw-examples { display: flex; flex-direction: column; gap: 8px; }
.hw-examples button { text-align: left; border: 1px solid var(--vm-line-2); border-radius: 10px; background: var(--vm-bg); padding: 10px 12px; font-size: 12.5px; font-weight: 600; color: var(--vm-ink-soft); cursor: pointer; }
.hw-examples button:hover { border-color: #c7d2fe; color: var(--vm-link); }
.msg { max-width: 86%; }
.msg.user { align-self: flex-end; background: #4f46e5; color: #fff; border-radius: 14px 14px 4px 14px; padding: 9px 13px; }
.msg.user p { margin: 0; font-size: 13.5px; line-height: 1.45; }
.msg.bot { align-self: flex-start; background: var(--vm-surface-soft); border-radius: 14px 14px 14px 4px; padding: 12px 14px; max-width: 92%; }
.msg.bot.err { background: var(--vm-red-soft); color: var(--vm-red-ink); } .msg.bot.err p { margin: 0; font-size: 13px; }
.answer { margin: 0; font-size: 13.5px; line-height: 1.6; color: var(--vm-ink); }
/* Markdown inside the answer bubble */
.md :first-child { margin-top: 0; } .md :last-child { margin-bottom: 0; }
.md p { margin: 0 0 8px; font-size: 13.5px; line-height: 1.6; }
.md h1, .md h2, .md h3, .md h4 { margin: 12px 0 6px; font-size: 14px; font-weight: 800; line-height: 1.35; }
.md ul, .md ol { margin: 6px 0 8px; padding-left: 20px; } .md li { margin: 3px 0; font-size: 13.5px; line-height: 1.5; }
.md a { color: var(--vm-link); font-weight: 600; text-decoration: underline; }
.md strong { font-weight: 800; }
.md code { background: var(--vm-surface-soft); border-radius: 4px; padding: 1px 5px; font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.md pre { background: #0f172a; color: #e2e8f0; border-radius: 9px; padding: 10px 12px; overflow-x: auto; margin: 8px 0; }
.md pre code { background: transparent; color: inherit; padding: 0; }
.md blockquote { margin: 8px 0; padding: 2px 12px; border-left: 3px solid #c7d2fe; color: var(--vm-ink-soft); }
.md table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 12.5px; }
.md th, .md td { border: 1px solid var(--vm-line-2); padding: 5px 8px; text-align: left; }
.cites { margin-top: 10px; display: grid; gap: 6px; }
.cite { display: flex; align-items: center; gap: 8px; width: 100%; border: 1px solid var(--vm-line-2); border-radius: 9px; background: var(--vm-surface); padding: 7px 9px; text-align: left; cursor: pointer; }
.cite:hover { border-color: #c7d2fe; }
.c-num { display: grid; width: 18px; height: 18px; flex-shrink: 0; place-items: center; border-radius: 5px; background: var(--vm-surface-soft); color: var(--vm-link); font-size: 10px; font-weight: 850; }
.c-text { flex: 1; min-width: 0; font-size: 11.5px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cite svg { width: 13px; height: 13px; color: var(--vm-ink-faint); }
.typing { display: flex; gap: 4px; padding: 2px 0; }
.typing span { width: 7px; height: 7px; border-radius: 50%; background: #c7d2fe; animation: b 1.2s infinite; }
.typing span:nth-child(2) { animation-delay: .15s; } .typing span:nth-child(3) { animation-delay: .3s; }
@keyframes b { 0%,80%,100% { opacity: .5; } 40% { opacity: 1; } }
.hw-input { flex-shrink: 0; display: flex; align-items: flex-end; gap: 8px; padding: 12px; border-top: 1px solid var(--vm-line-2); }
.hw-input textarea { flex: 1; border: 1px solid var(--vm-line-2); border-radius: 11px; padding: 9px 12px; font-size: 13.5px; font-family: inherit; resize: none; max-height: 110px; outline: none; }
.hw-input textarea:focus { border-color: #6366f1; box-shadow: 0 0 0 3px rgba(99, 102, 241, .12); }
.hw-send { display: grid; place-items: center; width: 38px; height: 38px; flex-shrink: 0; border: 0; border-radius: 10px; background: #4f46e5; color: #fff; cursor: pointer; }
.hw-send:disabled { opacity: .5; } .hw-send svg { width: 17px; height: 17px; }
.spin { animation: spin 1s linear infinite; } @keyframes spin { to { transform: rotate(360deg); } }
.hw-enter-active, .hw-leave-active { transition: opacity .18s ease, transform .18s ease; }
.hw-enter-from, .hw-leave-to { opacity: 0; }
@media (max-width: 520px) { .hw { right: 12px; left: 12px; bottom: 80px; width: auto; height: min(70vh, 560px); } }
</style>
