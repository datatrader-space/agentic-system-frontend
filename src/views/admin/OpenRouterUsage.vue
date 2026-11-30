<!--
  Usage of the OpenRouter account (backend ADM-1396, phase 2): what OpenRouter charged per day for the last 30 days
  (GET /activity) beside what AADML itself recorded for its OpenRouter calls (LLMRequestLog), the same per model, and
  a free query over OpenRouter's analytics (POST /analytics/query).

  Chart rules (dataviz skill): one axis (both are US dollars), two series in fixed order (OpenRouter blue, AADML
  orange, validated light and dark), the AADML line also dashed so the two are never told apart by color alone, a
  legend, a crosshair with one tooltip for both, and the same numbers in a table.
-->
<template>
  <div class="oru">
    <section class="orm-card admin-surface" aria-labelledby="oru-days-title" data-test="oru-days">
      <div class="orm-card-head">
        <div>
          <h2 id="oru-days-title">Cost per day, last 30 days</h2>
          <p class="orm-help">What OpenRouter charged the account, beside what AADML recorded for its own OpenRouter calls. A gap means calls AADML did not record, or calls made with keys AADML does not use.</p>
        </div>
        <button class="btn" type="button" :disabled="loading" @click="load"><RefreshCw :size="15" aria-hidden="true" />Reload</button>
      </div>
      <div v-if="loading && !days.length" class="orm-skeleton" role="status" aria-label="Loading the usage"></div>
      <p v-else-if="error" class="orm-state is-bad" role="alert"><TriangleAlert :size="15" aria-hidden="true" />{{ error }}</p>
      <template v-else-if="days.length">
        <dl class="orm-facts">
          <div><dt>OpenRouter charged</dt><dd><strong>{{ money(totals.openrouter) }}</strong></dd></div>
          <div><dt>AADML recorded</dt><dd><strong>{{ money(totals.aadml) }}</strong></dd></div>
          <div><dt>Requests (OpenRouter)</dt><dd>{{ totals.requests.toLocaleString() }}</dd></div>
        </dl>
        <ul class="oru-legend" aria-label="Legend">
          <li><span class="oru-swatch is-or" aria-hidden="true"></span>OpenRouter charged</li>
          <li><span class="oru-swatch is-aadml" aria-hidden="true"></span>AADML recorded (dashed)</li>
        </ul>
        <div :ref="setPlot" class="oru-plot" @pointermove="hover" @pointerleave="hoverIndex = -1">
          <svg :viewBox="`0 0 ${W} ${H}`" :width="W" :height="H" role="img" :aria-label="`Cost per day: OpenRouter charged ${money(totals.openrouter)} and AADML recorded ${money(totals.aadml)} over ${days.length} days. The table below has every day.`">
            <line v-for="t in ticks" :key="t" class="oru-grid" :x1="PAD_L" :x2="W - PAD_R" :y1="y(t)" :y2="y(t)" />
            <text v-for="t in ticks" :key="`l${t}`" class="oru-axis" :x="PAD_L - 6" :y="y(t) + 4" text-anchor="end">{{ money(t) }}</text>
            <text v-for="i in xLabels" :key="`x${i}`" class="oru-axis" :x="x(i)" :y="H - 6" text-anchor="middle">{{ shortDay(days[i].date) }}</text>
            <polyline class="oru-line is-or" :points="points('openrouter')" />
            <polyline class="oru-line is-aadml" :points="points('aadml')" />
            <template v-if="hoverIndex >= 0">
              <line class="oru-cross" :x1="x(hoverIndex)" :x2="x(hoverIndex)" :y1="PAD_T" :y2="H - PAD_B" />
              <circle class="oru-dot is-or" :cx="x(hoverIndex)" :cy="y(days[hoverIndex].openrouter)" r="4" />
              <circle class="oru-dot is-aadml" :cx="x(hoverIndex)" :cy="y(days[hoverIndex].aadml)" r="4" />
            </template>
          </svg>
          <div v-if="hoverIndex >= 0" class="oru-tip" :style="tipStyle" role="status">
            <div class="oru-tip-day">{{ longDay(days[hoverIndex].date) }}</div>
            <div><strong>{{ money(days[hoverIndex].openrouter) }}</strong> OpenRouter charged</div>
            <div><strong>{{ money(days[hoverIndex].aadml) }}</strong> AADML recorded</div>
          </div>
        </div>
        <details class="oru-table-wrap">
          <summary>Every day as a table</summary>
          <div class="oru-scroll">
            <table class="oru-table">
              <thead><tr><th scope="col">Day</th><th scope="col">OpenRouter charged</th><th scope="col">AADML recorded</th><th scope="col">Requests</th></tr></thead>
              <tbody><tr v-for="d in days" :key="d.date"><th scope="row">{{ longDay(d.date) }}</th><td>{{ money(d.openrouter) }}</td><td>{{ money(d.aadml) }}</td><td>{{ d.requests.toLocaleString() }}</td></tr></tbody>
            </table>
          </div>
        </details>
      </template>
      <p v-else class="orm-help">No usage in the last 30 days.</p>
    </section>

    <section v-if="models.length" class="orm-card admin-surface" aria-labelledby="oru-models-title" data-test="oru-models">
      <h2 id="oru-models-title">Cost per model, last 30 days</h2>
      <p class="orm-help">Every model the account used, most expensive first.</p>
      <div class="oru-scroll">
        <table class="oru-table">
          <thead><tr><th scope="col">Model</th><th scope="col">Provider</th><th scope="col">Cost</th><th scope="col">Requests</th><th scope="col">Tokens in / out</th></tr></thead>
          <tbody>
            <tr v-for="m in models" :key="`${m.model}|${m.provider}`"><th scope="row" class="orm-mono">{{ m.model }}</th><td>{{ m.provider }}</td><td>{{ money(m.cost) }}</td><td>{{ m.requests.toLocaleString() }}</td><td>{{ m.prompt.toLocaleString() }} / {{ m.completion.toLocaleString() }}</td></tr>
          </tbody>
        </table>
      </div>
    </section>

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
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { RefreshCw, TriangleAlert } from 'lucide-vue-next'
import api from '../../services/api'
import { call, errorText } from './openRouterOps'

