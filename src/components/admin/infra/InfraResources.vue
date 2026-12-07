<!-- AWS resources: what runs and what is stored in the AADML account (GET /billing/admin/infra-resources/). The
     server keeps the last read; Refresh reads AWS again and is rate-limited there. Every item carries its
     `platform` tag; the default filter shows AADML, shared and untagged items, and hides other products'. -->
<template>
  <div class="res" data-testid="aws-resources">
    <div v-if="info?.account" class="account-line" data-testid="aws-account">
      <Cloud :size="16" aria-hidden="true" />
      <strong>{{ info.account.name }}</strong>
      <span class="mono muted">{{ info.account.account_id }}</span>
      <span class="muted">{{ info.account.region }}</span>
    </div>
    <div class="toolbar">
      <button type="button" class="switch-btn" role="switch" :aria-checked="oursOnly" @click="oursOnly = !oursOnly">
        <span class="track" aria-hidden="true"><span class="thumb"></span></span>
        <span>{{ oursOnly ? 'AADML + shared only' : 'All in the account' }}</span>
      </button>
      <span v-if="info?.fetched_at" class="muted read-at">Read from AWS {{ dateTime(info.fetched_at) }}</span>
      <button type="button" class="btn primary" :disabled="loading || refreshing || waitSeconds > 0" @click="refresh">
        <RefreshCw :size="15" :class="{ spin: refreshing }" aria-hidden="true" />{{ refreshing ? 'Reading AWS…' : 'Refresh' }}
      </button>
    </div>
    <p v-if="waitSeconds > 0" class="wait-note" role="status" data-testid="refresh-wait">Try again in {{ minutesText(waitSeconds) }}.</p>

    <div v-if="loadError && !info" class="banner warn" role="alert"><AlertTriangle :size="16" aria-hidden="true" />
      <span>{{ loadError }}</span><button type="button" class="btn" @click="load">Try again</button></div>
    <div v-else-if="loading && !info" class="skel" style="height:260px" role="status" aria-label="Loading AWS resources"></div>

    <template v-if="info">
      <!-- Each section is read on its own: `error` can name refused sections while the others are listed. -->
      <div v-if="info.error" class="banner warn" role="alert" data-testid="resources-error">
        <AlertTriangle :size="16" aria-hidden="true" />
        <span><strong>{{ info.status === 'error' ? 'AWS could not be read.' : 'Some of the account could not be read.' }}</strong> {{ info.error }}
          <template v-if="info.status === 'error' && data"> The lists below are from the last good read.</template></span>
      </div>
      <div v-if="info.status === 'never' || !data" class="empty-state">
        <Cloud :size="22" aria-hidden="true" />
        <strong>Not read yet</strong>
        <span>Refresh to read the instances, storage and addresses in the account.</span>
      </div>

      <template v-if="data">
        <ul class="summary-strip" aria-label="Summary">
          <li><strong>{{ instances ? instances.length : '—' }}</strong><span>{{ instances?.length === 1 ? 'instance' : 'instances' }}</span></li>
          <li><strong>{{ buckets ? buckets.length : '—' }}</strong><span>{{ buckets?.length === 1 ? 'bucket' : 'buckets' }}</span></li>
          <li><strong>{{ buckets ? bytes(bucketBytes) : '—' }}</strong><span>stored in S3</span></li>
          <li><strong>{{ snapshotTotals ? snapshotTotals.count : '—' }}</strong><span>snapshots<template v-if="snapshotTotals">, {{ snapshotTotals.gb }} GB</template></span></li>
          <li :class="{ flag: idleIps.length }"><strong>{{ ips ? idleIps.length : '—' }}</strong><span>unattached IPs</span></li>
        </ul>

        <section class="block" aria-labelledby="r-inst">
          <h3 id="r-inst">Instances</h3>
          <p v-if="!instances" class="unavailable">Not available: see the message above.</p>
          <ul v-else class="inst-grid" data-testid="instances">
            <li v-for="i in instances" :key="i.id" class="inst">
              <div class="inst-top">
                <div class="inst-name"><strong>{{ i.name || i.id }}</strong><small class="mono muted">{{ i.id }}</small></div>
                <span class="badge" :class="stateClass(i.state)">{{ i.state }}</span>
              </div>
              <dl class="kv">
                <div><dt>Type</dt><dd class="mono">{{ i.type }}</dd></div>
                <div><dt>vCPU</dt><dd>{{ i.vcpus ?? '—' }}</dd></div>
                <div><dt>Memory</dt><dd>{{ i.memory_mib != null ? `${(i.memory_mib / 1024).toFixed(i.memory_mib % 1024 ? 1 : 0)} GiB` : '—' }}</dd></div>
                <div><dt>Zone</dt><dd>{{ i.az || '—' }}</dd></div>
                <div><dt>Launched</dt><dd>{{ day(i.launched_at) }}</dd></div>
                <div><dt>IPs</dt><dd class="mono">{{ [i.public_ip, i.private_ip].filter(Boolean).join(', ') || '—' }}</dd></div>
              </dl>
              <div class="inst-foot">
                <span class="badge tag" :class="`p-${i.platform || 'none'}`">{{ platformLabel(i.platform) }}</span>
                <span v-for="v in i.volumes || []" :key="v.id" class="chip" :title="v.id">{{ v.size_gb }} GB {{ v.type }}<template v-if="v.device">&nbsp;<span class="mono muted">{{ v.device }}</span></template></span>
              </div>
            </li>
            <li v-if="!instances.length" class="inst empty-row">No instance under this filter.</li>
          </ul>
        </section>

        <section class="block" aria-labelledby="r-s3">
          <h3 id="r-s3">S3 buckets</h3>
          <p v-if="!buckets" class="unavailable">Not available: see the message above.</p>
          <template v-else>
            <div v-if="buckets.length" class="bucket-chart" role="img" :aria-label="bucketSummary">
              <Bar :data="bucketData" :options="bucketOptions" />
            </div>
            <div class="table-scroll">
              <table class="itbl" data-testid="buckets">
                <thead><tr><th scope="col">Bucket</th><th scope="col">Region</th><th scope="col" class="r">Size</th><th scope="col" class="r">Objects</th><th scope="col">Measured</th><th scope="col">Created</th><th scope="col">Tag</th></tr></thead>
                <tbody>
                  <tr v-for="b in buckets" :key="b.name"><td class="mono">{{ b.name }}</td><td>{{ b.region }}</td><td class="r">{{ bytes(b.size_bytes) }}</td>
                    <td class="r">{{ count(b.objects) }}</td><td>{{ b.measured_on || '—' }}</td><td>{{ day(b.created_at) }}</td>
                    <td><span class="badge tag" :class="`p-${b.platform || 'none'}`">{{ platformLabel(b.platform) }}</span></td></tr>
                  <tr v-if="!buckets.length"><td colspan="7" class="empty-row">No bucket under this filter.</td></tr>
                </tbody>
              </table>
            </div>
            <p class="muted small">AWS measures bucket size once a day.</p>
          </template>
        </section>

        <div class="two-col">
          <section class="block" aria-labelledby="r-vol">
            <h3 id="r-vol">Unattached volumes</h3>
            <p v-if="!volumes" class="unavailable">Not available: see the message above.</p>
            <div v-else class="table-scroll">
              <table class="itbl" data-testid="volumes">
                <thead><tr><th scope="col">Volume</th><th scope="col" class="r">Size</th><th scope="col">Type</th><th scope="col">Created</th><th scope="col">Tag</th></tr></thead>
                <tbody>
                  <tr v-for="v in volumes" :key="v.id"><td><span class="who"><strong v-if="v.name">{{ v.name }}</strong><span class="mono">{{ v.id }}</span></span></td>
                    <td class="r">{{ v.size_gb }} GB</td><td>{{ v.type }}</td><td>{{ day(v.created_at) }}</td>
                    <td><span class="badge tag" :class="`p-${v.platform || 'none'}`">{{ platformLabel(v.platform) }}</span></td></tr>
                  <tr v-if="!volumes.length"><td colspan="5" class="empty-row">None. Every volume is attached.</td></tr>
                </tbody>
              </table>
            </div>
          </section>

          <section class="block" aria-labelledby="r-ip">
            <h3 id="r-ip">Elastic IPs</h3>
            <p v-if="!ips" class="unavailable">Not available: see the message above.</p>
            <div v-else class="table-scroll">
              <table class="itbl" data-testid="elastic-ips">
                <thead><tr><th scope="col">Address</th><th scope="col">Attached to</th><th scope="col">Tag</th></tr></thead>
                <tbody>
                  <tr v-for="e in ips" :key="e.ip"><td class="mono">{{ e.ip }}</td>
                    <td><span v-if="e.attached_to" class="mono">{{ e.attached_to }}</span><span v-else class="badge warn">Billed while unattached</span></td>
                    <td><span class="badge tag" :class="`p-${e.platform || 'none'}`">{{ platformLabel(e.platform) }}</span></td></tr>
                  <tr v-if="!ips.length"><td colspan="3" class="empty-row">No Elastic IP under this filter.</td></tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <section class="block" aria-labelledby="r-snap">
          <h3 id="r-snap">Snapshots</h3>
          <p v-if="!snapshotTotals" class="unavailable">Not available: see the message above.</p>
          <template v-else>
            <p class="snap-line"><strong>{{ snapshotTotals.count }}</strong> {{ snapshotTotals.count === 1 ? 'snapshot' : 'snapshots' }},
              <strong>{{ snapshotTotals.gb }} GB</strong><span v-if="oursOnly && snapshotTotals.count !== (data.snapshots.count || 0)" class="muted">
                ({{ data.snapshots.count || 0 }} in the whole account, {{ data.snapshots.total_gb || 0 }} GB)</span></p>
            <details v-if="snapshots?.length" class="as-table"><summary>Show the list</summary>
              <div class="table-scroll">
                <table class="itbl">
                  <thead><tr><th scope="col">Snapshot</th><th scope="col" class="r">Size</th><th scope="col">Created</th><th scope="col">Description</th><th scope="col">Tag</th></tr></thead>
                  <tbody>
                    <tr v-for="s in snapshots" :key="s.id"><td><span class="who"><strong v-if="s.name">{{ s.name }}</strong><span class="mono">{{ s.id }}</span></span></td>
                      <td class="r">{{ s.size_gb }} GB</td><td>{{ day(s.created_at) }}</td><td>{{ s.description || '—' }}</td>
                      <td><span class="badge tag" :class="`p-${s.platform || 'none'}`">{{ platformLabel(s.platform) }}</span></td></tr>
                  </tbody>
                </table>
              </div>
            </details>
          </template>
        </section>

        <section class="block" aria-labelledby="r-billed">
          <h3 id="r-billed">Billed but not listed</h3>
          <p class="muted small">Services AWS charged this month that the lists above do not show, so nothing paid for is hidden.</p>
          <p v-if="data.billed_not_listed == null" class="unavailable">Not available: see the message above.</p>
          <table v-else class="itbl" data-testid="billed-not-listed">
            <thead><tr><th scope="col">Service</th><th scope="col" class="r">This month</th></tr></thead>
            <tbody>
              <tr v-for="b in data.billed_not_listed" :key="b.service"><td>{{ b.service }}</td><td class="r">{{ usd(b.usd) }}</td></tr>
              <tr v-if="!data.billed_not_listed.length"><td colspan="2" class="empty-row">Nothing. Every charged service is listed above.</td></tr>
            </tbody>
          </table>
        </section>
      </template>
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Bar } from 'vue-chartjs'
import { AlertTriangle, Cloud, RefreshCw } from 'lucide-vue-next'
import api from '../../../services/api'
import { notify } from '../../../composables/useNotify'
import { baseOptions, axisTicks } from '../learning/learningCharts'
import { GRID } from './infraCharts'
import { bytes, count, dateTime, day, isOurs, minutesText, platformLabel } from './infraFormat'

