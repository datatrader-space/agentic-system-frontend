<!-- The run hosts at one moment: how full each one is, its queue, and whether it reported or is in trouble. -->
<template>
  <ul class="host-grid" data-testid="infra-run-hosts">
    <li v-for="h in hosts" :key="h.hostname || h.service" class="host-card" :class="{ 'is-trouble': h.trouble || !h.fresh }">
      <div class="host-top">
        <strong class="mono">{{ h.service || h.hostname }}</strong>
        <span class="badges">
          <span v-if="h.fresh === false" class="badge warn">No report</span>
          <span v-if="h.cordoned" class="badge neutral">Cordoned</span>
          <span v-if="h.trouble" class="badge bad">Trouble</span>
          <span v-if="h.fresh !== false && !h.trouble && !h.cordoned" class="badge good">OK</span>
        </span>
      </div>
      <div class="host-fill">
        <span class="host-num">{{ count(h.running) }}<small> / {{ count(h.limit) }} running</small></span>
        <div class="meter" role="meter" :aria-valuenow="h.running || 0" aria-valuemin="0" :aria-valuemax="h.limit || 0"
             :aria-label="`${h.service || h.hostname}: ${h.running ?? 0} of ${h.limit ?? 0} answers running`">
          <span :style="{ width: `${fill(h)}%` }" :class="{ hot: fill(h) >= 85 }"></span>
        </div>
      </div>
      <dl class="host-meta">
        <div><dt>Waiting</dt><dd>{{ count(h.queued) }}</dd></div>
        <div><dt>Oldest wait</dt><dd>{{ h.oldest_queued_s ? seconds(h.oldest_queued_s) : '—' }}</dd></div>
      </dl>
      <p v-if="h.trouble" class="host-trouble">{{ troubleText(h.trouble) }}</p>
      <small v-if="h.hostname" class="muted mono">{{ h.hostname }}</small>
    </li>
    <li v-if="!hosts.length" class="host-card empty-row">No run host reported.</li>
  </ul>
</template>

<script setup>
import { count, seconds } from './infraFormat'

defineProps({ hosts: { type: Array, default: () => [] } })
// What each trouble signal of the adaptive limit means (agentic-docs/RUN_HOST_AND_ADAPTIVE_CONCURRENCY_CAPACITY.md)
const TROUBLE = {
  loop: 'Event loop slow: the host cut its limit',
  database: 'Database slow: the host cut its limit',
  memory: 'Memory low: the host cut its limit',
  provider: 'AI provider failing: the host cut its limit',
}
function troubleText (kind) { return TROUBLE[kind] || kind }
function fill (h) { return h.limit ? Math.min(100, Math.round(((h.running || 0) / h.limit) * 100)) : 0 }
</script>
