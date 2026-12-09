<!--
  "Retry from an earlier step" (ADM-1520, automius.js): a bounded loop back. When this step fails, or its output misses
  its contract, the run goes back to the step chosen here and runs from it again, at most 1 to 3 times. Saved as a
  retry connection: { id, source: <this step>, target: <the earlier step>, type: 'retry',
  data: { max_retries: 1..3, when: 'failed' | 'contract_missed' } }, drawn on the canvas as a dashed loop.

  A connection is part of the canvas, not of the step's fields: like a connection drawn by hand, each change here is
  written at once, as its own entry in the history (Undo takes it back), not with the window's Save.
  Only this step itself or a step BEFORE it may be chosen (the engine refuses any other, compile `_check_retry_edges`),
  never a trigger. The engine runs again every step from the chosen one to this one (`retry_scope`).
-->
<template>
  <section class="rt" :aria-labelledby="`${uid}-h`">
    <h4 :id="`${uid}-h`" class="rt-h"><Icon icon="lucide:rotate-ccw" aria-hidden="true" />Retry from an earlier step</h4>

    <template v-if="edge">
      <FieldShell :id="`${uid}-to`" title="Go back to" :errors="problem ? [problem] : []">
        <select :id="`${uid}-to`" class="rt-in" :value="edge.target" :disabled="ro" @change="retarget($event.target.value)">
          <option v-if="!targets.some((t) => t.id === edge.target)" :value="edge.target">{{ titleOf(edge.target) }} (not before this step)</option>
          <option v-for="t in targets" :key="t.id" :value="t.id">{{ t.id === nodeId ? 'This step (run it again)' : titleOf(t.id) }}</option>
        </select>
      </FieldShell>
      <div class="rt-row">
        <FieldShell :id="`${uid}-when`" title="When">
          <select :id="`${uid}-when`" class="rt-in" :value="settings.when" :disabled="ro" @change="patch({ when: $event.target.value })">
            <option v-for="w in RETRY_WHEN" :key="w.value" :value="w.value">{{ w.label }}</option>
          </select>
        </FieldShell>
        <FieldShell :id="`${uid}-max`" title="At most" group>
          <div class="rt-seg" role="radiogroup" :aria-labelledby="`${uid}-max-title`">
            <button
              v-for="n in RETRY_MAX" :key="n" type="button" role="radio" class="rt-seg-btn" :aria-checked="settings.max === n ? 'true' : 'false'"
              :disabled="ro" @click="patch({ max_retries: n })"
            >{{ n === 1 ? 'Once' : `${n} times` }}</button>
          </div>
        </FieldShell>
      </div>
      <p class="rt-help">
        The run shows each pass as “attempt N of {{ settings.max + 1 }}”. After the last one the run fails with this step's error.
      </p>
      <button v-if="!ro" type="button" class="rt-link is-danger" @click="removeRetry"><Icon icon="lucide:trash-2" aria-hidden="true" />Remove the retry</button>
    </template>

    <template v-else>
      <p class="rt-help">
        When this step fails, or its output misses its contract, the run can go back to an earlier step and try again,
        at most 3 times.
      </p>
      <button v-if="!ro && targets.length" type="button" class="rt-add" @click="addRetry"><Icon icon="lucide:plus" aria-hidden="true" />Add a retry</button>
    </template>
  </section>
</template>

<script setup>
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import { nodeTitle } from '../wfNodeData'
import { RETRY_EDGE, RETRY_MAX, RETRY_WHEN, isRetryEdge, retryEdgeId, retryEdgeProblem, retrySettings, retryTargets } from '../automius'
import { notify } from '@/composables/useNotify'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const editor = useNodeEditor()
const uid = `rt-${useId()}`
const ro = computed(() => editor.readOnly.value)
const nodeId = computed(() => editor.node.value?.id)
const nodes = computed(() => editor.doc.nodes.value)
const edges = computed(() => editor.doc.edges.value)
const edge = computed(() => edges.value.find((e) => isRetryEdge(e) && e.source === nodeId.value) || null)
const settings = computed(() => retrySettings(edge.value))
const targets = computed(() => retryTargets(nodeId.value, nodes.value, edges.value))
const problem = computed(() => (edge.value ? retryEdgeProblem(edge.value, { nodes: nodes.value, edges: edges.value }) : ''))
const titleOf = (id) => {
  const n = nodes.value.find((x) => x.id === id)
  return n ? nodeTitle(n.type, n.data) : id
}

