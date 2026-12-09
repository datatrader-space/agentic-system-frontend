<!--
  One workflow's dashboard (ADM-1520, Automius): how its runs go over a time range. Opened from the builder's ⋮ menu
  (Dashboard), at /dashboard/workflow-builder/<id>/dashboard?range=7d.

  - Headline tiles (stat tiles, not charts): runs active now, runs in the range (succeeded / failed), QA pass rate,
    cost per run (with per task and in all), median time per task (with the longest).
  - Active runs: a table (task, step, status, started), each a link to the run.
  - Cost per task, time per task and the top failure reasons: bar lists in a <table>, each bar labelled with its value,
    so the numbers are read as text (and by a screen reader) and the bar only shows the size. One series each: no
    legend, one hue (magnitude), 4 px rounded data ends on the baseline.
  - The time range (24 hours, 7, 30 or 90 days; 30 by default, the server's own) is a radio group in one row above the
    charts, kept in the URL (?range=), sent as since / until (backend plan §8).

  Everything is read with ONE call (workflowAutomiusApi.getWorkflowDashboard) through the shared client, so it carries
  the active workspace (X-Workspace-ID); a workflow of another workspace is the server's 403, handled by api.js.
  Bar colours are the validated chart blue (dataviz validator: light #2563EB on #FFFFFF, dark #3B82F6 on #111827, all
  checks pass); text is never drawn in the series colour.
-->
<template>
  <div class="wd">
    <RouterLink class="wd-back" :to="{ name: 'dashboard-workflow-canvas', params: { id } }">
      <Icon icon="lucide:arrow-left" aria-hidden="true" />Back to the workflow
    </RouterLink>
    <header class="wd-head">
      <div class="wd-titles">
        <h1 class="wd-title">{{ dash?.name || 'Workflow' }}: dashboard</h1>
        <p class="wd-sub">How this workflow's runs went {{ rangeInfo.text }}.</p>
      </div>
      <div class="wd-tools">
        <div class="wd-range" role="radiogroup" aria-label="Time range" @keydown="onRangeKey">
          <button
            v-for="r in DASHBOARD_RANGES" :key="r.value" type="button" role="radio" class="wd-range-btn"
            :aria-checked="range === r.value ? 'true' : 'false'" :tabindex="range === r.value ? 0 : -1" :data-range="r.value" @click="setRange(r.value)"
          >{{ r.label }}</button>
        </div>
        <button type="button" class="wd-btn" :disabled="loading" aria-label="Refresh the dashboard" @click="load">
          <Icon icon="lucide:refresh-cw" :class="{ 'wd-spin': loading }" aria-hidden="true" /><span class="wd-btn-text">Refresh</span>
        </button>
      </div>
    </header>

    <LoadError v-if="error && !dash" :message="error" :retrying="loading" @retry="load" />

    <div v-else class="wd-body" :aria-busy="loading ? 'true' : 'false'">
      <p v-if="error" class="wd-stale" role="alert">{{ error }} The numbers below are from the last answer.</p>

      <section class="wd-tiles" aria-label="Headline numbers">
        <div class="wd-tile">
          <p class="wd-tile-label"><Icon icon="lucide:activity" aria-hidden="true" />Active now</p>
          <p class="wd-tile-value">{{ show(dash?.runs.active, fmtInt) }}</p>
          <p class="wd-tile-note">runs in progress or waiting</p>
        </div>
        <div class="wd-tile">
          <p class="wd-tile-label"><Icon icon="lucide:list-checks" aria-hidden="true" />Runs</p>
          <p class="wd-tile-value">{{ show(dash?.runs.total, fmtInt) }}</p>
          <p class="wd-tile-note">{{ runsNote }}</p>
        </div>
        <div class="wd-tile">
          <p class="wd-tile-label"><Icon icon="lucide:badge-check" aria-hidden="true" />QA pass rate</p>
          <p class="wd-tile-value">{{ dash?.qa.rate == null ? '–' : fmtPct.format(dash.qa.rate) }}</p>
          <p class="wd-tile-note">{{ qaNote }}</p>
        </div>
        <div class="wd-tile">
          <p class="wd-tile-label"><Icon icon="lucide:coins" aria-hidden="true" />Cost per run</p>
          <p class="wd-tile-value">{{ money(dash?.cost.perRun) }}</p>
          <p class="wd-tile-note">{{ costNote }}</p>
        </div>
        <div class="wd-tile">
          <p class="wd-tile-label"><Icon icon="lucide:timer" aria-hidden="true" />Time per task</p>
          <p class="wd-tile-value">{{ secondsText(dash?.time.p50) || '–' }}</p>
          <p class="wd-tile-note">{{ timeNote }}</p>
        </div>
      </section>

      <section class="wd-card wd-wide" :aria-labelledby="`${uid}-act`">
        <h2 :id="`${uid}-act`" class="wd-h">Active runs</h2>
        <p v-if="!dash?.activeRuns.length" class="wd-empty">{{ loading ? 'Loading…' : 'No run is in progress.' }}</p>
        <table v-else class="wd-table">
          <thead><tr><th scope="col">Run</th><th scope="col">Task</th><th scope="col">Step</th><th scope="col">Status</th><th scope="col">Started</th></tr></thead>
          <tbody>
            <tr v-for="r in dash.activeRuns" :key="r.id">
              <td><RouterLink class="wd-run" :to="{ name: 'dashboard-workflow-runs', query: { run: r.id } }">{{ shortId(r.id) }}</RouterLink></td>
              <td>{{ r.task || '–' }}</td><td>{{ r.step || '–' }}</td>
              <td><span class="wd-status"><Icon :icon="STATUS_ICON[r.status] || 'lucide:circle'" aria-hidden="true" />{{ r.status || '–' }}</span></td>
              <td>{{ fmtDate(r.startedAt) }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="wd-card" :aria-labelledby="`${uid}-cpt`">
        <header class="wd-card-head">
          <h2 :id="`${uid}-cpt`" class="wd-h">Cost per task</h2>
        </header>
        <p v-if="!costTasks.length" class="wd-empty">{{ loading ? 'Loading…' : `No task ran ${rangeInfo.text}.` }}</p>
        <table v-else class="wd-bars">
          <thead class="wd-sr"><tr><th scope="col">Task</th><th scope="col">Cost</th><th scope="col">Runs</th></tr></thead>
          <tbody>
            <tr v-for="t in costTasks" :key="t.key">
              <th scope="row" class="wd-bar-label" :title="t.key">{{ t.key }}</th>
              <td class="wd-bar-cell"><span class="wd-bar" :style="{ width: `${barPct(t.cost, maxTaskCost)}%` }" /><span class="wd-bar-value">{{ money(t.cost) }}</span></td>
              <td class="wd-bar-extra">{{ t.runs == null ? '' : `${fmtInt(t.runs)} ${t.runs === 1 ? 'run' : 'runs'}` }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="wd-card" :aria-labelledby="`${uid}-tpt`">
        <h2 :id="`${uid}-tpt`" class="wd-h">Time per task</h2>
        <p v-if="!timeTasks.length" class="wd-empty">{{ loading ? 'Loading…' : 'No task has finished yet.' }}</p>
        <table v-else class="wd-bars">
          <thead class="wd-sr"><tr><th scope="col">Task</th><th scope="col">Time</th><th scope="col">Status</th></tr></thead>
          <tbody>
            <tr v-for="t in timeTasks" :key="t.key">
              <th scope="row" class="wd-bar-label" :title="t.key">{{ t.key }}</th>
              <td class="wd-bar-cell"><span class="wd-bar" :style="{ width: `${barPct(t.seconds, maxTaskTime)}%` }" /><span class="wd-bar-value">{{ secondsText(t.seconds) }}</span></td>
              <td class="wd-bar-extra">{{ t.status }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="wd-card wd-wide" :aria-labelledby="`${uid}-fail`">
        <h2 :id="`${uid}-fail`" class="wd-h">Top failure reasons</h2>
        <p v-if="!dash?.failures.length" class="wd-empty">{{ loading ? 'Loading…' : `No run failed ${rangeInfo.text}.` }}</p>
        <table v-else class="wd-bars">
          <thead class="wd-sr"><tr><th scope="col">Reason</th><th scope="col">Failures</th></tr></thead>
          <tbody>
            <tr v-for="f in dash.failures" :key="f.reason">
              <th scope="row" class="wd-bar-label is-long">{{ f.reason }}</th>
              <td class="wd-bar-cell"><span class="wd-bar" :style="{ width: `${barPct(f.count, maxFailures)}%` }" /><span class="wd-bar-value">{{ fmtInt(f.count) }}</span></td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, useId, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Icon } from '@iconify/vue'
import LoadError from '@/components/common/LoadError.vue'
import automiusApi from '@/services/workflowAutomiusApi'
import { useRequestScope, isAbortError } from '@/composables/useRequestScope'
import { serverSentence } from '@/utils/workflowAccess'
import { DASHBOARD_RANGES, DEFAULT_RANGE, rangeParams, readDashboard, secondsText } from '@/components/workflows/automius'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const STATUS_ICON = { running: 'lucide:loader-circle', waiting: 'lucide:hourglass', queued: 'lucide:clock-3', paused: 'lucide:pause', blocked: 'lucide:hourglass' }

const route = useRoute()
const router = useRouter()
const uid = `wd-${useId()}`
const id = computed(() => String(route.params.id || ''))
const range = computed(() => (DASHBOARD_RANGES.some((r) => r.value === route.query.range) ? route.query.range : DEFAULT_RANGE))
const rangeInfo = computed(() => DASHBOARD_RANGES.find((r) => r.value === range.value))
const dash = ref(null)
const loading = ref(false)
const error = ref('')
const scope = useRequestScope()

async function load() {
  const signal = scope.next()
  loading.value = true
  error.value = ''
  try {
    const { data } = await automiusApi.getWorkflowDashboard(id.value, rangeParams(range.value), { signal })
    if (signal.aborted) return
    dash.value = readDashboard(data)
  } catch (e) {
    if (isAbortError(e) || signal.aborted) return
    error.value = e?.response ? serverSentence(e, 'Could not load the dashboard') : (e?.message || 'Could not load the dashboard.')
  } finally {
    if (!signal.aborted) loading.value = false
  }
}
function setRange(r) {
  if (r !== range.value) router.replace({ query: { ...route.query, range: r } })
}
// Arrow keys move the choice, as a radio group does.
function onRangeKey(e) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
  if (!step) return
  e.preventDefault()
  const values = DASHBOARD_RANGES.map((r) => r.value)
  const next = values[(values.indexOf(range.value) + step + values.length) % values.length]
  setRange(next)
  e.currentTarget.querySelector(`[data-range="${next}"]`)?.focus()
}
watch([id, range], load)
onMounted(load)

// ── numbers in words ──
const fmtIntN = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })
const fmtInt = (n) => fmtIntN.format(n)
const fmtPct = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 })
const moneyN = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 4 })
const money = (n) => (n == null ? '–' : moneyN.format(n))
const show = (n, f) => (n == null ? '–' : f(n))
const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const fmtDate = (iso) => { try { return iso ? dateFmt.format(new Date(iso)) : '' } catch { return '' } }
const shortId = (v) => `#${String(v || '').slice(0, 8)}`
const runsNote = computed(() => {
  const r = dash.value?.runs
  if (!r || (r.succeeded == null && r.failed == null)) return rangeInfo.value.text
  return `${fmtInt(r.succeeded ?? 0)} succeeded, ${fmtInt(r.failed ?? 0)} failed`
})
const qaNote = computed(() => {
  const q = dash.value?.qa
  if (!q || q.passed == null) return 'no QA step ran'
  return `${fmtInt(q.passed)} of ${fmtInt(q.passed + (q.failed ?? 0))} checks passed`
})
const costNote = computed(() => {
  const c = dash.value?.cost
  if (!c) return 'average'
  const parts = [c.perTask == null ? '' : `${money(c.perTask)} per task`, c.total == null ? '' : `${money(c.total)} in all`].filter(Boolean)
  return parts.length ? parts.join('; ') : 'average'
})
const timeNote = computed(() => {
  const t = dash.value?.time
  if (!t || t.p50 == null) return 'no task has finished'
  return [`median of ${fmtInt(t.count ?? 0)}`, t.max == null ? '' : `longest ${secondsText(t.max)}`].filter(Boolean).join('; ')
})

