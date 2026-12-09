<!--
  A step imported from n8n, Make.com or Zapier (ADM-1487): what it was there, why it needs setting up, and its original
  settings (credentials were never imported). Shown at the top of the step window while `data.interop` is there.

  "Mark as set up" clears `needs_setup` in the window's draft (saved with Save, one undo): the workflow validates again
  once every imported step is set up. A "Needs setup" step (`action.needs_setup`) has no AADML equivalent, so it is
  replaced, never marked.
-->
<template>
  <section v-if="marker" class="wfin" :class="{ 'is-open': marker.needs_setup === true }" aria-label="Imported step">
    <p class="wfin-head">
      <Icon :icon="marker.needs_setup === true ? 'lucide:circle-dashed' : 'lucide:circle-check'" aria-hidden="true" />
      <span>
        <strong>Imported from {{ platform }}{{ marker.needs_setup === true ? ': needs setting up.' : '.' }}</strong>
        <template v-if="marker.name || marker.type"> It was <span translate="no">“{{ marker.name || marker.type }}”</span><template v-if="marker.type && marker.name"> (<code translate="no">{{ marker.type }}</code>)</template>.</template>
      </span>
    </p>
    <p v-if="marker.message" class="wfin-msg">{{ marker.message }}</p>
    <p v-if="placeholder" class="wfin-msg">Add the AADML step that does the same, connect it in this step's place, and delete this one.</p>
    <details v-if="original" class="wfin-orig">
      <summary>Original settings in {{ platform }}</summary>
      <pre translate="no">{{ original }}</pre>
    </details>
    <button v-if="canMark" type="button" class="wfin-btn" @click="markSetUp">
      <Icon icon="lucide:check" aria-hidden="true" />Mark as set up
    </button>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { Icon } from '@iconify/vue'
import { useNodeEditor } from './nodeEditor'
import { interopPlatform } from '../wfNodeData'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const editor = useNodeEditor()
const marker = computed(() => {
  const m = editor.data.value?.interop
  return m && typeof m === 'object' ? m : null
})
const platform = computed(() => interopPlatform(marker.value?.from))
const placeholder = computed(() => editor.type.value === 'action.needs_setup')
const original = computed(() => {
  const o = marker.value?.original
  return o && typeof o === 'object' && Object.keys(o).length ? JSON.stringify(o, null, 2) : ''
})
const canMark = computed(() => marker.value?.needs_setup === true && !placeholder.value && !editor.readOnly.value)

function markSetUp() {
  editor.set('interop', { ...marker.value, needs_setup: false })
}
</script>

<style scoped>
.wfin { display: grid; gap: 6px; margin: 0 0 12px; padding: 10px 12px; border: 1px solid var(--vm-line); border-left: 3px solid var(--vm-green-ink); border-radius: 8px; background: var(--vm-surface); font-size: 12px; line-height: 1.5; color: var(--vm-ink-soft); }
.wfin.is-open { border-left-color: var(--vm-amber-ink); background: var(--vm-amber-soft); }
.wfin-head { display: flex; gap: 8px; align-items: flex-start; margin: 0; color: var(--vm-ink); }
.wfin-head svg { flex: none; margin-top: 2px; color: var(--vm-amber-ink); }
.wfin:not(.is-open) .wfin-head svg { color: var(--vm-green-ink); }
.wfin-msg { margin: 0; }
.wfin code, .wfin pre { font-family: var(--vm-font-mono, ui-monospace, monospace); }
.wfin-orig summary { cursor: pointer; color: var(--vm-link); }
.wfin-orig summary:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.wfin-orig pre { max-height: 220px; overflow: auto; margin: 6px 0 0; padding: 8px; border-radius: 6px; background: var(--vm-surface-soft); color: var(--vm-ink); font-size: 11px; white-space: pre-wrap; overflow-wrap: anywhere; }
.wfin-btn { justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 4px 12px; border: 1px solid var(--vm-line-2); border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
.wfin-btn:hover { background: var(--vm-surface-soft); }
.wfin-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
@media (pointer: coarse) { .wfin-btn { min-height: 44px; } }
</style>