function run(label, ops, said) {
  try {
    editor.history.run(label, ops)
    if (said) editor.announce(said)
  } catch (e) {
    notify.error(e.message)
  }
}
function addRetry() {
  // The nearest step before this one is the usual place to go back to (a QA step goes back to the fix); else itself.
  const before = targets.value.filter((t) => t.id !== nodeId.value)
  const target = before[before.length - 1] || targets.value.find((t) => t.id === nodeId.value)
  if (!target || ro.value) return
  const e = { id: retryEdgeId(nodeId.value, target.id, edges.value.map((x) => x.id)), source: nodeId.value, target: target.id, type: RETRY_EDGE, data: { max_retries: 1, when: 'failed' } }
  run('Add retry', [{ op: 'add_edge', edge: e }], `Retry added: back to ${titleOf(target.id)}.`)
}
function patch(values) {
  if (!edge.value || ro.value) return
  run('Edit retry', [{ op: 'update_edge', id: edge.value.id, patch: { data: { ...retrySettingsData(), ...values } } }])
}
const retrySettingsData = () => ({ max_retries: settings.value.max, when: settings.value.when })
function retarget(target) {
  // A connection is never re-pointed in place (useWorkflowDoc): the retry is removed and added again, in ONE entry.
  if (!edge.value || ro.value || target === edge.value.target) return
  const e = { ...edge.value, id: retryEdgeId(nodeId.value, target, edges.value.filter((x) => x.id !== edge.value.id).map((x) => x.id)), target, data: retrySettingsData() }
  run('Edit retry', [{ op: 'remove_edge', id: edge.value.id }, { op: 'add_edge', edge: e }], `The retry goes back to ${titleOf(target)}.`)
}
function removeRetry() {
  if (!edge.value || ro.value) return
  run('Remove retry', [{ op: 'remove_edge', id: edge.value.id }], 'Retry removed.')
}
</script>

<style scoped>
.rt { display: grid; gap: 10px; min-width: 0; }
.rt-h { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12.5px; font-weight: 600; color: var(--vm-ink); }
.rt-h :deep(svg) { width: 14px; height: 14px; }
.rt-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: start; }
.rt-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.rt-seg { display: inline-flex; border: 1px solid var(--vm-line-2); border-radius: 6px; overflow: hidden; }
.rt-seg-btn {
  min-height: 34px; padding: 0 10px; border: 0; background: var(--vm-surface); color: var(--vm-ink-soft);
  font: inherit; font-size: 12.5px; cursor: pointer; transition: background-color .15s, color .15s;
}
.rt-seg-btn + .rt-seg-btn { border-left: 1px solid var(--vm-line-2); }
.rt-seg-btn[aria-checked="true"] { background: var(--vm-primary-soft); color: var(--vm-ink); font-weight: 600; }
.rt-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.rt-add, .rt-link {
  display: inline-flex; align-items: center; gap: 6px; justify-self: start; min-height: 32px; padding: 0 10px;
  border: 1px solid var(--vm-line-2); border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink);
  font: inherit; font-size: 12.5px; cursor: pointer; transition: background-color .15s;
}
.rt-link { border-color: transparent; background: none; padding: 0; }
.rt-link.is-danger { color: var(--vm-red-ink); }
.rt-add:hover { background: var(--vm-surface-soft); }
.rt-add :deep(svg), .rt-link :deep(svg) { width: 14px; height: 14px; }
.rt-in:focus-visible, .rt-seg-btn:focus-visible, .rt-add:focus-visible, .rt-link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
@media (pointer: coarse) { .rt-in, .rt-seg-btn, .rt-add, .rt-link { min-height: 44px; } }
@media (prefers-reduced-motion: reduce) { .rt-seg-btn, .rt-add { transition: none; } }
</style>
