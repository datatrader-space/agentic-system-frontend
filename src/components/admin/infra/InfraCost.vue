<!-- Cost: what AWS charged the AADML account over a chosen range of days (backend billing/services/infra_cost.py,
     GET /billing/admin/infra-cost/?from=&to=, `to` inclusive). The totals come from Cost Explorer; the cost of each
     resource comes from AWS's Data Export and from Cost Explorer's last 14 days of resource data. The server keeps
     the last read and Refresh is rate-limited there, because every Cost Explorer request is charged. The range is
     kept in the address (?tab=cost&from=&to=) so a reload or a shared link opens the same days. -->
<template>
  <div class="ic" data-testid="cost-tab" :aria-busy="loading">
    <div class="toolbar cost-toolbar">
      <div class="range" role="group" aria-label="Date range">
        <div v-if="presets.length" class="segmented" role="group" aria-label="Quick ranges" data-testid="range-presets">
          <button v-for="p in presets" :key="p.key" type="button" :data-preset="p.key" :class="{ active: activePreset === p.key }"
                  :aria-pressed="activePreset === p.key" @click="pickPreset(p)">{{ p.label }}</button>
        </div>
        <div class="dates">
          <label class="field"><span>From</span>
            <input v-model="from" type="date" name="from" autocomplete="off" data-testid="range-from" :min="data?.min_from || undefined"
                   :max="to || data?.today || undefined" @change="pickDates">
          </label>
          <label class="field"><span>To</span>
            <input v-model="to" type="date" name="to" autocomplete="off" data-testid="range-to" :min="from || data?.min_from || undefined"
                   :max="data?.today || undefined" @change="pickDates">
          </label>
        </div>
      </div>
      <span v-if="data" class="muted read-at" data-testid="read-at">{{ readAt ? `Read from AWS ${dateTime(readAt)}` : 'Not read from AWS yet' }}</span>
      <button class="btn primary" type="button" data-testid="cost-refresh" :disabled="loading || refreshing || waitSeconds > 0" @click="refresh">
        <RefreshCw :size="15" :class="{ spin: refreshing }" aria-hidden="true" />{{ refreshing ? 'Reading AWS…' : 'Refresh' }}
      </button>
    </div>
    <p v-if="rangeError" class="range-error" role="alert" data-testid="range-error">{{ rangeError }}</p>
    <p v-if="waitSeconds > 0" class="wait-note" role="status" data-testid="refresh-wait">Refresh is available again in {{ minutesText(waitSeconds) }}.</p>
    <!-- What this page costs us (ADM-1525): worked out on the server from the settings it runs with, and what it has
         really spent (every Cost Explorer request is counted). The summary line is always visible; the rest opens. -->
    <details v-if="data" class="spend" data-testid="cost-note">
      <summary>
        <Info :size="15" aria-hidden="true" />
        <span class="spend-line"><strong>What this page costs us</strong>
          <span class="muted">AWS charges {{ money(data.request_price_usd) }} for every Cost Explorer request, so this tab shows
            the stored read and reads AWS again after {{ hours(data.fresh_seconds) }}.</span>
          <span v-if="note" class="spend-now" data-testid="spend-summary">This month {{ spendText(note.this_month) }} · last month {{ money(note.last_month.usd) }}</span></span>
        <ChevronRight v-if="note" :size="15" class="chev" aria-hidden="true" />
      </summary>
      <dl v-if="note" class="spend-list">
        <div data-row="read"><dt>One read of this tab</dt>
          <dd>About {{ plural(note.read_requests, 'Cost Explorer request') }} = {{ money(note.read_usd) }}. Opening the tab within
            {{ plural(note.fresh_hours, 'hour') }} of the last read shows the stored figures and costs nothing. A range that
            includes another month AWS has not closed yet adds a request for it.</dd></div>
        <div data-row="refresh"><dt>Refresh</dt>
          <dd>Reads AWS at once: about {{ money(note.read_usd) }} each press, at most once every {{ plural(note.refresh_minutes, 'minute') }}.</dd></div>
        <div data-row="all-day"><dt>Page open all day</dt>
          <dd>At most {{ plural(note.reads_per_day_max, 'automatic read') }} a day (one every {{ plural(note.fresh_hours, 'hour') }})
            = {{ money(note.all_day_usd_per_day) }} a day, about {{ money(note.all_day_usd_per_month) }} a month, plus any Refresh presses.</dd></div>
        <div data-row="export"><dt>Older days per resource</dt>
          <dd>Read from AWS's Data Export in S3<template v-if="note.export_every_hours"> every {{ plural(note.export_every_hours, 'hour') }}</template>:
            under a cent a month. The export itself is free.</dd></div>
        <div data-row="resources"><dt>AWS resources tab</dt>
          <dd>The EC2 and S3 listings are free. Bucket sizes come from CloudWatch: under a cent a read.</dd></div>
        <div data-row="live"><dt>Live load tab</dt><dd>Read from our own server, not AWS: free.</dd></div>
        <div data-row="spent"><dt>Really spent</dt>
          <dd>This month {{ spendText(note.this_month) }}; last month {{ spendText(note.last_month) }}. Every Cost Explorer
            request is counted, failed ones too<template v-if="note.counting_since">, since {{ dateTime(note.counting_since) }}</template>.</dd></div>
      </dl>
    </details>

    <div v-if="loadError && !data" class="banner warn" role="alert"><AlertTriangle :size="16" aria-hidden="true" />
      <span>{{ loadError }}</span><button type="button" class="btn" @click="load(rangeNow())">Try again</button></div>
    <div v-else-if="loading && !data" class="skel" style="height:320px" role="status" aria-label="Loading infrastructure cost"></div>
    <div v-if="loadError && data" class="banner warn" role="alert"><AlertTriangle :size="16" aria-hidden="true" />
      <span>{{ loadError }} The figures below are for {{ calendarDay(data.from) }} to {{ calendarDay(data.to) }}.</span></div>

    <section v-for="(v, ai) in views" :key="v.a.key" class="acct" :class="{ 'is-loading': loading }" :aria-labelledby="`acct-${v.a.key}`">
      <div class="account-line" data-testid="cost-account">
        <Cloud :size="16" aria-hidden="true" />
        <h2 :id="`acct-${v.a.key}`" class="acct-name">{{ v.a.name }}</h2>
        <span class="mono muted" translate="no">{{ v.a.account_id }}</span>
        <span class="muted">{{ v.a.region }}</span>
        <span v-if="v.a.holds" class="muted holds">Holds {{ lowerFirst(v.a.holds) }}</span>
      </div>

      <div v-if="v.a.status === 'error' || v.a.error" class="banner warn" role="alert" data-testid="account-error">
        <AlertTriangle :size="16" aria-hidden="true" />
        <span><strong>AWS could not be read.</strong> {{ v.a.error || 'No reason was given.' }}
          <template v-if="v.f"> The figures below are from the last good read.</template></span>
      </div>

      <div v-if="!v.f" class="empty-state" data-testid="account-not-read">
        <Receipt :size="22" aria-hidden="true" />
        <strong>Not read yet</strong>
        <span>Refresh to read what AWS charged for these days.</span>
      </div>

      <div v-else class="cost-stack">
        <ul class="tiles cost-tiles" :style="{ '--n': v.tiles.length }" aria-label="Totals for these days">
          <li v-for="t in v.tiles" :key="t.key" class="tile" :data-tile="t.key">
            <span class="tile-label">{{ t.label }}</span>
            <strong class="tile-value">{{ t.value }}</strong>
            <small class="tile-sub" :title="t.sub">{{ t.sub }}</small>
          </li>
        </ul>

        <section class="panel" :aria-labelledby="`daily-${v.a.key}`">
          <div class="panel-head">
            <h3 :id="`daily-${v.a.key}`">Day by day</h3>
            <span class="muted small">{{ calendarDay(data.from) }} to {{ calendarDay(data.to) }}</span>
          </div>
          <template v-if="v.f.daily?.length">
            <div class="chart-box" role="img" :aria-label="v.chart.summary">
              <Bar :data="v.chart.data" :options="v.chart.options" />
            </div>
            <details class="as-table"><summary>Show as a table</summary>
              <div class="table-scroll">
                <table class="itbl">
                  <thead><tr><th scope="col">Day</th><th scope="col" class="r">{{ ownLabel(v.a) }}</th><th v-if="v.chart.hasShared" scope="col" class="r">Shared</th></tr></thead>
                  <tbody><tr v-for="d in v.f.daily" :key="d.date"><td>{{ calendarDay(d.date) }}</td><td class="r">{{ money(d.usd) }}</td>
                    <td v-if="v.chart.hasShared" class="r">{{ money(d.shared_usd) }}</td></tr></tbody>
                </table>
              </div>
            </details>
          </template>
          <p v-else class="empty-row">No day in this range has a cost yet.</p>
        </section>

        <!-- Cost by resource: what each instance, volume, snapshot, address and bucket cost over the range. -->
        <section class="panel" :aria-labelledby="`res-${v.a.key}`" data-testid="resources">
          <div class="panel-head">
            <h3 :id="`res-${v.a.key}`">Cost by resource</h3>
            <button type="button" class="switch-btn" role="switch" :aria-checked="oursOnly" data-testid="resources-filter" @click="oursOnly = !oursOnly">
              <span class="track" aria-hidden="true"><span class="thumb"></span></span>
              <span>AADML + shared only</span>
            </button>
          </div>

          <p v-if="!v.res" class="unavailable">Per-resource costs were not read for this account.</p>
          <template v-else>
            <p class="coverage" data-testid="coverage-note">{{ v.coverage }}</p>
            <div v-for="w in v.warnings" :key="w.source" class="banner warn" data-testid="coverage-warning" :data-source="w.source">
              <AlertTriangle :size="16" aria-hidden="true" />
              <span><strong>{{ w.title }}</strong> {{ w.text }}<template v-if="w.error"> AWS said: {{ w.error }}</template></span>
            </div>

            <div v-if="!v.rows.length" class="empty-state" data-testid="resources-empty">
              <Receipt :size="22" aria-hidden="true" />
              <strong>No per-resource costs for these days yet</strong>
              <span v-for="(r, i) in v.emptyReasons" :key="i">{{ r }}</span>
            </div>

            <div v-else class="table-scroll">
              <table class="itbl res-tbl" data-testid="resource-table">
                <caption class="sr-only">Cost of each resource from {{ calendarDay(data.from) }} to {{ calendarDay(data.to) }}, highest first</caption>
                <thead>
                  <tr><th scope="col">Resource</th><th scope="col">Kind</th><th scope="col">Service</th><th scope="col">Tag</th>
                    <th scope="col" class="r">Cost</th><th scope="col" class="share-col">Share</th></tr>
                </thead>
                <tbody>
                  <template v-for="r in shown[ai].rows" :key="r.resource_id">
                    <tr :data-resource="r.resource_id">
                      <th scope="row">
                        <button type="button" class="row-toggle" :aria-expanded="isOpen(v.a.key, r.resource_id)"
                                :aria-controls="rowId(v.a.key, r.resource_id)" @click="toggle(v.a.key, r.resource_id)">
                          <ChevronRight :size="14" aria-hidden="true" class="chev" :class="{ turned: isOpen(v.a.key, r.resource_id) }" />
                          <span class="who" translate="no"><span class="res-name">{{ r.name || r.resource_id }}</span>
                            <small v-if="r.name" class="mono">{{ r.resource_id }}</small></span>
                        </button>
                      </th>
                      <td><span class="badge neutral">{{ kindLabel(r.kind) }}</span></td>
                      <td class="svc">{{ r.service || '—' }}</td>
                      <td><span class="badge tag" :class="`p-${r.platform || 'none'}`">{{ platformLabel(r.platform) }}</span></td>
                      <td class="r">{{ money(r.usd) }}</td>
                      <td class="share-col">
                        <span class="share"><span class="hbar" aria-hidden="true"><span :style="{ width: `${r.share ?? 0}%`, background: OWN }"></span></span>
                          <small>{{ r.shareText }}</small></span>
                      </td>
                    </tr>
                    <tr v-if="isOpen(v.a.key, r.resource_id)" :id="rowId(v.a.key, r.resource_id)" class="sub-row" data-testid="resource-detail">
                      <td colspan="6">
                        <div class="res-detail">
                          <table class="itbl inner">
                            <thead><tr><th scope="col">Usage type</th><th scope="col" class="r">Cost</th></tr></thead>
                            <tbody>
                              <tr v-for="u in r.by_usage || []" :key="u.usage_type"><td class="mono" translate="no">{{ u.usage_type }}</td><td class="r">{{ money(u.usd) }}</td></tr>
                              <tr v-if="!r.by_usage?.length"><td colspan="2" class="empty-row">AWS gave no usage lines.</td></tr>
                            </tbody>
                          </table>
                          <div v-if="r.spark" class="res-spark-wrap">
                            <span class="muted small">Day by day</span>
                            <div class="res-spark" role="img" :aria-label="r.spark.summary"><Line :data="r.spark.data" :options="sparkOptions" /></div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  </template>
                  <tr v-if="!shown[ai].rows.length"><td colspan="6" class="empty-row">No resource under this filter.</td></tr>
                </tbody>
                <tfoot>
                  <tr><th scope="row" colspan="4">{{ plural(shown[ai].rows.length, 'resource') }} shown<template v-if="shown[ai].hidden">,
                    {{ shown[ai].hidden }} from other products hidden</template></th>
                    <td class="r">{{ money(shown[ai].sum) }}</td><td class="muted small">of {{ money(v.resTotal) }}</td></tr>
                </tfoot>
              </table>
            </div>

            <div v-if="v.res.no_resource?.length" class="no-resource" data-testid="no-resource">
              <h4>Not tied to one resource</h4>
              <p class="muted small">Account-level charges, such as tax or data transfer.</p>
              <table class="itbl">
                <thead><tr><th scope="col">Service</th><th scope="col" class="r">Cost</th></tr></thead>
                <tbody><tr v-for="n in v.res.no_resource" :key="n.service"><td>{{ n.service }}</td><td class="r">{{ money(n.usd) }}</td></tr></tbody>
              </table>
            </div>
          </template>
        </section>

        <div class="cost-grid">
          <section class="panel" :aria-labelledby="`svc-${v.a.key}`">
            <h3 :id="`svc-${v.a.key}`">By service</h3>
            <BarTable :rows="v.byService" name="Service" :color="OWN" empty="Nothing charged for these days." test-id="by-service" />
          </section>
          <section v-if="v.sharedByService.length" class="panel" :aria-labelledby="`shared-${v.a.key}`">
            <h3 :id="`shared-${v.a.key}`">Shared, by service</h3>
            <BarTable :rows="v.sharedByService" name="Service" :color="SHARED" test-id="shared-by-service" />
          </section>
          <section v-for="t in v.byTag" :key="t.key" class="panel" :aria-labelledby="`tag-${v.a.key}-${t.key}`">
            <h3 :id="`tag-${v.a.key}-${t.key}`"><template v-if="t.key === 'REGION'">By region</template><template v-else>By tag <code>{{ t.key }}</code></template></h3>
            <p v-if="v.a.own_tag && t.key === v.a.own_tag.key" class="muted small panel-sub">The whole account, by the value of this tag.</p>
            <BarTable :rows="t.rows" :name="t.key === 'REGION' ? 'Region' : t.key" color="#64748b" empty="Nothing charged for these days." :test-id="`by-tag-${t.key}`" />
          </section>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, defineComponent, h, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { Bar, Line } from 'vue-chartjs'
