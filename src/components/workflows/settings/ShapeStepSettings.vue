<!--
  The settings of a camera workflow step that works inside a shape (ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md
  §10.2, §10.3): In zone and Time in zone (`zone`: { name, points, anchor }) and Line counter (`line`: { name, points }).
  Motion's zone is `optional`: null watches the whole picture; the person may draw one to watch only there. Left behind
  (ADM-1448 Phase 2) is optional the same way; Object removed always has its zone. `onText` says what a drawn optional
  zone limits (Motion's words by default). Speed and direction's road area (`road`: { name, points }, four corners,
  ADM-1490) is optional the same way: without it, the step's Metres across the picture is its scale.
  The shape is drawn in FrameShapeEditor; the step's other settings (its detections, Keep, At least, Classes) are the
  registry's fields, drawn by SchemaForm.
-->
<template>
  <div class="sss">
    <FieldShell :id="`${uid}-shape`" :title="words.title" group :errors="errorsAt(`data.${shapeKey}`)">
      <template v-if="optional">
        <p class="sss-note">{{ data[shapeKey] ? onText : words.offText }}</p>
        <button
          type="button" class="sss-toggle" :disabled="editor.readOnly.value" :data-test="`sss-toggle-${shapeKey}`"
          @click="editor.set(shapeKey, data[shapeKey] ? null : fresh(), words.title)"
        >{{ data[shapeKey] ? words.offButton : words.onButton }}</button>
      </template>
      <FrameShapeEditor
        v-if="!optional || data[shapeKey]"
        :kind="shapeKey" :model-value="data[shapeKey]" :id-base="`${uid}-shape`"
        :workspace="editor.doc.meta?.workspace ?? null" :disabled="editor.readOnly.value"
        @update:model-value="(v) => editor.set(shapeKey, v, words.title)"
      />
    </FieldShell>
    <SchemaForm v-if="fields" :fields="fields" :exclude="[shapeKey]" />
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { WF_NODE_DEFS } from '@/config/wfNodeDefinitions'
import SchemaForm from '../SchemaForm.vue'
import FieldShell from './FieldShell.vue'
import FrameShapeEditor from './FrameShapeEditor.vue'
import { useNodeEditor } from './nodeEditor'

const props = defineProps({
  shapeKey: { type: String, required: true, validator: (v) => ['zone', 'line', 'road'].includes(v) },
  // The shape may be left out (Motion: null watches the whole picture).
  optional: { type: Boolean, default: false },
  // What an optional zone, once drawn, limits; and the anchor a new optional zone starts with.
  onText: { type: String, default: 'Only motion inside this zone counts.' },
  anchor: { type: String, default: 'bottom' },
})

const editor = useNodeEditor()
const uid = `sss-${useId()}`
const data = computed(() => editor.data.value)
const fields = computed(() => WF_NODE_DEFS[editor.type.value]?.fields || null)
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)
// The words around each kind of shape; an optional one's empty value says what the step does without it.
const WORDS = {
  zone: { title: 'Zone', offText: 'The whole picture is watched.', onButton: 'Watch only a zone', offButton: 'Watch the whole picture' },
  line: { title: 'Line', offText: '', onButton: '', offButton: '' },
  road: {
    title: 'Road area', offText: 'No road area: speeds use Metres across the picture, one scale for the whole picture.',
    onButton: 'Draw a road area for exact speeds', offButton: 'Remove the road area',
  },
}
const words = computed(() => WORDS[props.shapeKey])
const fresh = () => (props.shapeKey === 'road' ? { name: 'Road', points: [] } : { name: 'Zone', points: [], anchor: props.anchor })
</script>

<style scoped>
.sss { display: grid; gap: 16px; min-width: 0; }
.sss-note { margin: 0 0 6px; font-size: 12px; line-height: 1.5; color: var(--vm-ink-soft); }
.sss-toggle {
  justify-self: start; min-height: 32px; margin-bottom: 8px; padding: 5px 10px; border: 1px dashed var(--vm-line-2); border-radius: 6px;
  background: none; color: var(--vm-link); font: inherit; font-size: 12px; cursor: pointer;
}
.sss-toggle:hover:not(:disabled) { background: var(--vm-primary-soft); border-color: var(--vm-primary-line); }
.sss-toggle:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.sss-toggle:disabled { opacity: .5; cursor: not-allowed; }
</style>