// ── bars: tasks by cost and by time, each sorted largest first ──
const costTasks = computed(() => (dash.value?.tasks || []).filter((t) => t.cost != null).sort((a, b) => b.cost - a.cost))
const timeTasks = computed(() => (dash.value?.tasks || []).filter((t) => t.seconds != null).sort((a, b) => b.seconds - a.seconds))
const maxOf = (rows, key) => rows.reduce((m, x) => Math.max(m, Number(x[key]) || 0), 0)
const maxTaskCost = computed(() => maxOf(costTasks.value, 'cost'))
const maxTaskTime = computed(() => maxOf(timeTasks.value, 'seconds'))
const maxFailures = computed(() => maxOf(dash.value?.failures || [], 'count'))
/** A bar's length in % of the largest; a value above 0 is never drawn thinner than 1 %, so it stays visible. */
function barPct(v, max) {
  const n = Number(v) || 0
  if (!max || n <= 0) return 0
  return Math.max((n / max) * 100, 1)
}
</script>

<style scoped>
/* Every colour is a --vm-* token (re-skinned by [data-theme="dark"]), plus the chart's one series colour. */
.wd { --wd-series: #2563EB; padding: 1.5rem; color: var(--vm-ink); max-width: 1280px; }
:global([data-theme="dark"]) .wd { --wd-series: #3B82F6; }
.wd-back { display: inline-flex; align-items: center; gap: 4px; margin-bottom: 6px; font-size: 12px; font-weight: 700; color: var(--vm-ink-faint); text-decoration: none; border-radius: 6px; }
.wd-back:hover { color: var(--vm-link); }
.wd-back :deep(svg) { width: 14px; height: 14px; }
.wd-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 12px 16px; margin-bottom: 16px; }
.wd-titles { min-width: 0; }
.wd-title { margin: 0; font-size: 22px; font-weight: 800; color: var(--vm-ink); text-wrap: balance; overflow-wrap: anywhere; }
.wd-sub { margin: 4px 0 0; color: var(--vm-ink-faint); font-size: 13px; }
.wd-tools { display: flex; align-items: center; gap: 8px; }
.wd-range { display: inline-flex; border: 1px solid var(--vm-line-2); border-radius: 8px; overflow: hidden; background: var(--vm-surface); }
.wd-range-btn {
  min-height: 34px; padding: 0 12px; border: 0; background: none; color: var(--vm-ink-soft); font: inherit; font-size: 12.5px;
  cursor: pointer; transition: background-color .15s, color .15s; white-space: nowrap;
}
.wd-range-btn + .wd-range-btn { border-left: 1px solid var(--vm-line-2); }
.wd-range-btn[aria-checked="true"] { background: var(--vm-primary-soft); color: var(--vm-ink); font-weight: 700; }
.wd-btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 0 12px; border: 1px solid var(--vm-line-2);
  border-radius: 8px; background: var(--vm-surface); color: var(--vm-ink-soft); font: inherit; font-size: 12.5px; font-weight: 700; cursor: pointer;
  transition: background-color .15s;
}
.wd-btn:hover:not(:disabled) { background: var(--vm-surface-soft); color: var(--vm-ink); }
.wd-btn:disabled { opacity: .6; cursor: default; }
.wd-btn :deep(svg) { width: 14px; height: 14px; }
.wd-spin { animation: wd-spin 1s linear infinite; }
@keyframes wd-spin { to { transform: rotate(360deg); } }

