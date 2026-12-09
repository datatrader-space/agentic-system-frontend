<!--
  Filter rows matched All or Any (ADM-1413 plan §9.1): each row is a value (mapped), an operator and, unless the
  operator needs none, a value to compare with. One copy, used by a Router's routes (RouterSettings.vue) and by a camera
  workflow's Stays / absent condition (StaysSettings.vue, ADM-1448 plan §10.3), which the engine reads the same way.

  `name` starts every control's accessible name ("Route 1 filter 2 operator"); `idBase` and `matchId` keep each
  control's id stable for its label. Emits `update:filters` and `update:match` with the new values; it never writes on
  its own.
-->
<template>
  <div class="fr">
    <FieldShell v-if="filters.length > 1" :id="matchId" title="Runs when">
      <select :id="matchId" class="fr-in" :value="match" :disabled="disabled" @change="emit('update:match', $event.target.value)">
        <option value="all">All filters match</option>
        <option value="any">Any filter matches</option>
      </select>
    </FieldShell>

    <div v-for="(f, fi) in filters" :key="fi" class="fr-filter" role="group" :aria-label="`${name} filter ${fi + 1}`">
      <WfVarField
        :id="`${idBase}-${fi}-left`" :label="`${name} filter ${fi + 1} value`" mono placeholder="{{nodes.<id>.output.status}}"
        :model-value="f.left" :disabled="disabled" @update:model-value="(v) => change(fi, { left: v })"
      />
      <div class="fr-op-row">
        <select
          class="fr-in fr-op" :value="f.op" :disabled="disabled" :aria-label="`${name} filter ${fi + 1} operator`"
          @change="change(fi, { op: $event.target.value })"
        >
          <option v-for="o in ROUTER_OPERATORS" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
        <button type="button" class="fr-icon" :disabled="disabled" :aria-label="`Remove ${lowerName} filter ${fi + 1}`" @click="remove(fi)">
          <Icon icon="lucide:x" aria-hidden="true" />
        </button>
      </div>
      <WfVarField
        v-if="!isUnaryOperator(f.op)"
        :id="`${idBase}-${fi}-right`" :label="`${name} filter ${fi + 1} compare with`" placeholder="done"
        :model-value="f.right" :disabled="disabled" @update:model-value="(v) => change(fi, { right: v })"
      />
    </div>
    <p v-if="!filters.length" class="fr-help">{{ emptyText }}</p>
    <button type="button" class="fr-add" :disabled="disabled" @click="emit('update:filters', [...filters, newFilter()])">
      <Icon icon="lucide:plus" aria-hidden="true" />Add filter
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { Icon } from '@iconify/vue'
import WfVarField from '../WfVarField.vue'
import FieldShell from './FieldShell.vue'
import { ROUTER_OPERATORS, isUnaryOperator, newFilter } from './flowSteps'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  filters: { type: Array, required: true },
  match: { type: String, default: 'all' },
  name: { type: String, required: true },
  idBase: { type: String, required: true },
  matchId: { type: String, required: true },
  emptyText: { type: String, default: 'No filters: this always matches.' },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['update:filters', 'update:match'])
// "Remove route 1 filter 2": the name inside a sentence.
const lowerName = computed(() => props.name.charAt(0).toLowerCase() + props.name.slice(1))

function change(fi, values) { emit('update:filters', props.filters.map((f, i) => (i === fi ? { ...f, ...values } : f))) }
function remove(fi) { emit('update:filters', props.filters.filter((_, i) => i !== fi)) }
</script>

<style scoped>
.fr { display: grid; gap: 10px; min-width: 0; }
.fr-filter { display: grid; gap: 6px; padding: 8px; border-radius: 6px; background: var(--vm-surface-soft); }
.fr-op-row { display: flex; gap: 6px; align-items: center; }
.fr-op { flex: 1; }
.fr-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.fr-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.fr-icon {
  display: grid; place-items: center; flex-shrink: 0; width: 30px; height: 30px; border: 1px solid transparent; border-radius: 6px;
  background: none; color: var(--vm-ink-faint); cursor: pointer;
}
.fr-icon:hover:not(:disabled) { color: var(--vm-ink); background: var(--vm-surface-soft); }
.fr-icon:disabled { opacity: .4; cursor: not-allowed; }
.fr-icon:focus-visible, .fr-add:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.fr-icon :deep(svg), .fr-add :deep(svg) { width: 14px; height: 14px; }
.fr-add {
  justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 10px;
  border: 1px dashed var(--vm-line-2); border-radius: 6px; background: none; color: var(--vm-link); font: inherit; font-size: 12px; cursor: pointer;
}
.fr-add:hover:not(:disabled) { background: var(--vm-primary-soft); border-color: var(--vm-primary-line); }
.fr-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
@media (pointer: coarse) { .fr-icon, .fr-add { min-width: 44px; min-height: 44px; } }
</style>
