<template>
  <section class="rsv" :aria-labelledby="titleId" data-test="session-view">
    <header class="rsv-head">
      <button v-if="showBack" type="button" class="rsv-icon-btn" aria-label="Back to your chats" data-test="back" @click="emit('back')">
        <ArrowLeft :size="20" aria-hidden="true" />
      </button>
      <div class="rsv-head-text">
        <h2 :id="titleId" class="rsv-title">{{ title }}</h2>
        <p class="rsv-meta">
          <span v-if="known" class="rsv-pill" :class="`pill-${shownState}`" data-test="session-state">{{ STATE_LABELS[shownState] }}</span>
          <span v-if="device" class="rsv-meta-item" translate="no"><Monitor :size="13" aria-hidden="true" />{{ device.name }}</span>
          <span v-if="row" class="rsv-meta-item" translate="no"><Folder :size="13" aria-hidden="true" />{{ row.folder_name }}</span>
          <span v-if="modelName" class="rsv-meta-item rsv-model" :title="`Model: ${modelName}`">{{ modelName }}</span>
        </p>
      </div>
      <button v-if="running && canAct" type="button" class="rsv-stop" data-test="stop" @click="stop">
        <Square :size="14" aria-hidden="true" />Stop
      </button>
    </header>

    <!-- What the agent is doing, said to a screen reader when it changes. -->
    <p class="sr-only" role="status" aria-live="polite" data-test="announce">{{ announce }}</p>

    <div v-if="connectionNote" class="rsv-banner warn" role="status" data-test="connection">
      <RefreshCw :size="16" aria-hidden="true" :class="{ 'rsv-spin': remote.status.value !== 'stopped' }" />
      <span>{{ connectionNote }}</span>
      <button v-if="remote.status.value === 'stopped'" type="button" class="rsv-link" @click="remote.retry()">Try again</button>
    </div>
    <div v-else-if="offline" class="rsv-banner" role="status" data-test="offline">
      <WifiOff :size="16" aria-hidden="true" />
      <span>This PC is offline. Open VS Code on {{ device ? device.name : 'your PC' }} to continue.{{ hasChat ? ' What you see is from before it went offline.' : '' }}</span>
    </div>
    <div v-else-if="remote.loaded.value && !device" class="rsv-banner err" role="status" data-test="unknown">
      <CircleAlert :size="16" aria-hidden="true" />
      <span>This chat is not on any of your PCs.</span>
    </div>
    <div v-else-if="!row && device" class="rsv-banner" role="status" data-test="starting">
      <LoaderCircle :size="16" aria-hidden="true" class="rsv-spin" />
      <span>Starting the chat on {{ device.name }}...</span>
    </div>
    <div v-if="s && s.status === 'error'" class="rsv-banner err" role="alert" data-test="open-error">
      <CircleAlert :size="16" aria-hidden="true" />
      <span>This chat could not be opened: {{ s.error }}</span>
      <button type="button" class="rsv-link" @click="reopen">Try again</button>
    </div>
    <div v-if="s && s.commandError" class="rsv-banner err" role="alert" data-test="command-error">
      <CircleAlert :size="16" aria-hidden="true" />
      <span>{{ s.commandError }}</span>
      <button type="button" class="rsv-link" @click="s.commandError = ''">Dismiss</button>
    </div>

    <div class="rsv-body crm-chat aadml-root">
      <div v-if="loading" class="rsv-loading" aria-busy="true" aria-label="Loading the chat" data-test="session-loading">
        <span class="sk sk-r" /><span class="sk sk-l" /><span class="sk sk-l short" /><span class="sk sk-r" />
      </div>
      <Transcript v-else-if="hasChat" class="rsv-tx" :state="txState" :loading-older="!!(s && s.loadingOlder)"
                  :starting="!!(s && s.sending)" :can-fork="false"
                  @permission="onPermission" @question="onQuestion" @plan="onPlan" @load-older="loadOlder"
                  @copy="copyText" @open-link="openLink">
        <template v-if="s && s.omitted" #bottom>
          <p class="rsv-omitted">{{ s.omitted }} step{{ s.omitted === 1 ? ' was' : 's were' }} too large to show here. Open the chat in VS Code to see {{ s.omitted === 1 ? 'it' : 'them' }}.</p>
        </template>
      </Transcript>
      <div v-else-if="!offline && s && s.status === 'ready'" class="rsv-empty" data-test="session-empty">
        <p>Nothing in this chat yet. Type a message to start.</p>
      </div>
      <div v-else-if="offline" class="rsv-empty">
        <p>The chat shows here when the PC is back online. Nothing of it is kept on aadml.com.</p>
      </div>
    </div>

    <div class="rsv-composer crm-chat aadml-root">
      <Composer ref="composerEl" class="rsv-cp" :text="draft" :mode="mode" :modes="REMOTE_MODES" :can-attach="false" :supports-images="false"
                :running="running" :disabled-reason="disabledReason" :placeholder-text="placeholder"
                :queued="chat ? chat.queued : []" :todos="chat ? chat.todos : []"
                :session-usd="chat && chat.usage ? chat.usage.sessionUsd : null" :balance-usd="chat && chat.usage ? chat.usage.balanceUsd : null"
                :context-used="chat && chat.context ? chat.context.used : null" :context-limit="chat && chat.context ? chat.context.limit : null"
                :models="pickerModels" :model="currentModel" :models-error="modelsError" :can-set-effort="false"
                :commands="REMOTE_MENU_COMMANDS"
                @update:text="draft = $event" @send="onSend" @stop="stop" @set-mode="setMode" @set-model="setModel" @cancel-queued="cancelQueued" @edit-queued="editQueued">
        <!-- Every chat here is an AADML Code session driven by Remote Control (ADM-1565): the composer says so, as Claude
             Code does, and says "offline" while the link to the PC is down (this page not connected, or the PC offline). -->
        <template #above>
          <div class="rsv-rc-row">
            <span class="rsv-pill rsv-rc" :class="remoteLinkDown ? 'pill-offline' : 'pill-working'"
                  :title="remoteLinkDown ? 'Remote Control: the link to your PC is down right now' : 'Remote Control: this chat runs on your PC'"
                  data-test="remote-control-tag"><Radio :size="12" aria-hidden="true" />{{ remoteLinkDown ? 'Remote Control (offline)' : 'Remote Control' }}</span>
          </div>
        </template>
      </Composer>
    </div>

    <!-- /bug, /feedback and /export: run here on aadml.com, never sent to the PC (ADM-1433). -->
    <RemoteCommandDialog v-model:open="pageCommand.open" :kind="pageCommand.kind" :args="pageCommand.args"
                         :device-id="deviceId" :session-id="sessionId" :chat="chat" :partial="!!(s && s.hasMore)" />
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, provide, reactive, ref, watch } from 'vue'
import { ArrowLeft, CircleAlert, Folder, LoaderCircle, Monitor, Radio, RefreshCw, Square, WifiOff } from 'lucide-vue-next'
import { CHAT_UI_OPTIONS, Composer, Transcript, openableUrl } from '@aadml/chat-ui'
import { joinDraft } from '@aadml/chat-core'
import '@aadml/chat-ui/style.css'
import '../letscode/lcChatTokens.css'
import { REMOTE_MODES, STATE_LABELS, sessionKey } from '@/composables/useCodeRemote'
import RemoteCommandDialog from './RemoteCommandDialog.vue'
import { REMOTE_MENU_COMMANDS, pageCommandOf } from './remoteCommands'

