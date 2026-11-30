<template>
  <!-- CI tokens for AADML Code (ADM-1384), like `claude setup-token`: a long-lived, revocable token for CI and scripts
       that run `aadml-code -p`. A new token is shown ONCE: it lives only in this component's state while the dialog is
       open, and is cleared when the dialog closes. It is never written to storage, a log or the URL. -->
  <section class="cit" aria-labelledby="cit-title" data-test="ci-tokens">
    <header class="cit-head">
      <RouterLink to="/dashboard/code" class="cit-back" data-test="back"><ArrowLeft :size="16" aria-hidden="true" />Remote chats</RouterLink>
      <div class="cit-head-row">
        <div class="cit-titles">
          <h1 id="cit-title" class="cit-title">CI tokens</h1>
          <p class="cit-sub">Long-lived tokens for CI and scripts that run <code>aadml-code -p</code>. Every use is yours and is paid from your Balance.</p>
        </div>
        <button v-if="loaded && tokens.length" type="button" class="cit-btn cit-btn-primary" data-test="new-token" @click="openCreate">
          <Plus :size="16" aria-hidden="true" />New token
        </button>
      </div>
    </header>

    <ul v-if="!loaded && !loadError" class="cit-skel-list" aria-busy="true" aria-label="Loading your CI tokens" data-test="loading">
      <li v-for="n in 3" :key="n" class="cit-skel" aria-hidden="true"><span class="sk sk-a" /><span class="sk sk-b" /></li>
    </ul>

    <LoadError v-else-if="loadError" title="Your CI tokens did not load" :message="loadError" :retrying="loading" data-test="load-error" @retry="load" />

    <div v-else-if="!tokens.length" class="cit-empty" data-test="empty">
      <KeyRound :size="28" :stroke-width="1.6" aria-hidden="true" />
      <p class="cit-empty-text">A CI token lets a CI job or a script run AADML Code as you, without signing in on that machine.</p>
      <button type="button" class="cit-btn cit-btn-primary" data-test="new-token" @click="openCreate">
        <Plus :size="16" aria-hidden="true" />New token
      </button>
    </div>

    <div v-else class="cit-table-wrap">
      <table class="cit-table" data-test="token-table">
        <caption class="sr-only">Your CI tokens, active ones first</caption>
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Status</th>
            <th scope="col">Created</th>
            <th scope="col">Expires</th>
            <th scope="col">Last used</th>
            <th scope="col">Spent / cap</th>
            <th scope="col"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="t in sorted" :key="t.id" :class="{ ended: statusOf(t) !== 'active' }" :data-test="`token-${t.id}`">
            <td data-label="Name">
              <span class="cit-name" translate="no">{{ t.name }}</span>
              <code class="cit-hint" translate="no">{{ t.hint }}</code>
            </td>
            <td data-label="Status">
              <span class="cit-status" :class="`is-${statusOf(t)}`" data-test="status">
                <component :is="STATUS[statusOf(t)].icon" :size="14" aria-hidden="true" />{{ STATUS[statusOf(t)].label }}
              </span>
            </td>
            <td data-label="Created">{{ fmtDate(t.created_at) }}</td>
            <td data-label="Expires">{{ statusOf(t) === 'revoked' ? '—' : fmtDate(t.expires_at) }}</td>
            <td data-label="Last used">{{ t.last_used_at ? fmtDate(t.last_used_at) : 'Never' }}</td>
            <td data-label="Spent / cap" data-test="spend">{{ fmtUsd(t.spent_usd) }} / {{ t.spend_cap_usd != null ? fmtUsd(t.spend_cap_usd) : 'no cap' }}</td>
            <td class="cit-actions">
              <button v-if="statusOf(t) === 'active'" type="button" class="cit-btn cit-btn-danger" :disabled="revoking === t.id"
                      :aria-label="`Revoke ${t.name}`" data-test="revoke" @click="revoke(t)">
                {{ revoking === t.id ? 'Revoking…' : 'Revoke' }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <AppDialog :open="dialogOpen" :title="newToken ? 'Copy your CI token' : 'New CI token'"
               :description="newToken ? '' : 'For a CI job or a script that runs aadml-code -p. Paid from your Balance.'"
               size="md" @update:open="onDialogOpen">
      <div v-if="newToken" class="cit-once" data-test="token-once">
        <p class="cit-once-warn" role="status"><TriangleAlert :size="16" aria-hidden="true" />You will not see this token again. Copy it now.</p>
        <div class="cit-once-row">
          <label for="cit-token-value" class="sr-only">Your new CI token</label>
          <input id="cit-token-value" ref="tokenInput" class="cit-once-value" :value="newToken" readonly autocomplete="off"
                 spellcheck="false" translate="no" data-test="token-value" @focus="$event.target.select()" />
          <button type="button" class="cit-btn cit-btn-primary" data-test="copy" @click="copyToken">
            <component :is="copied ? Check : Copy" :size="16" aria-hidden="true" />{{ copied ? 'Copied' : 'Copy' }}
          </button>
        </div>
        <p class="cit-once-help">Save it as a secret named <code>AADML_CODE_TOKEN</code> in your CI, then run:</p>
        <pre class="cit-once-code" translate="no"><code>AADML_CODE_TOKEN=&lt;your token&gt; aadml-code -p "Run the tests and fix what fails"</code></pre>
      </div>

      <form v-else id="cit-create-form" class="cit-form" novalidate data-test="create-form" @submit.prevent="create">
        <div class="cit-field">
          <label for="cit-name">Name</label>
          <input id="cit-name" v-model="form.name" type="text" maxlength="120" required autocomplete="off"
                 placeholder="GitHub Actions, nightly build" :aria-invalid="nameError ? 'true' : 'false'"
                 :aria-describedby="nameError ? 'cit-name-err' : undefined" data-test="name" />
          <p v-if="nameError" id="cit-name-err" class="cit-field-err" data-test="name-error">{{ nameError }}</p>
        </div>
        <div class="cit-field">
          <label for="cit-expiry">Expires after</label>
          <select id="cit-expiry" v-model.number="form.days" data-test="expiry">
            <option v-for="d in EXPIRY_DAYS" :key="d" :value="d">{{ d }} days</option>
          </select>
        </div>
        <div class="cit-field">
          <label for="cit-cap">Spend cap in USD <span class="cit-opt">(optional)</span></label>
          <input id="cit-cap" v-model.trim="form.cap" type="text" inputmode="decimal" autocomplete="off" placeholder="No cap"
                 :aria-invalid="capError ? 'true' : 'false'" aria-describedby="cit-cap-help" data-test="cap" />
          <p id="cit-cap-help" class="cit-field-help" :class="{ 'cit-field-err': capError }" data-test="cap-help">
            {{ capError || 'Paid from your Balance. With a cap, the token stops spending once it reaches the cap.' }}
          </p>
        </div>
        <p v-if="createError" class="cit-form-err" role="alert" data-test="create-error">{{ createError }}</p>
      </form>

      <template #footer>
        <template v-if="newToken">
          <button type="button" class="cit-btn cit-btn-primary" data-test="done" @click="onDialogOpen(false)">Done</button>
        </template>
        <template v-else>
          <button type="button" class="cit-btn" data-test="cancel" @click="onDialogOpen(false)">Cancel</button>
          <button type="submit" form="cit-create-form" class="cit-btn cit-btn-primary" :disabled="creating" data-test="create">
            {{ creating ? 'Making…' : 'Make token' }}
          </button>
        </template>
      </template>
    </AppDialog>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowLeft, Ban, Check, CircleCheck, Clock, Copy, KeyRound, Plus, TriangleAlert } from 'lucide-vue-next'
