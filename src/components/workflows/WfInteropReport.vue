<!--
  What an import or an export to another platform did with each step (ADM-1487, agentic-docs/WORKFLOW_INTEROP_PLAN.md):

    <WfInteropReport :report="preview.report" platform="n8n" />

  `report` is the server's { direction, platform, counts: { mapped, partial, needs_setup, steps, expressions_kept },
  steps: [{ source_name, source_type, status, step_id, step_type, reason }], expressions: [{ step_id, field, original,
  status, reason }], notes: [] }. Every step is listed, in the file's order; a step that needs setting up is marked with
  an icon and a word as well as its colour. The filter only narrows what is shown; nothing is ever cut from the list.
-->
<template>
  <section class="wir" :aria-label="`${direction === 'export' ? 'Export' : 'Import'} report`">
    <ul class="wir-counts" aria-label="Steps by result">
      <li v-for="s in STATUSES" :key="s.id" class="wir-count" :class="`is-${s.id}`">
        <Icon :icon="s.icon" aria-hidden="true" /><strong>{{ counts[s.id] || 0 }}</strong> {{ s.word }}
      </li>
    </ul>

    <fieldset v-if="steps.length" class="wir-filter">
      <legend class="wir-sr">Show</legend>
      <label v-for="f in FILTERS" :key="f.id" class="wir-filter__opt">
        <input v-model="filter" type="radio" :name="`${uid}-filter`" :value="f.id" />
        <span>{{ f.label }}</span>
      </label>
    </fieldset>

    <ol class="wir-steps" :aria-label="`Steps (${shown.length} of ${steps.length})`">
      <li v-for="(s, i) in shown" :key="`${i}:${s.source_id}:${s.source_name}`" class="wir-step" :class="`is-${s.status}`">
        <span class="wir-step__badge" :class="`is-${s.status}`">
          <Icon :icon="statusOf(s.status).icon" aria-hidden="true" />{{ statusOf(s.status).label }}
        </span>
        <span class="wir-step__names">
          <span class="wir-step__name">{{ s.source_name || s.source_type || 'Step' }}</span>
          <span class="wir-step__types" translate="no">
            <code>{{ s.source_type || '—' }}</code>
            <Icon icon="lucide:arrow-right" aria-hidden="true" /><span class="wir-sr">becomes</span>
            <code>{{ s.step_type || (s.step_id ? `part of ${s.step_id}` : 'joined into the connections') }}</code>
          </span>
          <span v-if="s.reason" class="wir-step__why">{{ s.reason }}</span>
        </span>
      </li>
      <li v-if="!shown.length" class="wir-empty">No step here.</li>
    </ol>

    <details v-if="kept.length" class="wir-more">
      <summary>{{ kept.length }} expression{{ kept.length === 1 ? '' : 's' }} kept as written</summary>
      <ul class="wir-exprs">
        <li v-for="(e, i) in kept" :key="i">
          <code translate="no">{{ e.original }}</code>
          <span class="wir-step__why">in {{ e.source_name || e.step_id }}{{ e.reason ? ` · ${e.reason}` : '' }}</span>
        </li>
      </ul>
    </details>

    <ul v-if="notes.length" class="wir-notes">
      <li v-for="(n, i) in notes" :key="i"><Icon icon="lucide:info" aria-hidden="true" />{{ n }}</li>
    </ul>
  </section>
</template>

<script setup>
import { computed, ref, useId } from 'vue'
import { Icon } from '@iconify/vue'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  report: { type: Object, required: true },
  direction: { type: String, default: 'import' },
})

const STATUSES = Object.freeze([
  { id: 'mapped', label: 'Mapped', word: 'mapped', icon: 'lucide:circle-check' },
  { id: 'partial', label: 'Partly mapped', word: 'partly mapped', icon: 'lucide:triangle-alert' },
  { id: 'needs_setup', label: 'Needs setup', word: 'need setup', icon: 'lucide:circle-dashed' },
])
const FILTERS = Object.freeze([
  { id: 'all', label: 'All' },
  { id: 'attention', label: 'To check' },
  { id: 'needs_setup', label: 'Needs setup' },
])
const uid = `wir-${useId()}`
const filter = ref('all')
const counts = computed(() => props.report?.counts || {})
const steps = computed(() => (Array.isArray(props.report?.steps) ? props.report.steps : []))
const notes = computed(() => (Array.isArray(props.report?.notes) ? props.report.notes : []))
const kept = computed(() => (Array.isArray(props.report?.expressions) ? props.report.expressions : [])
  .filter((e) => e.status === 'kept'))