import { AlertTriangle, ChevronRight, Cloud, Info, Receipt, RefreshCw } from 'lucide-vue-next'
import api from '../../../services/api'
import { notify } from '../../../composables/useNotify'
import { axisTicks, baseOptions } from '../learning/learningCharts'
import { GRID, sparkOptions } from './infraCharts'
import { DASH, calendarDay, dateTime, isDay, isOurs, minutesText, money, num, platformLabel, plural, shortDay } from './infraFormat'

// Two series at most (AADML's own, Shared); the pair passes the palette checks (CVD separation 22, contrast >= 3:1).
const OWN = '#4f46e5'
const SHARED = '#0d9488'
const KINDS = { instance: 'Instance', volume: 'Volume', snapshot: 'Snapshot', elastic_ip: 'Elastic IP', bucket: 'Bucket', other: 'Other' }

// A name and cost table with a bar for each row's size against the largest row.
const BarTable = defineComponent({
  props: {
    rows: { type: Array, default: () => [] },
    name: { type: String, default: '' },
    color: { type: String, default: OWN },
    empty: { type: String, default: 'Nothing charged for these days.' },
    testId: { type: String, default: '' },
  },
  setup (props) {
    return () => h('div', { class: 'table-scroll' }, [h('table', { class: 'itbl bar-tbl', 'data-testid': props.testId }, [
      h('thead', [h('tr', [
        h('th', { scope: 'col' }, props.name),
        h('th', { scope: 'col', class: 'bar-col' }, [h('span', { class: 'sr-only' }, 'Relative size')]),
        h('th', { scope: 'col', class: 'r' }, 'Cost'),
      ])]),
      h('tbody', props.rows.length
        ? props.rows.map((r) => h('tr', { key: r.name }, [
          h('td', r.label || r.name || DASH),
          h('td', { class: 'bar-col' }, [h('span', { class: 'hbar', 'aria-hidden': 'true' }, [h('span', { style: { width: `${r.size}%`, background: props.color } })])]),
          h('td', { class: 'r' }, money(r.usd)),
        ]))
        : [h('tr', [h('td', { colspan: 3, class: 'empty-row' }, props.empty)])]),
    ])])
  },
})