import api from '@/services/api'
import AppDialog from '@/components/common/AppDialog.vue'
import LoadError from '@/components/common/LoadError.vue'
import { confirm } from '@/composables/useConfirm'
import { notify } from '@/composables/useNotify'

const BASE = '/code/ci-tokens/'
const EXPIRY_DAYS = [30, 90, 180, 365]
const MAX_CAP = 100000
const STATUS = {
  active: { label: 'Active', icon: CircleCheck },
  expired: { label: 'Expired', icon: Clock },
  revoked: { label: 'Revoked', icon: Ban },
}

const tokens = ref([])
const loaded = ref(false)
const loading = ref(false)
const loadError = ref('')
const revoking = ref(null)

const dialogOpen = ref(false)
const form = reactive({ name: '', days: 90, cap: '' })
const nameError = ref('')
const capError = ref('')
const createError = ref('')
const creating = ref(false)
// The new token, shown once. Component state only; cleared when the dialog closes or the page goes away.
const newToken = ref('')
const copied = ref(false)
const tokenInput = ref(null)
let copiedTimer = null

function statusOf(t) {
  if (t.revoked_at) return 'revoked'
  return t.is_active ? 'active' : 'expired'
}
// Active first; the server's order (newest first) is kept within each group.
const sorted = computed(() => {
  const rank = { active: 0, expired: 1, revoked: 1 }
  return tokens.value.map((t, i) => ({ t, i })).sort((a, b) => rank[statusOf(a.t)] - rank[statusOf(b.t)] || a.i - b.i).map((x) => x.t)
})

