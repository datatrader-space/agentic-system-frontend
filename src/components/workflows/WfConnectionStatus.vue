<!--
  An app step's connection (ADM-1471 C, wfConnections.js): "Jira: connected as <account>", or "Jira is not connected"
  with Connect (the app's own sign-in in a popup, as on the Connectors page), or "Reconnect Jira" when its sign-in
  expired or was revoked. A key app links to the Connectors page and is read again when the person comes back; a
  database (an AI Agent's database Tool node, app.kind 'database') links to the page's Databases section. Nothing
  is shown for an app with nothing to connect. The one status every app step uses: a Tool step's and an MCP step's
  settings, an AI Agent's attached Tool node, and the missing-inputs dialog (`compact`).

    <WfConnectionStatus :connection-ref="stepConnectionRef(type, data)" />
-->
<template>
  <div v-if="shown" class="wfc" :class="[`is-${state}`, { 'is-compact': compact }]">
    <!-- In the missing-inputs dialog the row already says what is missing: the line shows once it is connected. -->
    <p v-if="!compact || !action" class="wfc-line" role="status" aria-live="polite">
      <Icon :icon="icon" class="wfc-icon" :class="{ 'wfc-spin': state === 'loading' }" aria-hidden="true" />
      <span class="wfc-text">{{ text }}</span>
    </p>
    <div v-if="action" class="wfc-actions">
      <button
        v-if="action === 'oauth'" type="button" class="wfc-btn" :disabled="busy || readOnly"
        :aria-label="`${buttonWord} ${appName}`" @click="connect"
      >
        <Icon :icon="busy ? 'lucide:loader-circle' : 'lucide:plug'" :class="{ 'wfc-spin': busy }" aria-hidden="true" />
        {{ busy ? 'Waiting for the sign-in…' : `${buttonWord} ${appName}` }}
      </button>
      <template v-else-if="action === 'key'">
        <a class="wfc-btn" :href="keyLink.href" target="_blank" rel="noopener">
          <Icon icon="lucide:external-link" aria-hidden="true" />{{ keyLink.text }}
        </a>
        <button type="button" class="wfc-link" @click="refresh">Check again</button>
      </template>
    </div>
    <p v-if="problem" class="wfc-problem" role="alert">
      {{ problem }} <a :href="CONNECTORS_PATH" target="_blank" rel="noopener">Open Connectors</a>
    </p>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)
import {
  CONNECTORS_PATH, connectFromStatus, connectionLoading, connectionOf, loadConnections, needsConnect, refreshConnections,
} from './wfConnections'

const props = defineProps({
  connectionRef: { type: String, default: '' },     // a tool name or an app key (stepConnectionRef)
  compact: { type: Boolean, default: false },
  readOnly: { type: Boolean, default: false },
})
const emit = defineEmits(['connected'])

watch(() => props.connectionRef, (ref_) => { if (ref_) loadConnections([ref_]) }, { immediate: true })

const status = computed(() => connectionOf(props.connectionRef))
const state = computed(() => {
  if (status.value) return status.value.state
  return connectionLoading(props.connectionRef) ? 'loading' : 'unread'
})
const shown = computed(() => ['loading', 'connected', 'not_connected', 'reconnect'].includes(state.value))
const appName = computed(() => status.value?.app?.name || 'the app')
const ICONS = { loading: 'lucide:loader-circle', connected: 'lucide:circle-check', not_connected: 'lucide:unplug', reconnect: 'lucide:triangle-alert' }
const icon = computed(() => ICONS[state.value] || 'lucide:plug')
const text = computed(() => (state.value === 'loading' ? 'Checking the connection…' : status.value?.message || ''))
const action = computed(() => {
  if (!needsConnect(status.value)) return null
  const auth = status.value.connect?.auth
  return auth === 'oauth' || auth === 'key' ? auth : null
})
const buttonWord = computed(() => (state.value === 'reconnect' ? 'Reconnect' : 'Connect'))
// A database has no key to add: its connection is made or shared under Connectors, Databases.
const keyLink = computed(() => (status.value?.app?.kind === 'database'
  ? { href: `${CONNECTORS_PATH}#databases`, text: 'Open Databases on Connectors' }
  : { href: CONNECTORS_PATH, text: 'Add the key on Connectors' }))

const busy = ref(false)
const problem = ref('')
// Inside the click, before any await: the sign-in popup opens synchronously.
async function connect() {
  if (busy.value || !status.value) return
  problem.value = ''
  busy.value = true
  try {
    const result = await connectFromStatus(status.value)
    if (result.ok) emit('connected', props.connectionRef)
    else if (!result.cancelled) problem.value = result.error || `${appName.value} was not connected.`
  } finally {
    busy.value = false
  }
}
function refresh() { refreshConnections() }
</script>

<style scoped>
.wfc { display: grid; gap: 6px; padding: 8px 10px; border: 1px solid var(--vm-line); border-radius: 6px; background: var(--vm-surface-soft); min-width: 0; }
.wfc.is-compact { padding: 0; border: 0; background: none; }
.wfc.is-not_connected, .wfc.is-reconnect { border-color: var(--vm-amber); background: var(--vm-amber-soft); }
.wfc.is-compact.is-not_connected, .wfc.is-compact.is-reconnect { background: none; }
.wfc-line { display: flex; gap: 6px; align-items: flex-start; margin: 0; font-size: 12.5px; line-height: 1.45; color: var(--vm-ink); }
.wfc-icon { width: 15px; height: 15px; flex-shrink: 0; margin-top: 1px; }
.is-connected .wfc-icon { color: var(--vm-green-ink); }
.is-not_connected .wfc-icon, .is-reconnect .wfc-icon { color: var(--vm-amber-ink); }
.is-loading .wfc-line { color: var(--vm-ink-soft); }
.wfc-text { min-width: 0; overflow-wrap: anywhere; }
.wfc-actions { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; }
.wfc-btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 3px 10px; border: 1px solid var(--vm-primary-line);
  border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 12px; text-decoration: none; cursor: pointer;
}
.wfc-btn:hover:not(:disabled) { background: var(--vm-primary-soft); }
.wfc-btn:disabled { opacity: .55; cursor: not-allowed; }
.wfc-btn:focus-visible, .wfc-link:focus-visible, .wfc-problem a:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.wfc-btn :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; }
.wfc-link { padding: 0; border: 0; background: none; color: var(--vm-primary); font: inherit; font-size: 12px; text-decoration: underline; cursor: pointer; }
.wfc-problem { margin: 0; font-size: 12px; line-height: 1.45; color: var(--vm-red-ink); }
.wfc-spin { animation: wfc-spin 1s linear infinite; }
@keyframes wfc-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .wfc-spin { animation: none; } }
@media (pointer: coarse) { .wfc-btn, .wfc-link { min-height: 44px; } }
</style>
