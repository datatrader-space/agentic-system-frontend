<!--
  One chart of the OpenRouter usage report (backend ADM-1396): US dollars per UTC day, one axis.

    <OpenRouterUsageChart :rows="daily" :series="[{ key: 'charged_usd', label: 'Charged to people', slot: 3, dash: 'dot' }]" />

  - `kind="line"` (default): a line per series, a crosshair with one tooltip for every series at that day.
  - `kind="bars"`: one series as bars about zero (a negative day goes below the line), a tooltip per bar.
  Dataviz rules: categorical slots in fixed order (1 blue, 2 orange, 3 aqua; validated light and dark), each line also
  told apart by its dash, a legend for two or more series, drawn at its measured width (text never stretched), and the
  caller shows the same numbers as a table.
-->
<template>
  <div class="ouc">
    <ul v-if="series.length > 1" class="ouc-legend" aria-label="Legend">
      <li v-for="s in series" :key="s.key"><span class="ouc-swatch" :class="[`s${s.slot}`, s.dash && `d-${s.dash}`]" aria-hidden="true"></span>{{ s.label }}</li>
    </ul>
    <div :ref="setPlot" class="ouc-plot" @pointermove="hover" @pointerleave="at = -1">
      <svg :viewBox="`0 0 ${W} ${H}`" :width="W" :height="H" role="img" :aria-label="label">
        <line v-for="t in ticks" :key="t" class="ouc-grid" :x1="PAD_L" :x2="W - PAD_R" :y1="y(t)" :y2="y(t)" />
        <text v-for="t in ticks" :key="`l${t}`" class="ouc-axis" :x="PAD_L - 6" :y="y(t) + 4" text-anchor="end">{{ money(t) }}</text>
        <text v-for="i in xLabels" :key="`x${i}`" class="ouc-axis" :x="x(i)" :y="H - 6" text-anchor="middle">{{ shortDay(rows[i].date) }}</text>
        <template v-if="kind === 'bars'">
          <line class="ouc-zero" :x1="PAD_L" :x2="W - PAD_R" :y1="y(0)" :y2="y(0)" />
          <rect v-for="(r, i) in rows" :key="r.date" class="ouc-bar" :class="[`s${series[0].slot}`, { 'is-neg': val(r, series[0]) < 0 }]"
                :x="x(i) - barW / 2" :width="barW" :y="Math.min(y(0), y(val(r, series[0])))"
                :height="Math.max(1, Math.abs(y(val(r, series[0])) - y(0)))" rx="2" />
        </template>
        <template v-else>
          <polyline v-for="s in series" :key="s.key" class="ouc-line" :class="[`s${s.slot}`, s.dash && `d-${s.dash}`]" :points="points(s)" />
        </template>
        <template v-if="at >= 0">
          <line class="ouc-cross" :x1="x(at)" :x2="x(at)" :y1="PAD_T" :y2="H - PAD_B" />
          <template v-if="kind !== 'bars'">
            <circle v-for="s in series" :key="s.key" class="ouc-dot" :class="`s${s.slot}`" :cx="x(at)" :cy="y(val(rows[at], s))" r="4" />
          </template>
        </template>
      </svg>
      <div v-if="at >= 0" class="ouc-tip" :style="tipStyle" role="status">
        <div class="ouc-tip-day">{{ longDay(rows[at].date) }}</div>
        <div v-for="s in series" :key="s.key"><strong>{{ money(val(rows[at], s), true) }}</strong> {{ s.label }}</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'

const props = defineProps({
  rows: { type: Array, required: true },          // [{ date: 'YYYY-MM-DD', <key>: '1.23', ... }]
  series: { type: Array, required: true },        // [{ key, label, slot: 1|2|3, dash?: 'dash'|'dot' }]
  kind: { type: String, default: 'line' },
  label: { type: String, required: true },        // the chart in words, for a screen reader
})

const H = 220
const PAD_L = 58
const PAD_R = 12
const PAD_T = 12
const PAD_B = 26
const W = ref(720)
const plot = ref(null)
const at = ref(-1)
const tipStyle = ref({})

const val = (r, s) => Number(r?.[s.key] || 0)
function money(v, exact = false) {
  const n = Number(v || 0)
  const a = Math.abs(n)
  return `${n < 0 ? '-' : ''}$${!exact && a >= 100 ? a.toFixed(0) : a.toFixed(2)}`
}
const shortDay = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const longDay = (d) => new Date(`${d}T00:00:00`).toLocaleDateString()

