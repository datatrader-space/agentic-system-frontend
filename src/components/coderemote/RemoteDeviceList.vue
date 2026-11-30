<template>
  <section class="rdl" aria-labelledby="rdl-title">
    <header class="rdl-head">
      <div class="rdl-head-row">
        <h1 id="rdl-title" class="rdl-title">Code</h1>
        <span class="rdl-live" :class="liveClass" role="status" aria-live="polite" data-test="live">
          <span class="rdl-live-dot" aria-hidden="true" />{{ liveText }}
        </span>
      </div>
      <p class="rdl-sub">Your AADML Code chats on your PCs. Open one to continue it here. For CI and scripts, make a <a href="/dashboard/code/tokens" style="color: var(--vm-link); text-decoration: underline" data-test="ci-tokens-link" @click.prevent="$router ? $router.push('/dashboard/code/tokens') : null">CI token</a>.</p>
    </header>

    <div v-if="hasSessions" class="rdl-tools">
      <label class="rdl-search">
        <span class="sr-only">Search chats</span>
        <Search :size="16" aria-hidden="true" />
        <input v-model="query" type="search" placeholder="Search chats" autocomplete="off" data-test="search" />
      </label>
      <div class="rdl-filters" role="group" aria-label="Show">
        <button v-for="f in FILTERS" :key="f.key" type="button" class="rdl-filter" :class="{ active: filter === f.key }"
                :aria-pressed="filter === f.key" :data-test="`filter-${f.key}`" @click="filter = f.key">
          {{ f.label }}<span v-if="f.key === 'needs_input' && needsCount" class="rdl-count">{{ needsCount }}</span>
        </button>
      </div>
    </div>

    <!-- Loading: rows the shape of the real ones. -->
    <ul v-if="!remote.loaded.value" class="rdl-devices" aria-busy="true" aria-label="Loading your PCs" data-test="loading">
      <li v-for="n in 2" :key="n" class="rdl-device rdl-skel" aria-hidden="true">
        <span class="sk sk-title" /><span class="sk sk-line" /><span class="sk sk-line short" />
      </li>
    </ul>

    <div v-else-if="!devices.length" class="rdl-empty" data-test="empty">
      <MonitorSmartphone :size="28" :stroke-width="1.6" aria-hidden="true" />
      <p class="rdl-empty-title">No PC is sharing its chats yet</p>
      <p class="rdl-empty-text">
        In VS Code, open AADML Code and type <code>/remote-control</code> in a chat to reach that chat from here. To reach
        every chat, turn on the setting <strong>Remote Control for all sessions</strong>. Your PC then shows here.
      </p>
      <p class="rdl-empty-text">Your code and messages stay on your PC. This page shows them live while the PC is on.</p>
    </div>

    <ul v-else class="rdl-devices" aria-label="Your PCs">
      <li v-for="d in shownDevices" :key="d.device_id" class="rdl-device" :data-test="`device-${d.device_id}`">
        <div class="rdl-device-head">
          <Monitor :size="18" aria-hidden="true" class="rdl-device-icon" />
          <div class="rdl-device-text">
            <h2 class="rdl-device-name" translate="no">{{ d.name }}</h2>
            <p class="rdl-device-state" :class="{ on: d.online }" data-test="device-state">
              <span class="rdl-dot" aria-hidden="true" />{{ d.online ? 'Online' : offlineText(d) }}
            </p>
          </div>
          <button type="button" class="rdl-btn" :disabled="!d.online || !d.folders.length"
                  :aria-expanded="picking === d.device_id" :aria-controls="`rdl-folders-${d.device_id}`"
                  :title="!d.online ? 'This PC is offline' : !d.folders.length ? 'This PC offers no folder for a new chat' : 'Start a new chat on this PC'"
                  data-test="new-chat" @click="togglePick(d.device_id)">
            <Plus :size="16" aria-hidden="true" />New chat
          </button>
        </div>

        <!-- New chat: only in a folder this PC offers (RC-D4). There is no place to type a path. -->
        <div v-if="picking === d.device_id" :id="`rdl-folders-${d.device_id}`" class="rdl-folders" data-test="folders">
          <p class="rdl-folders-title">Pick a folder on {{ d.name }}</p>
          <ul class="rdl-folder-list" aria-label="Folders this PC offers">
            <li v-for="f in d.folders" :key="f.folder_id">
              <button type="button" class="rdl-folder" :disabled="busyCreating" :data-test="`folder-${f.folder_id}`"
                      @click="emit('new-chat', d.device_id, f.folder_id)">
                <Folder :size="16" aria-hidden="true" />
                <span class="rdl-folder-name" translate="no">{{ f.name }}</span>
                <span class="rdl-folder-hint" translate="no">{{ f.path_hint }}</span>
                <span class="rdl-folder-src">{{ f.source === 'workspace' ? 'Open in VS Code' : 'Recent' }}</span>
              </button>
            </li>
          </ul>
          <p v-if="creatingHere && creatingHere.error" class="rdl-error" role="alert">{{ creatingHere.error }}</p>
          <p v-else-if="creatingHere" class="rdl-note" role="status">Starting the chat on {{ d.name }}...</p>
        </div>

        <ul v-if="filtered(d).length" class="rdl-sessions" :aria-label="`Chats on ${d.name}`">
          <li v-for="s in filtered(d)" :key="s.session_id">
            <router-link :to="`/dashboard/code/${d.device_id}/${s.session_id}`" class="rdl-session"
                         :class="[`is-${s.state}`, { current: s.session_id === currentSessionId }]"
                         :aria-current="s.session_id === currentSessionId ? 'page' : undefined"
                         :data-test="`session-${s.session_id}`">
              <span class="rdl-session-title">{{ s.title || 'New chat' }}</span>
              <span class="rdl-session-meta">
                <span class="rdl-pill" :class="`pill-${s.state}`" data-test="state">
                  <component :is="STATE_ICON[s.state]" :size="13" :stroke-width="2" aria-hidden="true"
                             :class="{ 'rdl-spin': s.state === 'working' }" />{{ STATE_LABELS[s.state] }}
                </span>
                <span class="rdl-folder-tag" translate="no"><Folder :size="12" aria-hidden="true" />{{ s.folder_name }}</span>
                <time :datetime="s.last_activity" :title="fullTime(s.last_activity)">{{ relativeTime(s.last_activity) }}</time>
              </span>
            </router-link>
          </li>
        </ul>
        <p v-else-if="d.sessions.length" class="rdl-none">No chat here matches.</p>
        <p v-else class="rdl-none">No chat is shared from this PC yet. Type <code>/remote-control</code> in a chat there.</p>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { CircleDashed, Folder, LoaderCircle, MessageCircleQuestion, Monitor, MonitorSmartphone, Plus, Search, WifiOff } from 'lucide-vue-next'
