<!--
  LcPluginsPanel: the project's plugins (ADM-1483, AADML Code's /plugin), opened with /plugin. Installed plugins with
  their switch, Update and Remove; the marketplaces the person added (owner/repo or an https:// git address) with the
  plugins each offers and Install. A plugin is installed for this project in the workspace on screen; its code (MCP
  servers, hooks) runs only in the project's sandbox. A plugin on AADML's blocklist is off, with AADML's words, and
  cannot be turned on. An install runs in the background: the list is read again until it ends.
-->
<template>
  <LcSheet :title="t('plugins.title')" :close-label="t('plugins.close')" test-id="lc-plugins" @close="emit('close')">
    <p class="lcpl-intro">{{ t('plugins.intro') }}</p>
    <p class="sr-only" aria-live="polite">{{ announce }}</p>
    <p v-if="error" class="lcpl-error" role="alert" data-test="lc-plugins-error">{{ error }}</p>
    <p v-if="loading && !loaded" class="lcpl-muted">{{ t('plugins.loading') }}</p>

    <section v-if="loaded" class="lcpl-sec" :aria-label="t('plugins.installed')">
      <h3 class="lcpl-h">{{ t('plugins.installed') }}</h3>
      <p v-if="!plugins.length" class="lcpl-muted" data-test="lc-plugins-none">{{ t('plugins.none') }}</p>
      <ul v-else class="lcpl-list">
        <li v-for="p in plugins" :key="p.id" class="lcpl-item" :data-test="`lc-plugin-${p.plugin_id}`">
          <div class="lcpl-row">
            <div class="lcpl-main">
              <span class="lcpl-name" translate="no">{{ p.plugin_id }}</span>
              <span v-if="p.version" class="lcpl-ver" translate="no">{{ p.version }}</span>
              <span class="lcpl-state" :class="'is-' + p.state">
                <Icon v-if="p.state === 'installing'" icon="lucide:loader-2" class="spin" aria-hidden="true" />
                {{ t('plugins.state.' + p.state) }}
              </span>
            </div>
            <label v-if="p.state === 'installed'" class="lcpl-switch">
              <input type="checkbox" role="switch" :checked="p.enabled" :disabled="busy === p.id"
                     :aria-label="t(p.enabled ? 'plugins.turnOff' : 'plugins.turnOn', { name: p.plugin_id })"
                     :data-test="`lc-plugin-toggle-${p.plugin_id}`" @change="toggle(p)" />
              <span aria-hidden="true">{{ t(p.enabled ? 'plugins.on' : 'plugins.off') }}</span>
            </label>
          </div>
          <p v-if="p.description" class="lcpl-desc">{{ p.description }}</p>
          <p v-if="p.reason" class="lcpl-reason" :class="{ warn: p.state !== 'installed' }">{{ p.reason }}</p>
          <p v-if="p.state === 'installed'" class="lcpl-brings">{{ brings(p) }}</p>
          <details v-if="p.warnings && p.warnings.length" class="lcpl-warn">
            <summary>{{ tn('plugins.warnings', p.warnings.length) }}</summary>
            <ul><li v-for="(w, i) in p.warnings" :key="i">{{ w }}</li></ul>
          </details>
          <div class="lcpl-acts">
            <button v-if="p.state === 'installed' || p.state === 'failed'" type="button" class="lcpl-btn"
                    :disabled="busy === p.id" :data-test="`lc-plugin-update-${p.plugin_id}`" @click="update(p)">
              {{ t(p.state === 'failed' ? 'plugins.retry' : 'plugins.update') }}
            </button>
            <button type="button" class="lcpl-btn danger" :disabled="busy === p.id"
                    :data-test="`lc-plugin-remove-${p.plugin_id}`" @click="remove(p)">{{ t('plugins.remove') }}</button>
          </div>
        </li>
      </ul>
    </section>

    <section v-if="loaded" class="lcpl-sec" :aria-label="t('plugins.marketplaces')">
      <h3 class="lcpl-h">{{ t('plugins.marketplaces') }}</h3>
      <form class="lcpl-add" data-test="lc-plugins-add" @submit.prevent="addMarketplace">
        <label class="sr-only" for="lcpl-source">{{ t('plugins.addLabel') }}</label>
        <input id="lcpl-source" v-model="source" class="lcpl-input" name="marketplace" type="text" inputmode="url"
               autocomplete="off" spellcheck="false" :placeholder="t('plugins.addPlaceholder')" :disabled="adding"
               data-test="lc-plugins-source" />
        <button type="submit" class="lcpl-btn primary" :disabled="adding || !source.trim()" data-test="lc-plugins-add-btn">
          <Icon v-if="adding" icon="lucide:loader-2" class="spin" aria-hidden="true" />
          {{ t(adding ? 'plugins.adding' : 'plugins.add') }}
        </button>
      </form>
      <p class="lcpl-muted lcpl-hint">{{ t('plugins.addHint') }}</p>
      <p v-if="!marketplaces.length" class="lcpl-muted">{{ t('plugins.noMarketplaces') }}</p>
      <div v-for="m in marketplaces" :key="m.id" class="lcpl-market" :data-test="`lc-market-${m.name}`">
        <div class="lcpl-row">
          <div class="lcpl-main">
            <span class="lcpl-name" translate="no">{{ m.name }}</span>
            <span class="lcpl-ver" translate="no">{{ m.url }}</span>
          </div>
          <div class="lcpl-acts tight">
            <button type="button" class="lcpl-btn" :disabled="busy === m.id" @click="refresh(m)">{{ t('plugins.refresh') }}</button>
            <button type="button" class="lcpl-btn danger" :disabled="busy === m.id" @click="removeMarket(m)">{{ t('plugins.remove') }}</button>
          </div>
        </div>
        <ul class="lcpl-list">
          <li v-for="e in m.plugins" :key="e.name" class="lcpl-offer">
            <div class="lcpl-main">
              <span class="lcpl-name" translate="no">{{ e.name }}</span>
              <span v-if="e.version" class="lcpl-ver" translate="no">{{ e.version }}</span>
            </div>
            <p v-if="e.description" class="lcpl-desc">{{ e.description }}</p>
            <p v-if="e.blocked" class="lcpl-reason warn">{{ t('plugins.blocked', { why: e.blocked }) }}</p>
            <button v-if="!e.installed && !e.blocked" type="button" class="lcpl-btn primary" :disabled="busy === m.id + e.name"
                    :data-test="`lc-install-${e.name}`" @click="install(m, e)">{{ t('plugins.install') }}</button>
            <span v-else-if="e.installed" class="lcpl-muted">{{ t('plugins.isInstalled') }}</span>
          </li>
        </ul>
      </div>
    </section>
  </LcSheet>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Icon } from '@iconify/vue'
