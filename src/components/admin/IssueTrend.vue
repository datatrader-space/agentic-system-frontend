<template>
  <figure class="it" v-if="days.length">
    <svg :viewBox="`0 0 ${width} ${HEIGHT}`" :width="width" :height="HEIGHT" role="img" :aria-label="summary">
      <g v-for="(d, i) in bars" :key="i">
        <!-- The hit target is the whole column, wider and taller than the bar it explains. -->
        <rect class="hit" :x="i * STEP" y="0" :width="STEP" :height="HEIGHT">
          <title>{{ d.label }}: {{ d.count }} {{ d.count === 1 ? 'occurrence' : 'occurrences' }}</title>
        </rect>
        <rect v-if="d.count" :class="['bar', { today: i === bars.length - 1 }]" :x="i * STEP + 1" :y="HEIGHT - d.h"
              :width="BAR" :height="d.h" rx="1.5" />
        <rect v-else class="zero" :x="i * STEP + 1" :y="HEIGHT - 1" :width="BAR" height="1" />
      </g>
    </svg>
    <figcaption class="it-n">{{ total }} in {{ days.length }} days</figcaption>
  </figure>
</template>

<script setup>
// The last 14 days of an automatic issue, one bar per UTC day, oldest first (the server's `trend`). A sparkline in the
// de-emphasis ink with today in the accent (dataviz skill: stat-tile trend); one series, so no legend. Each column has
// its own tooltip and the figure carries the numbers as its accessible name, so nothing is read from colour alone.
import { computed } from 'vue'

const props = defineProps({ trend: { type: Array, default: () => [] } })

const HEIGHT = 22
const BAR = 4
const STEP = BAR + 2          // a 2px gap between bars

const days = computed(() => (Array.isArray(props.trend) ? props.trend.map((n) => Math.max(0, Number(n) || 0)) : []))
const width = computed(() => days.value.length * STEP)
const total = computed(() => days.value.reduce((a, b) => a + b, 0))

function dayLabel(offsetFromToday) {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() - offsetFromToday)
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

const bars = computed(() => {
  const max = Math.max(1, ...days.value)
  const n = days.value.length
  return days.value.map((count, i) => ({
    count,
    h: count ? Math.max(3, Math.round((count / max) * (HEIGHT - 2))) : 0,
    label: i === n - 1 ? 'Today' : dayLabel(n - 1 - i),
  }))
})

const summary = computed(() => `Occurrences per day over the last ${days.value.length} days, oldest first: `
  + days.value.join(', ') + `. ${total.value} in total.`)
</script>

<style scoped>
.it { display: inline-flex; align-items: flex-end; gap: 8px; margin: 0; }
.it svg { display: block; overflow: visible; }
.hit { fill: transparent; }
.bar { fill: var(--admin-muted, #94a3b8); }
.bar.today { fill: #4f46e5; }
.zero { fill: var(--admin-line, #d8e2f0); }
g:hover .bar { fill: var(--admin-ink, #334155); }
g:hover .bar.today { fill: #3730a3; }
.it-n { font-size: 11px; color: var(--admin-muted, #64748b); white-space: nowrap; font-variant-numeric: tabular-nums; }
</style>
