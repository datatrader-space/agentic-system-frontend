<!--
  The Coding agent step's project when it depends on the run (ADM-1520, automius.js; backend plan §3), in two ways:

  - mode "mapping": a value read when the step runs (by default the Jira issue's project key,
    {{trigger.issue.fields.project.key}}), and a table, value -> Let's Code project, plus a project for any other
    value. Data: code_workspace: { from: '{{…}}', map: { <value>: <project id> }, default: <project id> | null }.
  - mode "template": a {{ }} value read when the step runs that gives a project id. Data: code_workspace: '{{…}}'.

  The projects are the person's Let's Code projects of the ACTIVE workspace (codeProjects.js); the server checks every
  project a mapping names when the workflow is validated, and the one a run resolves to when the step runs, by the same
  rule as a chosen project (the person's own, in the run's workspace).
-->
<template>
  <div class="cm">
    <template v-if="mode === 'mapping'">
      <FieldShell :id="`${uid}-from`" title="Pick the project by" required :help="FROM_HELP" :errors="problems.from ? [problems.from] : []">
        <WfVarField :id="`${uid}-from`" label="Pick the project by" mono :disabled="ro" placeholder="{{trigger.issue.fields.project.key}}" :model-value="mapping.from" @update:model-value="setFrom" />
      </FieldShell>
      <div class="cm-table" role="group" :aria-labelledby="`${uid}-h`">
        <p :id="`${uid}-h`" class="cm-title">Value to Let's Code project</p>
        <div class="cm-row cm-head" aria-hidden="true"><span>Value</span><span>Project</span><span /></div>
        <div v-for="(r, i) in rows" :key="i" class="cm-row">
          <input
            class="cm-in cm-mono" type="text" :name="`map-value-${i}`" autocomplete="off" spellcheck="false" translate="no"
            placeholder="WEB…" :value="r.value" :disabled="ro" :aria-label="`Row ${i + 1}: value`"
            :aria-invalid="problems.rows[i] ? 'true' : undefined" @input="setRow(i, { value: $event.target.value })"
          >
          <select class="cm-in" :value="r.project" :disabled="ro" :aria-label="`Row ${i + 1}: Let's Code project`" @change="setRow(i, { project: $event.target.value })">
            <option value="">{{ list.loading ? 'Loading…' : 'Choose a project' }}</option>
            <option v-for="p in optionsWith(r.project)" :key="p.id" :value="p.id" :disabled="p.disabled">{{ p.label }}</option>
          </select>
          <button v-if="!ro" type="button" class="cm-x" :aria-label="`Remove row ${i + 1}`" title="Remove row" @click="removeRow(i)"><Icon icon="lucide:x" aria-hidden="true" /></button>
          <p v-if="problems.rows[i]" class="cm-err" role="alert">{{ problems.rows[i] }}</p>
        </div>
        <p v-if="problems.empty" class="cm-err" role="alert">Add a row: the step needs at least one value mapped.</p>
        <button v-if="!ro" type="button" class="cm-add" @click="addRow"><Icon icon="lucide:plus" aria-hidden="true" />Add a row</button>
      </div>
      <FieldShell :id="`${uid}-default`" title="Any other value" help="The project for a value no row names. None: the step fails for it and says which value was not mapped.">
        <select :id="`${uid}-default`" class="cm-in" :value="mapping.default || ''" :disabled="ro" :aria-describedby="`${uid}-default-help`" @change="setDefault($event.target.value)">
          <option value="">None</option>
          <option v-for="p in optionsWith(mapping.default)" :key="p.id" :value="p.id" :disabled="p.disabled">{{ p.label }}</option>
        </select>
      </FieldShell>
    </template>

    <FieldShell
      v-else :id="`${uid}-tpl`" title="Project from a value" required
      help="A value read when the step runs that gives a Let's Code project's id, e.g. the output of a Data table lookup."
      :errors="templateErrors"
    >
      <WfVarField :id="`${uid}-tpl`" label="Project from a value" mono :disabled="ro" placeholder="{{lookup.project_id}}" v-bind="editor.bindText('code_workspace')" />
    </FieldShell>

    <p v-if="list.error" class="cm-err" role="alert">
      {{ list.error }} <button type="button" class="cm-link" @click="loadCodeProjects({ force: true })">Try again</button>
    </p>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import FieldShell from './FieldShell.vue'
import WfVarField from '../WfVarField.vue'
import { useNodeEditor } from './nodeEditor'
import { otherWorkspace } from './cameraLists'
import { codeProjectsState, loadCodeProjects, projectOptions } from './codeProjects'
import { mappingProblems, readMapping, writeMapping } from '../automius'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

