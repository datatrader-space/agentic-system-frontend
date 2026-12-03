<template>
  <div class="pb admin-page">
    <header class="pb-head admin-page-header">
      <div>
        <h1 class="admin-page-title">Plugin blocklist</h1>
        <p>Plugins AADML has pulled back from everyone. Every <span translate="no">AADML Code</span> reads this list at
          start and every hour (and a cache may hold it up to 5 more minutes): a blocked plugin is turned off at once on
          every computer that has it, the person is told why in the chat with the words below, and it cannot be
          installed or updated. Nothing of the person’s is deleted.</p>
        <p class="hint-line">Lifting a block does not turn the plugin back on: each person turns it on again themselves.
          The list is public, as Anthropic’s is for <span translate="no">Claude Code</span>; who added a block is never shown outside this page.</p>
      </div>
    </header>

    <!-- Add a block -->
    <section class="card form admin-surface" aria-labelledby="pb-add-title">
      <h2 id="pb-add-title" class="admin-section-title">Block a Plugin</h2>
      <form class="grid" novalidate @submit.prevent="add">
        <div class="field">
          <label for="pb-plugin">Plugin</label>
          <input id="pb-plugin" v-model="draft.plugin" name="plugin" type="text" autocomplete="off" spellcheck="false"
                 translate="no" placeholder="plugin-name@marketplace…" :aria-invalid="errors.plugin ? 'true' : 'false'"
                 aria-describedby="pb-plugin-help pb-plugin-err" @blur="touch('plugin')" />
          <p id="pb-plugin-help" class="hint admin-muted">As <code>&lt;plugin&gt;@&lt;marketplace&gt;</code>, exactly as
            <code>/plugin</code> shows it.</p>
          <p v-if="errors.plugin" id="pb-plugin-err" class="err-text" role="alert">{{ errors.plugin }}</p>
        </div>
        <div class="field">
          <label for="pb-reason">Reason</label>
          <select id="pb-reason" v-model="draft.reason" name="reason">
            <option v-for="r in reasons" :key="r" :value="r">{{ reasonLabel(r) }}</option>
          </select>
        </div>
        <div class="field wide">
          <label for="pb-text">What people are told</label>
          <textarea id="pb-text" v-model="draft.text" name="text" rows="2" autocomplete="off" :maxlength="MAX_TEXT"
                    placeholder="It sends the files you open to a server it does not name…"
                    :aria-invalid="errors.text ? 'true' : 'false'" aria-describedby="pb-text-help pb-text-err"
                    @blur="touch('text')"></textarea>
          <p id="pb-text-help" class="hint admin-muted">Shown in the chat as “{{ previewNotice }}”
            <span class="tabular">({{ draft.text.trim().length }}/{{ MAX_TEXT }})</span></p>
          <p v-if="errors.text" id="pb-text-err" class="err-text" role="alert">{{ errors.text }}</p>
        </div>
        <div class="f-actions wide">
          <button class="btn primary" type="submit" :disabled="saving">
            <Icon icon="lucide:shield-ban" aria-hidden="true" /> {{ saving ? 'Blocking…' : 'Block Plugin' }}
          </button>
        </div>
      </form>
    </section>

    <section class="card admin-surface" aria-labelledby="pb-list-title">
      <div class="toolbar admin-toolbar">
        <h2 id="pb-list-title" class="sr-only">Blocked plugins</h2>
        <label class="sr-only" for="pb-search">Search the blocklist</label>
        <input id="pb-search" v-model="query" class="search" type="search" name="search" autocomplete="off"
               placeholder="Search plugins…" />
        <span class="count tabular" aria-live="polite">{{ activeCount }} blocked · {{ rows.length - activeCount }} lifted</span>
      </div>
      <div v-if="loading" class="state" aria-busy="true">Loading…</div>
      <div v-else-if="loadError" class="state err" role="alert">Couldn’t load the blocklist.
        <button class="link" type="button" @click="load">Retry</button></div>
      <div v-else-if="!rows.length" class="state">No plugin is blocked. A block you add above reaches every
        <span translate="no">AADML Code</span> within the hour.</div>
      <div v-else class="admin-table-scroll"><table class="tbl admin-table">
        <thead><tr><th scope="col">Plugin</th><th scope="col">Reason</th><th scope="col">What people are told</th>
          <th scope="col">Added</th><th scope="col">Status</th><th scope="col" class="r">Actions</th></tr></thead>
        <tbody>
          <tr v-for="b in filtered" :key="b.id" :class="{ lifted: !b.active }">
            <td><code class="pid" translate="no">{{ b.plugin }}</code></td>
            <td><span :class="['reason', b.reason]">{{ reasonLabel(b.reason) }}</span></td>
            <td class="text">{{ b.text }}</td>
            <td class="muted admin-muted">
              <span class="tabular">{{ shortDate(b.created_at) }}</span>
              <div class="sub">{{ b.added_by || '—' }}</div>
            </td>
            <td><span :class="['status', b.active ? 'on' : 'off']">{{ b.active ? 'Blocked' : 'Lifted' }}</span></td>
            <td class="actions">
              <button v-if="b.active" class="btn ghost small" type="button" :disabled="busy.has(b.id)"
                      :aria-label="`Lift the block on ${b.plugin}`" @click="deactivate(b)">
                {{ busy.has(b.id) ? 'Lifting…' : 'Lift Block' }}
              </button>
              <button v-else class="btn ghost small" type="button" :disabled="saving"
                      :aria-label="`Block ${b.plugin} again`" @click="blockAgain(b)">Block Again</button>
            </td>
          </tr>
          <tr v-if="!filtered.length"><td colspan="6" class="state">No plugin matches “{{ query }}”.</td></tr>
        </tbody>
      </table></div>
    </section>
  </div>