const data = ref(null)
const from = ref('')
const to = ref('')
const chosenPreset = ref('')
const loading = ref(true)
const refreshing = ref(false)
const loadError = ref('')
const rangeError = ref('')
const waitSeconds = ref(0)
const oursOnly = ref(true)
const open = reactive(new Set())
let ticker = null
let seq = 0
const mountPath = window.location.pathname

const presets = computed(() => data.value?.presets || [])
// The clicked preset stays highlighted while it matches the days shown (early in a month two presets can name the
// same days); otherwise the first preset with exactly these days is.
const activePreset = computed(() => {
  const same = (p) => p.from === from.value && p.to === to.value
  const chosen = presets.value.find((p) => p.key === chosenPreset.value)
  if (chosen && same(chosen)) return chosen.key
  return presets.value.find(same)?.key || ''
})
const readAt = computed(() => (data.value?.accounts || []).map((a) => a.fetched_at).filter(Boolean).sort().pop() || '')

// ── the address keeps the range ────────────────────────────────────────────
function rangeInUrl () {
  const q = new URLSearchParams(window.location.search)
  const f = q.get('from'); const t = q.get('to')
  return isDay(f) && isDay(t) ? { from: f, to: t } : null
}
function writeUrl (range) {
  const url = new URL(window.location.href)
  if (range) { url.searchParams.set('from', range.from); url.searchParams.set('to', range.to) } else { url.searchParams.delete('from'); url.searchParams.delete('to') }
  window.history.replaceState(window.history.state, '', url)
}
const rangeNow = () => (isDay(from.value) && isDay(to.value) ? { from: from.value, to: to.value } : rangeInUrl())