// The chart is drawn at the width it is shown at (measured), so its text is never stretched.
const W = ref(720)
const H = 240
const PAD_L = 56
const PAD_R = 12
const PAD_T = 12
const PAD_B = 26

const loading = ref(false)
const error = ref('')
const days = ref([])
const models = ref([])
const plot = ref(null)
const hoverIndex = ref(-1)
const tipStyle = ref({})

const meta = ref(null)
const metaLoading = ref(false)
const metaError = ref('')
const isoDay = (d) => d.toISOString().slice(0, 10)
const q = reactive({ metrics: [], dimensions: [], granularity: '', from: isoDay(new Date(Date.now() - 6 * 86400000)), to: isoDay(new Date()) })
const querying = ref(false)
const queryError = ref('')
const result = ref(null)

function money(v) {
  const n = Number(v || 0)
  const abs = Math.abs(n)
  return `${n < 0 ? '-' : ''}$${abs >= 100 ? abs.toFixed(0) : abs.toFixed(2)}`
}
const shortDay = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const longDay = (d) => new Date(`${d}T00:00:00`).toLocaleDateString()
const cell = (v) => (v && typeof v === 'object' ? JSON.stringify(v) : v ?? '')

const totals = computed(() => days.value.reduce((t, d) => ({ openrouter: t.openrouter + d.openrouter, aadml: t.aadml + d.aadml,
  requests: t.requests + d.requests }), { openrouter: 0, aadml: 0, requests: 0 }))
const top = computed(() => {
  const m = Math.max(0, ...days.value.map((d) => Math.max(d.openrouter, d.aadml)))
  if (m <= 0) return 1
  const step = 10 ** Math.floor(Math.log10(m))
  return Math.ceil(m / step) * step
})
const ticks = computed(() => [0, top.value / 2, top.value])
const xLabels = computed(() => {
  const n = days.value.length
  if (n <= 1) return n ? [0] : []
  return [...new Set([0, Math.floor((n - 1) / 2), n - 1])]
})
const x = (i) => PAD_L + (days.value.length <= 1 ? 0 : (i / (days.value.length - 1)) * (W.value - PAD_L - PAD_R))
const y = (v) => H - PAD_B - (Number(v) / top.value) * (H - PAD_T - PAD_B)
const points = (key) => days.value.map((d, i) => `${x(i)},${y(d[key])}`).join(' ')