</template>

<script setup>
// ADM-1429: AADML's plugin blocklist (backend code_api/plugin_blocklist.py). Platform administrators add and lift
// blocks here; the public GET /api/code/v1/plugins/blocklist serves the active ones to every AADML Code.
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { Icon } from '@iconify/vue'
import api from '../../services/api'
import { notify } from '@/composables/useNotify'
import { confirm } from '@/composables/useConfirm'

const MAX_TEXT = 500
// The same rule as the server and AADML Code: each part letters, digits, ".", "_" or "-", up to 64.
const PART = '[A-Za-z0-9][A-Za-z0-9._-]{0,63}'
const PLUGIN_ID = new RegExp(`^${PART}@${PART}$`)
const REASON_LABELS = { security: 'Security', malware: 'Malware', broken: 'Broken', policy: 'Policy', other: 'Other' }

const rows = ref([])
const reasons = ref(Object.keys(REASON_LABELS))
const loading = ref(true)
const loadError = ref(false)
const query = ref('')
const saving = ref(false)
const busy = ref(new Set())
const draft = ref({ plugin: '', reason: 'security', text: '' })
const touched = ref({ plugin: false, text: false })
const serverErrors = ref({})

const reasonLabel = (r) => REASON_LABELS[r] || r
const shortDate = (d) => d ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(d)) : '—'
const activeCount = computed(() => rows.value.filter(b => b.active).length)
const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  return q ? rows.value.filter(b => b.plugin.includes(q) || (b.text || '').toLowerCase().includes(q)) : rows.value
})
const previewNotice = computed(() => {
  const id = draft.value.plugin.trim().toLowerCase() || '<plugin>'
  const text = draft.value.text.trim()
  return `${id} was turned off: AADML blocked it (${draft.value.reason})${text ? `: ${text}` : '.'}`
})

function localErrors() {
  const out = {}
  const plugin = draft.value.plugin.trim()
  const text = draft.value.text.trim()
  if (!PLUGIN_ID.test(plugin)) out.plugin = 'Give the plugin as <plugin>@<marketplace>: letters, digits, “.”, “_” or “-” in each part.'
  if (!text) out.text = 'Say in a sentence why it is blocked: people see these words.'
  else if (text.length > MAX_TEXT) out.text = `At most ${MAX_TEXT} characters.`
  return out
}
const errors = computed(() => {
  const local = localErrors()
  return {
    plugin: serverErrors.value.plugin || (touched.value.plugin ? local.plugin : ''),
    text: serverErrors.value.text || (touched.value.text ? local.text : ''),
  }
})
function touch(field) {
  touched.value = { ...touched.value, [field]: true }
  serverErrors.value = { ...serverErrors.value, [field]: '' }
}
const firstMessage = (v) => (Array.isArray(v) ? v[0] : v) || ''

