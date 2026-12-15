<template>
  <!-- How long the conversation's prompt cache stays warm (ADM-1565), like Claude Code's clock beside the context ring:
       "58m" (whole minutes left), "<1m" in the last minute, "cache expired" once it has run out, and nothing at all when
       the time is not known (no reply yet, or a provider whose cache lifetime is not known). Hover or focus shows what
       it means; the words are on the element for a screen reader too. One clock for the web chat and Let's Code. -->
  <span v-if="state" class="ccl" :class="{ 'is-cold': state.expired }">
    <span class="ccl-chip" tabindex="0" role="img" :aria-label="tip" data-test="cache-clock">
      <svg viewBox="0 0 24 24" class="ccl-ic" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span class="ccl-txt" aria-hidden="true" data-test="cache-clock-text">{{ state.text }}</span>
    </span>
    <span class="ccl-tip" aria-hidden="true">{{ tip }}</span>
  </span>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps({
  // When the cache runs out (ISO-8601, UTC); null = not known: no clock.
  expiresAt: { type: String, default: null },
})

// The clock moves on its own between replies; every 30 seconds is enough for whole minutes.
const TICK_MS = 30000
const now = ref(Date.now())
let timer = null
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, TICK_MS) })
onBeforeUnmount(() => { if (timer) clearInterval(timer) })

const state = computed(() => {
  const at = props.expiresAt ? Date.parse(props.expiresAt) : NaN
  if (!Number.isFinite(at)) return null
  const left = at - now.value
  if (left <= 0) return { expired: true, minutes: 0, text: 'cache expired' }
  if (left < 60000) return { expired: false, minutes: 0, text: '<1m' }
  const minutes = Math.floor(left / 60000)
  return { expired: false, minutes, text: `${minutes}m` }
})

const tip = computed(() => {
  const s = state.value
  if (!s) return ''
  if (s.expired) {
    return 'Prompt cache: expired. The conversation\'s start is no longer cached, so your next message costs more.'
  }
  const left = s.minutes ? `${s.minutes} more minute${s.minutes === 1 ? '' : 's'}` : 'less than a minute more'
  return `Prompt cache: the conversation's start is cached for ${left}, so your next message costs less. `
    + 'After it expires, the next message costs more.'
})
</script>

<style scoped>
.ccl { position: relative; display: inline-flex; align-items: center; flex: 0 0 auto; }
.ccl-chip {
  display: inline-flex; align-items: center; gap: 3px; height: 24px; padding: 0 6px; border-radius: 999px;
  color: var(--vm-ink-faint); font-size: 0.75rem; font-weight: 500; line-height: 1; white-space: nowrap;
  font-variant-numeric: tabular-nums; cursor: default; outline: none;
}
.ccl-chip:focus-visible { box-shadow: 0 0 0 2px var(--vm-focus); }
.ccl-ic { width: 13px; height: 13px; flex: 0 0 auto; }
.ccl.is-cold .ccl-chip { color: var(--vm-amber-ink); }
.ccl-tip {
  position: absolute; bottom: calc(100% + 8px); right: -6px; z-index: 30;
  display: none; width: 240px; padding: 8px 10px; border-radius: 10px; text-align: left; white-space: normal;
  background: var(--vm-surface); color: var(--vm-ink-soft); border: 1px solid var(--vm-line-2);
  box-shadow: 0 6px 20px rgba(15, 23, 42, .14); font-size: 0.75rem; line-height: 1.4;
}
.ccl:hover .ccl-tip, .ccl:focus-within .ccl-tip { display: block; }
</style>