import { confirm } from '@/composables/useConfirm'
import LcSheet from './LcSheet.vue'
import { t, tn } from './messages'

const props = defineProps({
  repoId: { type: [Number, String], required: true },
  // Injected in tests; the lazy client otherwise.
  client: { type: Object, default: null },
  pollMs: { type: Number, default: 3000 },
})
const emit = defineEmits(['close', 'changed'])

const data = ref({ plugins: [], marketplaces: [] })
const loaded = ref(false)
const loading = ref(false)
const error = ref('')
const busy = ref('')
const source = ref('')
const adding = ref(false)
const announce = ref('')
let timer = null
let alive = true

const plugins = computed(() => data.value.plugins || [])
const marketplaces = computed(() => data.value.marketplaces || [])
const getClient = () => (props.client ? Promise.resolve(props.client)
  : import('@/services/lcExtensionsApi').then((m) => m.default))

function why(e) {
  const d = e?.response?.data
  return String((d && (d.error || d.detail)) || e?.message || t('plugins.failed'))
}

function set(next) {
  data.value = next && typeof next === 'object' ? { plugins: next.plugins || [], marketplaces: next.marketplaces || [] } : data.value
  loaded.value = true
  schedule()
}

// While an install runs, the list is read again until it ends.
function schedule() {
  clearTimeout(timer)
  timer = null
  if (alive && plugins.value.some((p) => p.state === 'installing')) timer = setTimeout(load, props.pollMs)
}

