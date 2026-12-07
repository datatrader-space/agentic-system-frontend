<!-- Live load: how busy the production server is now and over the last hours (GET /billing/admin/infra-monitor/).
     The monitor keeps one sample every 15 seconds for 72 hours; this tab reads it again every 15 seconds while the
     browser tab is visible. Clicking a moment on any chart opens what the server was doing then. -->
<template>
  <div class="live" data-testid="live-load">
    <div class="toolbar">
      <div class="segmented" role="group" aria-label="Time range">
        <button v-for="h in RANGES" :key="h" type="button" :class="{ active: hours === h }" :aria-pressed="hours === h"
                :data-hours="h" @click="setHours(h)">{{ h }} h</button>
      </div>
      <!-- Not a live region: it changes every 15 seconds and would talk over the page. -->
      <div class="live-state">
        <span class="pulse" :class="{ paused: paused || hidden }" aria-hidden="true"></span>
        <span v-if="paused">Updates paused</span>
        <span v-else-if="hidden">Paused while this browser tab is hidden</span>
        <span v-else-if="data?.now">Live, sample from {{ clock(data.now.at) }}<template v-if="data.now.age_s != null"> ({{ seconds(data.now.age_s) }} old)</template></span>
        <span v-else>Live</span>
      </div>
      <button type="button" class="btn ghost" :aria-pressed="paused" @click="togglePause">
        <component :is="paused ? Play : Pause" :size="15" aria-hidden="true" />{{ paused ? 'Resume' : 'Pause' }}
      </button>
    </div>

    <div v-if="loadError && !data" class="banner warn" role="alert"><AlertTriangle :size="16" aria-hidden="true" />
      <span>{{ loadError }}</span><button type="button" class="btn" @click="load()">Try again</button></div>
    <div v-else-if="loading && !data" class="skel" style="height:320px" role="status" aria-label="Loading live load"></div>

    <template v-if="data">
      <div v-if="loadError" class="banner warn" role="alert"><AlertTriangle :size="16" aria-hidden="true" />
        <span>Could not update. The figures below are from {{ clock(data.now?.at) }}.</span></div>

      <div v-if="!now" class="empty-state" data-testid="live-empty">
        <Activity :size="22" aria-hidden="true" />
        <strong>No samples yet: the monitor records one every 15 seconds</strong>
        <span>This page updates by itself when the first sample arrives.</span>
      </div>

      <template v-else>
        <div v-if="hostDown" class="banner warn" role="alert" data-testid="host-warning">
          <ServerOff :size="16" aria-hidden="true" />
          <span><strong>Server CPU and memory are not being reported.</strong>
            The host sampler {{ now.host?.state === 'missing' ? 'has not sent a reading' : 'stopped sending readings' }}, so
            CPU and memory are blank. Chat and run host numbers below are still current.</span>
        </div>

        <ul class="tiles" aria-label="Right now">
          <li v-for="t in tiles" :key="t.key" class="tile" :data-tile="t.key">
            <span class="tile-label">{{ t.label }}</span>
            <strong class="tile-value">{{ t.value }}</strong>
            <small class="tile-sub">{{ t.sub }}</small>
            <div class="spark" aria-hidden="true"><Line :data="spark(t.series, t.color)" :options="sparkOptions" /></div>
          </li>
        </ul>
      </template>

      <template v-if="points.length">
        <div class="chart-grid">
          <section class="panel" aria-labelledby="c-cpu">
            <div class="panel-head">
              <h3 id="c-cpu">CPU</h3>
              <label class="switch"><input v-model="cpuParts" type="checkbox"><span>Each part</span></label>
            </div>
            <div class="chart-box" role="img" :aria-label="summary('Server CPU', 'cpu_pct', pct)">
              <Line :data="cpuData" :options="cpuOptions" :plugins="[eventsPlugin]" />
            </div>
          </section>

          <section class="panel" aria-labelledby="c-mem">
            <div class="panel-head"><h3 id="c-mem">Memory by part</h3></div>
            <div class="chart-box" role="img" :aria-label="summary('Server memory used', 'mem_used_mb', mb)">
              <Line :data="memData" :options="memOptions" :plugins="[eventsPlugin]" />
            </div>
          </section>

          <section class="panel" aria-labelledby="c-chats">
            <div class="panel-head"><h3 id="c-chats">Chats</h3></div>
            <div class="chart-box" role="img" :aria-label="`${summary('Answers running', 'running', count)} ${summary('Waiting', 'queued', count)}`">
              <Line :data="chatData" :options="chatOptions" :plugins="[eventsPlugin]" />
            </div>
          </section>

          <section class="panel" aria-labelledby="c-hosts">
            <div class="panel-head"><h3 id="c-hosts">Run hosts</h3></div>
            <div class="chart-box" role="img" :aria-label="summary('Run hosts running', 'hosts', count)">
              <Line :data="hostData" :options="hostOptions" :plugins="[eventsPlugin]" />
            </div>
          </section>
        </div>

        <div class="below-charts">
          <p class="hint"><MousePointerClick :size="14" aria-hidden="true" /> Click a moment on any chart to see who was using the server then.</p>
          <form class="moment-form" @submit.prevent="openTyped">
            <label for="moment-at">Open a moment</label>
            <input id="moment-at" v-model="typedAt" type="datetime-local" step="1" :min="toLocalInput(points[0]?.at)" :max="toLocalInput(points[points.length - 1]?.at)">
            <button type="submit" class="btn" :disabled="!typedAt">Open</button>
          </form>
        </div>

        <details v-if="data.events?.length" class="events">
          <summary>{{ plural(data.events.length, 'run host change') }} in this range</summary>
          <ul>
            <li v-for="(e, i) in data.events" :key="i"><time :datetime="e.at">{{ dateTime(e.at) }}</time>
              <span class="badge" :class="e.kind === 'stop' || e.kind === 'cordon' ? 'warn' : 'neutral'">{{ e.kind }}</span>
              <span class="mono">{{ e.service }}</span>: {{ e.detail }}</li>
          </ul>
        </details>
      </template>

      <section v-if="now" class="right-now" aria-labelledby="right-now">
        <h2 id="right-now" class="section-title">Right now</h2>
        <div class="now-grid">
          <section class="panel" aria-labelledby="now-people"><h3 id="now-people">People</h3><InfraPeople :people="now.people || []" /></section>
          <section class="panel" aria-labelledby="now-parts"><h3 id="now-parts">What uses memory now</h3>
            <InfraParts :parts="now.parts || []" :total-mb="now.host?.mem_total_mb ?? null" :order="partKeys" /></section>
        </div>
        <section class="panel" aria-labelledby="now-hosts"><h3 id="now-hosts">Run hosts</h3><InfraRunHosts :hosts="now.run_hosts || []" /></section>
      </section>

      <p class="foot">Kept for {{ data.retention_hours || 72 }} hours, then deleted. One sample every {{ data.sample_seconds || 15 }} seconds.</p>
    </template>

    <InfraMomentDrawer :open="drawer.open" :at="drawer.at" :moment="drawer.moment" :loading="drawer.loading"
                       :error="drawer.error" :order="partKeys" @close="drawer.open = false" />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { Line } from 'vue-chartjs'
