<template>
  <div class="orm admin-page">
    <header class="admin-page-header">
      <div class="orm-heading">
        <span class="orm-page-icon"><KeyRound :size="24" aria-hidden="true" /></span>
        <div>
          <div class="orm-eyebrow">AI &amp; agents</div>
          <h1 class="admin-page-title">OpenRouter management</h1>
          <p>
            A management key lets AADML read the OpenRouter account's real balance and, later, manage its API keys from
            here. It cannot call models. It is checked with OpenRouter before it is kept, stored encrypted, and never
            shown again.
          </p>
        </div>
      </div>
      <button class="btn" type="button" :disabled="loading" data-test="orm-refresh" @click="load">
        <RefreshCw :size="15" aria-hidden="true" />Refresh
      </button>
    </header>

    <div v-if="loading" class="orm-loading" role="status" aria-label="Loading the OpenRouter management key status">
      <div class="orm-skeleton"></div>
    </div>

    <div v-else-if="loadError" class="orm-load-error admin-surface" role="alert" data-test="orm-load-error">
      <TriangleAlert :size="18" aria-hidden="true" />
      <span>{{ loadError }}</span>
      <button class="btn" type="button" @click="load">Try again</button>
    </div>

    <section v-else-if="!state.connection" class="orm-card admin-surface" data-test="orm-no-connection">
      <h2>No OpenRouter connection</h2>
      <p class="orm-help">Add OpenRouter on <router-link to="/admin-dashboard/platform-apis">Platform APIs</router-link> first. The management key belongs to that connection.</p>
    </section>

    <template v-else>
      <section v-if="state.has_key" class="orm-card admin-surface" aria-labelledby="orm-status-title" data-test="orm-status">
        <div class="orm-card-head">
          <h2 id="orm-status-title">Management key</h2>
          <span class="orm-badge is-good"><CircleCheck :size="14" aria-hidden="true" />Added</span>
        </div>
        <dl class="orm-facts">
          <div><dt>Connection</dt><dd>{{ state.connection.name }}</dd></div>
          <div><dt>Added</dt><dd>{{ when(state.added_at) }}</dd></div>
          <div><dt>Expires on</dt><dd>{{ state.expires_on ? day(state.expires_on) : 'Not entered' }}</dd></div>
          <div><dt>Last successful check</dt><dd>{{ when(state.checked_at) }}</dd></div>
          <div><dt>Account type</dt><dd>{{ ACCOUNT_WORDS[state.account] || 'Not known' }}</dd></div>
          <div v-if="balance"><dt>Account balance</dt><dd data-test="orm-balance">{{ money(balance.balance_usd) }} <span class="orm-muted">({{ money(balance.total_credits) }} bought, {{ money(balance.total_usage) }} used)</span></dd></div>
        </dl>
        <p v-if="expiresSoon" class="orm-note" role="note">This key expires on {{ day(state.expires_on) }}. Create a new one on OpenRouter and use Replace before then.</p>
        <p v-if="refusal" class="orm-state is-bad" role="alert" data-test="orm-refusal"><TriangleAlert :size="15" aria-hidden="true" />{{ refusal }}</p>
        <div class="orm-actions">
          <button class="btn btn-primary" type="button" :disabled="!!busy" data-test="orm-test" @click="test">
            <Activity :size="15" aria-hidden="true" />{{ busy === 'test' ? 'Testing…' : 'Test' }}
          </button>
          <button class="btn" type="button" :disabled="!!busy" :aria-expanded="replacing" aria-controls="orm-key-form" data-test="orm-replace" @click="startReplace">
            <Replace :size="15" aria-hidden="true" />Replace
          </button>
          <button class="btn orm-remove" type="button" :disabled="!!busy" data-test="orm-remove" @click="remove">
            <Trash2 :size="15" aria-hidden="true" />{{ busy === 'remove' ? 'Removing…' : 'Remove' }}
          </button>
        </div>
      </section>

      <section v-if="!state.has_key || replacing" class="orm-card admin-surface" aria-labelledby="orm-add-title" data-test="orm-add">
        <h2 id="orm-add-title">{{ replacing ? 'Replace the management key' : 'Add the management key' }}</h2>
        <ol class="orm-steps">
          <li>Open <a href="https://openrouter.ai/settings/management-keys" target="_blank" rel="noopener noreferrer">openrouter.ai/settings/management-keys <ExternalLink :size="13" aria-hidden="true" /></a> and create a key.</li>
          <li>Recommended there: <strong>organization</strong> scope, <strong>read/write</strong> access, a <strong>90-day</strong> expiry.</li>
          <li>Paste it below. OpenRouter shows it only once.</li>
        </ol>
        <form id="orm-key-form" class="orm-form" autocomplete="off" @submit.prevent="save">
          <label class="orm-label" for="orm-key">Management key</label>
          <input id="orm-key" ref="keyInput" v-model="keyText" class="orm-input" type="password" name="openrouter-management-key"
                 autocomplete="off" spellcheck="false" maxlength="500" placeholder="sk-or-v1-…" :aria-invalid="!!refusal || undefined"
                 aria-describedby="orm-key-help" data-test="orm-key-input" required>
          <p id="orm-key-help" class="orm-help">Sent once to AADML's server, checked with OpenRouter, and never shown again.</p>
          <label class="orm-label" for="orm-expires">Expires on <span class="orm-muted">(optional)</span></label>
          <input id="orm-expires" v-model="expiresOn" class="orm-input orm-date" type="date" :min="today"
                 aria-describedby="orm-expires-help" data-test="orm-expires-input">
          <p id="orm-expires-help" class="orm-help">The expiry you chose on OpenRouter. OpenRouter does not tell AADML later.</p>
          <p v-if="refusal && !state.has_key" class="orm-state is-bad" role="alert" data-test="orm-refusal"><TriangleAlert :size="15" aria-hidden="true" />{{ refusal }}</p>
          <div class="orm-actions">
            <button class="btn btn-primary" type="submit" :disabled="!keyText.trim() || !!busy" data-test="orm-save">
              <Save :size="15" aria-hidden="true" />{{ busy === 'save' ? 'Checking with OpenRouter…' : 'Save' }}
            </button>
            <button v-if="replacing" class="btn" type="button" :disabled="busy === 'save'" @click="cancelReplace">Cancel</button>
          </div>
        </form>
      </section>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import { Activity, CircleCheck, ExternalLink, KeyRound, RefreshCw, Replace, Save, Trash2, TriangleAlert } from 'lucide-vue-next'
