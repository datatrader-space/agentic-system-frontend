<!--
  LcSheet: a panel opened from the chat's composer (ADM-1483: Plugins, the agent map), the same shape as the background
  tasks sheet: Close at the left, the title in the middle. Wide: a popover over the composer. 640 px and less: a
  full-width bottom sheet with 44 px targets; swiping its handle down closes it. Esc closes it (unless the app's own
  confirm dialog is open: Esc answers that), and the caller puts the focus back.
-->
<template>
  <div class="lcs-wrap">
    <div class="lcs-backdrop" aria-hidden="true" @pointerdown="close"></div>
    <div class="lcs" role="dialog" aria-modal="false" :aria-labelledby="titleId" :data-test="testId">
      <div class="lcs-handle" aria-hidden="true" @pointerdown="onSwipeStart" @pointerup="onSwipeEnd" @pointercancel="swipeY = null"><span></span></div>
      <header class="lcs-head">
        <button ref="closeEl" type="button" class="lcs-close" :aria-label="closeLabel" :title="closeLabel"
                :data-test="`${testId}-close`" @click="close">
          <Icon icon="lucide:x" aria-hidden="true" />
        </button>
        <h2 :id="titleId" class="lcs-title">{{ title }}</h2>
        <slot name="head-end" />
      </header>
      <div class="lcs-body vm-scroll">
        <slot />
      </div>
    </div>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { Icon } from '@iconify/vue'
import { confirmState } from '@/composables/useConfirm'

defineProps({
  title: { type: String, required: true },
  closeLabel: { type: String, default: 'Close' },
  testId: { type: String, default: 'lcs' },
})
const emit = defineEmits(['close'])
const closeEl = ref(null)
const titleId = `lcs-title-${Math.random().toString(36).slice(2, 9)}`

function close() { emit('close') }

const swipeY = ref(null)
function onSwipeStart(e) { swipeY.value = e.clientY }
function onSwipeEnd(e) {
  if (swipeY.value != null && e.clientY - swipeY.value > 48) close()
  swipeY.value = null
}
function onKey(e) {
  if (e.key !== 'Escape' || e.defaultPrevented || confirmState.open) return
  close()
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  nextTick(() => closeEl.value?.focus())
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<style scoped>
.lcs-wrap { position: absolute; left: 0; right: 0; bottom: calc(100% + 6px); z-index: 30; }
.lcs-backdrop { position: fixed; inset: 0; z-index: 0; }
.lcs {
  position: relative; z-index: 1; display: flex; flex-direction: column; max-height: min(600px, 72vh);
  background: var(--vm-surface); color: var(--vm-ink); border: 1px solid var(--vm-line-2); border-radius: 12px;
  box-shadow: var(--vm-shadow-l, 0 12px 32px rgba(0, 0, 0, .18)); overflow: hidden; font: 13px var(--vm-font-sans);
}
.lcs-handle { display: none; }
.lcs-head { display: grid; grid-template-columns: 44px 1fr auto; align-items: center; gap: 4px; padding: 6px 8px; min-height: 44px; }
.lcs-title { margin: 0; text-align: center; font: 700 14px var(--vm-font-sans); text-wrap: balance; }
.lcs-close { justify-self: start; display: grid; place-items: center; width: 30px; height: 30px; border: none; border-radius: 8px; background: transparent; color: var(--vm-ink-soft); cursor: pointer; transition: background-color .15s, color .15s; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
.lcs-close:hover { background: var(--vm-surface-soft); color: var(--vm-ink); }
.lcs-close:focus-visible { outline: 2px solid var(--vm-focus, var(--vm-violet)); outline-offset: 2px; }
.lcs-close :deep(svg) { width: 16px; height: 16px; }
.lcs-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 4px 12px 12px; }
@media (prefers-reduced-motion: reduce) { .lcs-close { transition: none; } }
@media (max-width: 640px) {
  .lcs-wrap { position: fixed; inset: 0; z-index: 60; }
  .lcs-backdrop { background: color-mix(in srgb, #000 45%, transparent); }
  .lcs { position: absolute; left: 0; right: 0; bottom: 0; max-height: 85vh; border-radius: 16px 16px 0 0; border-bottom: none;
         padding-bottom: env(safe-area-inset-bottom, 0px); }
  .lcs-handle { display: grid; place-items: center; height: 20px; touch-action: none; user-select: none; cursor: grab; }
  .lcs-handle span { width: 40px; height: 4px; border-radius: 2px; background: var(--vm-line-2); }
  .lcs-title { font-size: 17px; }
  .lcs-close { width: 44px; height: 44px; }
  .lcs-body { padding: 4px 16px 12px; }
}
</style>