import { Activity, AlertTriangle, MousePointerClick, Pause, Play, ServerOff } from 'lucide-vue-next'
import api from '../../../services/api'
import InfraPeople from './InfraPeople.vue'
import InfraRunHosts from './InfraRunHosts.vue'
import InfraParts from './InfraParts.vue'
import InfraMomentDrawer from './InfraMomentDrawer.vue'
import { SERIES, eventsPlugin, lineSet, partColor, sparkOptions, timeOptions } from './infraCharts'
import { axisLabel, clock, count, dateTime, day, mb, num, pct, plural, seconds } from './infraFormat'

const RANGES = [1, 6, 24, 72]
const POLL_MS = 15000

const hours = ref(6)
const data = ref(null)
const loading = ref(true)
const loadError = ref('')
const paused = ref(false)
const hidden = ref(typeof document !== 'undefined' && document.hidden)
const cpuParts = ref(false)
const typedAt = ref('')
let timer = null
let seq = 0

function apiError (e, fallback) { return e?.response?.data?.detail || e?.response?.data?.error || fallback }

async function load () {
  const mine = ++seq
  loading.value = true
  try {
    const { data: d } = await api.billingAdminInfraMonitor(hours.value)
    if (mine !== seq) return
    data.value = d
    loadError.value = ''
  } catch (e) {
    if (mine !== seq) return
    loadError.value = apiError(e, 'The live load could not be loaded.')
  } finally {
    if (mine === seq) loading.value = false
  }
}