// ── loading ────────────────────────────────────────────────────────────────
function apiError (e, fallback) { return e?.response?.data?.detail || e?.response?.data?.error || fallback }
function setWait (s) {
  waitSeconds.value = Math.max(0, Number(s) || 0)
  clearInterval(ticker)
  if (waitSeconds.value > 0) ticker = setInterval(() => { waitSeconds.value = Math.max(0, waitSeconds.value - 1); if (!waitSeconds.value) clearInterval(ticker) }, 1000)
}
function show (d) { data.value = d; from.value = d.from || ''; to.value = d.to || ''; setWait(d.refresh?.wait_seconds) }

async function load (range, { keepRangeError = false } = {}) {
  const mine = ++seq
  loading.value = true; loadError.value = ''
  if (!keepRangeError) rangeError.value = ''
  try {
    const { data: d } = await api.billingAdminInfraCost(range || undefined)
    if (mine !== seq) return
    show(d)
  } catch (e) {
    if (mine !== seq) return
    if (e?.response?.status === 400) {
      // The server refused these days: say why, and go back to the days it last answered for (or its default).
      rangeError.value = apiError(e, 'These days cannot be shown.')
      if (!data.value) { writeUrl(null); return load(null, { keepRangeError: true }) }
      from.value = data.value.from; to.value = data.value.to
      writeUrl({ from: data.value.from, to: data.value.to })
    } else {
      loadError.value = apiError(e, 'The infrastructure cost could not be loaded.')
    }
  }
  if (mine === seq) loading.value = false
}

