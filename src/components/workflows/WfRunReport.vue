<!--
  The Run panel's report (ADM-1490 "aggregate over time"): what a test or a whole-video analysis found, organised, made
  in the page from its answered frames (src/components/workflows/runReport.js). It follows the frames as they arrive
  (at most once a second) and is final when the test ends. Totals of each Count crossings step, the Outputs values,
  the tracked objects per class, the speeds (typical per object, and the objects typically over the Speed step's
  "Too fast", each with its picture from the video and a button that shows that moment), and a chart of the totals over
  the video. Download as CSV, or print it (or save it as a PDF from the print window).
-->
<template>
  <section v-if="hasAnything" class="wrr" aria-labelledby="wrr-h" data-test="wrr">
    <div class="wrr-head">
      <h3 id="wrr-h" class="wrr-title">Report</h3>
      <span class="wrr-state" :class="{ 'is-live': running }">{{ running ? 'Updates as frames are answered' : 'Final' }}</span>
      <span class="wrr-grow" />
      <button type="button" class="wfb-btn is-small" data-test="wrr-csv" @click="downloadCsv"><Icon icon="lucide:download" aria-hidden="true" />Download CSV</button>
      <button type="button" class="wfb-btn is-small" data-test="wrr-print" @click="printReport"><Icon icon="lucide:printer" aria-hidden="true" />Print or save as PDF</button>
    </div>
    <p class="wrr-cover">{{ coverText }}</p>

    <div v-if="report.totals.length" class="wrr-tiles" data-test="wrr-totals">
      <div v-for="t in report.totals" :key="t.id" class="wrr-tile">
        <span class="wrr-tile__name">{{ t.title }}</span>
        <strong class="wrr-tile__n">{{ t.total.toLocaleString() }}</strong>
        <small v-if="t.in && t.out">{{ t.in.toLocaleString() }} in, {{ t.out.toLocaleString() }} out</small>
      </div>
    </div>

    <dl v-if="report.values.length" class="wrr-dl" data-test="wrr-values">
      <template v-for="v in report.values" :key="v.name"><dt>{{ v.name }}</dt><dd>{{ shownValue(v.value) }}</dd></template>
    </dl>

    <div v-if="report.objects" class="wrr-block" data-test="wrr-objects">
      <h4 class="wrr-sub">Objects seen</h4>
      <p class="wrr-line"><strong>{{ report.objects.count.toLocaleString() }}</strong> tracked by {{ report.objects.title }}<template v-if="report.objects.byClass.length">: {{ classList(report.objects.byClass) }}</template>.</p>
      <p class="wrr-note">Everything seen anywhere in the picture. One object hidden and seen again can count twice; the totals above count each crossing once.</p>
    </div>

    <div v-if="report.speed" class="wrr-block" data-test="wrr-speed">
      <h4 class="wrr-sub">Speed</h4>
      <dl class="wrr-dl">
        <dt>Typical</dt><dd>{{ speedText(report.speed.median) }}</dd>
        <dt>9 in 10 below</dt><dd>{{ speedText(report.speed.p90) }}</dd>
        <dt>Fastest</dt><dd>{{ report.speed.fastest ? `${speedText(report.speed.fastest.typical)}, ${report.speed.fastest.class} #${report.speed.fastest.track}` : 'Not measured yet' }}</dd>
        <template v-if="report.speed.limit !== null">
          <dt>Typically over {{ report.speed.limit }} {{ report.speed.unit }}</dt>
          <dd><strong>{{ report.speed.over.length.toLocaleString() }}</strong><template v-if="report.speed.overByClass.length">: {{ classList(report.speed.overByClass) }}</template></dd>
        </template>
      </dl>
      <p class="wrr-note">Each object's typical speed is the middle of its readings ({{ minReadings }} or more), so one frame's jump does not make it fast. <span data-test="wrr-scale">{{ scaleNote }}</span></p>

      <div v-if="report.speed.over.length" class="wrr-tablewrap">
        <table class="wrr-table" data-test="wrr-over">
          <caption class="wrr-sr">Objects typically over {{ report.speed.limit }} {{ report.speed.unit }}, fastest first</caption>
          <thead><tr><th scope="col">Picture</th><th scope="col">Object</th><th scope="col" class="is-n">Typical</th><th scope="col" class="is-n">Top</th><th scope="col">Seen at</th></tr></thead>
          <tbody>
            <tr v-for="r in report.speed.over" :key="r.track">
              <td><img v-if="thumbs[r.track]" class="wrr-thumb" :src="thumbs[r.track]" :alt="`${r.class} #${r.track}`" width="64" height="48"><span v-else class="wrr-thumb is-empty" aria-hidden="true" /></td>
              <td>{{ r.class }} #{{ r.track }}</td>
              <td class="is-n">{{ speedText(r.typical) }}</td>
              <td class="is-n">{{ speedText(r.top) }}</td>
              <td><button type="button" class="wrr-at" :aria-label="`Show ${r.class} #${r.track} at ${clockText(r.at)} in the video`" @click="$emit('seek', r.at)">{{ clockText(r.at) }}</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <figure v-if="chart" class="wrr-chart" data-test="wrr-chart">
      <figcaption class="wrr-sub">Totals over the video</figcaption>
      <ul v-if="chart.lines.length > 1" class="wrr-legend">
        <li v-for="l in chart.lines" :key="l.id"><span class="wrr-swatch" :style="{ background: l.color }" aria-hidden="true" />{{ l.title }}</li>
      </ul>
      <div class="wrr-plot" @pointermove="hover" @pointerleave="hoverAt = null">
        <svg ref="svg" :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="chartLabel" preserveAspectRatio="none" class="wrr-svg">
          <g class="wrr-grid">
            <line v-for="y in chart.yTicks" :key="`g${y.v}`" :x1="PAD.l" :x2="W - PAD.r" :y1="y.y" :y2="y.y" />
          </g>
          <path v-for="l in chart.lines" :key="l.id" :d="l.d" :stroke="l.color" class="wrr-line-path" />
          <line v-if="hoverAt" :x1="hoverAt.x" :x2="hoverAt.x" :y1="PAD.t" :y2="H - PAD.b" class="wrr-cross" />
        </svg>
        <div class="wrr-ylab">
          <span v-for="y in chart.yTicks" :key="`l${y.v}`" :style="{ top: `${(y.y / H) * 100}%` }">{{ y.v.toLocaleString() }}</span>
        </div>
        <div class="wrr-xlab"><span>{{ clockText(chart.x0) }}</span><span>{{ clockText(chart.x1) }}</span></div>
        <div v-if="hoverAt" class="wrr-tip" :style="{ left: `${(hoverAt.x / W) * 100}%` }" role="status">
          <strong>{{ clockText(hoverAt.t) }}</strong>
          <span v-for="v in hoverAt.values" :key="v.id"><i class="wrr-swatch" :style="{ background: v.color }" aria-hidden="true" />{{ v.title }} {{ v.n.toLocaleString() }}</span>
        </div>
      </div>
    </figure>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { Icon } from '@iconify/vue'