function setHours (h) { if (hours.value !== h) { hours.value = h; load() } }
function tick () { if (!paused.value && !document.hidden) load() }
function togglePause () { paused.value = !paused.value; if (!paused.value) load() }
function onVisibility () { hidden.value = document.hidden; if (!document.hidden && !paused.value) load() }

onMounted(() => {
  load()
  timer = setInterval(tick, POLL_MS)
  document.addEventListener('visibilitychange', onVisibility)
})
onBeforeUnmount(() => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisibility) })

// ── the data ──────────────────────────────────────────────────────────────
const now = computed(() => data.value?.now || null)
const hostDown = computed(() => !!now.value && ['stale', 'missing'].includes(now.value.host?.state))
const points = computed(() => data.value?.series?.points || [])
const partsMeta = computed(() => data.value?.parts || [])
const partKeys = computed(() => partsMeta.value.map((p) => p.key))
const labels = computed(() => points.value.map((p) => axisLabel(p.at, hours.value)))
const titles = computed(() => points.value.map((p) => `${day(p.at)}, ${clock(p.at)}`))
const col = (key) => points.value.map((p) => num(p[key]))

// Each event sits on the sample nearest to it.
const eventItems = computed(() => {
  const times = points.value.map((p) => Date.parse(p.at))
  if (!times.length) return []
  return (data.value?.events || []).map((e) => {
    const t = Date.parse(e.at)
    let best = 0
    for (let i = 1; i < times.length; i++) if (Math.abs(times[i] - t) < Math.abs(times[best] - t)) best = i
    return { index: best, text: `${e.kind} ${e.service}: ${e.detail}` }
  })
})

function summary (label, key, fmt) {
  const vals = col(key).filter((v) => v != null)
  if (!vals.length) return `${label}: not reported in this range.`
  return `${label} over the last ${hours.value} hours: now ${fmt(vals[vals.length - 1])}, highest ${fmt(Math.max(...vals))}, lowest ${fmt(Math.min(...vals))}.`
}

// ── tiles ─────────────────────────────────────────────────────────────────
const tiles = computed(() => {
  const n = now.value
  if (!n) return []
  const h = n.host || {}
  const c = n.chats || {}
  const hosts = n.run_hosts || []
  const limit = hosts.reduce((s, x) => s + (Number(x.limit) || 0), 0)
  const running = hosts.reduce((s, x) => s + (Number(x.running) || 0), 0)
  const down = hostDown.value
  return [
    { key: 'cpu', label: 'Server CPU', value: down ? '—' : pct(h.cpu_pct), color: SERIES.cpu, series: 'cpu_pct',
      sub: down ? 'Not reported' : `${h.cpus ?? '—'} CPUs, load ${h.load1 ?? '—'}` },
    { key: 'mem', label: 'Memory used', value: down ? '—' : `${mb(h.mem_used_mb)} / ${mb(h.mem_total_mb)}`, color: SERIES.mem, series: 'mem_used_mb',
      sub: down ? 'Not reported' : `${mb(h.mem_available_mb)} available` },
    { key: 'running', label: 'Answers running', value: count(c.running), color: SERIES.running, series: 'running',
      sub: `on ${plural(hosts.length, 'run host')}` },
    { key: 'queued', label: 'Waiting', value: count(c.queued), color: SERIES.queued, series: 'queued',
      sub: c.oldest_wait_s ? `oldest ${seconds(c.oldest_wait_s)}` : 'nobody waiting' },
    { key: 'open', label: 'Open chats', value: count(c.open), color: SERIES.open, series: 'open',
      sub: `${count(c.idle_open)} idle` },
    { key: 'hosts', label: 'Run hosts running', value: count(hosts.length), color: SERIES.hosts, series: 'hosts',
      sub: `${running} of ${limit} answer slots in use` },
  ]
})

function spark (key, color) {
  const tail = points.value.slice(-120)
  return { labels: tail.map((p) => p.at), datasets: [lineSet(key, tail.map((p) => num(p[key])), color, { fill: 'origin', backgroundColor: `${color}22` })] }
}

// ── charts ────────────────────────────────────────────────────────────────
const pickOpts = computed(() => ({ titles: titles.value, events: eventItems.value, onPick: openAt }))

