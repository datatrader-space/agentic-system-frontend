<!-- A workflow label (ADM-1413): its name with a dot in its colour. The name is always shown, so the colour is never
     the only way to tell two labels apart. Colours are the server's names (organize.LABEL_COLORS), drawn with tokens. -->
<template>
  <span class="wf-label" :style="{ '--wf-label-c': labelColor(color) }"><span class="wf-label__dot" aria-hidden="true"></span><span class="wf-label__name">{{ name }}</span></span>
</template>

<script setup>
import { labelColor } from './labelColors'

defineProps({
  name: { type: String, default: '' },
  color: { type: String, default: 'gray' },
})
</script>

<style scoped>
.wf-label {
  display: inline-flex; align-items: center; gap: 5px; max-width: 100%; min-width: 0;
  padding: 2px 8px 2px 6px; border-radius: 999px; border: 1px solid var(--vm-line-2);
  background: var(--vm-surface); color: var(--vm-ink-soft); font-size: 11px; font-weight: 600; line-height: 1.4;
}
.wf-label__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wf-label__dot { flex-shrink: 0; width: 8px; height: 8px; border-radius: 999px; background: var(--wf-label-c, var(--vm-ink-faint)); }
</style>