const props = defineProps({
  remote: { type: Object, required: true },
  deviceId: { type: String, required: true },
  sessionId: { type: String, required: true },
  showBack: { type: Boolean, default: false },
})
const emit = defineEmits(['back'])

// From the web (RC-D3): "Always allow" is for this session only; rewinding code and reading a spilled result are
// done on the PC.
provide(CHAT_UI_OPTIONS, { projectRules: false, rewind: false, fullResults: false })

const titleId = `rsv-t-${Math.random().toString(36).slice(2, 8)}`
const draft = ref('')
const composerEl = ref(null)

const key = computed(() => sessionKey(props.deviceId, props.sessionId))
const s = computed(() => props.remote.sessions[key.value] || null)
const device = computed(() => props.remote.device(props.deviceId))
const row = computed(() => props.remote.row(props.deviceId, props.sessionId))
const chat = computed(() => (s.value ? s.value.chat : null))
const hasChat = computed(() => !!(chat.value && chat.value.entries.length))
const offline = computed(() => !!device.value && (!device.value.online || (row.value && row.value.state === 'offline')))
const connected = computed(() => props.remote.status.value === 'open')
const ready = computed(() => !!(s.value && s.value.status === 'ready'))
/** The Remote Control link is down: this page is not connected to the relay, or the chat's PC is unknown or offline. */
const remoteLinkDown = computed(() => !connected.value || !device.value || offline.value)
const canAct = computed(() => connected.value && !offline.value && ready.value)
const loading = computed(() => !hasChat.value && (!props.remote.loaded.value || !!(s.value && s.value.status === 'loading')))
const running = computed(() => !!(chat.value && chat.value.turn === 'running'))
const mode = computed(() => (chat.value && ready.value ? chat.value.meta.mode : 'default'))
const modelName = computed(() => (chat.value && chat.value.meta.modelName) || (row.value && row.value.model_name) || '')
// The model picker (chat-ui's own, searchable) lists what the PC's account may use; the PC refuses any other id.
const pickerModels = computed(() => (canAct.value && s.value ? s.value.models : []))
const currentModel = computed(() => (chat.value && chat.value.meta.model) || null)
const modelsError = computed(() => (canAct.value && s.value && !s.value.models.length ? 'Your PC could not read the model list. Pick a model in VS Code.' : null))
const title = computed(() => (row.value && row.value.title) || (chat.value && chat.value.meta.title) || (known.value ? 'New chat' : 'Loading the chat...'))
/** The page knows this session's PC (the devices list has arrived and has it). */
const known = computed(() => props.remote.loaded.value && !!device.value)