import { buildReport, clockText, MIN_READINGS, reportCsv, scaleNote as scaleNoteOf } from './runReport.js'

const props = defineProps({
  timeline: { type: Object, default: null },   // the panel's BoxTimeline (its frames, in time order)
  revision: { type: Number, default: 0 },      // bumped by the panel when a frame is added
  nodes: { type: Array, default: () => [] },
  titleOf: { type: Function, default: (id) => id },
  running: { type: Boolean, default: false },  // frames are still arriving
  videoUrl: { type: String, default: '' },     // the video played (a file): each fast object's picture is taken from it
  name: { type: String, default: 'workflow' },
})
defineEmits(['seek'])
const minReadings = MIN_READINGS
const scaleNote = computed(() => (report.value.speed ? scaleNoteOf(report.value.speed.scale, report.value.speed.unit) : ''))

// ── the report, made at most once a second while frames arrive ──
const report = shallowRef(buildReport([], []))
let timer = null
let lastMade = 0
function make() {
  timer = null; lastMade = Date.now()
  report.value = buildReport(props.timeline?.frames || [], props.nodes, props.titleOf)
}
watch(() => [props.revision, props.timeline, props.nodes, props.running], () => {
  if (timer) return
  const wait = props.running ? Math.max(0, 1000 - (Date.now() - lastMade)) : 0
  timer = setTimeout(make, wait)
}, { immediate: true })
onBeforeUnmount(() => { clearTimeout(timer); timer = null; thumbRun += 1 })

const hasAnything = computed(() => report.value.frames > 0 && (report.value.totals.length || report.value.values.length || report.value.objects))
const coverText = computed(() => {
  const r = report.value
  const failed = r.failed ? `, ${r.failed.toLocaleString()} without an answer` : ''
  return `${clockText(r.from)} to ${clockText(r.to)} of the video: ${r.frames.toLocaleString()} frame${r.frames === 1 ? '' : 's'} answered${failed}.`
})
const classList = (list) => list.map((c) => `${c.count.toLocaleString()} ${c.name}`).join(', ')
const speedText = (v) => (v === null || v === undefined ? 'Not measured' : `${v} ${report.value.speed?.unit || ''}`.trim())
const shownValue = (v) => (typeof v === 'number' ? v.toLocaleString() : v === null ? '' : String(v))

