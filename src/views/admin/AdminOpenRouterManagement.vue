<template>
  <div class="orm admin-page">
    <header class="admin-page-header">
      <div class="orm-heading">
        <span class="orm-page-icon"><KeyRound :size="24" aria-hidden="true" /></span>
        <div>
          <div class="orm-eyebrow">AI &amp; agents</div>
          <h1 class="admin-page-title">OpenRouter management</h1>
          <p>
            The OpenRouter account, managed with its management key: the account balance and every API key on the
            account. The management key cannot call models. It is checked with OpenRouter before it is kept, stored
            encrypted, and never shown again.
          </p>
        </div>
      </div>
      <button class="btn" type="button" :disabled="loading" data-test="orm-refresh" @click="load">
        <RefreshCw :size="15" aria-hidden="true" />Refresh
      </button>
    </header>

    <div v-if="loading" class="orm-loading" role="status" aria-label="Loading the OpenRouter management page">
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
      <!-- The management key -->
      <section v-if="state.has_key" class="orm-card admin-surface" aria-labelledby="orm-status-title" data-test="orm-status">
        <div class="orm-card-head">
          <h2 id="orm-status-title">Management key</h2>
          <span class="orm-badge is-good"><CircleCheck :size="14" aria-hidden="true" />Added</span>
        </div>
        <dl class="orm-facts">
          <div><dt>Account balance</dt>
            <dd v-if="balance" data-test="orm-balance" :class="{ 'is-bad': Number(balance.balance_usd) < 0 }">
              <strong>{{ money(balance.balance_usd) }}</strong> <span class="orm-muted">({{ money(balance.total_credits) }} bought, {{ money(balance.total_usage) }} used)</span>
            </dd>
            <dd v-else class="is-bad" data-test="orm-balance-error">{{ state.balance_error || 'Not read' }}</dd>
          </div>
          <div><dt>Account type</dt><dd>{{ ACCOUNT_WORDS[state.account] || 'Not known' }}</dd></div>
          <div><dt>Connection</dt><dd>{{ state.connection.name }}</dd></div>
          <div><dt>Added</dt><dd>{{ when(state.added_at) }}</dd></div>
          <div><dt>Expires on</dt><dd>{{ state.expires_on ? day(state.expires_on) : 'Not entered' }}</dd></div>
          <div><dt>Last successful check</dt><dd>{{ when(state.checked_at) }}</dd></div>
        </dl>
        <p v-if="balance && Number(balance.balance_usd) <= 0" class="orm-note is-bad" role="note" data-test="orm-empty-note">
          The account has no credit left, so OpenRouter refuses AADML's chats. Top it up on
          <a href="https://openrouter.ai/settings/credits" target="_blank" rel="noopener noreferrer">openrouter.ai/settings/credits</a>.
        </p>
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
          <li>Open <a href="https://openrouter.ai/settings/management-keys" target="_blank" rel="noopener noreferrer">openrouter.ai/settings/management-keys</a> and create a key.</li>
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

      <!-- The account's API keys -->
      <section v-if="state.has_key" class="orm-card admin-surface" aria-labelledby="orm-keys-title" data-test="orm-keys">
        <div class="orm-card-head">
          <div>
            <h2 id="orm-keys-title">API keys on the account</h2>
            <p class="orm-help">Every key, disabled and expired ones included. Usage is in US dollars.</p>
          </div>
          <div class="orm-actions orm-actions-tight">
            <button class="btn" type="button" :disabled="keysLoading" data-test="orm-keys-refresh" @click="loadKeys">
              <RefreshCw :size="15" aria-hidden="true" />Reload keys
            </button>
            <button v-if="!readOnly" class="btn btn-primary" type="button" :aria-expanded="creating" aria-controls="orm-create-form" data-test="orm-create-open" @click="startCreate">
              <Plus :size="15" aria-hidden="true" />Create key
            </button>
          </div>
        </div>

        <p v-if="readOnly" class="orm-note" role="note" data-test="orm-read-only">This management key is read-only: OpenRouter refuses every change made with it, so the change buttons are hidden. Replace it with a read/write key to manage keys here.</p>
        <p v-if="keysData && !keysData.aadml_key_known" class="orm-note" role="note" data-test="orm-aadml-unknown">AADML could not tell which key its chats run on, so no key can be disabled or deleted here right now.</p>

        <!-- The one-time secret of a key just created -->
        <div v-if="secret" class="orm-secret" role="region" aria-labelledby="orm-secret-title" data-test="orm-secret">
          <h3 id="orm-secret-title">Copy the new key now</h3>
          <p class="orm-help">“{{ secret.name }}” was created. OpenRouter shows its secret only once; AADML does not keep it unless you use it as AADML's key.</p>
          <div class="orm-secret-row">
            <input class="orm-input orm-mono" :value="secret.key" readonly aria-label="The new key" data-test="orm-secret-value" @focus="$event.target.select()">
            <button class="btn" type="button" data-test="orm-secret-copy" @click="copySecret"><Copy :size="15" aria-hidden="true" />{{ copied ? 'Copied' : 'Copy' }}</button>
          </div>
          <div class="orm-actions">
            <button class="btn btn-primary" type="button" :disabled="!!busy" data-test="orm-use-as-aadml" @click="useAsAadml">
              <ArrowRightLeft :size="15" aria-hidden="true" />{{ busy === 'switch' ? 'Testing the new key…' : "Use as AADML's key" }}
            </button>
            <button class="btn" type="button" :disabled="busy === 'switch'" data-test="orm-secret-done" @click="forgetSecret">Done, I copied it</button>
          </div>
          <p v-if="switchError" class="orm-state is-bad" role="alert" data-test="orm-switch-error"><TriangleAlert :size="15" aria-hidden="true" />{{ switchError }}</p>
        </div>

        <p v-if="previousLabel" class="orm-note" role="note" data-test="orm-old-key-note">
          AADML now runs on the new key. The old key ({{ previousLabel }}) still works on OpenRouter.
          <button v-if="oldKey && !oldKey.disabled && !readOnly" class="btn orm-inline-btn" type="button" :disabled="!!busy" data-test="orm-disable-old" @click="setDisabled(oldKey, true)">Disable the old key</button>
        </p>

        <!-- Create a key -->
        <form v-if="creating" id="orm-create-form" class="orm-form orm-subform" autocomplete="off" data-test="orm-create-form" @submit.prevent="createKey">
          <h3>Create a key</h3>
          <KeyFields v-model="draft" id-prefix="orm-new" :today="today" with-expiry />
          <p v-if="formError" class="orm-state is-bad" role="alert">{{ formError }}</p>
          <div class="orm-actions">
            <button class="btn btn-primary" type="submit" :disabled="!draft.name.trim() || !!busy" data-test="orm-create-save">
              <Plus :size="15" aria-hidden="true" />{{ busy === 'create' ? 'Creating…' : 'Create' }}
            </button>
            <button class="btn" type="button" :disabled="busy === 'create'" @click="creating = false">Cancel</button>
          </div>
        </form>

        <!-- Change a key -->
        <form v-if="editing" class="orm-form orm-subform" autocomplete="off" data-test="orm-edit-form" @submit.prevent="saveEdit">
          <h3>Change “{{ editing.name }}”</h3>
          <KeyFields v-model="draft" id-prefix="orm-edit" :today="today" />
          <p v-if="formError" class="orm-state is-bad" role="alert">{{ formError }}</p>
          <div class="orm-actions">
            <button class="btn btn-primary" type="submit" :disabled="!draft.name.trim() || !!busy" data-test="orm-edit-save">
              <Save :size="15" aria-hidden="true" />{{ busy === 'edit' ? 'Saving…' : 'Save' }}
            </button>
            <button class="btn" type="button" :disabled="busy === 'edit'" @click="editing = null">Cancel</button>
          </div>
        </form>

        <div v-if="keysLoading && !keysData" class="orm-skeleton orm-skeleton-sm" role="status" aria-label="Loading the keys"></div>
        <p v-else-if="keysError" class="orm-state is-bad" role="alert" data-test="orm-keys-error"><TriangleAlert :size="15" aria-hidden="true" />{{ keysError }}</p>
        <p v-else-if="keysData && !keysData.keys.length" class="orm-help">The account has no API keys.</p>
        <ul v-else-if="keysData" class="orm-keys" data-test="orm-keys-list">
          <li v-for="k in keysData.keys" :key="k.hash" class="orm-key" :class="{ 'is-off': k.disabled }" :data-test="`orm-key-${k.hash}`">
            <div class="orm-key-head">
              <div class="orm-key-name">
                <strong>{{ k.name }}</strong>
                <span class="orm-mono orm-muted">{{ k.label }}</span>
              </div>
              <div class="orm-key-badges">
                <span v-if="k.in_use_by_aadml" class="orm-badge is-info" data-test="orm-aadml-badge">AADML's key</span>
                <span v-if="k.disabled" class="orm-badge is-off">Disabled</span>
                <span v-if="isExpired(k)" class="orm-badge is-off">Expired</span>
              </div>
            </div>
            <dl class="orm-key-facts">
              <div><dt>Limit</dt><dd>{{ k.limit == null ? 'No limit' : `${money(k.limit)}${k.limit_reset ? ` ${RESET_WORDS[k.limit_reset]}` : ''}` }}<template v-if="k.limit != null"> · {{ money(k.limit_remaining) }} left</template></dd></div>
              <div><dt>Used today / this week / this month</dt><dd>{{ money(k.usage_daily) }} / {{ money(k.usage_weekly) }} / {{ money(k.usage_monthly) }}</dd></div>
              <div><dt>Used in total</dt><dd>{{ money(k.usage) }}<template v-if="Number(k.byok_usage)"> · own provider keys {{ money(k.byok_usage) }}</template></dd></div>
              <div><dt>Last used</dt><dd>{{ k.last_used_at ? when(k.last_used_at) : 'Never' }}</dd></div>
              <div><dt>Expires</dt><dd>{{ k.expires_at ? when(k.expires_at) : 'Never' }}</dd></div>
              <div><dt>Created</dt><dd>{{ when(k.created_at) }}</dd></div>
            </dl>
            <div v-if="!readOnly" class="orm-actions orm-actions-tight">
              <button class="btn" type="button" :disabled="!!busy" :data-test="`orm-edit-${k.hash}`" @click="startEdit(k)"><Pencil :size="14" aria-hidden="true" />Change</button>
              <button v-if="k.disabled" class="btn" type="button" :disabled="!!busy" :data-test="`orm-enable-${k.hash}`" @click="setDisabled(k, false)"><Power :size="14" aria-hidden="true" />Enable</button>
              <button v-else class="btn" type="button" :disabled="!!busy || k.protected" :title="k.protected ? protectedWords(k) : undefined" :data-test="`orm-disable-${k.hash}`" @click="setDisabled(k, true)"><PowerOff :size="14" aria-hidden="true" />Disable</button>
              <button class="btn orm-remove" type="button" :disabled="!!busy || k.protected" :title="k.protected ? protectedWords(k) : undefined" :data-test="`orm-delete-${k.hash}`" @click="deleteKey(k)"><Trash2 :size="14" aria-hidden="true" />Delete</button>
            </div>
            <p v-if="k.protected && !readOnly" class="orm-help orm-key-why">{{ protectedWords(k) }}</p>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import { Activity, ArrowRightLeft, CircleCheck, Copy, KeyRound, Pencil, Plus, Power, PowerOff, RefreshCw, Replace, Save, Trash2, TriangleAlert } from 'lucide-vue-next'
