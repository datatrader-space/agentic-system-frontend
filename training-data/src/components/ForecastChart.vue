<script setup>
// One series' forecast (ml/hf_serve forecast: {item_id, mean, quantiles}): the values sent (teal, solid), the mean
// ahead (blue, dashed) and the band between the lowest and highest quantile asked. One y axis; a crosshair names the
// step under the pointer, and the table below holds every value (palette validated: #0e9384 / #2563eb on white).
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { forecastChart } from '../api/taskTry.js';
const props = defineProps({ history: Array, answer: Object });
// The drawing is as wide as it is shown (at least 280), so its labels keep their size on a phone.
const figure = ref(null); const W = ref(600); const H = 220; const PAD = { l: 44, r: 12, t: 12, b: 24 };
let watcher = null;
onMounted(() => {
  const fit = () => { const width = figure.value?.clientWidth || 600; W.value = Math.max(280, Math.round(width)); };
  fit(); if (typeof ResizeObserver === 'function') { watcher = new ResizeObserver(fit); watcher.observe(figure.value); }
});
onBeforeUnmount(() => watcher?.disconnect());
const chart = computed(() => forecastChart(props.history || [], props.answer));
const x = i => PAD.l + (chart.value.steps <= 1 ? 0 : (i / (chart.value.steps - 1)) * (W.value - PAD.l - PAD.r));
const y = v => PAD.t + (1 - (v - chart.value.min) / (chart.value.max - chart.value.min)) * (H - PAD.t - PAD.b);
const n = computed(() => chart.value.history.length);
const line = (values, offset) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i + offset).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
const historyPath = computed(() => line(chart.value.history, 0));
// The mean starts from the last value sent, so the two lines meet.
const meanPath = computed(() => (n.value ? line([chart.value.history[n.value - 1], ...chart.value.mean], n.value - 1) : line(chart.value.mean, 0)));
const bandPath = computed(() => {
  const b = chart.value.band; if (!b) return '';
  const top = b.high[1].map((v, i) => `${i ? 'L' : 'M'}${x(i + n.value).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const bottom = [...b.low[1]].reverse().map((v, i) => `L${x(n.value + b.low[1].length - 1 - i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `${top} ${bottom} Z`;
});
const ticks = computed(() => [chart.value.min, (chart.value.min + chart.value.max) / 2, chart.value.max]);
const fmt = v => (Math.abs(v) >= 1000 ? v.toFixed(0) : Number(v.toPrecision(4)).toString());
const hover = ref(null);
function move(event) {
  const rect = event.currentTarget.getBoundingClientRect();
  const px = ((event.clientX - rect.left) / rect.width) * W.value;
  const i = Math.round(((px - PAD.l) / (W.value - PAD.l - PAD.r)) * (chart.value.steps - 1));
  if (i < 0 || i >= chart.value.steps) { hover.value = null; return; }
  const ahead = i - n.value;
  hover.value = ahead < 0 ? { i, words: `Step ${i + 1} (sent): ${fmt(chart.value.history[i])}` }
    : { i, words: `${ahead + 1} ahead: mean ${fmt(chart.value.mean[ahead])}${chart.value.band ? `, ${chart.value.band.low[0]} to ${chart.value.band.high[0]}: ${fmt(chart.value.band.low[1][ahead])} to ${fmt(chart.value.band.high[1][ahead])}` : ''}` };
}
</script>
<template>
  <figure ref="figure" class="forecast-chart">
    <figcaption><strong>{{ answer?.item_id || 'Series' }}</strong>
      <span class="legend"><span><i class="sw sent" />Values sent</span><span><i class="sw mean" />Mean forecast</span><span v-if="chart.band"><i class="sw band" />{{ chart.band.low[0] }} to {{ chart.band.high[0] }} quantile</span></span></figcaption>
    <svg :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="`Forecast of ${answer?.item_id || 'the series'}: ${chart.mean.length} steps ahead`" @pointermove="move" @pointerleave="hover = null">
      <g class="grid"><line v-for="t in ticks" :key="t" :x1="PAD.l" :x2="W - PAD.r" :y1="y(t)" :y2="y(t)" /><text v-for="t in ticks" :key="'t' + t" :x="PAD.l - 6" :y="y(t) + 4" text-anchor="end">{{ fmt(t) }}</text></g>
      <path v-if="bandPath" :d="bandPath" class="band" />
      <path :d="historyPath" class="sent" />
      <path :d="meanPath" class="mean" />
      <text v-if="chart.mean.length" :x="x(chart.steps - 1)" :y="y(chart.mean[chart.mean.length - 1]) - 8" text-anchor="end" class="label">mean</text>
      <line v-if="hover" :x1="x(hover.i)" :x2="x(hover.i)" :y1="PAD.t" :y2="H - PAD.b" class="cross" />
    </svg>
    <p class="tip" aria-live="polite">{{ hover ? hover.words : 'Point at the chart to read a step.' }}</p>
    <details><summary>Every value</summary>
      <div class="table-wrap"><table><thead><tr><th scope="col">Step ahead</th><th scope="col">Mean</th><th v-for="[q] in chart.levels" :key="q" scope="col">{{ q }}</th></tr></thead>
        <tbody><tr v-for="(m, i) in chart.mean" :key="i"><td>{{ i + 1 }}</td><td>{{ fmt(m) }}</td><td v-for="[q, v] in chart.levels" :key="q">{{ fmt(v[i]) }}</td></tr></tbody></table></div>
    </details>
  </figure>
</template>
<style scoped>
.forecast-chart{margin:0;display:grid;gap:6px;min-width:0}.table-wrap{overflow-x:auto;max-width:100%}.forecast-chart figcaption{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:13px}
.legend{display:flex;gap:12px;flex-wrap:wrap;color:#334155;font-size:12px}.legend span{display:flex;align-items:center;gap:5px}
.sw{display:inline-block;width:16px;height:0;border-top:2px solid}.sw.sent{border-color:#0e9384}.sw.mean{border-color:#2563eb;border-top-style:dashed}.sw.band{height:8px;border:0;background:#2563eb26;border-radius:2px}
svg{width:100%;height:auto;touch-action:none;background:#fff}.grid line{stroke:#e2e8f0;stroke-width:1}.grid text{font-size:11px;fill:#475569;font-variant-numeric:tabular-nums}
.band{fill:#2563eb26;stroke:none}.sent{fill:none;stroke:#0e9384;stroke-width:2;stroke-linejoin:round}.mean{fill:none;stroke:#2563eb;stroke-width:2;stroke-dasharray:6 4}
.label{font-size:11px;fill:#334155}.cross{stroke:#0f172a;stroke-width:1;stroke-dasharray:2 2}.tip{font-size:12px;color:#334155;min-height:18px;font-variant-numeric:tabular-nums}
details summary{cursor:pointer;min-height:44px;display:flex;align-items:center;font-size:13px}table{border-collapse:collapse;font-size:12px;font-variant-numeric:tabular-nums}th,td{padding:4px 8px;text-align:right;border-bottom:1px solid #e2e8f0}
</style>
