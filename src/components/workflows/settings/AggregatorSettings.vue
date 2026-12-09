<!--
  An Array aggregator's or a Text aggregator's settings (ADM-1413 plan §5.3, data §9.1):
    logic.array_aggregator  { source: "<iterator id>", fields: [{ name, value }], group_by: "" }  (no fields: the item)
    logic.text_aggregator   { source: "<iterator id>", text: "", separator: "\n", group_by: "", group_separator: "\n\n" }
  Source is a select of the Iterator steps UPSTREAM of this one (flowSteps.upstreamIterators): the engine accepts no
  other. A saved Source that is no longer upstream stays selected and is marked. Values are mapped per item.
  A separator is edited with \n and \t written out, so a new line can be seen and typed.
-->
<template>
  <div class="ag">
    <FieldShell :id="`${uid}-src`" title="Source" required :errors="sourceErrors"
      :help="sourceHelp">
      <select :id="`${uid}-src`" class="ag-in" :value="source" :disabled="ro" :aria-describedby="describedBy(`${uid}-src`, { help: sourceHelp, errors: sourceErrors })" @change="editor.set('source', $event.target.value)">
        <option value="" disabled>{{ iterators.length ? 'Choose an Iterator…' : 'No Iterator before this step' }}</option>
        <option v-if="sourceMissing" :value="source">{{ source }} (not before this step)</option>
        <option v-for="it in iterators" :key="it.id" :value="it.id">{{ it.data?.label || 'Iterator' }} ({{ it.id }})</option>
      </select>
    </FieldShell>

    <template v-if="type === 'logic.array_aggregator'">
      <FieldShell :id="`${uid}-fields`" title="Fields to collect" group help="Each item becomes an object with these fields. With none, the whole item is collected.">
        <div v-for="(f, i) in fields" :key="i" class="ag-row">
          <input
            class="ag-in ag-mono ag-name" type="text" :value="f.name" :disabled="ro" placeholder="name" autocomplete="off" spellcheck="false"
            :aria-label="`Field ${i + 1} name`" @input="setField(i, { name: $event.target.value })"
          >
          <WfVarField
            :id="`${uid}-fv${i}`" class="ag-val" :label="`Field ${i + 1} value`" placeholder="{{item.email}}" :disabled="ro"
            :model-value="f.value" @update:model-value="(v) => setField(i, { value: v })"
          />
          <button type="button" class="ag-icon" :disabled="ro" :aria-label="`Remove field ${i + 1}`" @click="writeFields(fields.filter((_, j) => j !== i))">
            <Icon icon="lucide:x" aria-hidden="true" />
          </button>
        </div>
        <button type="button" class="ag-add" :disabled="ro" @click="writeFields([...fields, { name: '', value: '' }])"><Icon icon="lucide:plus" aria-hidden="true" />Add field</button>
      </FieldShell>
    </template>

    <template v-else>
      <FieldShell :id="`${uid}-text`" title="Text for each item" required help="Written once per item, then joined with the separator.">
        <WfVarField :id="`${uid}-text`" label="Text for each item" multiline :rows="3" placeholder="{{item.name}}: {{item.status}}" :disabled="ro" :describedby="`${uid}-text-help`" v-bind="editor.bindText('text')" />
      </FieldShell>
      <FieldShell :id="`${uid}-sep`" title="Separator" help="Between items. \n is a new line, \t a tab.">
        <input :id="`${uid}-sep`" class="ag-in ag-mono" type="text" :value="shown(data.separator ?? '\n')" :disabled="ro" autocomplete="off" spellcheck="false" :aria-describedby="`${uid}-sep-help`" @input="editor.set('separator', typed($event.target.value))">
      </FieldShell>
    </template>

    <FieldShell :id="`${uid}-group`" title="Group by" help="Optional. Items with the same value are collected together, one group per value.">
      <WfVarField :id="`${uid}-group`" label="Group by" mono placeholder="{{item.team}}" :disabled="ro" :describedby="`${uid}-group-help`" v-bind="editor.bindText('group_by')" />
    </FieldShell>
    <FieldShell v-if="type === 'logic.text_aggregator' && data.group_by" :id="`${uid}-gsep`" title="Separator between groups" help="\n\n is an empty line.">
      <input :id="`${uid}-gsep`" class="ag-in ag-mono" type="text" :value="shown(data.group_separator ?? '\n\n')" :disabled="ro" autocomplete="off" spellcheck="false" :aria-describedby="`${uid}-gsep-help`" @input="editor.set('group_separator', typed($event.target.value))">
    </FieldShell>

    <p class="ag-help">
      Output: <code translate="no">{{ outputs }}</code>. An item that failed is counted in <code translate="no">failed</code> and fails this
      step, unless its on-error setting is Continue.
    </p>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import { Icon } from '@iconify/vue'