function hover(e) {
  const box = plot.value?.getBoundingClientRect()
  if (!box || !days.value.length) return
  const px = e.clientX - box.left
  const span = (W.value - PAD_L - PAD_R) / Math.max(1, days.value.length - 1)
  hoverIndex.value = Math.min(days.value.length - 1, Math.max(0, Math.round((px - PAD_L) / span)))
  const left = x(hoverIndex.value)
  tipStyle.value = left > box.width / 2 ? { right: `${box.width - left + 10}px` } : { left: `${left + 10}px` }
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [activity, aadml] = await Promise.all([call('usage.activity'), api.openRouterManagementAadmlUsage()])
    const byDay = new Map()
    const byModel = new Map()
    const dayOf = (k) => {
      if (!byDay.has(k)) byDay.set(k, { date: k, openrouter: 0, aadml: 0, requests: 0 })
      return byDay.get(k)
    }
    for (const r of activity?.data || []) {
      const d = dayOf(String(r.date).slice(0, 10))
      d.openrouter += Number(r.usage || 0)
      d.requests += Number(r.requests || 0)
      const mk = `${r.model}|${r.provider_name}`
      const m = byModel.get(mk) || { model: r.model || r.model_permaslug, provider: r.provider_name || '', cost: 0, requests: 0, prompt: 0, completion: 0 }
      m.cost += Number(r.usage || 0)
      m.requests += Number(r.requests || 0)
      m.prompt += Number(r.prompt_tokens || 0)
      m.completion += Number(r.completion_tokens || 0)
      byModel.set(mk, m)
    }
    for (const r of aadml.data?.days || []) dayOf(r.date).aadml += Number(r.cost_usd || 0)
    days.value = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date))
    models.value = [...byModel.values()].sort((a, b) => b.cost - a.cost)
  } catch (e) {
    error.value = errorText(e, 'The usage could not be read. Try again.')
  } finally {
    loading.value = false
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

let sizer = null
function setPlot(el) {
  plot.value = el
  watchSize(el)
}
function watchSize(el) {
  if (!el || sizer || typeof ResizeObserver === 'undefined') return
  sizer = new ResizeObserver(([entry]) => { W.value = Math.max(280, Math.round(entry.contentRect.width)) })
  sizer.observe(el)
}
onMounted(load)
onBeforeUnmount(() => sizer?.disconnect())
</script>

<style scoped>
.oru { --oru-or: #257de0; --oru-aadml: #f47230; }
@media (prefers-color-scheme: dark) { .oru { --oru-or: #338ced; --oru-aadml: #e76624; } }
.oru-legend { display: flex; gap: 18px; flex-wrap: wrap; list-style: none; margin: 14px 0 6px; padding: 0; font-size: 13px; color: #334155; }
.oru-legend li { display: inline-flex; align-items: center; gap: 6px; }
.oru-swatch { width: 18px; height: 0; border-top: 2px solid; }
.oru-swatch.is-or { border-color: var(--oru-or); }
.oru-swatch.is-aadml { border-color: var(--oru-aadml); border-top-style: dashed; }
.oru-plot { position: relative; width: 100%; height: 240px; touch-action: pan-y; }
.oru-plot svg { display: block; overflow: visible; }
.oru-grid { stroke: #e2e8f0; stroke-width: 1; vector-effect: non-scaling-stroke; }
.oru-axis { fill: #64748b; font-size: 11px; }
.oru-line { fill: none; stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; stroke-linecap: round; }
.oru-line.is-or { stroke: var(--oru-or); }
.oru-line.is-aadml { stroke: var(--oru-aadml); stroke-dasharray: 6 4; }
.oru-cross { stroke: #94a3b8; stroke-width: 1; vector-effect: non-scaling-stroke; }
.oru-dot { stroke: #fff; stroke-width: 2; vector-effect: non-scaling-stroke; }
.oru-dot.is-or { fill: var(--oru-or); }
.oru-dot.is-aadml { fill: var(--oru-aadml); }
.oru-tip { position: absolute; top: 8px; padding: 8px 10px; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; box-shadow: 0 4px 12px rgba(15, 23, 42, .12); font-size: 12px; line-height: 1.6; color: #0f172a; pointer-events: none; white-space: nowrap; }
.oru-tip-day { font-weight: 600; color: #475569; }
.oru-table-wrap { margin-top: 12px; }
.oru-table-wrap summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; font-size: 13px; color: #1d4ed8; }
.oru-scroll { overflow-x: auto; margin-top: 8px; }
.oru-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.oru-table th, .oru-table td { padding: 6px 10px; border-bottom: 1px solid #f1f5f9; text-align: left; white-space: nowrap; }
.oru-table thead th { color: #64748b; font-weight: 600; }
.oru-table tbody th { font-weight: 500; }
.oru-box { border: 1px solid #e2e8f0; border-radius: 10px; padding: 8px 12px; margin: 12px 0 0; max-height: 220px; overflow-y: auto; display: flex; flex-wrap: wrap; gap: 0 16px; }
.oru-check { display: flex; align-items: center; gap: 8px; min-height: 44px; font-size: 13px; color: #334155; cursor: pointer; }
.oru-check input { width: 18px; height: 18px; accent-color: #2563eb; }
.oru-row { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; margin-top: 10px; }
</style>