// ── the chart: each total over the video's time (step lines; one axis) ──
const W = 600; const H = 180
const PAD = { l: 8, r: 8, t: 10, b: 6 }
// The categorical slots in their fixed order (light and dark: the CSS below); the line takes its counter's slot.
const SLOTS = 8
function niceMax(v) {
  if (v <= 4) return 4
  const p = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p
  return 10 * p
}
const chart = computed(() => {
  const r = report.value
  const series = r.series.filter((s) => s.points.length)
  if (!series.length || r.to <= r.from) return null
  const x0 = r.from; const x1 = r.to
  const top = niceMax(Math.max(1, ...series.flatMap((s) => s.points.map((p) => p[1]))))
  const x = (t) => PAD.l + ((t - x0) / (x1 - x0)) * (W - PAD.l - PAD.r)
  const y = (n) => H - PAD.b - (n / top) * (H - PAD.t - PAD.b)
  const lines = series.map((s, i) => {
    let d = `M${x(x0).toFixed(1)},${y(0).toFixed(1)}`
    for (const [t, n] of s.points) d += `H${x(t).toFixed(1)}V${y(n).toFixed(1)}`
    d += `H${x(x1).toFixed(1)}`
    return { id: s.id, title: s.title, d, color: `var(--wrr-s${(i % SLOTS) + 1})`, points: s.points }
  })
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((k) => ({ v: Math.round(top * k), y: y(top * k) }))
  return { lines, yTicks, x0, x1, x, top }
})
const chartLabel = computed(() => {
  const r = report.value
  return `Totals over the video, ${clockText(r.from)} to ${clockText(r.to)}: ${r.totals.map((t) => `${t.title} ${t.total}`).join(', ')}.`
})
const svg = ref(null)
const hoverAt = ref(null)
function hover(event) {
  const c = chart.value
  const box = svg.value?.getBoundingClientRect?.()
  if (!c || !box?.width) return
  const px = ((event.clientX - box.left) / box.width) * W
  const t = c.x0 + Math.min(1, Math.max(0, (px - PAD.l) / (W - PAD.l - PAD.r))) * (c.x1 - c.x0)
  const values = c.lines.map((l) => {
    let n = 0
    for (const [pt, pn] of l.points) { if (pt <= t) n = pn; else break }
    return { id: l.id, title: l.title, color: l.color, n }
  })
  hoverAt.value = { x: c.x(t), t, values }
}

// ── each fast object's picture, taken from the video (same site or this computer: the canvas stays readable) ──
const thumbs = reactive({})
let thumbRun = 0
watch(() => [props.videoUrl, report.value.speed?.over.map((r) => r.track).join()], () => { takeThumbs() })
async function takeThumbs() {
  const url = props.videoUrl
  const rows = (report.value.speed?.over || []).filter((r) => r.box && !thumbs[r.track])
  if (!url || !rows.length || typeof document === 'undefined') return
  const mine = ++thumbRun
  const el = document.createElement('video')
  el.muted = true; el.preload = 'auto'; el.src = url
  const once = (name) => new Promise((resolve) => {
    const done = () => { el.removeEventListener(name, done); el.removeEventListener('error', done); resolve() }
    el.addEventListener(name, done); el.addEventListener('error', done)
  })
  try {
    if (el.readyState < 1) await once('loadedmetadata')
    for (const r of rows) {
      if (mine !== thumbRun) return
      el.currentTime = Math.max(0, r.at)
      await once('seeked')
      const pic = crop(el, r.box)
      if (pic) thumbs[r.track] = pic
    }
  } finally { el.removeAttribute('src'); el.load?.() }
}
function crop(el, box) {
  const w = el.videoWidth; const h = el.videoHeight
  if (!w || !h) return ''
  const [x1, y1, x2, y2] = box
  const cx = ((x1 + x2) / 2) * w; const cy = ((y1 + y2) / 2) * h
  // The object with room around it, in the 4:3 of the picture cell.
  let bw = Math.max(32, (x2 - x1) * w * 1.6); let bh = Math.max(24, (y2 - y1) * h * 1.6)
  if (bw / bh > 4 / 3) bh = bw * 3 / 4; else bw = bh * 4 / 3
  const sx = Math.max(0, Math.min(w - bw, cx - bw / 2)); const sy = Math.max(0, Math.min(h - bh, cy - bh / 2))
  const board = document.createElement('canvas')
  board.width = 128; board.height = 96
  const context = board.getContext('2d')
  if (!context) return ''
  try { context.drawImage(el, sx, sy, Math.min(bw, w), Math.min(bh, h), 0, 0, 128, 96); return board.toDataURL('image/jpeg', 0.8) } catch { return '' }
}