const info = ref(null)
const loading = ref(true)
const refreshing = ref(false)
const loadError = ref('')
const waitSeconds = ref(0)
const oursOnly = ref(true)
let ticker = null

const data = computed(() => info.value?.data || null)
// A section AWS refused comes back null: it stays null here so the page says it is not available, never "none".
const keep = (list) => (list == null ? null : oursOnly.value ? list.filter((x) => isOurs(x.platform)) : list)
const instances = computed(() => keep(data.value?.instances))
const buckets = computed(() => keep(data.value?.buckets))
const volumes = computed(() => keep(data.value?.volumes_unattached))
const ips = computed(() => keep(data.value?.elastic_ips))
const idleIps = computed(() => (ips.value || []).filter((e) => !e.attached_to))
const snapshots = computed(() => keep(data.value?.snapshots?.items))
// The listed items give the filtered totals; when AWS sent only the totals, those are shown as they came.
const snapshotTotals = computed(() => {
  const s = data.value?.snapshots
  if (!s) return null
  if (!oursOnly.value || !(s.items || []).length) return { count: s.count || 0, gb: s.total_gb || 0 }
  return { count: snapshots.value.length, gb: snapshots.value.reduce((t, x) => t + (Number(x.size_gb) || 0), 0) }
})
const bucketBytes = computed(() => (buckets.value || []).reduce((t, b) => t + (Number(b.size_bytes) || 0), 0))

