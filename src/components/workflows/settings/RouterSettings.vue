<!--
  A Router step's settings (ADM-1413 plan §5.1, data shape §9.1):
    { routes: [{ id: 'route_1', label: '', match: 'all' | 'any', filters: [{ left, op, right }] }], fallback: true }
  Routes are added, removed and moved up or down (every matching route runs, in this order). Each has a label, All or
  Any, and filter rows: a value (mapped), an operator and, unless the operator needs none, a value to compare with.
  A route with no filters always matches. The fallback route runs only when no route matched.
  Each route's id is its output on the canvas; removing a route removes its connection when the window is saved.
-->
<template>
  <div class="rt">
    <p v-if="!routes.length" class="rt-note">No routes yet. Add one, then connect its output on the canvas.</p>
    <fieldset v-for="(r, ri) in routes" :key="r.id" class="rt-route">
      <legend class="rt-legend">
        <span class="rt-num">Route {{ ri + 1 }}</span><code class="rt-id" translate="no">{{ r.id }}</code>
      </legend>
      <div class="rt-tools">
        <button type="button" class="rt-icon" :disabled="ro || ri === 0" :aria-label="`Move route ${ri + 1} up`" @click="write(moveRoute(routes, ri, -1))">
          <Icon icon="lucide:arrow-up" aria-hidden="true" />
        </button>
        <button type="button" class="rt-icon" :disabled="ro || ri === routes.length - 1" :aria-label="`Move route ${ri + 1} down`" @click="write(moveRoute(routes, ri, 1))">
          <Icon icon="lucide:arrow-down" aria-hidden="true" />
        </button>
        <button type="button" class="rt-icon rt-icon--danger" :disabled="ro" :aria-label="`Remove route ${ri + 1}`" @click="write(removeRoute(routes, ri))">
          <Icon icon="lucide:trash-2" aria-hidden="true" />
        </button>
      </div>

      <FieldShell :id="`${uid}-l${ri}`" title="Label" help="Shown on the route's connection.">
        <input
          :id="`${uid}-l${ri}`" class="rt-in" type="text" :value="r.label" :disabled="ro" :placeholder="`Route ${ri + 1}…`"
          autocomplete="off" :aria-describedby="`${uid}-l${ri}-help`" @input="write(updateRoute(routes, ri, { label: $event.target.value }))"
        >
      </FieldShell>

      <!-- A route converted from a retired Condition (§5.4) runs that Condition's own test, kept as it was. -->
      <div v-if="r.condition" class="rt-kept">
        <p class="rt-note">From the old Condition step. This route runs when:</p>
        <code class="rt-kept__test" translate="no">{{ conditionText(r.condition) || '(empty)' }}</code>
        <p class="rt-help">It runs exactly as before. To change it, switch the route to filters.</p>
        <button type="button" class="rt-add" :disabled="ro" @click="write(conditionToFilters(routes, ri))">
          <Icon icon="lucide:list-filter" aria-hidden="true" />Use filters instead
        </button>
      </div>

      <template v-else>
      <FieldShell v-if="r.filters.length > 1" :id="`${uid}-m${ri}`" title="Runs when">
        <select :id="`${uid}-m${ri}`" class="rt-in" :value="r.match" :disabled="ro" @change="write(updateRoute(routes, ri, { match: $event.target.value }))">
          <option value="all">All filters match</option>
          <option value="any">Any filter matches</option>
        </select>
      </FieldShell>

      <div v-for="(f, fi) in r.filters" :key="fi" class="rt-filter" role="group" :aria-label="`Route ${ri + 1} filter ${fi + 1}`">
        <WfVarField
          :id="`${uid}-f${ri}-${fi}-left`" :label="`Route ${ri + 1} filter ${fi + 1} value`" mono placeholder="{{nodes.<id>.output.status}}"
          :model-value="f.left" :disabled="ro" @update:model-value="(v) => write(updateFilter(routes, ri, fi, { left: v }))"
        />
        <div class="rt-op-row">
          <select
            class="rt-in rt-op" :value="f.op" :disabled="ro" :aria-label="`Route ${ri + 1} filter ${fi + 1} operator`"
            @change="write(updateFilter(routes, ri, fi, { op: $event.target.value }))"
          >
            <option v-for="o in ROUTER_OPERATORS" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select>
          <button type="button" class="rt-icon" :disabled="ro" :aria-label="`Remove route ${ri + 1} filter ${fi + 1}`" @click="removeFilter(ri, fi)">
            <Icon icon="lucide:x" aria-hidden="true" />
          </button>
        </div>
        <WfVarField
          v-if="!isUnaryOperator(f.op)"
          :id="`${uid}-f${ri}-${fi}-right`" :label="`Route ${ri + 1} filter ${fi + 1} compare with`" placeholder="done"
          :model-value="f.right" :disabled="ro" @update:model-value="(v) => write(updateFilter(routes, ri, fi, { right: v }))"
        />
      </div>
      <p v-if="!r.filters.length" class="rt-help">No filters: this route always runs.</p>
      <button type="button" class="rt-add" :disabled="ro" @click="addFilter(ri)"><Icon icon="lucide:plus" aria-hidden="true" />Add filter</button>
      </template>
    </fieldset>

    <button type="button" class="rt-add" :disabled="ro" @click="write(addRoute(routes))"><Icon icon="lucide:plus" aria-hidden="true" />Add route</button>

    <label class="rt-switch">
      <input type="checkbox" role="switch" :checked="fallback" :disabled="ro" @change="editor.set('fallback', $event.target.checked)">
      <span><strong>Fallback route</strong> runs only when no route matched.</span>
    </label>
    <p class="rt-help">Every route that matches runs, in this order. Numbers are compared as numbers when both sides are numbers.</p>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'