function applyRange () {
  const range = { from: from.value, to: to.value }
  writeUrl(range)
  load(range)
}
function pickPreset (p) {
  chosenPreset.value = p.key
  from.value = p.from; to.value = p.to
  applyRange()
}
function pickDates () {
  if (!isDay(from.value) || !isDay(to.value)) return
  const d = data.value
  if (from.value > to.value) { rangeError.value = 'Pick a From day on or before the To day.'; return }
  if (d && ((d.min_from && from.value < d.min_from) || (d.today && to.value > d.today))) {
    rangeError.value = `Pick days from ${calendarDay(d.min_from)} to ${calendarDay(d.today)}.`
    return
  }
  chosenPreset.value = ''
  applyRange()
}

async function refresh () {
  refreshing.value = true
  const range = data.value ? { from: data.value.from, to: data.value.to } : rangeNow()
  try {
    const { data: d } = await api.billingAdminInfraCostRefresh(range || {})
    show(d)
    const failed = (d.accounts || []).filter((a) => a.error_code || a.status === 'error')
    if (failed.length) notify.error(`${failed.map((a) => a.name).join(' and ')}: ${failed[0].error || 'AWS could not be read.'}`)
    else notify.success('Read again from AWS.')
  } catch (e) {
    if (e?.response?.status === 429) setWait(e.response.data?.retry_after_seconds)
    else if (e?.response?.status === 400) rangeError.value = apiError(e, 'These days cannot be read.')
    else notify.error(apiError(e, 'AWS could not be read again.'))
  }
  refreshing.value = false
}

