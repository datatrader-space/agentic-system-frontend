<!--
  A camera workflow's Stays / absent step (ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §10.3): true once a condition
  has held (stays) or has not held (absent) for N seconds, read on each frame. Data, exactly:
    { condition: { match: 'all' | 'any', filters: [{ left, op, right }] }, seconds, mode: 'stays' | 'absent' }
  The condition's filters are a Router's (FilterRows.vue, one copy); the engine compares them the same way. Its two
  outputs on the canvas are true and false. Seconds and the mode are the registry's fields (SchemaForm).
-->
<template>
  <div class="sts">
    <FieldShell :id="`${uid}-cond`" title="Condition" group help="For example {{nodes.count.output.count}} is greater than 0." :errors="errorsAt('data.condition')">
      <FilterRows
        :filters="condition.filters" :match="condition.match" name="Condition" :id-base="`${uid}-f`" :match-id="`${uid}-m`"
        empty-text="No filters: the condition always holds." :disabled="editor.readOnly.value"
        @update:filters="(next) => write({ filters: next })" @update:match="(m) => write({ match: m })"
      />
    </FieldShell>
    <SchemaForm v-if="fields" :fields="fields" :exclude="['condition']" />
    <p class="sts-help">{{ explained }}</p>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { WF_NODE_DEFS } from '@/config/wfNodeDefinitions'
import SchemaForm from '../SchemaForm.vue'
import FieldShell from './FieldShell.vue'
import FilterRows from './FilterRows.vue'
import { useNodeEditor } from './nodeEditor'
import { staysCondition } from './cameraSteps'

const editor = useNodeEditor()
const uid = `sts-${useId()}`
const data = computed(() => editor.data.value)
const fields = computed(() => WF_NODE_DEFS[editor.type.value]?.fields || null)
const condition = computed(() => staysCondition(data.value.condition))
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)
const explained = computed(() => {
  const s = Number(data.value.seconds) || 0
  return data.value.mode === 'absent'
    ? `The true output runs once the condition has not held for ${s} seconds; until then, false.`
    : `The true output runs once the condition has held for ${s} seconds without a break; until then, false.`
})
const write = (patch) => editor.set('condition', { ...condition.value, ...patch })
</script>

<style scoped>
.sts { display: grid; gap: 16px; min-width: 0; }
.sts-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
</style>