import WfVarField from '../WfVarField.vue'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import {
  ROUTER_OPERATORS, addRoute, conditionText, conditionToFilters, isUnaryOperator, moveRoute, newFilter, removeRoute,
  routerRoutes, updateFilter, updateRoute,
} from './flowSteps'

const editor = useNodeEditor()
const uid = `rt-${useId()}`
const ro = computed(() => editor.readOnly.value)
const routes = computed(() => routerRoutes(editor.data.value))
const fallback = computed(() => editor.data.value.fallback === true)

const write = (next) => editor.set('routes', next)
function addFilter(ri) { write(updateRoute(routes.value, ri, { filters: [...routes.value[ri].filters, newFilter()] })) }
function removeFilter(ri, fi) { write(updateRoute(routes.value, ri, { filters: routes.value[ri].filters.filter((_, i) => i !== fi) })) }
</script>

<style scoped>
.rt { display: grid; gap: 12px; min-width: 0; }
.rt-route { position: relative; display: grid; gap: 10px; min-width: 0; margin: 0; padding: 10px 12px 12px; border: 1px solid var(--vm-line-2); border-radius: 8px; }
.rt-legend { display: flex; align-items: center; gap: 6px; padding: 0 4px; font-size: 12.5px; font-weight: 600; color: var(--vm-ink); }
.rt-id { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 11px; font-weight: 400; color: var(--vm-ink-faint); }
.rt-tools { position: absolute; top: -4px; right: 6px; display: flex; gap: 2px; background: var(--vm-surface); }
.rt-filter { display: grid; gap: 6px; padding: 8px; border-radius: 6px; background: var(--vm-surface-soft); }
.rt-op-row { display: flex; gap: 6px; align-items: center; }
.rt-op { flex: 1; }
.rt-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.rt-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.rt-icon {
  display: grid; place-items: center; flex-shrink: 0; width: 30px; height: 30px; border: 1px solid transparent; border-radius: 6px;
  background: none; color: var(--vm-ink-faint); cursor: pointer;
}
.rt-icon:hover:not(:disabled) { color: var(--vm-ink); background: var(--vm-surface-soft); }
.rt-icon--danger:hover:not(:disabled) { color: var(--vm-red-ink); background: var(--vm-red-soft); }
.rt-icon:disabled { opacity: .4; cursor: not-allowed; }
.rt-icon:focus-visible, .rt-add:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.rt-icon :deep(svg), .rt-add :deep(svg) { width: 14px; height: 14px; }
.rt-add {
  justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 10px;
  border: 1px dashed var(--vm-line-2); border-radius: 6px; background: none; color: var(--vm-link); font: inherit; font-size: 12px; cursor: pointer;
}
.rt-add:hover:not(:disabled) { background: var(--vm-primary-soft); border-color: var(--vm-primary-line); }
.rt-switch { display: flex; align-items: flex-start; gap: 8px; font-size: 13px; line-height: 1.45; color: var(--vm-ink-soft); cursor: pointer; }
.rt-switch input { width: 16px; height: 16px; margin-top: 2px; accent-color: var(--vm-primary); }
.rt-note, .rt-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.rt-note { color: var(--vm-ink-soft); }
.rt-kept { display: grid; gap: 6px; min-width: 0; }
.rt-kept__test {
  display: block; padding: 7px 9px; border-radius: 6px; background: var(--vm-surface-soft); color: var(--vm-ink);
  font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; overflow-wrap: anywhere; white-space: pre-wrap;
}
@media (pointer: coarse) { .rt-icon, .rt-add { min-width: 44px; min-height: 44px; } }
</style>