// ── what each account shows (built once per answer, so the countdown never redraws a chart) ──
const ownLabel = (a) => (a.own_tag ? "AADML's own" : 'Cost')
const kindLabel = (k) => KINDS[k] || KINDS.other
const lowerFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s)
const note = computed(() => data.value?.cost_note || null)
const spendText = (s) => (s ? `${plural(s.requests, 'request')} = ${money(s.usd)}` : DASH)
function hours (s) {
  const n = Math.round((Number(s) || 0) / 3600)
  return n >= 1 ? plural(n, 'hour') : minutesText(s)
}
const pctText = (p) => (p == null ? DASH : p > 0 && p < 0.1 ? '<0.1%' : `${p < 10 ? p.toFixed(1) : Math.round(p)}%`)
const sumUsd = (list) => list.reduce((t, x) => t + (num(x.usd) || 0), 0)

function tilesFor (a) {
  const f = a.figures
  const tiles = [
    { key: 'own', label: a.own_tag ? "AADML's own" : 'Total', value: money(f.total_usd), sub: a.own_tag ? `Tagged ${a.own_tag.key} = ${a.own_tag.value}` : 'The whole account' },
    { key: 'shared', label: 'Shared', value: money(f.shared_usd), sub: 'Used by AADML and other products' },
    { key: 'account', label: 'Whole account', value: money(f.account_total_usd), sub: `Everything in ${a.account_id}` },
  ]
  if (f.forecast) {
    const fc = f.forecast
    tiles.push({ key: 'forecast', label: 'Forecast for the month', value: money(fc.usd),
      sub: fc.error || (num(fc.rest_usd) != null ? `${money(fc.rest_usd)} still to come, AWS's estimate` : "AWS's estimate") })
  }
  return tiles
}