import { STATE_LABELS } from '@/composables/useCodeRemote'
import { useRelativeTime } from '@/composables/useRelativeTime'

const props = defineProps({
  remote: { type: Object, required: true },
  currentSessionId: { type: String, default: null },
})
const emit = defineEmits(['new-chat'])
const { relativeTime } = useRelativeTime()

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'working', label: 'Working' },
  { key: 'needs_input', label: 'Waiting for you' },
]
// The state in words AND an icon AND a colour, never colour alone.
const STATE_ICON = { working: LoaderCircle, needs_input: MessageCircleQuestion, idle: CircleDashed, offline: WifiOff }

const query = ref('')
const filter = ref('all')
const picking = ref(null)

const devices = computed(() => props.remote.devices.value)
const hasSessions = computed(() => devices.value.some((d) => d.sessions.length))
const needsCount = computed(() => devices.value.reduce((n, d) => n + d.sessions.filter((s) => s.state === 'needs_input').length, 0))

function filtered(d) {
  const q = query.value.trim().toLowerCase()
  return [...d.sessions]
    .filter((s) => filter.value === 'all' || s.state === filter.value)
    .filter((s) => !q || `${s.title} ${s.folder_name}`.toLowerCase().includes(q))
    .sort((a, b) => Date.parse(b.last_activity) - Date.parse(a.last_activity))
}
/** With a search or a filter, a PC with nothing matching is left out; without, every PC shows. */
const shownDevices = computed(() =>
  (query.value.trim() || filter.value !== 'all') ? devices.value.filter((d) => filtered(d).length || picking.value === d.device_id) : devices.value)

const creatingHere = computed(() => {
  const c = props.remote.creating.value
  return c && c.deviceId === picking.value ? c : null
})
const busyCreating = computed(() => !!(creatingHere.value && !creatingHere.value.error))