function nice(m) {
  if (m <= 0) return 1
  const step = 10 ** Math.floor(Math.log10(m))
  return Math.ceil(m / step) * step
}
const values = computed(() => props.rows.flatMap((r) => props.series.map((s) => val(r, s))))
const top = computed(() => nice(Math.max(0, ...values.value)))
const bottom = computed(() => {
  const low = Math.min(0, ...values.value)
  return props.kind === 'bars' && low < 0 ? -nice(-low) : 0
})
const ticks = computed(() => [...new Set([bottom.value, 0, top.value / 2, top.value])].sort((a, b) => a - b))
const xLabels = computed(() => {
  const n = props.rows.length
  return n <= 1 ? (n ? [0] : []) : [...new Set([0, Math.floor((n - 1) / 2), n - 1])]
})
const span = computed(() => (W.value - PAD_L - PAD_R) / Math.max(1, props.rows.length - 1))
const barW = computed(() => Math.max(2, Math.min(18, span.value * 0.6)))
const x = (i) => PAD_L + (props.kind === 'bars' ? barW.value / 2 + i * ((W.value - PAD_L - PAD_R - barW.value) / Math.max(1, props.rows.length - 1))
  : (props.rows.length <= 1 ? 0 : i * span.value))
const y = (v) => H - PAD_B - ((Number(v) - bottom.value) / (top.value - bottom.value || 1)) * (H - PAD_T - PAD_B)
const points = (s) => props.rows.map((r, i) => `${x(i)},${y(val(r, s))}`).join(' ')

function hover(e) {
  const box = plot.value?.getBoundingClientRect()
  if (!box || !props.rows.length) return
  const px = e.clientX - box.left
  let best = 0
  for (let i = 1; i < props.rows.length; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i
  at.value = best
  const left = x(best)
  tipStyle.value = left > box.width / 2 ? { right: `${box.width - left + 10}px` } : { left: `${left + 10}px` }
}

let sizer = null
function setPlot(el) {
  plot.value = el
  if (!el || sizer || typeof ResizeObserver === 'undefined') return
  sizer = new ResizeObserver(([entry]) => { W.value = Math.max(280, Math.round(entry.contentRect.width)) })
  sizer.observe(el)
}
onBeforeUnmount(() => sizer?.disconnect())
</script>

<style scoped>
.ouc { --s1: #257de0; --s2: #f47230; --s3: #00b894; }
@media (prefers-color-scheme: dark) { .ouc { --s1: #338ced; --s2: #e76624; --s3: #00a888; } }
.ouc-legend { display: flex; gap: 18px; flex-wrap: wrap; list-style: none; margin: 12px 0 6px; padding: 0; font-size: 13px; color: #334155; }
.ouc-legend li { display: inline-flex; align-items: center; gap: 6px; }
.ouc-swatch { width: 20px; height: 0; border-top: 2px solid; }
.ouc-swatch.s1 { border-color: var(--s1); } .ouc-swatch.s2 { border-color: var(--s2); } .ouc-swatch.s3 { border-color: var(--s3); }
.ouc-swatch.d-dash { border-top-style: dashed; } .ouc-swatch.d-dot { border-top-style: dotted; border-top-width: 3px; }
.ouc-plot { position: relative; width: 100%; height: 220px; touch-action: pan-y; }
.ouc-plot svg { display: block; overflow: visible; }
.ouc-grid { stroke: #e2e8f0; stroke-width: 1; }
.ouc-zero { stroke: #94a3b8; stroke-width: 1; }
.ouc-axis { fill: #64748b; font-size: 11px; }
.ouc-line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.ouc-line.s1 { stroke: var(--s1); } .ouc-line.s2 { stroke: var(--s2); } .ouc-line.s3 { stroke: var(--s3); }
.ouc-line.d-dash { stroke-dasharray: 6 4; } .ouc-line.d-dot { stroke-dasharray: 1 4; stroke-width: 2.5; }
.ouc-bar.s1 { fill: var(--s1); } .ouc-bar.s2 { fill: var(--s2); } .ouc-bar.s3 { fill: var(--s3); }
.ouc-bar.is-neg { opacity: .55; }
.ouc-cross { stroke: #94a3b8; stroke-width: 1; }
.ouc-dot { stroke: #fff; stroke-width: 2; }
.ouc-dot.s1 { fill: var(--s1); } .ouc-dot.s2 { fill: var(--s2); } .ouc-dot.s3 { fill: var(--s3); }
.ouc-tip { position: absolute; top: 8px; padding: 8px 10px; background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; box-shadow: 0 4px 12px rgba(15, 23, 42, .12); font-size: 12px; line-height: 1.6; color: #0f172a; pointer-events: none; white-space: nowrap; z-index: 2; }
.ouc-tip-day { font-weight: 600; color: #475569; }
</style>