function dailyChart (a, d) {
  const days = a.figures.daily || []
  const hasShared = a.figures.shared_usd != null || days.some((x) => x.shared_usd != null)
  const bar = { stack: 'cost', borderRadius: 3, borderSkipped: 'bottom', borderWidth: 0, maxBarThickness: 28 }
  const datasets = [{ label: ownLabel(a), data: days.map((x) => num(x.usd)), backgroundColor: OWN, ...bar }]
  if (hasShared) datasets.push({ label: 'Shared', data: days.map((x) => num(x.shared_usd)), backgroundColor: SHARED, ...bar })
  const options = baseOptions({
    plugins: {
      legend: { display: true, position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, color: axisTicks.color, font: { size: 12 } } },
      tooltip: { padding: 10, boxPadding: 4, callbacks: {
        title: (items) => (items.length ? calendarDay(days[items[0].dataIndex]?.date) : ''),
        label: (c) => `${c.dataset.label}: ${c.parsed.y == null ? 'not reported' : money(c.parsed.y)}`,
      } },
    },
    scales: {
      x: { stacked: true, grid: { display: false }, ticks: { ...axisTicks, maxRotation: 0, autoSkip: true, maxTicksLimit: 10 } },
      y: { stacked: true, beginAtZero: true, grid: { color: GRID }, ticks: { ...axisTicks, callback: (val) => `$${val}` } },
    },
  })
  const top = days.filter((x) => num(x.usd) != null).sort((x, y) => num(y.usd) - num(x.usd))[0]
  const summary = `${a.name}, ${calendarDay(d.from)} to ${calendarDay(d.to)}: ${ownLabel(a)} ${money(a.figures.total_usd)}`
    + `${hasShared ? `, shared ${money(a.figures.shared_usd)}` : ''}${top && num(top.usd) ? `; highest on ${calendarDay(top.date)} at ${money(top.usd)}` : ''}.`
  return { data: { labels: days.map((x) => shortDay(x.date)), datasets }, options, summary, hasShared }
}

function sparkFor (r) {
  const days = r.daily || []
  if (days.length < 2) return null
  const top = days.filter((x) => num(x.usd) != null).sort((x, y) => num(y.usd) - num(x.usd))[0]
  return {
    data: { labels: days.map((x) => x.date), datasets: [{ data: days.map((x) => num(x.usd)), borderColor: OWN, backgroundColor: 'rgba(79, 70, 229, .14)', fill: true }] },
    summary: `Daily cost of ${r.name || r.resource_id} over ${plural(days.length, 'day')}${top ? `, highest ${money(top.usd)} on ${calendarDay(top.date)}` : ''}.`,
  }
}

function coverageText (c, d) {
  const sources = []
  if (c.export_from) sources.push(`AWS's Data Export (from ${calendarDay(c.export_from)})`)
  if (c.explorer_from && c.explorer_to) sources.push(`Cost Explorer's 14-day resource data (${calendarDay(c.explorer_from)} to ${calendarDay(c.explorer_to)})`)
  const parts = [sources.length ? `Per-resource costs come from ${sources.join(' and ')}.` : 'No source of per-resource costs has reported yet.']
  if (!c.covered_from) {
    parts.push('No day in this range has per-resource costs yet; the costs on this tab are totals by service only.')
  } else {
    if (c.covered_days != null && c.range_days != null) parts.push(`${c.covered_days} of the ${plural(c.range_days, 'day')} in this range have them.`)
    if (d.from && c.covered_from > d.from) parts.push(`Per-resource costs start on ${calendarDay(c.covered_from)}; days before that show totals by service only.`)
    if (d.to && c.covered_to && c.covered_to < d.to) parts.push(`AWS has not reported per-resource costs after ${calendarDay(c.covered_to)} yet.`)
  }
  return parts.join(' ')
}