/** The state shown: the chat's own while it is open here, else the directory's. */
const shownState = computed(() => {
  if (offline.value || !row.value) return 'offline'
  if (!ready.value) return row.value.state
  const c = chat.value
  const waiting = c.paused !== null || Object.values(c.permissions).some((p) => !p.resolution)
    || Object.values(c.questions).some((q) => !q.resolution) || Object.values(c.plans).some((p) => !p.resolution)
  return waiting ? 'needs_input' : c.turn === 'running' ? 'working' : 'idle'
})
const announce = computed(() => ({ working: 'The agent is working.', needs_input: 'The agent is waiting for you.', idle: '', offline: offline.value ? 'This PC is offline.' : '' })[shownState.value])

/** Offline or not yet open: the transcript is shown read-only (its cards cannot be answered). */
const txState = computed(() => (canAct.value ? chat.value : { ...chat.value, meta: { ...chat.value.meta, readOnly: true } }))

const connectionNote = computed(() => (connected.value ? '' : props.remote.closeReason.value || (props.remote.status.value === 'connecting' ? 'Connecting to your PCs...' : '')))

const disabledReason = computed(() => {
  if (!connected.value) return 'Not connected to your PCs right now'
  if (!device.value) return props.remote.loaded.value ? 'This chat is not on any of your PCs' : 'Loading the chat...'
  if (offline.value) return 'This PC is offline'
  if (!row.value) return 'The chat is starting on your PC'
  if (!ready.value) return 'Loading the chat...'
  return null
})
const placeholder = computed(() => (running.value ? 'Add to the queue: the agent reads it at its next step' : `Message the agent on ${device.value ? device.value.name : 'your PC'}`))