// ── downloads ──
const fileName = (ext) => `${String(props.name || 'workflow').replace(/[^\w.-]+/g, '-').slice(0, 60) || 'workflow'}-report.${ext}`
function downloadCsv() {
  const blob = new Blob([reportCsv(report.value)], { type: 'text/csv;charset=utf-8' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob); link.download = fileName('csv')
  document.body.appendChild(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
function printReport() {
  const r = report.value
  const rows = (list, cells) => list.map((x) => `<tr>${cells(x).map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')
  const u = r.speed?.unit || ''
  const parts = [`<h1>${esc(props.name)}: report</h1><p>${esc(coverText.value)}</p>`]
  if (r.totals.length) parts.push(`<h2>Totals</h2><table><tr><th>Count</th><th>Total</th><th>In</th><th>Out</th></tr>${rows(r.totals, (t) => [esc(t.title), t.total, t.in, t.out])}</table>`)
  if (r.values.length) parts.push(`<h2>Outputs</h2><table>${rows(r.values, (v) => [esc(v.name), esc(shownValue(v.value))])}</table>`)
  if (r.objects) parts.push(`<h2>Objects seen</h2><p>${r.objects.count} tracked by ${esc(r.objects.title)}: ${esc(classList(r.objects.byClass))}.</p>`)
  if (r.speed) {
    parts.push(`<h2>Speed</h2><table><tr><td>Typical</td><td>${esc(speedText(r.speed.median))}</td></tr><tr><td>9 in 10 below</td><td>${esc(speedText(r.speed.p90))}</td></tr>`
      + (r.speed.limit !== null ? `<tr><td>Typically over ${esc(r.speed.limit)} ${esc(u)}</td><td>${r.speed.over.length}${r.speed.overByClass.length ? `: ${esc(classList(r.speed.overByClass))}` : ''}</td></tr>` : '') + '</table>')
    if (r.speed.over.length) {
      parts.push(`<table><tr><th>Picture</th><th>Object</th><th>Typical</th><th>Top</th><th>Seen at</th></tr>${rows(r.speed.over, (x) => [
        thumbs[x.track] ? `<img src="${thumbs[x.track]}" width="64" height="48" alt="">` : '', `${esc(x.class)} #${esc(x.track)}`,
        esc(speedText(x.typical)), esc(speedText(x.top)), esc(clockText(x.at))])}</table>`)
    }
  }
  if (svg.value && chart.value) {
    const legend = chart.value.lines.map((l, i) => `<span style="color:${['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'][i % SLOTS]}">&#9632;</span> ${esc(l.title)}`).join(' &nbsp; ')
    const drawn = svg.value.outerHTML.replace(/var\(--wrr-s(\d)\)/g, (_m, n) => ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'][Number(n) - 1])
    parts.push(`<h2>Totals over the video</h2><p>${legend}</p><div class="chart">${drawn}</div>`)
  }
  const page = window.open('', '_blank')
  if (!page) return
  page.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(fileName('pdf').replace(/\.pdf$/, ''))}</title><style>
body{font:13px/1.45 system-ui,sans-serif;color:#191919;margin:24px}h1{font-size:18px}h2{font-size:14px;margin:18px 0 6px}
table{border-collapse:collapse;margin:4px 0}td,th{border-bottom:1px solid #ddd;padding:4px 10px 4px 0;text-align:left;vertical-align:middle}
.chart svg{width:100%;height:200px}.chart path{fill:none;stroke-width:2}.chart line{stroke:#e5e5e5}</style></head><body>${parts.join('')}</body></html>`)
  page.document.close()
  page.focus()
  page.print()
}
</script>

<style scoped>
.wrr {
  --wrr-s1: #257de0; --wrr-s2: #f47230; --wrr-s3: #00b894; --wrr-s4: #f2a600; --wrr-s5: #ee7fac; --wrr-s6: #008a17; --wrr-s7: #6a4ce2; --wrr-s8: #ec4647;
  display: grid; gap: 10px; padding: 10px 12px; border: 1px solid var(--wf-line-2); border-radius: 10px; background: var(--wf-surface);
}
:global([data-theme="dark"]) .wrr { --wrr-s1: #338ced; --wrr-s2: #e76624; --wrr-s3: #00a888; --wrr-s4: #d28e05; --wrr-s5: #e24d8b; --wrr-s6: #0aac23; --wrr-s7: #9887ef; --wrr-s8: #eb6263; }
.wrr-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.wrr-title { margin: 0; font-size: 13.5px; font-weight: 650; }
.wrr-state { font-size: 11.5px; color: var(--wf-ink-soft); }
.wrr-state.is-live::before { content: ''; display: inline-block; width: 7px; height: 7px; margin-right: 5px; border-radius: 50%; background: var(--wf-accent); vertical-align: 1px; }
.wrr-grow { flex: 1; }
.wrr-cover { margin: 0; font-size: 12px; color: var(--wf-ink-soft); font-variant-numeric: tabular-nums; }
.wrr-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 6px; }
.wrr-tile { display: grid; gap: 1px; padding: 8px 10px; border-radius: 8px; background: var(--wf-surface-soft); }
.wrr-tile__name { font-size: 12px; color: var(--wf-ink-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wrr-tile__n { font-size: 22px; font-weight: 650; line-height: 1.15; font-variant-numeric: tabular-nums; color: var(--wf-ink); }
.wrr-tile small { font-size: 11px; color: var(--wf-ink-soft); font-variant-numeric: tabular-nums; }
.wrr-block { display: grid; gap: 6px; }
.wrr-sub { margin: 0; font-size: 12.5px; font-weight: 650; color: var(--wf-ink); }
.wrr-line { margin: 0; font-size: 12.5px; }
.wrr-note { margin: 0; font-size: 11.5px; color: var(--wf-ink-soft); }
.wrr-dl { display: grid; grid-template-columns: max-content 1fr; gap: 3px 12px; margin: 0; font-size: 12.5px; }
.wrr-dl dt { color: var(--wf-ink-soft); }
.wrr-dl dd { margin: 0; font-variant-numeric: tabular-nums; }
.wrr-tablewrap { max-height: 320px; overflow-y: auto; border: 1px solid var(--wf-line); border-radius: 8px; }
.wrr-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.wrr-table th { position: sticky; top: 0; padding: 6px 8px; background: var(--wf-surface); color: var(--wf-ink-soft); font-weight: 600; text-align: left; border-bottom: 1px solid var(--wf-line); }
.wrr-table td { padding: 4px 8px; border-bottom: 1px solid var(--wf-line); vertical-align: middle; }
.wrr-table tr:last-child td { border-bottom: 0; }
.wrr-table .is-n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.wrr-thumb { display: block; width: 64px; height: 48px; border-radius: 4px; object-fit: cover; background: var(--wf-surface-soft); }
.wrr-at { min-height: 28px; padding: 2px 8px; border: 1px solid var(--wf-line-2); border-radius: 6px; background: transparent; color: var(--wf-accent-ink); font-variant-numeric: tabular-nums; }
.wrr-at:hover { background: var(--wf-hover); }
.wrr-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.wrr-chart { display: grid; gap: 6px; margin: 0; }
.wrr-legend { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 0; padding: 0; list-style: none; font-size: 12px; color: var(--wf-ink); }
.wrr-swatch { display: inline-block; width: 10px; height: 10px; margin-right: 5px; border-radius: 2px; vertical-align: -1px; }
.wrr-plot { position: relative; padding: 0 0 18px 34px; }
.wrr-svg { display: block; width: 100%; height: 180px; overflow: visible; }
.wrr-grid line { stroke: var(--wf-line); stroke-width: 1; vector-effect: non-scaling-stroke; }
.wrr-line-path { fill: none; stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; }
.wrr-cross { stroke: var(--wf-ink-soft); stroke-width: 1; stroke-dasharray: 3 3; vector-effect: non-scaling-stroke; }
.wrr-ylab { position: absolute; left: 0; top: 0; bottom: 18px; width: 30px; }
.wrr-ylab span { position: absolute; right: 0; transform: translateY(-50%); font-size: 10.5px; color: var(--wf-ink-soft); font-variant-numeric: tabular-nums; }
.wrr-xlab { position: absolute; left: 34px; right: 0; bottom: 0; display: flex; justify-content: space-between; font-size: 10.5px; color: var(--wf-ink-soft); font-variant-numeric: tabular-nums; }
.wrr-tip {
  position: absolute; top: 4px; transform: translateX(-50%); display: grid; gap: 2px; padding: 6px 8px; border: 1px solid var(--wf-line-2); border-radius: 6px;
  background: var(--wf-surface); box-shadow: 0 2px 6px var(--wf-shadow-tint); font-size: 11.5px; white-space: nowrap; pointer-events: none; font-variant-numeric: tabular-nums;
}
.wrr-tip .wrr-swatch { width: 8px; height: 8px; }
</style>
