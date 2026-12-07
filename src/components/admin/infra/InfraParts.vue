<!-- What uses the server's memory and CPU at one moment, one row per part, each expandable to its containers.
     The bar shows each part's share of the server's memory (or of the largest part when the total is unknown). -->
<template>
  <div class="table-scroll">
    <table class="itbl parts" data-testid="infra-parts">
      <caption class="sr-only">Memory and CPU by part of the server</caption>
      <thead>
        <tr><th scope="col">Part</th><th scope="col" class="bar-col">Memory</th><th scope="col" class="r">MB</th><th scope="col" class="r">CPU</th></tr>
      </thead>
      <tbody>
        <template v-for="(p, i) in sorted" :key="p.key">
          <tr>
            <th scope="row">
              <button v-if="p.containers?.length" type="button" class="row-toggle" :aria-expanded="open.has(p.key)"
                      :aria-controls="`part-${uid}-${p.key}`" @click="toggle(p.key)">
                <ChevronRight :size="14" aria-hidden="true" class="chev" :class="{ turned: open.has(p.key) }" />
                <span class="swatch" :style="{ background: color(p.key, i) }" aria-hidden="true"></span>{{ p.label }}
                <small class="muted">({{ p.containers.length }})</small>
              </button>
              <span v-else class="row-toggle static"><span class="chev-space" aria-hidden="true"></span>
                <span class="swatch" :style="{ background: color(p.key, i) }" aria-hidden="true"></span>{{ p.label }}</span>
            </th>
            <td class="bar-col"><span class="hbar"><span :style="{ width: `${share(p)}%`, background: color(p.key, i) }"></span></span></td>
            <td class="r">{{ mb(p.mem_mb) }}</td>
            <td class="r">{{ pct(p.cpu_pct) }}</td>
          </tr>
          <tr v-if="open.has(p.key)" :id="`part-${uid}-${p.key}`" class="sub-row">
            <td colspan="4">
              <table class="itbl inner">
                <thead><tr><th scope="col">Container</th><th scope="col" class="r">Memory</th><th scope="col" class="r">Limit</th><th scope="col" class="r">CPU</th></tr></thead>
                <tbody>
                  <tr v-for="c in p.containers" :key="c.name"><td class="mono">{{ c.name }}</td><td class="r">{{ mb(c.mem_mb) }}</td>
                    <td class="r">{{ c.mem_limit_mb ? mb(c.mem_limit_mb) : 'None' }}</td><td class="r">{{ pct(c.cpu_pct) }}</td></tr>
                </tbody>
              </table>
            </td>
          </tr>
        </template>
        <tr v-if="!parts.length"><td colspan="4" class="empty-row">No part reported.</td></tr>
      </tbody>
    </table>
  </div>
</template>

<script setup>
import { computed, reactive } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import { mb, pct, num } from './infraFormat'
import { partColor } from './infraCharts'

const props = defineProps({
  parts: { type: Array, default: () => [] },
  totalMb: { type: Number, default: null },
  // The page-wide part order, so a part keeps the same colour as on the memory chart.
  order: { type: Array, default: () => [] },
})
const uid = Math.random().toString(36).slice(2, 8)
const open = reactive(new Set())
function toggle (k) { if (open.has(k)) open.delete(k); else open.add(k) }

const sorted = computed(() => [...props.parts].sort((a, b) => (num(b.mem_mb) ?? -1) - (num(a.mem_mb) ?? -1)))
const scale = computed(() => props.totalMb || Math.max(1, ...props.parts.map((p) => num(p.mem_mb) || 0)))
function share (p) { return Math.min(100, ((num(p.mem_mb) || 0) / scale.value) * 100) }
function color (key, i) {
  const at = props.order.indexOf(key)
  return partColor(key, at >= 0 ? at : i)
}
</script>