defineProps({ mode: { type: String, required: true, validator: (v) => ['mapping', 'template'].includes(v) } })
const editor = useNodeEditor()
const uid = `cm-${useId()}`
const ro = computed(() => editor.readOnly.value)
const foreign = computed(() => otherWorkspace(editor.doc.meta))
const list = computed(() => codeProjectsState())
const projects = computed(() => (foreign.value ? [] : projectOptions(list.value.items)))
const FROM_HELP = "Read when the step runs: its value picks the row. By default the Jira issue's project key; a component or a label works too."
const mapping = computed(() => readMapping(editor.data.value.code_workspace))
// The rows as typed: a saved map is an object, so a row still without its value, or with one typed twice, lives here.
const rows = ref(mapping.value.rows)
watch(() => editor.node.value?.id, () => { rows.value = readMapping(editor.data.value.code_workspace).rows })
const problems = computed(() => mappingProblems(editor.data.value.code_workspace, rows.value))
const templateErrors = computed(() => {
  const found = (editor.issuesAt?.('data.code_workspace') || []).map((i) => i.message)
  const v = editor.data.value.code_workspace
  return !found.length && (typeof v !== 'string' || !v.includes('{{')) ? ['Write a {{ }} value, or choose One project.'] : found
})

/** The projects for a select, with a saved one that is no longer listed kept and marked. */
function optionsWith(current) {
  const out = projects.value.map((p) => ({ id: p.id, label: p.ready ? p.name : `${p.name} (not ready yet)`, disabled: !p.ready && p.id !== current }))
  if (current && !out.some((p) => p.id === current)) out.push({ id: current, label: 'A project not found in your projects', disabled: false })
  return out
}
function write(next) {
  rows.value = next.rows
  editor.set('code_workspace', writeMapping(next))
}
const current = () => ({ ...mapping.value, rows: rows.value })
function setFrom(v) { write({ ...current(), from: v }) }
function setRow(i, values) { write({ ...current(), rows: rows.value.map((r, j) => (j === i ? { ...r, ...values } : r)) }) }
function addRow() { write({ ...current(), rows: [...rows.value, { value: '', project: '' }] }) }
function removeRow(i) { write({ ...current(), rows: rows.value.filter((_, j) => j !== i) }) }
function setDefault(v) { write({ ...current(), default: v || null }) }

onMounted(() => { if (!foreign.value) loadCodeProjects() })
</script>

<style scoped>
.cm { display: grid; gap: 10px; min-width: 0; }
.cm-table { display: grid; gap: 6px; min-width: 0; }
.cm-title { margin: 0; font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.cm-row { display: grid; grid-template-columns: minmax(80px, 1fr) minmax(120px, 1.4fr) 32px; gap: 6px; align-items: center; }
.cm-head { font-size: 11.5px; color: var(--vm-ink-faint); }
.cm-in {
  width: 100%; min-width: 0; min-height: 34px; padding: 6px 8px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.cm-in[aria-invalid="true"] { border-color: var(--vm-red-ink); }
.cm-mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.cm-x { display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--vm-ink-faint); cursor: pointer; transition: background-color .15s, color .15s; }
.cm-x:hover { background: var(--vm-red-soft); color: var(--vm-red-ink); }
.cm-x :deep(svg), .cm-add :deep(svg) { width: 14px; height: 14px; }
.cm-err { grid-column: 1 / -1; margin: 0; font-size: 12px; color: var(--vm-red-ink); }
.cm-add {
  display: inline-flex; align-items: center; gap: 6px; justify-self: start; min-height: 30px; padding: 0 10px;
  border: 1px dashed var(--vm-line-2); border-radius: 6px; background: none; color: var(--vm-ink-soft); font: inherit; font-size: 12.5px; cursor: pointer;
}
.cm-add:hover { background: var(--vm-surface-soft); color: var(--vm-ink); }
.cm-link { padding: 0; border: 0; background: none; color: var(--vm-link); font: inherit; text-decoration: underline; cursor: pointer; }
.cm-in:focus-visible, .cm-x:focus-visible, .cm-add:focus-visible, .cm-link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
@media (max-width: 560px) { .cm-row { grid-template-columns: 1fr 1fr 32px; } }
@media (pointer: coarse) { .cm-in, .cm-x, .cm-add { min-height: 44px; } .cm-x { width: 44px; } }
@media (prefers-reduced-motion: reduce) { .cm-x { transition: none; } }
</style>