const dateFmt = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
function fmtDate(v) {
  if (!v) return '—'
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? '—' : dateFmt.format(d)
}
function fmtUsd(v) {
  const n = Number(v)
  return Number.isFinite(n) ? `$${n.toFixed(2)}` : '$0.00'
}

function messageOf(err, fallback) {
  const r = err?.response
  if (!r) return 'Could not reach aadml.com. Check your connection and try again.'
  if (r.status === 409) return 'You already have 20 active CI tokens. Revoke one you no longer use first.'
  if (r.status === 429) return 'Too many tokens were made just now. Wait a few minutes and try again.'
  const e = r.data?.error
  if (r.status === 400 && e && typeof e === 'object' && typeof e.message === 'string') return e.message
  return fallback
}

async function load() {
  loading.value = true
  try {
    const { data } = await api.get(BASE, { noCache: true })
    tokens.value = Array.isArray(data?.ci_tokens) ? data.ci_tokens : []
    loadError.value = ''
    loaded.value = true
  } catch (err) {
    loadError.value = messageOf(err, 'Something went wrong. Try again.')
  } finally {
    loading.value = false
  }
}

function openCreate() {
  form.name = ''
  form.days = 90
  form.cap = ''
  nameError.value = capError.value = createError.value = ''
  newToken.value = ''
  dialogOpen.value = true
}

function clearSecret() {
  newToken.value = ''
  copied.value = false
  if (copiedTimer) { clearTimeout(copiedTimer); copiedTimer = null }
}

function onDialogOpen(open) {
  dialogOpen.value = open
  if (!open) clearSecret()
}

function validate() {
  nameError.value = form.name.trim() ? '' : 'Give the token a name, so you know where it is used.'
  capError.value = ''
  let cap = null
  if (form.cap !== '') {
    const n = Number(form.cap.replace(/^\$/, ''))
    if (!Number.isFinite(n) || n <= 0 || n > MAX_CAP) capError.value = `Enter an amount above 0 and up to ${MAX_CAP.toLocaleString('en-US')}, or leave it empty for no cap.`
    else cap = Math.round(n * 100) / 100
  }
  return { ok: !nameError.value && !capError.value, cap }
}

async function create() {
  createError.value = ''
  const { ok, cap } = validate()
  if (!ok) return
  creating.value = true
  try {
    const { data } = await api.post(BASE, { name: form.name.trim(), expires_in_days: form.days, spend_cap_usd: cap })
    if (data?.ci_token) tokens.value = [data.ci_token, ...tokens.value.filter((t) => t.id !== data.ci_token.id)]
    newToken.value = typeof data?.token === 'string' ? data.token : ''
    if (!newToken.value) { createError.value = 'The token was made but not returned. Revoke it and make a new one.'; return }
  } catch (err) {
    createError.value = messageOf(err, 'The token could not be made. Try again.')
  } finally {
    creating.value = false
  }
}

async function copyToken() {
  try {
    await navigator.clipboard.writeText(newToken.value)
    copied.value = true
    if (copiedTimer) clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copied.value = false }, 2000)
    notify.success('Token copied')
  } catch {
    tokenInput.value?.focus()
    tokenInput.value?.select()
    notify.error('Could not copy. The token is selected: copy it with Ctrl+C or Cmd+C.')
  }
}

