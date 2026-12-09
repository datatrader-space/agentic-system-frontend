<!--
  The mapping panel (ADM-1413 plan §4.4), opened to the LEFT of the step window when a mappable field is focused. It
  replaces the old Input pane.

  It lists what this step can read: `item` at the top inside an Iterator's scope, the trigger, the workflow's variables
  ({{vars.<name>}}: the graph's and those an earlier Set variable step sets), and every step that can reach this one
  (its ancestors; the engine accepts nothing else). Each shows its output as a tree with the REAL values of the last
  run, or the declared output sample before any run ("Sample"). Clicking a value (or Enter on it) inserts its
  {{nodes.<id>.output.<path>}} at the caret of the field focused last; a value can also be dragged into a field.
  The search box keeps only the keys and values that match, with the path to them. Nothing else is cut.

  When nothing has run, or the draft changed since the last run, "Run upstream (test)" runs the DRAFT as a dry run up
  to the parent step (D4), so real values appear here.
  Emits close (its Close button, or Esc inside it), reload-last-run.
-->
<template>
  <aside class="mp" :aria-labelledby="`${uid}-h`" @keydown.esc.stop.prevent="$emit('close')">
    <header class="mp-head">
      <h3 :id="`${uid}-h`" class="mp-title"><Icon icon="lucide:list-tree" aria-hidden="true" />Map a value</h3>
      <button type="button" class="mp-icon" aria-label="Close the mapping panel" @click="$emit('close')">
        <Icon icon="lucide:x" aria-hidden="true" />
      </button>
    </header>
    <p class="mp-target" role="status">
      <template v-if="target">Inserts into <strong>{{ target }}</strong>, at the cursor.</template>
      <template v-else>Choose a field in the step window, then a value here.</template>
    </p>
    <div class="mp-tools">
      <label class="mp-search">
        <Icon icon="lucide:search" aria-hidden="true" />
        <input v-model="query" type="search" name="map-search" placeholder="Search keys and values…" aria-label="Search keys and values" autocomplete="off" spellcheck="false">
      </label>
      <div class="mp-view" role="group" aria-label="Show values as">
        <button
          v-for="v in VIEWS" :key="v.id" type="button" class="mp-view-btn"
          :aria-pressed="view === v.id ? 'true' : 'false'" @click="view = v.id"
        >{{ v.label }}</button>
      </div>
    </div>

    <p class="mp-run" role="status">{{ runLine }}</p>
    <p v-if="lastRunError" class="mp-err" role="alert">
      {{ lastRunError }}
      <button type="button" class="mp-btn" @click="$emit('reload-last-run')">Retry</button>
    </p>

    <div v-if="needsUpstream && parents.length && editor.canRun.value" class="mp-upstream">
      <p class="mp-help">Run the earlier steps as a test (no real side effects) to see their real output here.</p>
      <button
        v-for="p in parents" :key="p.id" type="button" class="mp-btn mp-btn--primary"
        :disabled="run.running.value || run.starting.value" @click="editor.testUpTo(p.id)"
      >
        <Icon icon="lucide:play" aria-hidden="true" />
        {{ parents.length > 1 ? `Run upstream to ${p.label} (test)` : 'Run upstream (test)' }}
      </button>
      <p v-if="testInputsNote" class="mp-help">{{ testInputsNote }}</p>
    </div>

    <p v-if="!sources.length" class="mp-empty">No earlier steps. Connect a step before this one to use its output here.</p>
    <p v-else-if="!shown.length" class="mp-empty">Nothing matches "{{ query }}".</p>

    <ul v-else class="mp-list">
      <li v-for="src in shown" :key="src.id" class="mp-src">
        <button
          type="button" class="mp-src-head" :aria-expanded="isOpen(src.id) ? 'true' : 'false'"
          :aria-controls="`${uid}-${src.id}`" @click="toggle(src.id)"
        >
          <Icon :icon="isOpen(src.id) ? 'lucide:chevron-down' : 'lucide:chevron-right'" aria-hidden="true" />
          <span class="mp-src-label">{{ src.label }}</span>
          <code v-if="src.nodeId" class="mp-src-id" translate="no">{{ src.nodeId }}</code>
          <span v-if="!src.real" class="mp-tag">Sample</span>
          <span v-else-if="src.fromLastRun" class="mp-tag mp-tag--soft">Last run</span>
          <span v-if="src.status" class="mp-tag" :class="`mp-tag--${src.status}`">{{ src.status }}</span>
        </button>
        <div v-show="isOpen(src.id)" :id="`${uid}-${src.id}`" class="mp-src-body">
          <OutputTree :value="src.value" :base="src.base" :mode="view" :label="`${src.label} output`" @pick="pick" />
        </div>
      </li>
    </ul>
  </aside>
</template>

<script setup>
import { computed, ref, useId } from 'vue'
import { Icon } from '@iconify/vue'
import OutputTree from './OutputTree.vue'
import { useNodeEditor } from './settings/nodeEditor'
import { filterValue, parentIds } from './wfNodeModalModel'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

defineProps({ lastRunError: { type: String, default: '' } })
defineEmits(['close', 'reload-last-run'])

const VIEWS = [{ id: 'json', label: 'Values' }, { id: 'schema', label: 'Schema' }]
const editor = useNodeEditor()
const run = editor.run
const uid = `mp-${useId()}`
const sources = computed(() => editor.sources.value)
const target = computed(() => editor.activeField.value?.label || '')

// The values view when an earlier step really ran (the person maps what they can see); the Schema with only declared
// shapes. A view the person picks is kept for the next windows (this browser; storage may be refused).
const VIEW_KEY = 'aadml.workflow.inputView'
function savedView() {
  try { const v = localStorage.getItem(VIEW_KEY); return v === 'schema' || v === 'json' ? v : '' } catch { return '' }
}
const chosen = ref(savedView())
const hasValues = computed(() => sources.value.some((s) => s.real && s.id !== 'vars'))
const view = computed({
  get: () => chosen.value || (hasValues.value ? 'json' : 'schema'),
  set: (v) => {
    chosen.value = v
    try { localStorage.setItem(VIEW_KEY, v) } catch { /* private mode: the choice lasts this window */ }
  },
})

const query = ref('')
const shown = computed(() => {
  const q = query.value.trim()
  if (!q) return sources.value
  const low = q.toLowerCase()
  return sources.value.map((s) => {
    if (s.label.toLowerCase().includes(low) || (s.nodeId || '').toLowerCase().includes(low)) return s
    const value = filterValue(s.value, q)
    return value === undefined ? null : { ...s, value }
  }).filter(Boolean)
})

const closed = ref(new Set())
const isOpen = (id) => !!query.value.trim() || !closed.value.has(id)
function toggle(id) {
  const next = new Set(closed.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  closed.value = next
}

const parents = computed(() => {
  const nodes = editor.doc.nodes.value
  return parentIds(editor.node.value?.id, nodes, editor.doc.edges.value).map((id) => {
    const n = nodes.find((x) => x.id === id)
    return { id, label: n?.data?.label || id }
  })
})

const lastRun = computed(() => run.lastRun.value)
const needsUpstream = computed(() => !lastRun.value || lastRun.value.draftChangedSince)
const dateFmt = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : null
const runLine = computed(() => {
  if (run.live.value && run.running.value) return `Run #${run.live.value.id} is ${run.live.value.status}…`
  const viewed = run.viewed.value
  if (viewed) return `Values from run #${viewed.id} (${viewed.status}), the run on screen.`
  if (!lastRun.value) return 'Nothing has run yet. Steps show their declared output shape.'
  const when = lastRun.value.finishedAt || lastRun.value.startedAt
  const at = when && dateFmt ? dateFmt.format(new Date(when)) : ''
  const base = `Values from run #${lastRun.value.runId} (${lastRun.value.status}${at ? `, ${at}` : ''}).`
  return lastRun.value.draftChangedSince ? `${base} The draft has changed since.` : base
})

// A test from here uses each manual input's declared default value; with an image input, or a required input with no
// default (ADM-1466), it asks for the values first; a frame workflow is tested in the console's Test tab (WfFrameTest.vue).
const testInputsNote = computed(() => {
  if (!editor.manualInputs.value.length) return ''
  if (editor.frameWorkflow.value) return "The test opens the console's Test tab: a photo, a video, your webcam or a camera stands in for the camera frame, {{trigger.image}}."
  if (editor.needsPhoto.value) return "The test asks for the trigger's inputs first, including a photo."
  if (editor.needsInputs.value) return "The test asks for the trigger's inputs first: a required input has no default."
  return `The test uses each input's default: ${editor.manualInputs.value.map((i) => `${i.key} = ${JSON.stringify(i.default ?? '')}`).join(', ')}.`
})
function pick(token) { editor.insertIntoActive(token) }
</script>

<style scoped>
.mp { display: flex; flex-direction: column; gap: 10px; min-height: 0; height: 100%; padding: 12px; overflow: auto; overscroll-behavior: contain; }
.mp-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.mp-title { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 13px; font-weight: 600; color: var(--vm-ink); }
.mp-title :deep(svg) { width: 16px; height: 16px; color: var(--vm-ink-soft); }
.mp-target { margin: 0; font-size: 12px; line-height: 1.45; color: var(--vm-ink-soft); overflow-wrap: anywhere; }
.mp-tools { display: flex; gap: 6px; align-items: center; }
.mp-search {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 8px;
  border: 1px solid var(--vm-line-2); border-radius: 6px; background: var(--vm-surface);
}
.mp-search:focus-within { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.mp-search :deep(svg) { width: 14px; height: 14px; color: var(--vm-ink-faint); flex-shrink: 0; }
.mp-search input { flex: 1; min-width: 0; border: 0; outline: none; background: none; color: var(--vm-ink); font: inherit; font-size: 12.5px; }
.mp-view { display: inline-flex; border: 1px solid var(--vm-line-2); border-radius: 6px; overflow: hidden; flex-shrink: 0; }
.mp-view-btn {
  min-height: 30px; padding: 3px 9px; border: 0; background: var(--vm-surface); color: var(--vm-ink-soft);
  font: inherit; font-size: 12px; cursor: pointer;
}
.mp-view-btn + .mp-view-btn { border-left: 1px solid var(--vm-line-2); }
.mp-view-btn[aria-pressed='true'] { background: var(--vm-primary-soft); color: var(--vm-link); font-weight: 600; }
.mp-view-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: -2px; }
.mp-run, .mp-help, .mp-empty { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.mp-err { margin: 0; font-size: 12px; color: var(--vm-red-ink); }
.mp-upstream { display: grid; gap: 6px; padding: 10px; border: 1px dashed var(--vm-primary-line); border-radius: 8px; background: var(--vm-primary-soft); }
.mp-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 32px; padding: 5px 10px;
  border: 1px solid var(--vm-line-2); border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink-soft);
  font: inherit; font-size: 12px; cursor: pointer;
}
.mp-btn :deep(svg) { width: 14px; height: 14px; }
.mp-btn--primary { border-color: var(--vm-primary); background: var(--vm-primary); color: var(--wf-on-accent, #fff); font-weight: 600; }
.mp-btn--primary:hover:not(:disabled) { background: var(--vm-primary-d); }
.mp-btn:disabled { opacity: .55; cursor: not-allowed; }
.mp-btn:focus-visible, .mp-icon:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.mp-icon {
  display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 6px; background: none;
  color: var(--vm-ink-faint); cursor: pointer;
}
.mp-icon:hover { background: var(--vm-surface-soft); color: var(--vm-ink); }
.mp-icon :deep(svg) { width: 16px; height: 16px; }
.mp-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.mp-src { border: 1px solid var(--vm-line); border-radius: 8px; background: var(--vm-surface); min-width: 0; }
.mp-src-head {
  display: flex; align-items: center; gap: 6px; width: 100%; min-height: 34px; padding: 6px 8px; border: 0; border-radius: 8px;
  background: none; color: var(--vm-ink); font: inherit; font-size: 12.5px; font-weight: 600; text-align: left; cursor: pointer;
}
.mp-src-head :deep(svg) { width: 14px; height: 14px; color: var(--vm-ink-faint); flex-shrink: 0; }
.mp-src-head:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: -2px; }
.mp-src-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mp-src-id { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 11px; font-weight: 400; color: var(--vm-ink-faint); }
.mp-tag { margin-left: auto; flex-shrink: 0; padding: 1px 6px; border-radius: 4px; background: var(--vm-amber-soft); color: var(--vm-amber-ink); font-size: 11px; font-weight: 500; }
.mp-tag + .mp-tag { margin-left: 4px; }
.mp-tag--soft { background: var(--vm-surface-soft); color: var(--vm-ink-soft); }
.mp-tag--succeeded { background: var(--vm-green-soft); color: var(--vm-green-ink); }
.mp-tag--failed { background: var(--vm-red-soft); color: var(--vm-red-ink); }
.mp-tag--running, .mp-tag--queued { background: var(--vm-primary-soft); color: var(--vm-link); }
.mp-src-body { padding: 0 6px 6px; min-width: 0; }
@media (pointer: coarse) { .mp-btn, .mp-view-btn, .mp-src-head, .mp-icon { min-height: 44px; } .mp-icon { width: 44px; } }
</style>