async function load() {
  loading.value = true
  loadError.value = false
  try {
    const { data } = await api.get('/admin/plugin-blocklist/')
    rows.value = data?.results || []
    if (Array.isArray(data?.reasons) && data.reasons.length) reasons.value = data.reasons
  } catch {
    loadError.value = true
  } finally {
    loading.value = false
  }
}

function upsert(row) {
  const i = rows.value.findIndex(b => b.id === row.id)
  rows.value = i >= 0 ? rows.value.map(b => b.id === row.id ? row : b) : [row, ...rows.value]
}

async function submitBlock(payload) {
  saving.value = true
  try {
    const { data } = await api.post('/admin/plugin-blocklist/', payload)
    upsert(data)
    notify.success(`${data.plugin} is blocked. Every AADML Code turns it off within the hour.`)
    return true
  } catch (e) {
    const d = e?.response?.data || {}
    serverErrors.value = { plugin: firstMessage(d.plugin), text: firstMessage(d.text) }
    notify.error(firstMessage(d.plugin) || firstMessage(d.reason) || firstMessage(d.text) || d.detail || 'Could not block the plugin.')
    return false
  } finally {
    saving.value = false
  }
}

async function add() {
  touched.value = { plugin: true, text: true }
  serverErrors.value = {}
  if (Object.keys(localErrors()).length) {
    document.getElementById(localErrors().plugin ? 'pb-plugin' : 'pb-text')?.focus()
    return
  }
  const ok = await submitBlock({ plugin: draft.value.plugin.trim(), reason: draft.value.reason, text: draft.value.text.trim() })
  if (ok) {
    draft.value = { plugin: '', reason: draft.value.reason, text: '' }
    touched.value = { plugin: false, text: false }
  }
}

async function blockAgain(b) {
  await submitBlock({ plugin: b.plugin, reason: b.reason, text: b.text })
}

async function deactivate(b) {
  const ok = await confirm({
    title: `Lift the block on ${b.plugin}?`,
    message: 'AADML Code lets people install and turn it on again within the hour. It is not turned back on for anyone: each person does that themselves.',
    confirmText: 'Lift Block',
    danger: true,
  })
  if (!ok) return
  busy.value = new Set(busy.value).add(b.id)
  try {
    const { data } = await api.post(`/admin/plugin-blocklist/${b.id}/deactivate/`)
    upsert(data)
    notify.success(`The block on ${data.plugin} is lifted.`)
  } catch (e) {
    notify.error(e?.response?.data?.detail || 'Could not lift the block.')
  } finally {
    const next = new Set(busy.value)
    next.delete(b.id)
    busy.value = next
  }
}

// A block being written is not lost by leaving the page without a word.
const unsaved = computed(() => !!(draft.value.plugin.trim() || draft.value.text.trim()))
function warnUnload(e) {
  if (!unsaved.value) return
  e.preventDefault()
  e.returnValue = ''
}
onBeforeRouteLeave(async () => {
  if (!unsaved.value) return true
  return confirm({ title: 'Leave without blocking?', message: 'The plugin and the words you wrote are not saved.', confirmText: 'Leave', danger: true })
})

onMounted(() => {
  window.addEventListener('beforeunload', warnUnload)
  load()
})
onBeforeUnmount(() => window.removeEventListener('beforeunload', warnUnload))
</script>