import api from '../../services/api'
import { notify } from '../../composables/useNotify'
import { confirm } from '../../composables/useConfirm'

// The OpenRouter account's management key (backend ADM-1396, OPENROUTER_ACCOUNT_ADMIN_PLAN.md phase 1 step 1).
// Platform admins only; the server checks the key with OpenRouter before keeping it, never returns it, and audits
// every add, replace, test and remove. The key lives in this page's memory only until it is sent.
const ACCOUNT_WORDS = { organization: 'Organization', personal: 'Personal' }
const loading = ref(true)
const loadError = ref('')
const state = ref({ connection: null, has_key: false })
const balance = ref(null)
const refusal = ref('')
const busy = ref('')
const replacing = ref(false)
const keyText = ref('')
const expiresOn = ref('')
const keyInput = ref(null)
const today = new Date().toISOString().slice(0, 10)

const expiresSoon = computed(() => {
  if (!state.value.expires_on) return false
  const days = (new Date(`${state.value.expires_on}T00:00:00`) - new Date()) / 86400000
  return days <= 14
})

const when = v => (v ? new Date(v).toLocaleString() : 'Not yet')
const day = v => new Date(`${v}T00:00:00`).toLocaleDateString()
const money = v => `$${Number(v).toFixed(2)}`
const errorText = (e, fallback) => e?.response?.data?.detail || e?.response?.data?.error || fallback

function apply(data) {
  const { balance: b, ...rest } = data || {}
  state.value = rest
  if (b) balance.value = b
  if (!rest.has_key) balance.value = null
}

function clearForm() {
  keyText.value = ''
  expiresOn.value = ''
}

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    apply((await api.openRouterManagementStatus()).data)
  } catch (e) {
    loadError.value = errorText(e, 'The OpenRouter management status could not be read. Try again.')
  } finally {
    loading.value = false
  }
}

async function save() {
  const key = keyText.value.trim()
  if (!key) return
  busy.value = 'save'
  refusal.value = ''
  const wasReplacing = replacing.value
  try {
    apply((await api.openRouterManagementSaveKey({ key, expires_on: expiresOn.value || null })).data)
    clearForm()
    replacing.value = false
    notify.success(wasReplacing ? 'Management key replaced.' : 'Management key added.')
  } catch (e) {
    // A refused key is not kept; on Replace the old key stays in use.
    if (e?.response?.data && 'has_key' in e.response.data) apply(e.response.data)
    refusal.value = errorText(e, 'The key was not saved. Try again.')
    keyText.value = ''
    await nextTick()
    keyInput.value?.focus()
  } finally {
    busy.value = ''
  }
}