const cpuData = computed(() => {
  const sets = [lineSet('Server CPU', col('cpu_pct'), SERIES.cpu, { fill: 'origin', backgroundColor: `${SERIES.cpu}1f` })]
  if (cpuParts.value) {
    partsMeta.value.forEach((p, i) => {
      if (p.key === 'system') return
      sets.push(lineSet(p.label, points.value.map((pt) => num(pt.parts_cpu?.[p.key])), partColor(p.key, i), { borderWidth: 1 }))
    })
  }
  return { labels: labels.value, datasets: sets }
})
const cpuOptions = computed(() => timeOptions({ ...pickOpts.value, format: (v) => `${Math.round(v)}%`, y: { suggestedMax: 100 } }))

const memData = computed(() => {
  const sets = partsMeta.value.map((p, i) => lineSet(p.label, points.value.map((pt) => num(pt.parts_mem?.[p.key])), partColor(p.key, i), {
    stack: 'parts', fill: i === 0 ? 'origin' : '-1', backgroundColor: `${partColor(p.key, i)}99`, borderWidth: 1, tension: 0,
  }))
  const total = points.value.map((p) => (num(p.mem_used_mb) != null && num(p.mem_available_mb) != null ? num(p.mem_used_mb) + num(p.mem_available_mb) : null))
  sets.push(lineSet('Server total', total, SERIES.total, { stack: 'total', borderDash: [5, 4], borderWidth: 1.5, tension: 0 }))
  sets.push(lineSet('Server used', col('mem_used_mb'), SERIES.used, { stack: 'used', borderWidth: 1.5, tension: 0 }))
  return { labels: labels.value, datasets: sets }
})
const memOptions = computed(() => timeOptions({ ...pickOpts.value, stacked: true, format: mb }))

const chatData = computed(() => ({
  labels: labels.value,
  datasets: [
    lineSet('Answers running', col('running'), SERIES.running),
    lineSet('Waiting', col('queued'), SERIES.queued),
    lineSet('Open chats', col('open'), SERIES.open, { borderWidth: 1.5 }),
    lineSet('Idle open chats', col('idle_open'), SERIES.idle, { borderWidth: 1.5, borderDash: [3, 3] }),
    lineSet('Oldest wait (s)', col('oldest_wait_s'), SERIES.wait, { yAxisID: 'y2', borderWidth: 1.5, borderDash: [6, 3] }),
  ],
}))
const chatOptions = computed(() => timeOptions({ ...pickOpts.value, format: (v) => Math.round(v), y: { ticks: { precision: 0 } },
  y2: { title: { display: true, text: 'Wait (s)', font: { size: 11 } } } }))

const hostData = computed(() => ({
  labels: labels.value,
  datasets: [
    lineSet('Run hosts running', col('hosts'), SERIES.hosts, { stepped: true, tension: 0, fill: 'origin', backgroundColor: `${SERIES.hosts}1f` }),
    lineSet('Answer limit, all hosts', col('limit_total'), SERIES.limit, { stepped: true, tension: 0, borderDash: [5, 4], yAxisID: 'y2', borderWidth: 1.5 }),
  ],
}))
const hostOptions = computed(() => timeOptions({ ...pickOpts.value, format: (v) => Math.round(v), y: { ticks: { precision: 0 } },
  y2: { title: { display: true, text: 'Answer limit', font: { size: 11 } }, ticks: { precision: 0 } } }))

// ── one moment ────────────────────────────────────────────────────────────
const drawer = reactive({ open: false, at: '', moment: null, loading: false, error: '' })
async function openMoment (at) {
  Object.assign(drawer, { open: true, at, moment: null, loading: true, error: '' })
  try {
    const { data: m } = await api.billingAdminInfraMoment(at)
    if (drawer.at === at) drawer.moment = m
  } catch (e) {
    if (drawer.at !== at) return
    drawer.error = e?.response?.status === 404 ? 'No sample was recorded near this moment.' : apiError(e, 'This moment could not be loaded.')
  } finally {
    if (drawer.at === at) drawer.loading = false
  }
}
function openAt (index) { const p = points.value[index]; if (p) openMoment(p.at) }
function openTyped () { if (typedAt.value) openMoment(new Date(typedAt.value).toISOString()) }
function toLocalInput (iso) {
  if (!iso) return undefined
  const d = new Date(iso); const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

defineExpose({ openMoment, openAt, load })
</script>