function togglePick(id) {
  picking.value = picking.value === id ? null : id
  props.remote.clearCreating()
}

const liveText = computed(() => {
  const s = props.remote.status.value
  if (s === 'open') return 'Live'
  if (s === 'connecting') return 'Connecting...'
  if (s === 'stopped') return 'Not connected'
  return 'Reconnecting...'
})
const liveClass = computed(() => ({ on: props.remote.status.value === 'open', off: props.remote.status.value === 'stopped' }))

const _fmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
function fullTime(iso) {
  const t = Date.parse(iso || '')
  return Number.isNaN(t) ? '' : _fmt.format(t)
}
function offlineText(d) {
  return d.last_seen ? `Offline, last seen ${relativeTime(d.last_seen)}` : 'Offline, never connected'
}
</script>

<style scoped>
.rdl { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.rdl-head-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.rdl-title { margin: 0; font: 700 26px/1.15 var(--vm-font-display); letter-spacing: -.02em; color: var(--vm-ink); }
.rdl-sub { margin: 4px 0 0; font-size: 14px; line-height: 1.5; color: var(--vm-ink-soft); }
.rdl-live { display: inline-flex; align-items: center; gap: 7px; font-size: 12.5px; color: var(--vm-ink-soft); white-space: nowrap; }
.rdl-live-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--vm-amber); }
.rdl-live.on .rdl-live-dot { background: var(--vm-green); }
.rdl-live.off .rdl-live-dot { background: var(--vm-ink-faint); }

.rdl-tools { display: flex; flex-direction: column; gap: 10px; }
.rdl-search { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 12px; border: 1px solid var(--vm-line-2);
  border-radius: 10px; background: var(--vm-surface); color: var(--vm-ink-faint); }