async function revoke(t) {
  const ok = await confirm({
    title: 'Revoke this CI token?',
    message: `"${t.name}" stops working at once. A CI job or script that uses it fails until you give it a new token.`,
    confirmText: 'Revoke',
    danger: true,
  })
  if (!ok) return
  revoking.value = t.id
  try {
    const { data } = await api.post(`${BASE}${encodeURIComponent(t.id)}/revoke/`, {})
    const row = data?.ci_token || { ...t, revoked_at: new Date().toISOString(), is_active: false }
    tokens.value = tokens.value.map((x) => (x.id === t.id ? row : x))
    notify.success('Token revoked')
  } catch (err) {
    notify.error(err?.response?.status === 404 ? 'That token no longer exists.' : 'The token could not be revoked. Try again.')
    if (err?.response?.status === 404) load()
  } finally {
    revoking.value = null
  }
}

onMounted(load)
onBeforeUnmount(clearSecret)
</script>

<style scoped>
.cit { max-width: 1080px; margin: 0 auto; padding: 24px 24px 48px; color: var(--vm-ink); font-family: var(--vm-font-sans); background: var(--vm-bg); min-height: 100%; box-sizing: border-box; }
.cit-head { margin-bottom: 20px; }
.cit-back { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; margin-bottom: 8px; color: var(--vm-link); font-size: 13.5px; font-weight: 600; text-decoration: none; }
.cit-back:hover { text-decoration: underline; }
.cit-head-row { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.cit-titles { min-width: 0; flex: 1 1 320px; }
.cit-title { margin: 0; font: 700 26px/1.15 var(--vm-font-display); letter-spacing: -.02em; color: var(--vm-ink); }
.cit-sub { margin: 6px 0 0; max-width: 640px; font-size: 14px; line-height: 1.5; color: var(--vm-ink-soft); }
code { font-family: var(--vm-font-mono); font-size: .92em; }

.cit-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 40px; padding: 8px 14px; border: 1px solid var(--vm-line-2);
  border-radius: var(--vm-r); background: var(--vm-surface); color: var(--vm-ink); font: 600 13.5px var(--vm-font-sans); cursor: pointer; white-space: nowrap;
  transition: background-color .15s var(--vm-ease2), border-color .15s var(--vm-ease2); }
.cit-btn:hover:not(:disabled) { background: var(--vm-surface-soft); }
.cit-btn:disabled { opacity: .6; cursor: not-allowed; }
.cit-btn:focus-visible, .cit-back:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.cit-btn-primary { background: var(--vm-primary); border-color: var(--vm-primary); color: #fff; }
.cit-btn-primary:hover:not(:disabled) { background: var(--vm-primary-d); }
.cit-btn-danger { color: var(--vm-red-ink); }
.cit-btn-danger:hover:not(:disabled) { background: var(--vm-red-soft); }

.cit-skel-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.cit-skel { display: grid; gap: 8px; padding: 16px; border: 1px solid var(--vm-line); border-radius: var(--vm-r); background: var(--vm-surface); }
.sk { display: block; height: 12px; border-radius: 6px; background: var(--vm-surface-soft); }
.sk-a { width: 40%; } .sk-b { width: 70%; }

.cit-empty { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 40px 20px; text-align: center; border: 1px dashed var(--vm-line-2);
  border-radius: var(--vm-r); background: var(--vm-surface); color: var(--vm-ink-faint); }
.cit-empty-text { margin: 0; max-width: 440px; font-size: 14.5px; line-height: 1.55; color: var(--vm-ink-soft); }

.cit-table-wrap { border: 1px solid var(--vm-line); border-radius: var(--vm-r); background: var(--vm-surface); overflow-x: auto; }
.cit-table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.cit-table th { padding: 10px 14px; text-align: left; font-size: 12px; font-weight: 600; color: var(--vm-ink-faint); background: var(--vm-surface-soft); border-bottom: 1px solid var(--vm-line); white-space: nowrap; }
.cit-table td { padding: 12px 14px; border-bottom: 1px solid var(--vm-line); color: var(--vm-ink-soft); vertical-align: middle; white-space: nowrap; }
.cit-table tbody tr:last-child td { border-bottom: 0; }
.cit-table tr.ended td { color: var(--vm-ink-faint); }
.cit-name { display: block; font-weight: 600; color: var(--vm-ink); white-space: normal; overflow-wrap: anywhere; }
.cit-hint { display: block; margin-top: 2px; font-size: 12px; color: var(--vm-ink-faint); }
.cit-actions { text-align: right; }
.cit-status { display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px; font-size: 12.5px; font-weight: 600; }
.cit-status.is-active { background: var(--vm-green-soft); color: var(--vm-green-ink); }
.cit-status.is-expired { background: var(--vm-amber-soft); color: var(--vm-amber-ink); }
.cit-status.is-revoked { background: var(--vm-surface-soft); color: var(--vm-ink-faint); }

.cit-form { display: grid; gap: 14px; }
.cit-field { display: grid; gap: 6px; }
.cit-field label { font-size: 13.5px; font-weight: 600; color: var(--vm-ink); }
.cit-opt { font-weight: 400; color: var(--vm-ink-faint); }
.cit-field input, .cit-field select { min-height: 42px; padding: 8px 11px; border: 1px solid var(--vm-line-2); border-radius: var(--vm-r); background: var(--vm-surface);
  color: var(--vm-ink); font: 16px var(--vm-font-sans); box-sizing: border-box; width: 100%; }
.cit-field input:focus-visible, .cit-field select:focus-visible, .cit-once-value:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; border-color: var(--vm-focus); }
.cit-field input[aria-invalid="true"] { border-color: var(--vm-red-ink); }
.cit-field-help { margin: 0; font-size: 12.5px; line-height: 1.45; color: var(--vm-ink-faint); }
.cit-field-err { margin: 0; font-size: 12.5px; line-height: 1.45; color: var(--vm-red-ink); }
.cit-form-err { margin: 0; padding: 9px 12px; border-radius: var(--vm-r); background: var(--vm-red-soft); color: var(--vm-red-ink); font-size: 13.5px; line-height: 1.45; }