function stateClass (s) { return s === 'running' ? 'good' : s === 'stopped' || s === 'terminated' ? 'neutral' : 'warn' }
const usd = (v) => `$${Number(v ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const GB = 1024 ** 3
const bucketData = computed(() => {
  const sorted = [...(buckets.value || [])].sort((a, b) => (Number(b.size_bytes) || 0) - (Number(a.size_bytes) || 0))
  return { labels: sorted.map((b) => b.name), datasets: [{ label: 'Size (GB)', data: sorted.map((b) => (b.size_bytes == null ? null : Number(b.size_bytes) / GB)),
    backgroundColor: '#0ea5e9', borderRadius: 4, maxBarThickness: 22 }] }
})
const bucketOptions = baseOptions({
  indexAxis: 'y',
  interaction: { mode: 'nearest', intersect: true },
  plugins: { legend: { display: false }, tooltip: { padding: 10, callbacks: { label: (c) => bytes(c.parsed.x * GB) } } },
  scales: { x: { beginAtZero: true, grid: { color: GRID }, ticks: { ...axisTicks, callback: (v) => `${v} GB` } }, y: { grid: { display: false }, ticks: axisTicks } },
})
const bucketSummary = computed(() => {
  const top = bucketData.value.labels[0]
  return `${(buckets.value || []).length} buckets hold ${bytes(bucketBytes.value)} in total${top ? `; the largest is ${top}` : ''}.`
})

function apiError (e, fallback) { return e?.response?.data?.detail || e?.response?.data?.error || fallback }
function setWait (s) {
  waitSeconds.value = Math.max(0, Number(s) || 0)
  clearInterval(ticker)
  if (waitSeconds.value > 0) ticker = setInterval(() => { waitSeconds.value = Math.max(0, waitSeconds.value - 1); if (!waitSeconds.value) clearInterval(ticker) }, 1000)
}
function show (d) { info.value = d; setWait(d?.refresh?.wait_seconds) }

async function load () {
  loading.value = true; loadError.value = ''
  try { const { data: d } = await api.billingAdminInfraResources(); show(d) }
  catch (e) { loadError.value = apiError(e, 'The AWS resources could not be loaded.') }
  loading.value = false
}

async function refresh () {
  refreshing.value = true
  try {
    const { data: d } = await api.billingAdminInfraResourcesRefresh()
    show(d)
    if (d.status === 'error') notify.error(d.error || 'AWS could not be read.')
    else notify.success('Read again from AWS.')
  } catch (e) {
    if (e?.response?.status === 429) setWait(e.response.data?.retry_after_seconds)
    else notify.error(apiError(e, 'AWS could not be read again.'))
  }
  refreshing.value = false
}

onMounted(load)
onBeforeUnmount(() => clearInterval(ticker))
</script>
