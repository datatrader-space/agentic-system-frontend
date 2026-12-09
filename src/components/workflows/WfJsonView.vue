<!--
  The JSON of the frame shown in the Run panel's player (ADM-1517, plan D4, like Roboflow's JSON output): the whole
  frame or one step's output ("Show"), as a tree (folds, WfJsonNode.vue) or raw text, with Copy and Download. It
  always follows the frame on the picture: scrubbing or stepping the video changes it.
-->
<template>
  <section class="wjv" aria-labelledby="wjv-h">
    <div class="wjv-head">
      <h3 id="wjv-h" class="wjv-title">Frame JSON<span v-if="frameNo" class="wjv-no"> · Frame {{ frameNo }}</span></h3>
      <label class="wf-sr" for="wjv-part">Show</label>
      <select id="wjv-part" v-model="part" class="wfb-input wjv-part" name="json-part" :disabled="!frame">
        <option value="">The whole frame</option>
        <option v-for="p in parts" :key="p.id" :value="p.id">{{ p.title }}</option>
      </select>
      <div class="wjv-modes" role="radiogroup" aria-label="View">
        <button type="button" role="radio" class="wjv-mode" :aria-checked="view === 'tree' ? 'true' : 'false'" @click="view = 'tree'">Tree</button>
        <button type="button" role="radio" class="wjv-mode" :aria-checked="view === 'raw' ? 'true' : 'false'" @click="view = 'raw'">Raw</button>
      </div>
      <button type="button" class="wfb-icon-btn" :disabled="!frame" aria-label="Copy the JSON" title="Copy" data-test="wjv-copy" @click="copy"><Icon icon="lucide:copy" aria-hidden="true" /></button>
      <button type="button" class="wfb-icon-btn" :disabled="!frame" aria-label="Download the JSON" title="Download" data-test="wjv-download" @click="download"><Icon icon="lucide:download" aria-hidden="true" /></button>
    </div>
    <p class="wf-sr" role="status" aria-live="polite">{{ said }}</p>
    <p v-if="!frame" class="wfb-console__empty">No frame yet. Start a test: each frame's JSON shows here.</p>
    <div v-else-if="view === 'tree'" class="wjv-body wjv-tree" data-test="wjv-tree"><WfJsonNode :value="shownValue" :open="2" /></div>
    <pre v-else class="wjv-body" translate="no" data-test="wjv-raw">{{ text }}</pre>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)
import WfJsonNode from './WfJsonNode.vue'
import { frameFileName, frameJson } from './runTest'

const props = defineProps({
  frame: { type: Object, default: null },
  titleOf: { type: Function, default: (id) => id },
  name: { type: String, default: 'workflow' },
})
const view = ref('tree')
const part = ref('')
const said = ref('')
const parts = computed(() => Object.keys(props.frame?.steps || {}).map((id) => ({ id, title: props.titleOf(id) })))
watch(parts, (list) => { if (part.value && !list.some((p) => p.id === part.value)) part.value = '' })
const shownValue = computed(() => {
  if (!props.frame) return null
  if (part.value) return props.frame.steps?.[part.value] ?? null
  const { type, ...rest } = props.frame
  void type
  return rest
})
const text = computed(() => (part.value ? JSON.stringify(shownValue.value, null, 2) : frameJson(props.frame)))
const frameNo = computed(() => (Number.isFinite(Number(props.frame?.frame)) ? Number(props.frame.frame) + 1 : null))

async function copy() {
  try { await navigator.clipboard.writeText(text.value); said.value = 'The JSON was copied.' } catch { said.value = 'The browser did not allow copying. Select the raw JSON and copy it.' }
}
function download() {
  const blob = new Blob([text.value], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = frameFileName(props.frame, props.name)
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  said.value = 'The JSON was downloaded.'
}
</script>

<style scoped>
.wjv { display: grid; gap: 6px; min-width: 0; }
.wjv-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.wjv-title { flex: 1 1 auto; margin: 0; font-size: 12.5px; font-weight: 600; color: var(--wf-ink); }
.wjv-no { font-weight: 500; color: var(--wf-muted); font-variant-numeric: tabular-nums; }
.wjv-part { width: auto; max-width: 180px; min-height: 30px; padding: 3px 6px; font-size: 12px; background-color: var(--wf-surface); color: var(--wf-ink); }
.wjv-modes { display: inline-flex; border: 1px solid var(--wf-line-2); border-radius: 6px; overflow: hidden; }
.wjv-mode { min-height: 30px; padding: 3px 9px; border: 0; background: var(--wf-surface); color: var(--wf-ink-soft); font-size: 12px; }
.wjv-mode[aria-checked='true'] { background: var(--wf-accent-soft); color: var(--wf-accent-ink); font-weight: 600; }
.wjv-mode:hover { background: var(--wf-hover); }
.wjv-body {
  max-height: 320px; margin: 0; padding: 8px 10px; overflow: auto; border: 1px solid var(--wf-line); border-radius: 8px;
  background: var(--wf-surface-soft); font: 11.5px/1.55 var(--vm-font-mono, ui-monospace, monospace); color: var(--wf-ink); white-space: pre-wrap;
  overscroll-behavior: contain;
}
@media (pointer: coarse) { .wjv-mode, .wjv-part { min-height: 44px; } }
</style>