import api from '../../services/api'
import { notify } from '../../composables/useNotify'
import { confirm } from '../../composables/useConfirm'
import KeyFields from './OpenRouterKeyFields.vue'

// The OpenRouter account on one page (backend ADM-1396, OPENROUTER_ACCOUNT_ADMIN_PLAN.md phase 1): the management key,
// the account balance and every API key on the account. Platform admins only; the server checks every change with
// OpenRouter, audits it, and never returns the management key. A new key's secret is shown once and kept only in this
// page's memory until the admin is done with it.
const ACCOUNT_WORDS = { organization: 'Organization', personal: 'Personal' }
const RESET_WORDS = { daily: 'a day', weekly: 'a week', monthly: 'a month' }
const emptyDraft = () => ({ name: '', limit: '', limit_reset: '', include_byok_in_limit: false, expires_on: '' })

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

const keysData = ref(null)
const keysLoading = ref(false)
const keysError = ref('')
const readOnly = ref(false)
const creating = ref(false)
const editing = ref(null)
const draft = ref(emptyDraft())
const formError = ref('')
const secret = ref(null)
const copied = ref(false)
const switchError = ref('')
const previousLabel = ref('')

const expiresSoon = computed(() => {
  if (!state.value.expires_on) return false
  return (new Date(`${state.value.expires_on}T00:00:00`) - new Date()) / 86400000 <= 14
})
const oldKey = computed(() => keysData.value?.keys.find(k => k.label === previousLabel.value) || null)