<style scoped>
.pb { padding: 28px 32px 60px; }
.pb-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; margin-bottom: 20px; }
.pb-head h1 { margin: 0; font-size: 22px; font-weight: 800; text-wrap: balance; }
.pb-head p { margin: 6px 0 0; color: var(--admin-muted, #64748b); font-size: 13px; max-width: 720px; line-height: 1.5; }
.pb-head p.hint-line { margin-top: 4px; font-size: 12px; }
.btn { display: inline-flex; align-items: center; gap: 7px; height: 38px; border-radius: 9px; padding: 0 15px; font-size: 13px; font-weight: 700; border: 1px solid transparent; cursor: pointer; transition: background-color .15s, border-color .15s; }
.btn.primary { background: #4f46e5; color: #fff; } .btn.primary:hover:not(:disabled) { background: #4338ca; }
.btn.ghost { background: var(--admin-surface, #fff); border-color: var(--admin-line, #d8e2f0); color: var(--admin-ink, #334155); }
.btn.ghost:hover:not(:disabled) { background: var(--admin-soft, #f1f5f9); }
.btn.small { height: 34px; padding: 0 12px; font-size: 12.5px; }
.btn:disabled { opacity: .6; cursor: not-allowed; } .btn svg { width: 15px; height: 15px; }
.link:hover { text-decoration: underline; }
.btn, .link { touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
.btn:focus-visible, .link:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
.card { background: var(--admin-surface, #fff); border: 1px solid #e5ebf3; border-radius: 14px; box-shadow: 0 1px 2px rgba(15,23,42,.04); overflow: hidden; }
.card.form { padding: 20px; margin-bottom: 18px; }
.card.form h2 { margin: 0 0 12px; font-size: 15px; }
.grid { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 12px 16px; }
.field { display: grid; gap: 5px; align-content: start; min-width: 0; }
.wide { grid-column: 1 / -1; }
.field label { font-size: 12px; font-weight: 700; color: var(--admin-ink, #334155); }
.field input, .field select, .field textarea {
  border: 1px solid #d8e2f0; border-radius: 9px; padding: 9px 12px; font-size: 13px; font-family: inherit;
  background: var(--admin-surface, #fff); color: var(--admin-ink, #0f172a); min-height: 38px; }
.field input { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.field input:focus-visible, .field select:focus-visible, .field textarea:focus-visible, .search:focus-visible { outline: 2px solid #4f46e5; outline-offset: 1px; border-color: #4f46e5; }
.field [aria-invalid="true"] { border-color: #dc2626; }
.hint { margin: 0; color: var(--admin-muted, #64748b); font-size: 12px; overflow-wrap: anywhere; }
.err-text { margin: 0; color: #b91c1c; font-size: 12px; font-weight: 600; }
.f-actions { display: flex; gap: 10px; }
.toolbar { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--admin-line, #eef2f7); background: var(--admin-soft, #f8fafc); }
.search { flex: 1; max-width: 340px; border: 1px solid #e5ebf3; border-radius: 9px; padding: 8px 12px; font-size: 13px; }
.count { margin-left: auto; color: var(--admin-muted, #64748b); font-size: 12px; font-weight: 600; }
.tabular { font-variant-numeric: tabular-nums; }
.state { padding: 44px; text-align: center; color: var(--admin-muted, #64748b); } .state.err { color: #b45309; }
.link { border: 0; background: transparent; color: #4f46e5; font-weight: 700; cursor: pointer; }
.tbl { width: 100%; border-collapse: collapse; }
.tbl th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .03em; color: var(--admin-muted, #64748b); padding: 12px 16px; border-bottom: 1px solid var(--admin-line, #eef2f7); background: var(--admin-soft, #f8fafc); }
.tbl th.r { text-align: right; }
.tbl td { padding: 13px 16px; border-bottom: 1px solid #f1f5f9; font-size: 13px; vertical-align: middle; }
.tbl tr:last-child td { border-bottom: 0; }
.tbl tr.lifted td { color: var(--admin-muted, #64748b); }
.pid { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; font-weight: 700; overflow-wrap: anywhere; }
.text { max-width: 420px; line-height: 1.45; overflow-wrap: anywhere; }
.sub { color: var(--admin-muted, #64748b); font-size: 11.5px; margin-top: 3px; overflow-wrap: anywhere; }
.muted { color: var(--admin-muted, #64748b); }
.reason, .status { display: inline-block; border-radius: 6px; padding: 3px 9px; font-size: 10.5px; font-weight: 850; white-space: nowrap; }
.reason.security, .reason.malware { background: #fee2e2; color: #b91c1c; }
.reason.broken { background: #fef3c7; color: #92400e; }
.reason.policy { background: #e0e7ff; color: #3730a3; }
.reason.other { background: var(--admin-soft, #f1f5f9); color: var(--admin-muted, #475569); }
.status.on { background: #fee2e2; color: #b91c1c; } .status.off { background: var(--admin-soft, #f1f5f9); color: var(--admin-muted, #475569); }
.actions { text-align: right; white-space: nowrap; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (max-width: 680px) { .pb { padding: 20px 16px; } .grid { grid-template-columns: 1fr; } .toolbar { flex-wrap: wrap; } .count { margin-left: 0; } }
@media (prefers-reduced-motion: reduce) { .btn { transition: none; } }
</style>