const EXPORT_TEXT = {
  waiting: { title: 'The Data Export has not delivered its first file yet.', text: 'AWS normally delivers it within 24 hours of the export being set up; per-resource costs from it appear after that.' },
  error: { title: 'The Data Export could not be read.', text: 'Per-resource costs from it are missing.' },
  never: { title: 'The Data Export has not been read yet.', text: 'Refresh to read it.' },
}
const EXPLORER_TEXT = {
  not_enabled: { title: 'Resource-level data is not turned on in Cost Explorer.', text: 'The account owner turns it on in Cost Explorer preferences (Billing and Cost Management). AWS shows the data within 48 hours after that.' },
  error: { title: "Cost Explorer's resource data could not be read.", text: 'Per-resource costs for the last 14 days are missing.' },
  never: { title: "Cost Explorer's resource data has not been read yet.", text: 'Refresh to read it.' },
}
function coverageWarnings (c) {
  const out = []
  if (c.export_status && c.export_status !== 'ok') {
    out.push({ source: 'export', ...(EXPORT_TEXT[c.export_status] || { title: `The Data Export reports "${c.export_status}".`, text: '' }), error: c.export_error || '' })
  }
  if (c.explorer_status && c.explorer_status !== 'ok') {
    out.push({ source: 'explorer', ...(EXPLORER_TEXT[c.explorer_status] || { title: `Cost Explorer's resource data reports "${c.explorer_status}".`, text: '' }), error: c.explorer_error || '' })
  }
  return out
}
// The empty table's reason. When a source is pending, the warning above already says which and why, so it is not
// repeated here.
function emptyReasons (c, warnings) {
  if (warnings.length) return [`Per-resource costs appear here once ${warnings.length === 1 ? 'the source named above reports' : 'the sources named above report'}.`]
  return [c.covered_from
    ? 'AWS reported no cost tied to a single resource on the covered days.'
    : `None of these days has per-resource data: Cost Explorer keeps only the last 14 days, and the Data Export starts on ${c.export_from ? calendarDay(c.export_from) : 'the day it was set up'}.`]
}

function barRows (list) {
  const rows = list || []
  const max = Math.max(0, ...rows.map((r) => num(r.usd) || 0))
  return rows.map((r) => ({ ...r, size: max > 0 ? Math.max(0, ((num(r.usd) || 0) / max) * 100) : 0 }))
}

const views = computed(() => {
  const d = data.value
  if (!d) return []
  return (d.accounts || []).map((a) => {
    const f = a.figures || null
    const res = a.resources || null
    const items = [...(res?.items || [])].sort((x, y) => (num(y.usd) ?? -Infinity) - (num(x.usd) ?? -Infinity))
    const resTotal = num(res?.total_usd) ?? sumUsd(items)
    const rows = items.map((r) => {
      const share = resTotal > 0 && num(r.usd) != null ? Math.min(100, (num(r.usd) / resTotal) * 100) : null
      return { ...r, share, shareText: pctText(share), spark: sparkFor(r) }
    })
    const c = res?.coverage || {}
    const warnings = res ? coverageWarnings(c) : []
    return {
      a, f, res, rows, resTotal,
      tiles: f ? tilesFor(a) : [],
      chart: f ? dailyChart(a, d) : null,
      coverage: res ? coverageText(c, d) : '',
      warnings,
      emptyReasons: res ? emptyReasons(c, warnings) : [],
      byService: barRows(f?.by_service),
      sharedByService: barRows(f?.shared_by_service),
      byTag: (a.tag_keys || []).map((key) => ({ key, rows: barRows(f?.by_tag?.[key]) })),
    }
  })
})
// The filter keeps AADML's, shared, unallocated and untagged resources, as on the AWS resources tab.
const shown = computed(() => views.value.map((v) => {
  const rows = oursOnly.value ? v.rows.filter((r) => isOurs(r.platform)) : v.rows
  return { rows, hidden: v.rows.length - rows.length, sum: sumUsd(rows) }
}))

const rowId = (acct, id) => `res-row-${acct}-${String(id).replace(/[^A-Za-z0-9_-]/g, '_')}`
const openKey = (acct, id) => `${acct}|${id}`
const isOpen = (acct, id) => open.has(openKey(acct, id))
function toggle (acct, id) { const k = openKey(acct, id); if (open.has(k)) open.delete(k); else open.add(k) }

onMounted(() => load(rangeInUrl()))
onBeforeUnmount(() => {
  clearInterval(ticker)
  // Leaving the tab drops the range from the address; leaving for another page leaves that page's address alone.
  if (window.location.pathname === mountPath) writeUrl(null)
})
</script>