const when = v => (v ? new Date(v).toLocaleString() : 'Not yet')
const day = v => new Date(`${v}T00:00:00`).toLocaleDateString()
function money(v) {
  const n = Number(v || 0)
  return `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(2)}`
}
const isExpired = k => !!k.expires_at && new Date(k.expires_at) < new Date()
const protectedWords = k => (k.in_use_by_aadml
  ? "AADML's chats run on this key, so it cannot be disabled or deleted here. Create a new key and use it as AADML's key first."
  : 'AADML could not tell which key its chats run on, so this key cannot be disabled or deleted right now.')
const errorText = (e, fallback) => e?.response?.data?.detail || e?.response?.data?.error || fallback

function apply(data) {
  const { balance: b, ...rest } = data || {}
  state.value = rest
  if (b !== undefined) balance.value = b
  if (!rest.has_key) { balance.value = null; keysData.value = null }
}

function clearForm() {
  keyText.value = ''
  expiresOn.value = ''
}

async function loadKeys() {
  if (!state.value.has_key) return
  keysLoading.value = true
  keysError.value = ''
  try {
    keysData.value = (await api.openRouterManagementKeys()).data
  } catch (e) {
    keysError.value = errorText(e, 'The keys could not be read. Try again.')
  } finally {
    keysLoading.value = false
  }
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
  await loadKeys()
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
    readOnly.value = false
    notify.success(wasReplacing ? 'Management key replaced.' : 'Management key added.')
    await loadKeys()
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
    message: 'AADML stops reading the OpenRouter account balance and managing its keys, and goes back to the chat key\'s own spending cap. The key itself keeps working on OpenRouter until you delete it there.',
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

// --- keys ----------------------------------------------------------------------------------------------------
function changeFailed(e, fallback) {
  if (e?.response?.data?.error === 'read_only') readOnly.value = true
  return errorText(e, fallback)
}

function draftBody(withExpiry) {
  const d = draft.value
  const body = {
    name: d.name.trim(),
    limit: d.limit === '' || d.limit == null ? null : Number(d.limit),
    limit_reset: d.limit_reset || null,
    include_byok_in_limit: !!d.include_byok_in_limit,
  }
  if (withExpiry && d.expires_on) body.expires_on = d.expires_on
  return body
}

function startCreate() {
  editing.value = null
  formError.value = ''
  draft.value = emptyDraft()
  creating.value = true
}

async function createKey() {
  const body = draftBody(true)
  const ok = await confirm({ title: 'Create this key?', message: `“${body.name}” is created on the OpenRouter account${body.limit == null ? ' with no spending limit' : ` with a ${money(body.limit)} limit`}.`, confirmText: 'Create' })
  if (!ok) return
  busy.value = 'create'
  formError.value = ''
  try {
    const { data } = await api.openRouterManagementCreateKey(body)
    secret.value = { key: data.key, name: data.data?.name || body.name, hash: data.data?.hash }
    copied.value = false
    switchError.value = ''
    previousLabel.value = ''
    creating.value = false
    notify.success('Key created. Copy it now: it is shown only once.')
    await loadKeys()
  } catch (e) {
    formError.value = changeFailed(e, 'The key was not created. Try again.')
  } finally {
    busy.value = ''
  }
}

function startEdit(k) {
  creating.value = false
  formError.value = ''
  editing.value = k
  draft.value = { name: k.name || '', limit: k.limit == null ? '' : String(k.limit), limit_reset: k.limit_reset || '',
    include_byok_in_limit: !!k.include_byok_in_limit, expires_on: '' }
}

async function saveEdit() {
  const k = editing.value
  const body = draftBody(false)
  const ok = await confirm({ title: `Change “${k.name}”?`, message: `Name “${body.name}”, ${body.limit == null ? 'no spending limit' : `limit ${money(body.limit)}${body.limit_reset ? ` ${RESET_WORDS[body.limit_reset]}` : ''}`}.`, confirmText: 'Save' })
  if (!ok) return
  busy.value = 'edit'
  formError.value = ''
  try {
    await api.openRouterManagementUpdateKey(k.hash, body)
    editing.value = null
    notify.success('Key changed.')
    await loadKeys()
  } catch (e) {
    formError.value = changeFailed(e, 'The key was not changed. Try again.')
  } finally {
    busy.value = ''
  }
}

async function setDisabled(k, disabled) {
  const ok = await confirm(disabled
    ? { title: `Disable “${k.name}”?`, message: 'Every request made with this key is refused until it is enabled again.', confirmText: 'Disable', danger: true }
    : { title: `Enable “${k.name}”?`, message: 'Requests made with this key work again.', confirmText: 'Enable' })
  if (!ok) return
  busy.value = `toggle-${k.hash}`
  try {
    await api.openRouterManagementUpdateKey(k.hash, { disabled })
    notify.success(disabled ? 'Key disabled.' : 'Key enabled.')
    await loadKeys()
  } catch (e) {
    notify.error(changeFailed(e, 'The key was not changed. Try again.'))
  } finally {
    busy.value = ''
  }
}

async function deleteKey(k) {
  const ok = await confirm({ title: `Delete “${k.name}”?`, message: 'The key stops working at once and cannot be brought back.', confirmText: 'Delete', danger: true })
  if (!ok) return
  busy.value = `delete-${k.hash}`
  try {
    await api.openRouterManagementDeleteKey(k.hash)
    notify.success('Key deleted.')
    await loadKeys()
  } catch (e) {
    notify.error(changeFailed(e, 'The key was not deleted. Try again.'))
  } finally {
    busy.value = ''
  }
}

async function copySecret() {
  try {
    await navigator.clipboard.writeText(secret.value.key)
    copied.value = true
  } catch {
    notify.error('Copying was blocked by the browser. Select the key and copy it.')
  }
}

function forgetSecret() {
  secret.value = null
  copied.value = false
  switchError.value = ''
}

async function useAsAadml() {
  const ok = await confirm({ title: "Use the new key as AADML's key?", message: 'AADML tests the new key with one small chat request first. Only if the test passes do AADML\'s chats move to it; otherwise the old key stays in use.', confirmText: 'Test and switch' })
  if (!ok) return
  busy.value = 'switch'
  switchError.value = ''
  try {
    const { data } = await api.openRouterManagementUseAsAadml({ key: secret.value.key })
    previousLabel.value = data.previous_label || ''
    forgetSecret()
    notify.success("AADML's chats now run on the new key.")
    await loadKeys()
  } catch (e) {
    switchError.value = errorText(e, "The key was not switched; AADML still uses its old key.")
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
.orm-card h3 { font-size: 14px; margin: 0 0 4px; }
.orm-card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap; }
.orm-badge { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; padding: 3px 10px; border-radius: 999px; white-space: nowrap; }
.orm-badge.is-good { background: #ecfdf5; color: #047857; }
.orm-badge.is-info { background: #eff6ff; color: #1d4ed8; }
.orm-badge.is-off { background: #f1f5f9; color: #475569; }
.orm-facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px 20px; margin: 14px 0 0; }
.orm-facts dt, .orm-key-facts dt { font-size: 12px; font-weight: 600; color: #64748b; }
.orm-facts dd, .orm-key-facts dd { margin: 2px 0 0; font-size: 14px; color: #0f172a; overflow-wrap: anywhere; }
.orm-facts dd.is-bad, .orm-facts dd.is-bad strong { color: #b91c1c; }
.orm-muted { color: #64748b; font-weight: 400; }
.orm-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.orm-help { color: #475569; font-size: 13px; line-height: 1.6; margin: 6px 0; }
.orm-steps { margin: 10px 0 14px; padding-left: 22px; list-style: decimal; color: #334155; font-size: 14px; line-height: 1.7; }
.orm-steps li { display: list-item; }
.orm-steps a, .orm-note a { color: #1d4ed8; overflow-wrap: anywhere; }
.orm-steps a:focus-visible, .orm-note a:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; border-radius: 4px; }
.orm-form { display: grid; gap: 4px; max-width: 520px; }
.orm-subform { margin-top: 16px; padding: 14px 16px; border: 1px solid #e2e8f0; border-radius: 10px; max-width: none; }
.orm-label { font-weight: 600; font-size: 13px; margin-top: 8px; }
.orm-input { width: 100%; min-height: 44px; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #0f172a; font: inherit; font-size: 16px; }
.orm-input:focus-visible { outline: 2px solid #2563eb; outline-offset: 1px; border-color: #2563eb; }
.orm-input[aria-invalid="true"] { border-color: #dc2626; }
.orm-date { max-width: 220px; }
.orm-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 14px; }
.orm-actions-tight { margin-top: 10px; }
.orm-actions .btn { min-height: 44px; }
.orm-remove { color: #b91c1c; border-color: #fecaca; }
.orm-remove:hover:not(:disabled) { background: #fef2f2; }
.orm-state { display: flex; gap: 8px; align-items: flex-start; margin: 12px 0 0; font-size: 13px; line-height: 1.5; }
.orm-state svg { flex: none; margin-top: 2px; }
.orm-state.is-bad { color: #b91c1c; }
.orm-note { margin: 12px 0 0; padding: 8px 10px; border-radius: 8px; font-size: 13px; line-height: 1.5; color: #92400e; background: #fffbeb; border: 1px solid #fde68a; }
.orm-note.is-bad { color: #991b1b; background: #fef2f2; border-color: #fecaca; }
.orm-inline-btn { margin-left: 6px; min-height: 36px; }
.orm-secret { margin-top: 16px; padding: 14px 16px; border-radius: 10px; background: #f0fdf4; border: 1px solid #bbf7d0; }
.orm-secret-row { display: flex; gap: 10px; margin-top: 8px; }
.orm-secret-row .btn { min-height: 44px; flex: none; }
.orm-keys { list-style: none; margin: 14px 0 0; padding: 0; display: grid; gap: 10px; }
.orm-key { border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; }
.orm-key.is-off { background: #f8fafc; }
.orm-key-head { display: flex; justify-content: space-between; gap: 10px; align-items: flex-start; flex-wrap: wrap; }
.orm-key-name { display: flex; flex-direction: column; gap: 2px; min-width: 0; overflow-wrap: anywhere; }
.orm-key-badges { display: flex; gap: 6px; flex-wrap: wrap; }
.orm-key-facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 8px 18px; margin: 10px 0 0; }
.orm-key-why { margin-top: 6px; }
.orm-loading { margin-top: 16px; }
.orm-skeleton { height: 160px; border-radius: 12px; background: #f1f5f9; }
.orm-skeleton-sm { height: 80px; margin-top: 14px; }
.orm-load-error { display: flex; gap: 10px; align-items: center; padding: 14px 16px; margin-top: 16px; color: #b91c1c; }
@media (max-width: 640px) {
  .orm-actions { flex-direction: column; align-items: stretch; }
  .orm-date { max-width: none; }
  .orm-secret-row { flex-direction: column; }
}
</style>