.rdl-search:focus-within { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.rdl-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--vm-ink); font: 400 16px/1.4 var(--vm-font-sans); }
.rdl-filters { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
.rdl-filters::-webkit-scrollbar { display: none; }
.rdl-filter { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 6px 14px; border: 1px solid var(--vm-line);
  border-radius: 999px; background: var(--vm-surface); color: var(--vm-ink-soft); font: 500 13.5px/1 var(--vm-font-sans); cursor: pointer;
  transition: background .15s, color .15s, border-color .15s; touch-action: manipulation; }
.rdl-filter:hover { color: var(--vm-ink); border-color: var(--vm-line-2); }
.rdl-filter.active { background: var(--vm-primary-soft); border-color: var(--vm-primary-line); color: var(--vm-link); font-weight: 600; }
.rdl-count { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px;
  background: var(--vm-amber-soft); color: var(--vm-amber-ink); font-size: 11.5px; font-weight: 700; font-variant-numeric: tabular-nums; }

.rdl-devices { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
.rdl-device { border: 1px solid var(--vm-line); border-radius: var(--vm-r); background: var(--vm-surface); min-width: 0; overflow: hidden; }
.rdl-device-head { display: flex; align-items: center; gap: 10px; padding: 12px 12px 10px 14px; }
.rdl-device-icon { flex: 0 0 auto; color: var(--vm-ink-soft); }
.rdl-device-text { flex: 1; min-width: 0; }
.rdl-device-name { margin: 0; font: 650 15px/1.3 var(--vm-font-sans); color: var(--vm-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rdl-device-state { display: flex; align-items: center; gap: 6px; margin: 2px 0 0; font-size: 12.5px; color: var(--vm-ink-soft); }
.rdl-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--vm-ink-faint); flex: 0 0 auto; }
.rdl-device-state.on .rdl-dot { background: var(--vm-green); }

.rdl-btn { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 8px 12px; border: 1px solid var(--vm-line-2);
  border-radius: 9px; background: var(--vm-surface); color: var(--vm-ink); font: 550 13.5px/1 var(--vm-font-sans); cursor: pointer; touch-action: manipulation;
  transition: background .15s; }
.rdl-btn:hover:not(:disabled) { background: var(--vm-surface-soft); }
.rdl-btn:disabled { opacity: .55; cursor: not-allowed; }

.rdl-folders { margin: 0 12px 12px; padding: 10px; border: 1px solid var(--vm-primary-line); border-radius: 10px; background: var(--vm-primary-soft); }
.rdl-folders-title { margin: 0 0 8px; font: 600 13px/1.3 var(--vm-font-sans); color: var(--vm-ink); overflow-wrap: anywhere; }
.rdl-folder-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.rdl-folder { display: grid; grid-template-columns: auto 1fr auto; grid-template-areas: 'i n s' 'i h s'; align-items: center; column-gap: 8px;
  width: 100%; min-height: 48px; padding: 8px 10px; border: 1px solid var(--vm-line); border-radius: 8px; background: var(--vm-surface);
  color: var(--vm-ink); text-align: left; cursor: pointer; font: inherit; }
.rdl-folder svg { grid-area: i; color: var(--vm-ink-soft); }
.rdl-folder:hover:not(:disabled) { border-color: var(--vm-primary-line); }
.rdl-folder:disabled { opacity: .6; cursor: progress; }
.rdl-folder-name { grid-area: n; font: 600 14px/1.3 var(--vm-font-sans); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rdl-folder-hint { grid-area: h; font: 400 12px/1.3 var(--vm-font-mono); color: var(--vm-ink-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rdl-folder-src { grid-area: s; font-size: 11.5px; color: var(--vm-ink-soft); }
.rdl-error { margin: 8px 0 0; font-size: 13px; color: var(--vm-red-ink); }
.rdl-note { margin: 8px 0 0; font-size: 13px; color: var(--vm-ink-soft); }

.rdl-sessions { list-style: none; margin: 0; padding: 0 6px 6px; display: flex; flex-direction: column; gap: 2px; }
.rdl-session { display: flex; flex-direction: column; gap: 5px; min-height: 44px; padding: 9px 10px; border-radius: 8px; border-left: 3px solid transparent;
  color: var(--vm-ink); text-decoration: none; transition: background .15s; }
.rdl-session:hover { background: var(--vm-surface-soft); }
.rdl-session.current { background: var(--vm-primary-soft); border-left-color: var(--vm-primary); }
.rdl-session.is-needs_input:not(.current) { border-left-color: var(--vm-amber); }
.rdl-session-title { font: 600 14px/1.35 var(--vm-font-sans); overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2;
  -webkit-box-orient: vertical; overflow-wrap: anywhere; }
.rdl-session-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; font-size: 12.5px; color: var(--vm-ink-soft); min-width: 0; }
.rdl-folder-tag { display: inline-flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rdl-pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px 2px 6px; border-radius: 999px; font: 600 12px/1.4 var(--vm-font-sans); }
.pill-working { background: var(--vm-blue-soft); color: var(--vm-link); }
.pill-needs_input { background: var(--vm-amber-soft); color: var(--vm-amber-ink); }
.pill-idle { background: var(--vm-surface-soft); color: var(--vm-ink-soft); }
.pill-offline { background: var(--vm-surface-soft); color: var(--vm-ink-faint); }
.rdl-none { margin: 0; padding: 4px 16px 14px; font-size: 13px; line-height: 1.5; color: var(--vm-ink-soft); }

.rdl-empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 40px 16px; text-align: center;
  border: 1px dashed var(--vm-line-2); border-radius: var(--vm-r); color: var(--vm-ink-faint); }
.rdl-empty-title { margin: 4px 0 0; font: 650 16px/1.3 var(--vm-font-sans); color: var(--vm-ink); }
.rdl-empty-text { margin: 0; max-width: 440px; font-size: 14px; line-height: 1.55; color: var(--vm-ink-soft); }
code { font: 500 .92em var(--vm-font-mono); padding: 1px 5px; border-radius: 5px; background: var(--vm-surface-soft); color: var(--vm-ink); }

.rdl-skel { display: flex; flex-direction: column; gap: 10px; padding: 16px; }
.sk { display: block; border-radius: 6px; background: var(--vm-surface-soft); animation: rdl-pulse 1.4s ease-in-out infinite; }
.sk-title { width: 45%; height: 16px; }
.sk-line { width: 80%; height: 13px; }
.sk-line.short { width: 55%; }
.rdl-spin { animation: rdl-rot 1.1s linear infinite; }
@keyframes rdl-rot { to { transform: rotate(360deg); } }
@keyframes rdl-pulse { 50% { opacity: .55; } }

.rdl-filter:focus-visible, .rdl-btn:focus-visible, .rdl-folder:focus-visible, .rdl-session:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .sk, .rdl-spin { animation: none; } .rdl-filter, .rdl-btn, .rdl-session { transition: none; } }
</style>
