<!--
  The settings of a camera workflow step that works inside a shape (ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md
  §10.2, §10.3): In zone and Time in zone (`zone`: { name, points, anchor }) and Line counter (`line`: { name, points }).
  The shape is drawn in FrameShapeEditor; the step's other settings (its detections, Keep, At least, Classes) are the
  registry's fields, drawn by SchemaForm.
-->
<template>
  <div class="sss">
    <FieldShell :id="`${uid}-shape`" :title="shapeKey === 'line' ? 'Line' : 'Zone'" group :errors="errorsAt(`data.${shapeKey}`)">
      <FrameShapeEditor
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

defineProps({ shapeKey: { type: String, required: true, validator: (v) => ['zone', 'line'].includes(v) } })

const editor = useNodeEditor()
const uid = `sss-${useId()}`
const data = computed(() => editor.data.value)
const fields = computed(() => WF_NODE_DEFS[editor.type.value]?.fields || null)
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)
</script>

<style scoped>
.sss { display: grid; gap: 16px; min-width: 0; }
</style>