import WfVarField from '../WfVarField.vue'
import FieldShell, { describedBy } from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import { upstreamIterators } from './flowSteps'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const editor = useNodeEditor()
const uid = `ag-${useId()}`
const ro = computed(() => editor.readOnly.value)
const data = computed(() => editor.data.value)
const type = computed(() => editor.type.value)
const iterators = computed(() => upstreamIterators(editor.node.value?.id, editor.doc.nodes.value, editor.doc.edges.value))
const source = computed(() => data.value.source || '')
const sourceMissing = computed(() => !!source.value && !iterators.value.some((it) => it.id === source.value))
const sourceHelp = computed(() => (iterators.value.length ? 'The Iterator whose items this step collects. It runs once, after the last item.' : ''))
const sourceErrors = computed(() => {
  const out = (editor.issuesAt?.('data.source') || []).map((i) => i.message)
  if (!iterators.value.length) out.push('Connect an Iterator before this step: an aggregator collects its items.')
  else if (sourceMissing.value) out.push(`"${source.value}" is not an Iterator before this step. Choose one that is.`)
  return out
})
const fields = computed(() => (Array.isArray(data.value.fields) ? data.value.fields : []).map((f) => ({ name: f?.name ?? '', value: f?.value ?? '' })))
const writeFields = (next) => editor.set('fields', next)
function setField(i, values) { writeFields(fields.value.map((f, j) => (j === i ? { ...f, ...values } : f))) }

// A separator is shown with its new lines and tabs written as \n and \t, and saved as the real characters.
const shown = (v) => String(v).replace(/\n/g, '\\n').replace(/\t/g, '\\t')
const typed = (v) => String(v).replace(/\\n/g, '\n').replace(/\\t/g, '\t')

const outputs = computed(() => (type.value === 'logic.array_aggregator'
  ? `{{nodes.${editor.node.value?.id}.output.array}}, .count${data.value.group_by ? ', .groups' : ''}`
  : `{{nodes.${editor.node.value?.id}.output.text}}, .count`))
</script>

<style scoped>
.ag { display: grid; gap: 14px; min-width: 0; }
.ag-row { display: flex; gap: 6px; align-items: flex-start; min-width: 0; }
.ag-name { flex: 0 0 32%; }
.ag-val { flex: 1; min-width: 0; }
.ag-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.ag-mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.ag-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.ag-icon {
  display: grid; place-items: center; flex-shrink: 0; width: 34px; height: 34px; border: 1px solid transparent; border-radius: 6px;
  background: none; color: var(--vm-ink-faint); cursor: pointer;
}
.ag-icon:hover:not(:disabled) { color: var(--vm-red-ink); background: var(--vm-red-soft); }
.ag-icon:focus-visible, .ag-add:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.ag-icon :deep(svg), .ag-add :deep(svg) { width: 14px; height: 14px; }
.ag-add {
  justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 10px;
  border: 1px dashed var(--vm-line-2); border-radius: 6px; background: none; color: var(--vm-link); font: inherit; font-size: 12px; cursor: pointer;
}
.ag-add:hover:not(:disabled) { background: var(--vm-primary-soft); border-color: var(--vm-primary-line); }
.ag-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.ag-help code { font-family: var(--vm-font-mono, ui-monospace, monospace); color: var(--vm-ink-soft); overflow-wrap: anywhere; }
@media (pointer: coarse) { .ag-icon, .ag-add { min-width: 44px; min-height: 44px; } }
</style>
