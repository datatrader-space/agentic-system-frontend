<!-- Sign-in report (ADM-1451): every sign-in attempt with its result and the reason a failure was refused.
     GET /api/admin/login-attempts/. -->
<template>
  <section class="lr">
    <h2 class="admin-section-title">Sign-in report <span class="badge-period">Last {{ days }} days</span></h2>
    <div class="admin-toolbar users-toolbar lr-toolbar">
      <label><span>Search sign-ins</span><input v-model="search" type="search" name="signin-search" placeholder="Username, email or IP…" @input="debounced" /></label>
      <label><span>Period</span><select v-model.number="days" name="signin-days" @change="reset"><option :value="1">Last 24 hours</option><option :value="7">Last 7 days</option><option :value="30">Last 30 days</option><option :value="90">Last 90 days</option></select></label>
      <label><span>Result</span><select v-model="result" name="signin-result" @change="reset"><option value="all">All</option><option value="failed">Failed</option><option value="success">Successful</option></select></label>
      <label><span>Reason</span><select v-model="reason" name="signin-reason" @change="onReason"><option value="">Any reason</option><option v-for="(label, key) in reasons" :key="key" :value="key">{{ label }}</option></select></label>
    </div>
    <div v-if="summary" class="lr-summary">
      <span class="lr-chip ok">{{ summary.successful }} successful</span>
      <span class="lr-chip bad">{{ summary.failed }} failed</span>
      <button v-for="r in summary.by_reason" :key="r.reason" type="button" class="lr-chip reason" :class="{ on: reason === r.reason }" @click="pickReason(r.reason)">{{ r.label }}: {{ r.count }}</button>
    </div>
    <div v-if="loading" class="panel-loading">Loading...</div>
    <div v-else-if="error" class="admin-data-error" role="alert"><span>{{ error }}</span><button type="button" class="btn" @click="load">Retry sign-ins</button></div>
    <div v-else class="admin-table-scroll">
      <table class="admin-table lr-table">
        <thead><tr><th>Time</th><th>Typed</th><th>Account</th><th>Result</th><th>Reason</th><th>IP address</th><th>Device</th></tr></thead>
        <tbody>
          <tr v-if="!rows.length"><td colspan="7" class="admin-muted">No sign-in attempts match these filters.</td></tr>
          <tr v-for="a in rows" :key="a.id">
            <td>{{ fmt(a.created_at) }}</td>
            <td>{{ a.identifier }}</td>
            <td>{{ a.username || '—' }}</td>
            <td><span class="lr-chip" :class="a.success ? 'ok' : 'bad'">{{ a.success ? 'Success' : 'Failed' }}</span></td>
            <td>{{ a.reason_label || '—' }}</td>
            <td>{{ a.ip_address || '—' }}</td>
            <td class="lr-ua" :title="a.user_agent">{{ a.user_agent || '—' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="!loading && !error && total" class="admin-pagination">
      <span>{{ offset + 1 }}–{{ Math.min(offset + limit, total) }} of {{ total }} attempts</span>
      <div class="user-page-actions"><button type="button" class="btn" :disabled="offset <= 0" aria-label="Previous sign-in page" @click="page(-1)">Previous</button><button type="button" class="btn" :disabled="offset + limit >= total" aria-label="Next sign-in page" @click="page(1)">Next</button></div>
    </div>
  </section>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import api from '../../services/api'

const days = ref(7), result = ref('all'), reason = ref(''), search = ref(''), offset = ref(0), limit = 50
const rows = ref([]), total = ref(0), summary = ref(null), loading = ref(false), error = ref('')
const reasons = ref({
  wrong_password: 'Wrong password', not_found: 'No such account', account_disabled: 'Account disabled',
  account_locked: 'Locked out after too many failures', email_not_verified: 'Email not verified',
  sso_required: "Must sign in with the organization's single sign-on", '2fa_failed': 'Wrong two-factor code',
  csrf_failed: 'Browser security check failed (CSRF)',
})
let timer, request = 0, disposed = false
onBeforeUnmount(() => { disposed = true; clearTimeout(timer); request++ })

async function load() {
  if (disposed) return
  const mine = ++request
  loading.value = true; error.value = ''
  try {
    const params = { days: days.value, result: result.value, limit, offset: offset.value }
    if (reason.value) params.reason = reason.value
    if (search.value.trim()) params.search = search.value.trim()
    const { data } = await api.get('/admin/login-attempts/', { params, noCache: true })
    if (mine !== request) return
    rows.value = data.attempts || []
    total.value = data.total || 0
    summary.value = data.summary || null
    if (data.reasons) reasons.value = data.reasons
  } catch { if (mine === request) error.value = 'Could not load the sign-in report. Try again in a moment.' }
  finally { if (mine === request) loading.value = false }
}
function reset() { clearTimeout(timer); offset.value = 0; load() }
function debounced() { clearTimeout(timer); timer = setTimeout(reset, 300) }
function onReason() { if (reason.value) result.value = 'failed'; reset() }
function pickReason(r) { reason.value = reason.value === r ? '' : r; onReason() }
function page(step) { offset.value = Math.max(0, offset.value + step * limit); load() }
function showFor(username) { search.value = username; reason.value = ''; result.value = 'all'; reset() }
function fmt(d) { return d ? new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '' }

defineExpose({ showFor, load })
onMounted(load)
</script>

<style scoped>
.lr-summary { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 12px; }
.lr-chip { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 11px; font-weight: 600; border: 1px solid transparent; background: var(--admin-soft, rgba(127,127,127,.08)); color: inherit; }
.lr-chip.ok { color: var(--vm-green-ink); background: color-mix(in srgb, var(--vm-green-ink) 12%, transparent); }
.lr-chip.bad { color: var(--vm-red-ink); background: color-mix(in srgb, var(--vm-red-ink) 12%, transparent); }
.lr-chip.reason { cursor: pointer; border-color: var(--admin-line, var(--border)); }
.lr-chip.reason.on { border-color: var(--vm-red-ink); color: var(--vm-red-ink); }
.lr-ua { min-width: 220px; max-width: 360px; overflow-wrap: anywhere; font-size: 11px; }
.badge-period { background: rgba(139, 92, 246, 0.1); color: var(--vm-link); padding: 0.2rem 0.6rem; border-radius: 6px; font-size: 0.75rem; font-weight: 600; }
</style>
