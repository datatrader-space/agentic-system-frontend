<!--
  A note on the canvas (ADM-1413 plan §10.1): text the person leaves beside the steps, stored in graph.notes and never
  run. Drawn by Vue Flow as its own node type, so it pans, zooms and drags with the steps; it has no handles.
  Editing goes through the canvas (WF_CANVAS): typing is one history entry when the text field loses focus, a colour
  is one entry, Delete is one entry, and a drag is one Move. A viewer sees the note but cannot change it.
-->
<template>
  <div class="wfn" :class="`wfn--${color}`" role="group" :aria-label="`Note: ${preview}`">
    <div class="wfn-bar">
      <Icon icon="lucide:sticky-note" class="wfn-ic" aria-hidden="true" />
      <div v-if="!readOnly" class="wfn-colors nodrag" role="radiogroup" aria-label="Note colour">
        <button
          v-for="c in NOTE_COLORS" :key="c" type="button" role="radio" class="wfn-color" :class="`wfn-dot--${c}`"
          :aria-checked="c === color ? 'true' : 'false'" :aria-label="c" :title="c" @click="ctx.noteChange(noteId, { color: c }, 'Note colour')"
        />
      </div>
      <button v-if="!readOnly" type="button" class="wfn-del nodrag" aria-label="Delete this note" title="Delete note" @click="ctx.noteRemove(noteId)">
        <Icon icon="lucide:trash-2" aria-hidden="true" />
      </button>
    </div>
    <label class="wf-sr" :for="fieldId">Note text</label>
    <textarea
      :id="fieldId" class="wfn-text nodrag nowheel" :value="text" :readonly="readOnly" rows="4" placeholder="Write a note…"
      spellcheck="true" @input="text = $event.target.value" @blur="commit" @keydown.esc.stop="$event.target.blur()"
    />
  </div>
</template>

<script setup>
import { computed, inject, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import { WF_CANVAS } from './wfCanvasContext'
import { NOTE_COLORS } from '@/composables/useWorkflowDoc'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({ id: { type: String, required: true }, data: { type: Object, default: () => ({}) } })
const ctx = inject(WF_CANVAS)
const fieldId = `wfn-${useId()}`
const noteId = computed(() => props.data.noteId)
const color = computed(() => (NOTE_COLORS.includes(props.data.color) ? props.data.color : 'yellow'))
const readOnly = computed(() => !!props.data.readOnly)
const text = ref(props.data.text || '')
watch(() => props.data.text, (t) => { text.value = t || '' })
const preview = computed(() => (text.value.trim() ? text.value.trim().slice(0, 60) : 'empty'))
function commit() {
  if (readOnly.value || text.value === (props.data.text || '')) return
  ctx.noteChange(noteId.value, { text: text.value }, 'Edit note')
}
</script>

<style scoped>
.wfn {
  --wfn-bg: var(--wf-note-yellow);
  display: grid; gap: 4px; width: 220px; padding: 6px 8px 8px; border: 1px solid var(--wf-line, var(--vm-line)); border-radius: 8px;
  background: var(--wfn-bg); color: var(--wf-ink, var(--vm-ink)); box-shadow: 0 4px 12px var(--wf-shadow-tint, rgb(0 0 0 / .08));
  font-family: var(--vm-font-sans, Inter, system-ui, sans-serif);
}
.wfn--blue { --wfn-bg: var(--wf-note-blue); }
.wfn--green { --wfn-bg: var(--wf-note-green); }
.wfn--pink { --wfn-bg: var(--wf-note-pink); }
.wfn--grey { --wfn-bg: var(--wf-note-grey); }
.wfn-bar { display: flex; align-items: center; gap: 6px; min-height: 26px; cursor: grab; }
.wfn-ic { width: 14px; height: 14px; color: var(--wf-ink-soft, var(--vm-ink-soft)); }
.wfn-colors { display: flex; gap: 4px; margin-left: auto; }
.wfn-color { width: 16px; height: 16px; padding: 0; border: 1px solid var(--wf-line-2, var(--vm-line-2)); border-radius: 50%; cursor: pointer; }
.wfn-color[aria-checked='true'] { box-shadow: 0 0 0 2px var(--wf-ink-soft, var(--vm-ink-soft)); }
.wfn-dot--yellow { background: var(--wf-note-yellow); }
.wfn-dot--blue { background: var(--wf-note-blue); }
.wfn-dot--green { background: var(--wf-note-green); }
.wfn-dot--pink { background: var(--wf-note-pink); }
.wfn-dot--grey { background: var(--wf-note-grey); }
.wfn-del { display: grid; place-items: center; width: 26px; height: 26px; border: 0; border-radius: 6px; background: none; color: var(--wf-ink-soft, var(--vm-ink-soft)); cursor: pointer; }
.wfn-del:hover { color: var(--wf-danger-ink, var(--vm-red-ink)); background: color-mix(in srgb, var(--wfn-bg) 70%, var(--wf-danger-soft, var(--vm-red-soft))); }
.wfn-del :deep(svg) { width: 14px; height: 14px; }
.wfn-text {
  width: 100%; min-height: 72px; padding: 4px 6px; border: 1px solid transparent; border-radius: 6px; background: transparent;
  color: inherit; font: inherit; font-size: 13px; line-height: 1.45; resize: vertical;
}
.wfn-text:hover:not([readonly]) { border-color: var(--wf-line-2, var(--vm-line-2)); }
.wfn-color:focus-visible, .wfn-del:focus-visible, .wfn-text:focus-visible { outline: 2px solid var(--wf-focus, var(--vm-focus)); outline-offset: 1px; }
@media (pointer: coarse) { .wfn-color { width: 24px; height: 24px; } .wfn-del { width: 44px; height: 44px; } }
</style>
