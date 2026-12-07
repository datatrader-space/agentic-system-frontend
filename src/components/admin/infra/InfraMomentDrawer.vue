<!-- One recorded moment, opened from a chart point: who was using the run hosts, the run hosts, and the parts. -->
<template>
  <div v-if="open" class="drawer-layer" @keydown.esc="$emit('close')">
    <div class="drawer-scrim" aria-hidden="true" @click="$emit('close')"></div>
    <aside ref="panel" class="drawer" @keydown.tab="trap" role="dialog" aria-modal="true" aria-labelledby="moment-title" tabindex="-1" data-testid="moment-drawer">
      <header class="drawer-head">
        <div>
          <h2 id="moment-title">At {{ clock(moment?.at || at) }}</h2>
          <p class="muted">{{ day(moment?.at || at) }}<template v-if="moment?.at && moment.at !== at"> · nearest sample to the point picked</template></p>
        </div>
        <button ref="closer" type="button" class="icon-btn" aria-label="Close" @click="$emit('close')"><X :size="18" aria-hidden="true" /></button>
      </header>

      <div class="drawer-body">
        <div v-if="loading" class="skel" style="height:160px" role="status" aria-label="Loading this moment"></div>
        <div v-else-if="error" class="banner warn" role="alert"><AlertTriangle :size="16" aria-hidden="true" /><span>{{ error }}</span></div>
        <template v-else-if="moment">
          <dl class="moment-stats">
            <div><dt>Server CPU</dt><dd>{{ pct(moment.host?.cpu_pct) }}</dd></div>
            <div><dt>Memory used</dt><dd>{{ mb(moment.host?.mem_used_mb) }}</dd></div>
            <div><dt>Running</dt><dd>{{ count(moment.chats?.running) }}</dd></div>
            <div><dt>Waiting</dt><dd>{{ count(moment.chats?.queued) }}</dd></div>
          </dl>
          <section aria-labelledby="m-people"><h3 id="m-people">People</h3><InfraPeople :people="moment.people || []" /></section>
          <section aria-labelledby="m-hosts"><h3 id="m-hosts">Run hosts</h3><InfraRunHosts :hosts="moment.run_hosts || []" /></section>
          <section aria-labelledby="m-parts"><h3 id="m-parts">What used memory</h3>
            <InfraParts :parts="moment.parts || []" :total-mb="moment.host?.mem_total_mb ?? null" :order="order" /></section>
        </template>
      </div>
    </aside>
  </div>
</template>

<script setup>
import { nextTick, ref, watch } from 'vue'
import { AlertTriangle, X } from 'lucide-vue-next'
import InfraPeople from './InfraPeople.vue'
import InfraRunHosts from './InfraRunHosts.vue'
import InfraParts from './InfraParts.vue'
import { clock, count, day, mb, pct } from './infraFormat'

const props = defineProps({
  open: { type: Boolean, default: false },
  at: { type: String, default: '' },
  moment: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  order: { type: Array, default: () => [] },
})
defineEmits(['close'])

const closer = ref(null)
const panel = ref(null)
// Keep Tab inside the drawer while it is open.
function trap (e) {
  const items = [...(panel.value?.querySelectorAll('button, [href], input, select, [tabindex]:not([tabindex="-1"])') || [])]
  if (!items.length) return
  const first = items[0]; const last = items[items.length - 1]
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
}
let returnTo = null
watch(() => props.open, async (isOpen) => {
  if (isOpen) {
    returnTo = document.activeElement
    await nextTick()
    closer.value?.focus()
  } else if (returnTo?.focus) {
    returnTo.focus()
    returnTo = null
  }
})
</script>