.wd-body { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.wd-stale { grid-column: 1 / -1; margin: 0; padding: 8px 12px; border-radius: 8px; background: var(--vm-red-soft); color: var(--vm-red-ink); font-size: 13px; }
.wd-tiles { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
.wd-tile, .wd-card { padding: 14px 16px; border: 1px solid var(--vm-line); border-radius: 10px; background: var(--vm-surface); min-width: 0; }
.wd-tile p { margin: 0; }
.wd-tile-label { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.wd-tile-label :deep(svg) { width: 14px; height: 14px; color: var(--vm-ink-faint); }
.wd-tile-value { margin-top: 6px !important; font-size: 28px; font-weight: 800; line-height: 1.1; color: var(--vm-ink); font-variant-numeric: tabular-nums; }
.wd-tile-note { margin-top: 4px !important; font-size: 12px; color: var(--vm-ink-faint); }
.wd-wide { grid-column: 1 / -1; }
.wd-card { display: grid; gap: 10px; align-content: start; }
.wd-card-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.wd-h { margin: 0; font-size: 14px; font-weight: 700; color: var(--vm-ink); }
.wd-link { padding: 0; border: 0; background: none; color: var(--vm-link); font: inherit; font-size: 12.5px; text-decoration: underline; cursor: pointer; }
.wd-empty { margin: 0; font-size: 13px; color: var(--vm-ink-faint); }

  position: absolute; top: 0; transform: translateX(-50%); display: grid; gap: 2px; padding: 6px 8px; border: 1px solid var(--vm-line-2);
  border-radius: 6px; background: var(--vm-surface); box-shadow: 0 4px 14px rgba(15, 23, 42, .14); font-size: 12px; color: var(--vm-ink-soft);
  pointer-events: none; white-space: nowrap; z-index: 10;
}

/* bar lists: label, bar with its value, extra */
.wd-bars { width: 100%; border-collapse: collapse; table-layout: fixed; }
.wd-bars tr + tr > * { border-top: 1px solid var(--vm-line); }
.wd-bars th, .wd-bars td { padding: 7px 0; vertical-align: middle; }
.wd-bar-label { width: 34%; padding-right: 10px !important; text-align: left; font-weight: 500; font-size: 12.5px; color: var(--vm-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-bar-label.is-long { width: 46%; white-space: normal; overflow-wrap: anywhere; }
.wd-bar-cell { display: flex; align-items: center; gap: 8px; min-width: 0; }
.wd-bar { display: block; height: 12px; min-width: 0; border-radius: 0 4px 4px 0; background: var(--wd-series); flex-shrink: 1; }
.wd-bar-value { flex-shrink: 0; font-size: 12.5px; color: var(--vm-ink); font-variant-numeric: tabular-nums; }
.wd-bar-extra { width: 22%; padding-left: 10px !important; text-align: right; font-size: 12px; color: var(--vm-ink-faint); font-variant-numeric: tabular-nums; }
.wd-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.wd-table th { text-align: left; font-weight: 600; color: var(--vm-ink-soft); padding: 6px 8px; border-bottom: 1px solid var(--vm-line-2); }
.wd-table td { padding: 6px 8px; border-bottom: 1px solid var(--vm-line); color: var(--vm-ink); }
.wd-table .is-num { text-align: right; font-variant-numeric: tabular-nums; }
.wd-run { color: var(--vm-link); font-variant-numeric: tabular-nums; }
.wd-status { display: inline-flex; align-items: center; gap: 4px; }
.wd-status :deep(svg) { width: 13px; height: 13px; color: var(--vm-ink-faint); }
.wd-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.wd-back:focus-visible, .wd-range-btn:focus-visible, .wd-btn:focus-visible, .wd-link:focus-visible, .wd-run:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }

@media (max-width: 1180px) { .wd-tiles { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 1024px) { .wd-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); } .wd-body { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 560px) {
  .wd { padding: 1rem; }
  .wd-tiles { grid-template-columns: minmax(0, 1fr); }
  .wd-btn-text { display: none; }
  .wd-range-btn { padding: 0 9px; }
}
@media (pointer: coarse) { .wd-range-btn, .wd-btn { min-height: 44px; } }
@media (prefers-reduced-motion: reduce) { .wd-spin { animation: none; } .wd-range-btn, .wd-btn { transition: none; } }
</style>
