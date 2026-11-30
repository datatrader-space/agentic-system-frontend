<!--
  Every OpenRouter usage, traced (backend ADM-1396, GET .../usage/report/ + the billing charges API): for the last 30
  UTC days, what OpenRouter charged (per key, day, model and the country the requests came from) against what AADML
  recorded, charged the people who used it, and earned. Then every charge itself: who, when, what, OpenRouter's cost,
  what they paid; all of them reachable (Load more) and exportable as CSV.

  "Not accounted for" = OpenRouter's cost on AADML's own key minus what AADML recorded: calls made with the key outside
  production (a developer machine, a script) or never recorded. It is shown as it is, never netted away.
-->
<template>
  <div class="oru">
    <form class="orm-card admin-surface oru-range" aria-labelledby="oru-range-title" data-test="oru-range" @submit.prevent="load">
      <h2 id="oru-range-title" class="oru-range-title">Days to show</h2>
      <div class="oru-presets" role="group" aria-label="Quick choices">
        <button v-for="p in PRESETS" :key="p.id" class="btn oru-preset" type="button" :aria-pressed="preset === p.id"
                :data-test="`oru-preset-${p.id}`" @click="pickPreset(p.id)">{{ p.label }}</button>
      </div>
      <div class="oru-row">
        <div><label class="orm-label" for="oru-from-day">From</label>
          <input id="oru-from-day" v-model="range.from" class="orm-input" type="date" :min="minDay" :max="range.to || todayUtc" required data-test="oru-from-day" @input="preset = ''"></div>
        <div><label class="orm-label" for="oru-to-day">To (included)</label>
          <input id="oru-to-day" v-model="range.to" class="orm-input" type="date" :min="range.from || minDay" :max="todayUtc" required data-test="oru-to-day" @input="preset = ''"></div>
        <div class="oru-range-go"><button class="btn btn-primary" type="submit" :disabled="loading || !!rangeProblem" data-test="oru-show">
          <RefreshCw :size="15" aria-hidden="true" />{{ loading ? 'Loading…' : 'Show' }}</button></div>
      </div>
      <p class="orm-help">UTC days, up to {{ MAX_DAYS }} at a time (OpenRouter's limit).</p>
      <p v-if="rangeProblem" class="orm-state is-bad" role="alert" data-test="oru-range-problem">{{ rangeProblem }}</p>
    </form>

    <div v-if="loading && !report" class="orm-skeleton" role="status" aria-label="Loading the usage"></div>
    <p v-else-if="error" class="orm-state is-bad orm-card admin-surface" role="alert"><TriangleAlert :size="15" aria-hidden="true" />{{ error }}</p>

    <template v-else-if="report">
      <section class="orm-card admin-surface" aria-labelledby="oru-cards-title" data-test="oru-cards">
        <div class="orm-card-head">
          <div>
            <h2 id="oru-cards-title">OpenRouter usage, {{ longDay(report.first_day) }} to {{ longDay(report.last_day) }}</h2>
            <p class="orm-help">{{ report.days }} UTC {{ report.days === 1 ? 'day' : 'days' }}, from OpenRouter's own records and AADML's charges.</p>
          </div>
        </div>
        <p v-if="report.truncated" class="orm-note" role="note">OpenRouter cut part of its answer; choose fewer days to see everything.</p>
        <div class="oru-cards">
          <div class="oru-kpi" data-test="oru-kpi-openrouter">
            <span>OpenRouter charged</span><strong>{{ money(t.openrouter_account_usd) }}</strong>
            <small>AADML's key {{ money(t.openrouter_aadml_key_usd) }} · other keys {{ money(t.openrouter_other_keys_usd) }}</small>
          </div>
          <div class="oru-kpi" data-test="oru-kpi-recorded">
            <span>AADML recorded</span><strong>{{ money(t.recorded_usd) }}</strong>
            <small>OpenRouter calls AADML logged</small>
          </div>
          <div class="oru-kpi" data-test="oru-kpi-charged">
            <span>Charged to people</span><strong>{{ money(t.charged_usd) }}</strong>
            <small>{{ t.charges.toLocaleString() }} charges · {{ t.people_charged }} {{ t.people_charged === 1 ? 'person' : 'people' }} · OpenRouter cost {{ money(t.billed_cost_usd) }}</small>
          </div>
          <div class="oru-kpi is-good" data-test="oru-kpi-earned">
            <span>Earned</span><strong>{{ money(t.earned_usd) }}</strong>
            <small>Charged less OpenRouter's cost{{ t.margin_pct != null ? ` · ${t.margin_pct}% on cost` : '' }}</small>
          </div>
          <div class="oru-kpi" :class="{ 'is-warn': Number(t.unaccounted_usd) >= 0.5 }" data-test="oru-kpi-unaccounted">
            <span><TriangleAlert v-if="Number(t.unaccounted_usd) >= 0.5" :size="14" aria-hidden="true" />Not accounted for</span>
            <strong>{{ money(t.unaccounted_usd) }}</strong>
            <small>OpenRouter charged the account, AADML has no record: developer keys, or AADML's key used outside production. See Where, below.</small>
          </div>
          <div class="oru-kpi" data-test="oru-kpi-not-billed">
            <span>Recorded, not charged</span><strong>{{ money(t.recorded_not_billed_usd) }}</strong>
            <small>Calls with no person to charge, or not charged (a failed render)</small>
          </div>
        </div>
      </section>

      <section class="orm-card admin-surface" aria-labelledby="oru-days-title" data-test="oru-days">
        <h2 id="oru-days-title">Per day</h2>
        <p class="orm-help">What OpenRouter charged the whole account, what AADML recorded, and what people were charged. A gap between the first two is usage AADML did not see.</p>
        <OpenRouterUsageChart :rows="report.daily" :series="DAY_SERIES"
                              :label="`Per day over ${report.days} days: OpenRouter charged ${money(t.openrouter_account_usd)}, AADML recorded ${money(t.recorded_usd)}, people were charged ${money(t.charged_usd)}. The table below has every day.`" />
        <h3 class="oru-sub">Earned per day</h3>
        <OpenRouterUsageChart :rows="report.daily" :series="EARN_SERIES" kind="bars"
                              :label="`Earned per day: ${money(t.earned_usd)} over ${report.days} days. The table below has every day.`" />
        <details class="oru-table-wrap">
          <summary>Every day as a table</summary>
          <div class="oru-scroll">
            <table class="oru-table">
              <thead><tr><th scope="col">Day</th><th scope="col">OpenRouter, AADML's key</th><th scope="col">OpenRouter, other keys</th><th scope="col">AADML recorded</th><th scope="col">Charged</th><th scope="col">OpenRouter cost of the charges</th><th scope="col">Earned</th><th scope="col">Not accounted for</th></tr></thead>
              <tbody><tr v-for="d in [...report.daily].reverse()" :key="d.date"><th scope="row">{{ longDay(d.date) }}</th><td>{{ money(d.openrouter_aadml_key_usd, true) }}</td><td>{{ money(d.openrouter_other_keys_usd, true) }}</td><td>{{ money(d.recorded_usd, true) }}</td><td>{{ money(d.charged_usd, true) }}</td><td>{{ money(d.billed_cost_usd, true) }}</td><td>{{ money(d.earned_usd, true) }}</td><td :class="{ 'is-bad': Number(d.unaccounted_usd) >= 0.5 }">{{ money(d.unaccounted_usd, true) }}</td></tr></tbody>
            </table>
          </div>
        </details>
      </section>

      <section class="orm-card admin-surface" aria-labelledby="oru-where-title" data-test="oru-where">
        <h2 id="oru-where-title">Where: each key and where its requests came from</h2>
        <p class="orm-help">Every key on the account, from OpenRouter's records. AADML's production runs in the US; another country on AADML's key is a call made outside production.</p>
        <div class="oru-scroll">
          <table class="oru-table" data-test="oru-keys">
            <thead><tr><th scope="col">Key</th><th scope="col">Cost</th><th scope="col">Requests</th><th scope="col">From</th></tr></thead>
            <tbody>
              <tr v-for="k in report.keys" :key="k.hash">
                <th scope="row"><strong>{{ k.name }}</strong> <span class="orm-mono orm-muted">{{ k.label }}</span>
                  <span v-if="k.in_use_by_aadml" class="orm-badge is-info">AADML's key</span><span v-if="k.disabled" class="orm-badge is-off">Disabled</span>
                  <span v-if="k.deleted" class="orm-badge is-off">Deleted key</span><span v-if="k.shared_name" class="orm-badge is-off">Name used by more than one key</span></th>
                <td>{{ money(k.cost_usd, true) }}</td><td>{{ k.requests.toLocaleString() }}</td>
                <td class="oru-wrap">{{ k.countries.length ? k.countries.map((c) => `${c.country} ${money(c.cost_usd, true)} (${c.requests.toLocaleString()})`).join(' · ') : (Number(k.cost_usd) ? 'Not known' : 'Not used') }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="orm-card admin-surface" aria-labelledby="oru-models-title" data-test="oru-models">
        <h2 id="oru-models-title">By model</h2>
        <p class="orm-help">Every model OpenRouter charged for (all keys) or AADML recorded, largest first. A negative "Not accounted for" means AADML recorded more for that model than OpenRouter charged.</p>
        <div class="oru-scroll">
          <table class="oru-table">
            <thead><tr><th scope="col">Model</th><th scope="col">OpenRouter (all keys)</th><th scope="col">AADML recorded</th><th scope="col">Charged</th><th scope="col">Earned</th><th scope="col">Not accounted for</th></tr></thead>
            <tbody>
              <tr v-for="m in report.models" :key="m.model">
                <th scope="row" class="orm-mono">{{ m.model }}</th><td>{{ money(m.openrouter_usd, true) }} <span class="orm-muted">({{ m.openrouter_requests.toLocaleString() }})</span></td>
                <td>{{ money(m.recorded_usd, true) }}</td><td>{{ money(m.charged_usd, true) }} <span class="orm-muted">({{ m.charges.toLocaleString() }})</span></td>
                <td>{{ money(m.earned_usd, true) }}</td><td :class="{ 'is-bad': Number(m.unaccounted_usd) >= 0.5 }">{{ money(m.unaccounted_usd, true) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="orm-card admin-surface" aria-labelledby="oru-people-title" data-test="oru-people">
        <h2 id="oru-people-title">Who: what each person was charged</h2>
        <p v-if="peopleError" class="orm-state is-bad" role="alert">{{ peopleError }}</p>
        <p v-else-if="people && !people.groups.length" class="orm-help">Nobody was charged for OpenRouter in these days.</p>
        <div v-else-if="people" class="oru-scroll">
          <table class="oru-table">
            <thead><tr><th scope="col">Person</th><th scope="col">Charges</th><th scope="col">OpenRouter cost</th><th scope="col">Charged</th><th scope="col">Earned</th></tr></thead>
            <tbody>
              <tr v-for="g in people.groups" :key="g.key.wallet__user_id ?? 'none'">
                <th scope="row">{{ g.key.wallet__user__email || g.key.wallet__user__username || '(deleted account)' }}</th>
                <td>{{ g.count.toLocaleString() }}</td><td>{{ money(g.cost_usd, true) }}</td><td>{{ money(g.charged_usd, true) }}</td><td>{{ money(g.margin_usd, true) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="orm-card admin-surface" aria-labelledby="oru-charges-title" data-test="oru-charges">
        <div class="orm-card-head">
          <div>
            <h2 id="oru-charges-title">Every charge</h2>
            <p class="orm-help">Each OpenRouter charge, newest first: who, when, what, OpenRouter's cost and what they paid.</p>
          </div>
          <button class="btn" type="button" :disabled="exporting" data-test="oru-csv" @click="exportCsv"><Download :size="15" aria-hidden="true" />{{ exporting ? 'Preparing…' : 'Download CSV' }}</button>
        </div>
        <p v-if="chargesError" class="orm-state is-bad" role="alert">{{ chargesError }}</p>
        <div v-if="charges.length" class="oru-scroll">
          <table class="oru-table" data-test="oru-charge-rows">
            <thead><tr><th scope="col">When</th><th scope="col">Person</th><th scope="col">What</th><th scope="col">Model</th><th scope="col">OpenRouter cost</th><th scope="col">Charged</th><th scope="col">Earned</th></tr></thead>
            <tbody>
              <tr v-for="c in charges" :key="c.id">
                <td>{{ when(c.created_at) }}</td><td>{{ c.email || c.username }}</td><td class="oru-wrap">{{ c.description }}</td>
                <td class="orm-mono">{{ c.model || '—' }}<div class="orm-muted">{{ c.provider || 'openrouter (by its cost row)' }}</div></td>
                <td>{{ c.provider_cost_usd != null ? money(c.provider_cost_usd, true) : '—' }}</td><td>{{ money(-Number(c.amount_usd), true) }}</td>
                <td>{{ c.provider_cost_usd != null ? money(-Number(c.amount_usd) - Number(c.provider_cost_usd), true) : '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else-if="!chargesLoading && !chargesError" class="orm-help">No OpenRouter charges in these days.</p>
        <div class="orm-actions">
          <button v-if="chargesNext" class="btn" type="button" :disabled="chargesLoading" data-test="oru-more" @click="loadCharges(true)">{{ chargesLoading ? 'Loading…' : 'Load more' }}</button>
          <span class="orm-muted oru-count">{{ charges.length.toLocaleString() }} of {{ t.charges.toLocaleString() }} shown</span>
        </div>
      </section>
    </template>

    <section class="orm-card admin-surface" aria-labelledby="oru-query-title" data-test="oru-query">
      <h2 id="oru-query-title">Ask OpenRouter's analytics</h2>
      <p class="orm-help">Pick what to measure and how to split it. OpenRouter answers from its own records.</p>
      <div v-if="!meta" class="orm-actions"><button class="btn" type="button" :disabled="metaLoading" @click="loadMeta">{{ metaLoading ? 'Loading…' : 'Show the analytics' }}</button></div>
      <p v-if="metaError" class="orm-state is-bad" role="alert">{{ metaError }}</p>
      <form v-if="meta" class="oru-query" @submit.prevent="runQuery">
        <fieldset class="oru-box">
          <legend class="orm-label">Measure</legend>
          <label v-for="m in meta.metrics" :key="m.name" class="oru-check"><input v-model="q.metrics" type="checkbox" :value="m.name"><span>{{ m.display_label || m.name }}</span></label>
        </fieldset>
        <fieldset class="oru-box">
          <legend class="orm-label">Split by</legend>
          <label v-for="d in meta.dimensions" :key="d.name" class="oru-check"><input v-model="q.dimensions" type="checkbox" :value="d.name"><span>{{ d.display_label || d.name }}</span></label>
        </fieldset>
        <div class="oru-row">
          <div><label class="orm-label" for="oru-gran">Per</label>
            <select id="oru-gran" v-model="q.granularity" class="orm-input"><option value="">The whole range</option><option v-for="g in meta.granularities" :key="g.name" :value="g.name">{{ g.display_label || g.name }}</option></select></div>
          <div><label class="orm-label" for="oru-from">From</label><input id="oru-from" v-model="q.from" class="orm-input" type="date" required></div>
          <div><label class="orm-label" for="oru-to">To (included)</label><input id="oru-to" v-model="q.to" class="orm-input" type="date" required></div>
        </div>
        <div class="orm-actions"><button class="btn btn-primary" type="submit" :disabled="!q.metrics.length || querying">{{ querying ? 'Asking OpenRouter…' : 'Show' }}</button></div>
      </form>
      <p v-if="queryError" class="orm-state is-bad" role="alert">{{ queryError }}</p>
      <template v-if="result">
        <p v-if="result.metadata?.truncated" class="orm-note" role="note">OpenRouter cut this answer at {{ result.rows.length }} rows. Narrow the range or split by less to see everything.</p>
        <p v-if="!result.rows.length" class="orm-help">OpenRouter has nothing for this.</p>
        <div v-else class="oru-scroll">
          <table class="oru-table" data-test="oru-result">
            <thead><tr><th v-for="c in result.columns" :key="c" scope="col">{{ c }}</th></tr></thead>
            <tbody><tr v-for="(r, i) in result.rows" :key="i"><td v-for="c in result.columns" :key="c">{{ cell(r[c]) }}</td></tr></tbody>
          </table>
        </div>
      </template>
    </section>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { Download, RefreshCw, TriangleAlert } from 'lucide-vue-next'
import api from '../../services/api'
import { notify } from '../../composables/useNotify'
import OpenRouterUsageChart from './OpenRouterUsageChart.vue'
import { call, errorText } from './openRouterOps'

const DAY_SERIES = [
  { key: 'openrouter_usd', label: 'OpenRouter charged (whole account)', slot: 1 },
  { key: 'recorded_usd', label: 'AADML recorded', slot: 2, dash: 'dash' },
  { key: 'charged_usd', label: 'Charged to people', slot: 3, dash: 'dot' },
]
const EARN_SERIES = [{ key: 'earned_usd', label: 'Earned', slot: 3 }]
const FAMILY = { provider_family: 'openrouter' }
const MAX_DAYS = 366
const DAY_MS = 86400000
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10)
const todayUtc = utcDay(Date.now())
const minDay = utcDay(Date.now() - (MAX_DAYS - 1) * DAY_MS)
function presetRange(id) {
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth()
  const back = (n) => ({ from: utcDay(Date.now() - (n - 1) * DAY_MS), to: todayUtc })
  if (id === 'month') return { from: utcDay(Date.UTC(y, m, 1)), to: todayUtc }
  if (id === 'last-month') return { from: utcDay(Date.UTC(y, m - 1, 1)), to: utcDay(Date.UTC(y, m, 0)) }
  return back(Number(id) || 30)
}
const PRESETS = [
  { id: '7', label: 'Last 7 days' }, { id: '30', label: 'Last 30 days' }, { id: 'month', label: 'This month' },
  { id: 'last-month', label: 'Last month' }, { id: '90', label: 'Last 90 days' }, { id: '365', label: 'Last 12 months' },
]
const preset = ref('30')
const range = reactive(presetRange('30'))
const rangeProblem = computed(() => {
  if (!range.from || !range.to) return 'Choose both days.'
  if (range.from > range.to) return 'The first day must be on or before the last day.'
  if (range.to > todayUtc) return 'The last day cannot be after today (UTC).'
  if ((Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / DAY_MS + 1 > MAX_DAYS) return `At most ${MAX_DAYS} days at a time.`
  return ''
})
function pickPreset(id) {
  preset.value = id
  Object.assign(range, presetRange(id))
  load()
}

const loading = ref(false)
const error = ref('')
const report = ref(null)
const t = computed(() => report.value?.totals || {})
const people = ref(null)
const peopleError = ref('')
const charges = ref([])
const chargesNext = ref(null)
const chargesLoading = ref(false)
const chargesError = ref('')
const exporting = ref(false)

const meta = ref(null)
const metaLoading = ref(false)
const metaError = ref('')
const isoDay = (d) => d.toISOString().slice(0, 10)
const q = reactive({ metrics: [], dimensions: [], granularity: '', from: isoDay(new Date(Date.now() - 6 * 86400000)), to: isoDay(new Date()) })
const querying = ref(false)
const queryError = ref('')
const result = ref(null)

function money(v, exact = false) {
  const n = Number(v || 0)
  const a = Math.abs(n)
  return `${n < 0 ? '-' : ''}$${!exact && a >= 100 ? a.toFixed(0) : a.toFixed(2)}`
}
const longDay = (d) => new Date(`${d}T00:00:00`).toLocaleDateString()
const when = (v) => new Date(v).toLocaleString()
const cell = (v) => (v && typeof v === 'object' ? JSON.stringify(v) : v ?? '')
const span = () => ({ ...FAMILY, date_from: report.value.first_day, date_to: report.value.last_day })

async function loadCharges(more = false) {
  chargesLoading.value = true
  chargesError.value = ''
  try {
    const params = { ...span(), ...(more && chargesNext.value ? { before: chargesNext.value } : {}) }
    const { data } = await api.billingAdminCharges(params)
    charges.value = more ? [...charges.value, ...(data.charges || [])] : (data.charges || [])
    chargesNext.value = data.next_before || null
  } catch (e) {
    chargesError.value = errorText(e, 'The charges could not be read. Try again.')
  } finally {
    chargesLoading.value = false
  }
}

async function loadPeople() {
  peopleError.value = ''
  try {
    people.value = (await api.billingAdminSpendSummary({ ...span(), group_by: 'user' })).data
  } catch (e) {
    peopleError.value = errorText(e, 'The people could not be read. Try again.')
  }
}

async function load() {
  if (rangeProblem.value) return
  loading.value = true
  error.value = ''
  charges.value = []
  chargesNext.value = null
  try {
    report.value = (await api.openRouterManagementUsageReport({ from: range.from, to: range.to })).data
    await Promise.all([loadPeople(), loadCharges(false)])
  } catch (e) {
    error.value = errorText(e, 'The usage could not be read. Try again.')
  } finally {
    loading.value = false
  }
}

async function exportCsv() {
  exporting.value = true
  try {
    const { data } = await api.billingAdminChargesCsv(span())
    const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `openrouter-charges-${report.value.first_day}-to-${report.value.last_day}.csv`
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) {
    notify.error(errorText(e, 'The CSV could not be made. Try again.'))
  } finally {
    exporting.value = false
  }
}

async function loadMeta() {
  metaLoading.value = true
  metaError.value = ''
  try {
    meta.value = (await call('usage.meta'))?.data || { metrics: [], dimensions: [], granularities: [] }
  } catch (e) {
    metaError.value = errorText(e, 'The analytics could not be read. Try again.')
  } finally {
    metaLoading.value = false
  }
}

async function runQuery() {
  querying.value = true
  queryError.value = ''
  result.value = null
  try {
    const end = new Date(`${q.to}T00:00:00Z`)
    end.setUTCDate(end.getUTCDate() + 1)
    const body = { metrics: q.metrics, time_range: { start: `${q.from}T00:00:00Z`, end: end.toISOString().replace('.000Z', 'Z') } }
    if (q.dimensions.length) body.dimensions = q.dimensions
    if (q.granularity) body.granularity = q.granularity
    const data = (await call('usage.query', { body }))?.data || {}
    const rows = data.data || []
    result.value = { rows, metadata: data.metadata, columns: [...new Set(rows.flatMap((r) => Object.keys(r)))] }
  } catch (e) {
    queryError.value = errorText(e, 'OpenRouter did not answer the question. Try again.')
  } finally {
    querying.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.oru-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px; margin-top: 14px; }
.oru-kpi { display: grid; gap: 4px; padding: 12px 14px; border: 1px solid #e2e8f0; border-radius: 10px; background: #fff; min-width: 0; }
.oru-kpi > span { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: #64748b; }
.oru-kpi strong { font-size: 22px; color: #0f172a; }
.oru-kpi small { font-size: 12px; line-height: 1.5; color: #64748b; overflow-wrap: anywhere; }
.oru-kpi.is-good strong { color: #047857; }
.oru-kpi.is-warn { border-color: #fde68a; background: #fffbeb; }
.oru-kpi.is-warn > span, .oru-kpi.is-warn strong { color: #92400e; }
.oru-sub { margin: 18px 0 0; font-size: 14px; }
.oru-range { padding-bottom: 12px; }
.oru-range-title { font-size: 15px; margin: 0 0 10px; }
.oru-presets { display: flex; flex-wrap: wrap; gap: 8px; }
.oru-preset { min-height: 44px; }
.oru-preset[aria-pressed="true"] { border-color: #2563eb; color: #1d4ed8; background: #eff6ff; }
.oru-range-go { display: flex; align-items: flex-end; }
.oru-range-go .btn { min-height: 44px; }
.oru-table-wrap { margin-top: 12px; }
.oru-table-wrap summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; font-size: 13px; color: #1d4ed8; }
.oru-scroll { overflow-x: auto; margin-top: 8px; }
.oru-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.oru-table th, .oru-table td { padding: 6px 10px; border-bottom: 1px solid #f1f5f9; text-align: left; white-space: nowrap; vertical-align: top; }
.oru-table thead th { color: #64748b; font-weight: 600; }
.oru-table tbody th { font-weight: 500; }
.oru-table .oru-wrap { white-space: normal; min-width: 180px; }
.oru-table .is-bad { color: #b91c1c; font-weight: 600; }
.oru-table .orm-badge { margin-left: 6px; }
.oru-count { align-self: center; font-size: 13px; }
.oru-box { border: 1px solid #e2e8f0; border-radius: 10px; padding: 8px 12px; margin: 12px 0 0; max-height: 220px; overflow-y: auto; display: flex; flex-wrap: wrap; gap: 0 16px; }
.oru-check { display: flex; align-items: center; gap: 8px; min-height: 44px; font-size: 13px; color: #334155; cursor: pointer; }
.oru-check input { width: 18px; height: 18px; accent-color: #2563eb; }
.oru-row { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; margin-top: 10px; }
</style>