const shown = computed(() => steps.value.filter((s) => (filter.value === 'all' ? true
  : filter.value === 'attention' ? s.status !== 'mapped' : s.status === 'needs_setup')))
const statusOf = (id) => STATUSES.find((s) => s.id === id) || STATUSES[0]
</script>

<style scoped>
.wir { display: grid; gap: 12px; min-width: 0; }
.wir-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.wir-counts { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
.wir-count { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border: 1px solid var(--vm-line); border-radius: 999px; font-size: 12px; color: var(--vm-ink-soft); background: var(--vm-surface); }
.wir-count strong { color: var(--vm-ink); font-variant-numeric: tabular-nums; }
.wir-count.is-mapped svg { color: var(--vm-green-ink); }
.wir-count.is-partial svg { color: var(--vm-amber-ink); }
.wir-count.is-needs_setup { border-color: var(--vm-amber-ink); background: var(--vm-amber-soft); }
.wir-count.is-needs_setup svg { color: var(--vm-amber-ink); }
.wir-filter { display: inline-flex; gap: 2px; margin: 0; padding: 2px; border: 1px solid var(--vm-line); border-radius: 8px; width: max-content; }
.wir-filter__opt { position: relative; cursor: pointer; }
.wir-filter__opt input { position: absolute; opacity: 0; inset: 0; cursor: pointer; }
.wir-filter__opt span { display: inline-block; padding: 4px 10px; border-radius: 6px; font-size: 12px; color: var(--vm-ink-soft); transition: background-color .15s, color .15s; }
.wir-filter__opt input:checked + span { background: var(--vm-primary-soft); color: var(--vm-ink); font-weight: 600; }
.wir-filter__opt input:focus-visible + span { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wir-steps { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; max-height: 340px; overflow: auto; overscroll-behavior: contain; }
.wir-step { content-visibility: auto; contain-intrinsic-size: auto 56px; display: grid; grid-template-columns: auto 1fr; gap: 10px; align-items: start; padding: 8px 10px; border: 1px solid var(--vm-line); border-left-width: 3px; border-radius: 8px; background: var(--vm-surface); }
.wir-step.is-mapped { border-left-color: var(--vm-green-ink); }
.wir-step.is-partial { border-left-color: var(--vm-amber-ink); }
.wir-step.is-needs_setup { border-left-color: var(--vm-amber-ink); background: var(--vm-amber-soft); }
.wir-step__badge { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap; background: var(--vm-surface-soft); color: var(--vm-ink-soft); }
.wir-step__badge.is-mapped { color: var(--vm-green-ink); background: var(--vm-green-soft); }
.wir-step__badge.is-partial, .wir-step__badge.is-needs_setup { color: var(--vm-amber-ink); background: var(--vm-surface); }
.wir-step__names { display: grid; gap: 2px; min-width: 0; }
.wir-step__name { font-size: 13px; font-weight: 600; color: var(--vm-ink); overflow-wrap: anywhere; }
.wir-step__types { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: 11px; color: var(--vm-ink-faint); }
.wir-step__types code, .wir-exprs code { font-family: var(--vm-font-mono, ui-monospace, monospace); overflow-wrap: anywhere; }
.wir-step__why { font-size: 12px; line-height: 1.5; color: var(--vm-ink-soft); }
.wir-empty { font-size: 12px; color: var(--vm-ink-faint); padding: 6px; }
.wir-more summary { cursor: pointer; font-size: 12px; color: var(--vm-link); }
.wir-more summary:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.wir-exprs { display: grid; gap: 6px; margin: 8px 0 0; padding: 0; list-style: none; font-size: 12px; }
.wir-exprs li { display: grid; gap: 2px; }
.wir-notes { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.wir-notes li { display: flex; gap: 6px; align-items: flex-start; font-size: 12px; line-height: 1.5; color: var(--vm-ink-soft); }
.wir-notes svg { flex: none; margin-top: 2px; color: var(--vm-link); }
@media (prefers-reduced-motion: reduce) { .wir-filter__opt span { transition: none; } }
@media (pointer: coarse) { .wir-filter__opt span { padding: 10px 14px; } }
</style>
