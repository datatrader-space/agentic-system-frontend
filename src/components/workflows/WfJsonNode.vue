<!--
  One value of the Run panel's JSON tree (WfJsonView.vue, ADM-1517): an object or a list folds open with its keys; a
  plain value is shown as JSON. Each fold is a native <details>, so the keyboard and screen readers work as they do on
  any disclosure. Lists and objects deeper than `open` levels start folded.
-->
<template>
  <details v-if="branch" class="wjn" :open="depth < open">
    <summary><span v-if="name !== null" class="wjn-key" translate="no">{{ name }}</span><span class="wjn-sum">{{ summary }}</span></summary>
    <ul class="wjn-list">
      <li v-for="[k, v] in entries" :key="k"><WfJsonNode :name="k" :value="v" :depth="depth + 1" :open="open" /></li>
    </ul>
  </details>
  <div v-else class="wjn-leaf"><span v-if="name !== null" class="wjn-key" translate="no">{{ name }}</span><span class="wjn-val" :class="`is-${kind}`" translate="no">{{ text }}</span></div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  name: { type: [String, Number], default: null },
  value: { type: null, default: null },
  depth: { type: Number, default: 0 },
  open: { type: Number, default: 2 },
})
const branch = computed(() => props.value !== null && typeof props.value === 'object')
const entries = computed(() => (Array.isArray(props.value) ? props.value.map((v, i) => [i, v]) : Object.entries(props.value || {})))
const summary = computed(() => {
  const n = entries.value.length
  return Array.isArray(props.value) ? `[${n} item${n === 1 ? '' : 's'}]` : `{${n} field${n === 1 ? '' : 's'}}`
})
const kind = computed(() => (props.value === null ? 'null' : typeof props.value))
const text = computed(() => {
  const v = props.value
  if (typeof v === 'string' && v.startsWith('data:')) return '"(a picture)"'
  try { return JSON.stringify(v) } catch { return String(v) }
})
</script>

<style scoped>
.wjn summary { cursor: pointer; list-style: revert; }
.wjn summary:focus-visible { outline: 2px solid var(--wf-focus); outline-offset: 1px; border-radius: 3px; }
.wjn-list { margin: 0; padding: 0 0 0 14px; list-style: none; border-left: 1px dashed var(--wf-line-2); }
.wjn-key { margin-right: 6px; color: var(--wf-accent-ink); }
.wjn-key::after { content: ':'; color: var(--wf-muted); }
.wjn-sum { color: var(--wf-muted); }
.wjn-leaf { overflow-wrap: anywhere; }
.wjn-val.is-number, .wjn-val.is-boolean { color: var(--wf-cat-data); font-variant-numeric: tabular-nums; }
.wjn-val.is-string { color: var(--wf-success-ink); }
.wjn-val.is-null { color: var(--wf-muted); }
</style>
