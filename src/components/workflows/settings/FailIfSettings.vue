<!--
  Fail if (ADM-1548, logic.fail_if): the step FAILS with its message when its condition is true, so a retry edge
  ("retry from step X") or an error branch takes it; when the condition is false the run goes on.
  Data, exactly: { condition: { match: 'all' | 'any', filters: [{ left, op, right }] }, message: '<text with {{ }}>' }.
  The condition is ONE Router route's filters (FilterRows.vue, one copy; the engine evaluates them the same way). The
  message and the registry's note are the registry's own fields (SchemaForm); only the condition is drawn here.
-->
<template>
  <div class="fi">
    <FieldShell
      :id="`${uid}-cond`" title="Condition" required group
      help="The step fails when this is true. For example {{nodes.qa.output.passed}} does not equal true."
      :errors="conditionErrors"
    >
      <FilterRows
        :filters="condition.filters" :match="condition.match" name="Condition" :id-base="`${uid}-f`" :match-id="`${uid}-m`"
        empty-text="No filters yet. Add one: a Fail if needs at least one." :disabled="editor.readOnly.value"
        @update:filters="(next) => write({ filters: next })" @update:match="(m) => write({ match: m })"
      />
    </FieldShell>
    <SchemaForm v-if="fields" :fields="fields" :exclude="['condition']" />
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { WF_NODE_DEFS } from '@/config/wfNodeDefinitions'
import SchemaForm from '../SchemaForm.vue'
import FieldShell from './FieldShell.vue'
import FilterRows from './FilterRows.vue'
import { useNodeEditor } from './nodeEditor'
// The same {match, filters} reader the Stays condition uses: both are one Router route's filters.
import { staysCondition as filterCondition } from './cameraSteps'

const editor = useNodeEditor()
const uid = `fi-${useId()}`
const fields = computed(() => WF_NODE_DEFS[editor.type.value]?.fields || null)
const condition = computed(() => filterCondition(editor.data.value.condition))
const conditionErrors = computed(() => {
  const found = ['data.condition', 'data.condition.match', 'data.condition.filters']
    .flatMap((p) => (editor.issuesAt?.(p) || []).map((i) => i.message))
  return found.length || condition.value.filters.length ? found : ['Add at least one filter.']
})
const write = (patch) => editor.set('condition', { ...condition.value, ...patch })
</script>

<style scoped>
.fi { display: grid; gap: 16px; min-width: 0; }
</style>