async function test() {
  busy.value = 'test'
  refusal.value = ''
  try {
    apply((await api.openRouterManagementTest()).data)
    notify.success('OpenRouter accepted the management key.')
  } catch (e) {
    if (e?.response?.data && 'has_key' in e.response.data) apply(e.response.data)
    refusal.value = errorText(e, 'The key could not be tested. Try again.')
  } finally {
    busy.value = ''
  }
}

async function startReplace() {
  replacing.value = true
  refusal.value = ''
  clearForm()
  await nextTick()
  keyInput.value?.focus()
}

function cancelReplace() {
  replacing.value = false
  refusal.value = ''
  clearForm()
}

async function remove() {
  const ok = await confirm({
    title: 'Remove the management key?',
    message: 'AADML stops reading the OpenRouter account balance and goes back to the chat key\'s own spending cap. The key itself keeps working on OpenRouter until you delete it there.',
    confirmText: 'Remove',
    danger: true,
  })
  if (!ok) return
  busy.value = 'remove'
  refusal.value = ''
  try {
    apply((await api.openRouterManagementRemove()).data)
    replacing.value = false
    clearForm()
    notify.success('Management key removed.')
  } catch (e) {
    notify.error(errorText(e, 'The key was not removed. Try again.'))
  } finally {
    busy.value = ''
  }
}

onMounted(load)
</script>

<style scoped>
.orm-heading { display: flex; gap: 14px; align-items: flex-start; }
.orm-page-icon { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; background: #eff6ff; color: #2563eb; flex: none; }
.orm-eyebrow { font-size: 12px; font-weight: 600; color: #64748b; }
.orm-heading p { max-width: 70ch; color: #475569; line-height: 1.6; }
.orm-card { padding: 18px 20px; margin-top: 16px; }
.orm-card h2 { font-size: 16px; margin: 0 0 4px; }
.orm-card-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.orm-badge { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; padding: 3px 10px; border-radius: 999px; }
.orm-badge.is-good { background: #ecfdf5; color: #047857; }
.orm-facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px 20px; margin: 14px 0 0; }
.orm-facts dt { font-size: 12px; font-weight: 600; color: #64748b; }
.orm-facts dd { margin: 2px 0 0; font-size: 14px; color: #0f172a; overflow-wrap: anywhere; }
.orm-muted { color: #64748b; font-weight: 400; }
.orm-help { color: #475569; font-size: 13px; line-height: 1.6; margin: 6px 0; }
.orm-steps { margin: 10px 0 14px; padding-left: 20px; color: #334155; font-size: 14px; line-height: 1.7; }
.orm-steps a { color: #1d4ed8; display: inline-flex; align-items: center; gap: 3px; overflow-wrap: anywhere; }
.orm-steps a:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; border-radius: 4px; }
.orm-form { display: grid; gap: 4px; max-width: 520px; }
.orm-label { font-weight: 600; font-size: 13px; margin-top: 8px; }
.orm-input { width: 100%; min-height: 44px; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #0f172a; font: inherit; font-size: 16px; }
.orm-input:focus-visible { outline: 2px solid #2563eb; outline-offset: 1px; border-color: #2563eb; }
.orm-input[aria-invalid="true"] { border-color: #dc2626; }
.orm-date { max-width: 220px; }
.orm-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 14px; }
.orm-actions .btn { min-height: 44px; }
.orm-remove { color: #b91c1c; border-color: #fecaca; }
.orm-remove:hover:not(:disabled) { background: #fef2f2; }
.orm-state { display: flex; gap: 8px; align-items: flex-start; margin: 12px 0 0; font-size: 13px; line-height: 1.5; }
.orm-state svg { flex: none; margin-top: 2px; }
.orm-state.is-bad { color: #b91c1c; }
.orm-note { margin: 12px 0 0; padding: 8px 10px; border-radius: 8px; font-size: 13px; line-height: 1.5; color: #92400e; background: #fffbeb; border: 1px solid #fde68a; }
.orm-loading { margin-top: 16px; }
.orm-skeleton { height: 160px; border-radius: 12px; background: #f1f5f9; }
.orm-load-error { display: flex; gap: 10px; align-items: center; padding: 14px 16px; margin-top: 16px; color: #b91c1c; }
@media (max-width: 640px) {
  .orm-actions { flex-direction: column; align-items: stretch; }
  .orm-date { max-width: none; }
}
</style>