async function load() {
  loading.value = true
  try {
    const c = await getClient()
    const before = new Map(plugins.value.map((p) => [p.id, p.state]))
    const { data: body } = await c.plugins(props.repoId)
    set(body)
    for (const p of plugins.value) {
      if (before.get(p.id) === 'installing' && p.state !== 'installing') {
        announce.value = t(p.state === 'installed' ? 'plugins.installedNow' : 'plugins.installFailed', { name: p.plugin_id })
        emit('changed')
      }
    }
    error.value = ''
  } catch (e) {
    error.value = why(e)
  } finally {
    loading.value = false
  }
}

async function act(key, work, after = '') {
  busy.value = key
  error.value = ''
  try {
    const c = await getClient()
    const res = await work(c)
    if (res && res.data && typeof res.data === 'object' && Array.isArray(res.data.plugins)) set(res.data)
    else await load()
    if (after) announce.value = after
    emit('changed')
  } catch (e) {
    error.value = why(e)
  } finally {
    busy.value = ''
  }
}

function brings(p) {
  const c = p.components || {}
  const parts = []
  if (c.skills?.length) parts.push(tn('plugins.skills', c.skills.length))
  if (c.agents?.length) parts.push(tn('plugins.agents', c.agents.length))
  if (c.commands?.length) parts.push(tn('plugins.commands', c.commands.length))
  if (c.mcp_servers?.length) parts.push(tn('plugins.servers', c.mcp_servers.length))
  if (c.hooks?.length) parts.push(t('plugins.hooks', { events: c.hooks.join(', ') }))
  return parts.length ? t('plugins.brings', { what: parts.join(' · ') }) : t('plugins.bringsNothing')
}

function toggle(p) {
  return act(p.id, (c) => c.pluginAction(props.repoId, p.id, p.enabled ? 'disable' : 'enable'),
    t(p.enabled ? 'plugins.turnedOff' : 'plugins.turnedOn', { name: p.plugin_id }))
}
function update(p) { return act(p.id, (c) => c.pluginAction(props.repoId, p.id, 'update')) }
async function remove(p) {
  const ok = await confirm({ title: t('plugins.removeTitle', { name: p.plugin_id }), message: t('plugins.removeMessage'),
                             confirmText: t('plugins.remove'), danger: true })
  if (ok) await act(p.id, (c) => c.removePlugin(props.repoId, p.id), t('plugins.removed', { name: p.plugin_id }))
}
function install(m, e) {
  return act(m.id + e.name, (c) => c.install(props.repoId, m.id, e.name), t('plugins.installing', { name: e.name }))
}
function refresh(m) { return act(m.id, (c) => c.refreshMarketplace(props.repoId, m.id)) }
async function removeMarket(m) {
  const ok = await confirm({ title: t('plugins.removeMarketTitle', { name: m.name }), message: t('plugins.removeMarketMessage'),
                             confirmText: t('plugins.remove'), danger: true })
  if (ok) await act(m.id, (c) => c.removeMarketplace(props.repoId, m.id))
}
async function addMarketplace() {
  const text = source.value.trim()
  if (!text || adding.value) return
  adding.value = true
  error.value = ''
  try {
    const c = await getClient()
    const res = await c.addMarketplace(props.repoId, text)
    set(res.data)
    source.value = ''
    announce.value = t('plugins.added')
  } catch (e) {
    error.value = why(e)
  } finally {
    adding.value = false
  }
}

onMounted(load)
onBeforeUnmount(() => { alive = false; clearTimeout(timer) })
</script>