// Open the session while it is shown; again when the PC or the connection comes back (the composable does that).
watch(key, (next, prev) => {
  if (prev) {
    const [d, id] = prev.split('/')
    props.remote.leave(d, id)
  }
  draft.value = ''
  props.remote.open(props.deviceId, props.sessionId)
}, { immediate: true })
onBeforeUnmount(() => props.remote.leave(props.deviceId, props.sessionId))

function reopen() { props.remote.open(props.deviceId, props.sessionId) }
function loadOlder() { props.remote.loadOlder(props.deviceId, props.sessionId) }

// The page's own commands (/bug, /feedback, /export) open their dialog here; every other line, a command too, goes
// to the PC, which answers or refuses it with the reason.
const pageCommand = reactive({ open: false, kind: 'bug', args: '' })
function onSend(req) {
  if (!canAct.value) return
  const own = pageCommandOf(req.text)
  if (own) {
    Object.assign(pageCommand, { open: true, kind: own.name, args: own.args })
    draft.value = ''
    return
  }
  if (props.remote.sendMessage(props.deviceId, props.sessionId, req.text)) draft.value = ''
}
watch(key, () => { pageCommand.open = false })
function stop() { if (canAct.value) props.remote.stop(props.deviceId, props.sessionId) }
function setMode(m) { if (canAct.value) props.remote.setMode(props.deviceId, props.sessionId, m) }
function setModel(id) { if (canAct.value) props.remote.setModel(props.deviceId, props.sessionId, id) }
function cancelQueued(id) { if (canAct.value) props.remote.cancelQueued(props.deviceId, props.sessionId, id) }
function editQueued(id) { if (canAct.value) props.remote.editQueued(props.deviceId, props.sessionId, id) }

// Text handed back to the input (ADM-1401, as Claude Code): Esc returns the waiting messages, Edit/Up one of them.
// It goes after whatever is already typed, and the input gets the focus.
watch(() => s.value && s.value.restoreText, (t) => {
  if (!t) return
  draft.value = joinDraft(draft.value, props.remote.takeDraft(props.deviceId, props.sessionId))
  composerEl.value?.focus()
})
function onPermission(a) { if (canAct.value) props.remote.respondPermission(props.deviceId, props.sessionId, a) }
function onQuestion(r) { if (canAct.value) props.remote.respondQuestion(props.deviceId, props.sessionId, r) }
function onPlan(r) { if (canAct.value) props.remote.respondPlan(props.deviceId, props.sessionId, r) }

async function copyText(text) {
  try { await navigator.clipboard.writeText(String(text || '')) } catch { /* the browser refused: nothing to do */ }
}
function openLink(url) {
  const safe = openableUrl(url)
  if (!safe) return
  try { window.open(safe, '_blank', 'noopener,noreferrer') } catch { /* blocked */ }
}

defineExpose({ focus: () => composerEl.value?.focus() })
</script>

<style scoped>
/* A command's answer from the PC (e.g. /diff) keeps its lines: the published chat UI shows notices as one centred
   italic line (live pass 2026-12-03). Left-aligned, readable, scrolls when long. */
