<!--
  The settings of a camera workflow step that works inside a shape (ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md
  §10.2, §10.3): In zone and Time in zone (`zone`: { name, points, anchor }) and Line counter (`line`: { name, points }).
  Motion's zone is `optional`: null watches the whole picture; the person may draw one to watch only there. Left behind
  (ADM-1448 Phase 2) is optional the same way; Object removed always has its zone. `onText` says what a drawn optional
  zone limits (Motion's words by default).
  The shape is drawn in FrameShapeEditor; the step's other settings (its detections, Keep, At least, Classes) are the
  registry's fields, drawn by SchemaForm.
-->
<template>
  <div class="sss">
    <FieldShell :id="`${uid}-shape`" :title="shapeKey === 'line' ? 'Line' : 'Zone'" group :errors="errorsAt(`data.${shapeKey}`)">
      <template v-if="optional">
        <p class="sss-note">{{ data[shapeKey] ? onText : 'The whole picture is watched.' }}</p>
        <button
          type="button" class="sss-toggle" :disabled="editor.readOnly.value"
          @click="editor.set(shapeKey, data[shapeKey] ? null : { name: 'Zone', points: [], anchor }, 'Zone')"
        >{{ data[shapeKey] ? 'Watch the whole picture' : 'Watch only a zone' }}</button>
      </template>
      <FrameShapeEditor
        v-if="!optional || data[shapeKey]"
        :kind="shapeKey === 'line' ? 'line' : 'zone'" :model-value="data[shapeKey]" :id-base="`${uid}-shape`"
        :workspace="editor.doc.meta?.workspace ?? null" :disabled="editor.readOnly.value"
        @update:model-value="(v) => editor.set(shapeKey, v, shapeKey === 'line' ? 'Line' : 'Zone')"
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

defineProps({
  shapeKey: { type: String, required: true, validator: (v) => ['zone', 'line'].includes(v) },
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