.cit-once { display: grid; gap: 12px; }
.cit-once-warn { display: flex; align-items: flex-start; gap: 8px; margin: 0; padding: 9px 12px; border-radius: var(--vm-r); background: var(--vm-amber-soft);
  color: var(--vm-amber-ink); font-size: 13.5px; font-weight: 600; line-height: 1.45; }
.cit-once-warn svg { flex: 0 0 auto; margin-top: 2px; }
.cit-once-row { display: flex; gap: 8px; }
.cit-once-value { flex: 1 1 auto; min-width: 0; min-height: 42px; padding: 8px 11px; border: 1px solid var(--vm-line-2); border-radius: var(--vm-r);
  background: var(--vm-surface-soft); color: var(--vm-ink); font: 13.5px var(--vm-font-mono); box-sizing: border-box; }
.cit-once-help { margin: 0; font-size: 13.5px; line-height: 1.5; color: var(--vm-ink-soft); }
.cit-once-code { margin: 0; padding: 10px 12px; border-radius: var(--vm-r); background: var(--vm-surface-soft); color: var(--vm-ink); font-size: 12.5px;
  line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }

.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }

@media (max-width: 640px) {
  .cit { padding: 18px 16px 40px; }
  .cit-head-row { align-items: stretch; }
  .cit-head-row > .cit-btn { width: 100%; }
  .cit-table-wrap { border: 0; background: none; overflow: visible; }
  .cit-table thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  .cit-table, .cit-table tbody, .cit-table tr, .cit-table td { display: block; width: 100%; box-sizing: border-box; }
  .cit-table tr { margin-bottom: 10px; padding: 12px 14px; border: 1px solid var(--vm-line); border-radius: var(--vm-r); background: var(--vm-surface); }
  .cit-table td { display: flex; justify-content: space-between; gap: 12px; padding: 5px 0; border: 0; white-space: normal; }
  .cit-table td[data-label]::before { content: attr(data-label); flex: 0 0 auto; font-size: 12.5px; font-weight: 600; color: var(--vm-ink-faint); }
  .cit-table td[data-label="Name"] { display: block; padding-bottom: 8px; }
  .cit-table td[data-label="Name"]::before { content: none; }
  .cit-actions { padding-top: 8px !important; }
  .cit-actions .cit-btn { width: 100%; }
  .cit-actions:empty { display: none !important; }
  .cit-once-row { flex-direction: column; }
}
@media (prefers-reduced-motion: reduce) { .cit-btn { transition: none; } }
</style>