.rsv-tx :deep(.tx-notice) { white-space: pre-wrap; overflow-wrap: anywhere; text-align: left; font-style: normal; max-height: 24em; overflow: auto; }
.rsv { display: flex; flex-direction: column; height: 100%; min-height: 0; min-width: 0; background: var(--vm-surface); }
.rsv-head { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-bottom: 1px solid var(--vm-line); min-width: 0; }
.rsv-head-text { flex: 1; min-width: 0; }
.rsv-title { margin: 0; font: 650 16px/1.3 var(--vm-font-sans); color: var(--vm-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rsv-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 10px; margin: 3px 0 0; font-size: 12.5px; color: var(--vm-ink-soft); min-width: 0; }
.rsv-meta-item { display: inline-flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rsv-model { color: var(--vm-ink-faint); }
.rsv-pill { display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 999px; font: 600 12px/1.5 var(--vm-font-sans); }
.rsv-rc-row { display: flex; padding: 6px 10px 0; }
.rsv-rc { gap: 4px; }
.pill-working { background: var(--vm-blue-soft); color: var(--vm-link); }
.pill-needs_input { background: var(--vm-amber-soft); color: var(--vm-amber-ink); }
.pill-idle { background: var(--vm-surface-soft); color: var(--vm-ink-soft); }
.pill-offline { background: var(--vm-surface-soft); color: var(--vm-ink-faint); }
.rsv-icon-btn { flex: 0 0 auto; display: grid; place-items: center; width: 44px; height: 44px; margin-left: -8px; border: 0; border-radius: 10px;
  background: transparent; color: var(--vm-ink); cursor: pointer; }
.rsv-icon-btn:hover { background: var(--vm-surface-soft); }
.rsv-stop { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 8px 14px; border: 1px solid var(--vm-line-2);
  border-radius: 9px; background: var(--vm-surface); color: var(--vm-red-ink); font: 600 13.5px/1 var(--vm-font-sans); cursor: pointer; }
.rsv-stop:hover { background: var(--vm-red-soft); }

.rsv-banner { display: flex; align-items: center; gap: 8px; margin: 8px 12px 0; padding: 9px 12px; border-radius: var(--vm-r);
  background: var(--vm-surface-soft); color: var(--vm-ink); font-size: 13.5px; line-height: 1.45; overflow-wrap: anywhere; }
.rsv-banner > svg { flex: 0 0 auto; }
.rsv-banner.warn { background: var(--vm-amber-soft); color: var(--vm-amber-ink); }
.rsv-banner.err { background: var(--vm-red-soft); color: var(--vm-red-ink); }
.rsv-link { margin-left: auto; flex: 0 0 auto; min-height: 32px; border: 0; background: none; color: inherit; font: 600 13px var(--vm-font-sans);
  text-decoration: underline; cursor: pointer; }

.rsv-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; overflow-wrap: anywhere; }
.rsv-tx { flex: 1 1 auto; min-height: 0; }
.rsv-tx :deep(.vl-scroll) { padding: 8px 4px 12px; }
.rsv-empty { margin: auto; padding: 24px 16px; text-align: center; font-size: 14px; color: var(--vm-ink-soft); }
.rsv-omitted { margin: 4px 12px 8px; font-size: 12.5px; color: var(--vm-ink-soft); }
.rsv-loading { display: flex; flex-direction: column; gap: 12px; padding: 16px; }
.sk { display: block; height: 14px; border-radius: 6px; background: var(--vm-surface-soft); animation: rsv-pulse 1.4s ease-in-out infinite; }
.sk-r { width: 45%; height: 34px; align-self: flex-end; border-radius: 12px; }
.sk-l { width: 85%; }
.sk-l.short { width: 60%; }

.rsv-composer { flex: 0 0 auto; padding: 8px 12px calc(10px + env(safe-area-inset-bottom)); border-top: 1px solid var(--vm-line); }
.rsv-cp :deep(.cp-box) { border: 1.5px solid var(--vm-line-2); border-radius: 14px; background: var(--vm-surface); }
.rsv-cp :deep(.cp-box:focus-within) { border-color: var(--vm-focus); }
.rsv-cp :deep(.cp-input) { font-size: 14px; line-height: 1.5; }

.rsv-spin { animation: rsv-rot 1.1s linear infinite; }
@keyframes rsv-rot { to { transform: rotate(360deg); } }
@keyframes rsv-pulse { 50% { opacity: .55; } }
.rsv-icon-btn:focus-visible, .rsv-stop:focus-visible, .rsv-link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .rsv-spin, .sk { animation: none; } }
@media (max-width: 640px) {
  .rsv-head { padding: 6px 10px; }
  .rsv-cp :deep(.cp-input) { font-size: 16px; }
  .rsv-composer { padding: 6px 8px calc(8px + env(safe-area-inset-bottom)); }
  .rsv-stop { min-height: 44px; }
}
</style>