<style scoped>
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.lcpl-intro { margin: 0 0 8px; color: var(--vm-ink-soft); line-height: 1.45; }
.lcpl-error { margin: 0 0 8px; padding: 6px 8px; border: 1px solid var(--vm-amber); border-radius: 8px; overflow-wrap: anywhere; }
.lcpl-muted { margin: 4px 0; color: var(--vm-ink-faint); }
.lcpl-sec + .lcpl-sec { margin-top: 12px; }
.lcpl-h { margin: 8px 0 6px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--vm-ink-faint); }
.lcpl-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.lcpl-item, .lcpl-market { padding: 8px; border: 1px solid var(--vm-line); border-radius: 10px; background: var(--vm-bg); }
.lcpl-market + .lcpl-market { margin-top: 6px; }
.lcpl-offer { padding: 6px 0; border-top: 1px solid var(--vm-line); display: grid; gap: 4px; justify-items: start; }
.lcpl-offer:first-child { border-top: none; }
.lcpl-row { display: flex; align-items: center; gap: 8px; }
.lcpl-main { flex: 1 1 auto; min-width: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; }
.lcpl-name { font-family: var(--vm-font-mono); font-weight: 600; overflow-wrap: anywhere; }
.lcpl-ver { color: var(--vm-ink-faint); font-size: 12px; overflow-wrap: anywhere; min-width: 0; }
.lcpl-state { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--vm-ink-soft); }
.lcpl-state :deep(svg) { width: 12px; height: 12px; }
.lcpl-state.is-failed, .lcpl-state.is-blocked { color: var(--vm-amber); }
.lcpl-desc, .lcpl-brings, .lcpl-reason { margin: 4px 0 0; color: var(--vm-ink-soft); line-height: 1.4; overflow-wrap: anywhere; }
.lcpl-reason.warn { color: var(--vm-ink); border-left: 3px solid var(--vm-amber); padding-left: 6px; }
.lcpl-warn { margin-top: 4px; color: var(--vm-ink-soft); }
.lcpl-warn summary { cursor: pointer; }
.lcpl-warn ul { margin: 4px 0 0; padding-left: 18px; }
.lcpl-acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.lcpl-acts.tight { margin-top: 0; flex: 0 0 auto; }
.lcpl-btn { display: inline-flex; align-items: center; gap: 4px; min-height: 28px; padding: 3px 10px; border: 1px solid var(--vm-line-2); border-radius: 7px; background: transparent; color: var(--vm-ink); font: inherit; cursor: pointer; touch-action: manipulation; transition: background-color .15s, border-color .15s; }
.lcpl-btn:hover:not(:disabled) { background: var(--vm-surface-soft); }
.lcpl-btn.primary { border-color: var(--vm-violet); }
.lcpl-btn.danger:hover:not(:disabled) { border-color: var(--vm-amber); }
.lcpl-btn:disabled { opacity: .55; cursor: default; }
.lcpl-btn :deep(svg) { width: 13px; height: 13px; }
.lcpl-btn:focus-visible, .lcpl-input:focus-visible, .lcpl-switch input:focus-visible { outline: 2px solid var(--vm-focus, var(--vm-violet)); outline-offset: 1px; }
.lcpl-add { display: flex; gap: 6px; margin-bottom: 8px; }
.lcpl-input { flex: 1 1 auto; min-width: 0; min-height: 30px; padding: 4px 8px; border: 1px solid var(--vm-line-2); border-radius: 7px; background: var(--vm-bg); color: var(--vm-ink); font: 13px var(--vm-font-mono); }
.lcpl-switch { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; font-size: 12px; color: var(--vm-ink-soft); }
.lcpl-switch input { width: 16px; height: 16px; accent-color: var(--vm-violet); cursor: pointer; }
.spin { animation: lcpl-spin 1s linear infinite; }
@keyframes lcpl-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } .lcpl-btn { transition: none; } }
@media (pointer: coarse) { .lcpl-btn, .lcpl-input, .lcpl-switch { min-height: 44px; } }
</style>
