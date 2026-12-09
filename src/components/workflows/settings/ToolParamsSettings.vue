<!--
  A Run tool step's settings (ADM-1413 plan §4.3; ADM-1470): the tool, then the TOOL'S INPUTS as a form (ParamFields),
  from the one source of a tool's inputs, GET /api/workflow-graphs/tool-inputs/?tool=<NAME> (settings/toolInputs.js):
  one control per input, its required mark (an input `required_when: "no_agent"` is required on a step with no agent),
  its description as help, an enum as a select with its labels (a video model's name), each fixed or linked to an
  earlier step's field ({{ insert, the mapping panel). A connected service's tool lists its inputs under Path / Query /
  Headers / Body and saves them nested in the params.

  - "Fill from previous step" links every input whose own name is a field of a step feeding this one
    ({{nodes.<id>.output.<field>}}). A value the person set is replaced only when they say so.
  - "Edit as JSON" shows the same params as JSON text (the {{ insert works there too); text that does not parse is not
    saved and Save waits.
  - Values are saved in `data.params`, where the engine reads them (executor.py `_run_tool`). A tool whose inputs cannot
    be read (a name not in the person's tools, a 404, a failed read) is edited as key and value rows, and says why.
-->
<template>
  <div class="tp">
    <FieldShell :id="`${uid}-tool`" title="Tool" required :help="toolHelp" :errors="errorsAt('data.tool')">
      <input
        :id="`${uid}-tool`" class="tp-in tp-mono" type="text" :list="`${uid}-tools`" :value="data.tool ?? ''" name="tool"
        placeholder="GITHUB_CREATE_ISSUE…" autocomplete="off" spellcheck="false" :disabled="editor.readOnly.value"
        :aria-describedby="describedBy(`${uid}-tool`, { help: toolHelp, errors: errorsAt('data.tool') })"
        @input="editor.set('tool', $event.target.value)"
      >
      <datalist :id="`${uid}-tools`">
        <option v-for="n in toolNames" :key="n" :value="n" />
      </datalist>
    </FieldShell>

    <WfConnectionStatus v-if="data.tool && !unknownTool" :connection-ref="stepConnectionRef('action.tool', data)" :read-only="ro" />
    <p v-if="catalogError" class="tp-warn" role="alert">
      <Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ catalogError }}</span>
      <button type="button" class="tp-btn" @click="editor.catalog?.reload?.()">Try again</button>
    </p>

    <p v-if="inputsState.loading" class="tp-note" role="status"><Icon icon="lucide:loader-circle" class="tp-spin" aria-hidden="true" />Loading the tool's inputs…</p>
    <p v-else-if="inputsState.error" class="tp-warn" role="alert">
      <Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ inputsState.error }}</span>
      <button type="button" class="tp-btn" @click="load({ force: true })">Try again</button>
    </p>

    <div v-if="data.tool" class="tp-bar">
      <button
        v-if="declared.length && previous.length" type="button" class="tp-btn" :disabled="ro || jsonOn"
        :aria-describedby="`${uid}-fill-help`" @click="fillFromPrevious"
      ><Icon icon="lucide:link-2" aria-hidden="true" />Fill from previous step</button>
      <label class="tp-switch">
        <input
          type="checkbox" role="switch" :checked="jsonOn" :disabled="ro || (jsonOn && !!jsonProblem)"
          :aria-describedby="jsonOn && jsonProblem ? `${uid}-json-err` : undefined" @change="setJson($event.target.checked)"
        >
        <span>Edit as JSON</span>
      </label>
      <p v-if="declared.length && previous.length" :id="`${uid}-fill-help`" class="tp-help tp-bar-help">
        Links each input to the field of the same name in {{ previousNames }}.
      </p>
    </div>
    <p v-if="fillNote" class="tp-note" role="status">{{ fillNote }}</p>

    <FieldShell v-if="jsonOn" :id="`${uid}-json`" title="Parameters (JSON)" :errors="jsonProblem ? [jsonProblem] : []" :help="JSON_HELP">
      <WfVarField
        :id="`${uid}-json`" label="Parameters (JSON)" multiline mono :rows="10" :model-value="jsonText" :disabled="ro"
        placeholder='{ "prompt": "{{nodes.agent.output.prompt}}" }'
        :describedby="describedBy(`${uid}-json`, { help: JSON_HELP, errors: jsonProblem ? [jsonProblem] : [] }) || ''"
        @update:model-value="onJson"
      />
    </FieldShell>
    <ParamFields
      v-else
      :parameters="declared"
      :empty-help="emptyHelp"
    />

    <ul v-if="unlisted.length" class="tp-errs" role="alert">
      <li v-for="i in unlisted" :key="i.message"><Icon icon="lucide:circle-alert" aria-hidden="true" />{{ i.message }}</li>
    </ul>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import WfVarField from '../WfVarField.vue'
import WfConnectionStatus from '../WfConnectionStatus.vue'
import { stepConnectionRef } from '../wfConnections'
import ParamFields from './ParamFields.vue'
import FieldShell, { describedBy } from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import { findTool, paramsOf, paramsPatch, withParam } from './toolParams'
import { fillLinks, hasValue, inputsAsParameters, loadToolInputs, previousSteps, toolInputsState } from './toolInputs'
import { confirm } from '@/composables/useConfirm'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const editor = useNodeEditor()
const uid = `tp-${useId()}`
const ro = computed(() => editor.readOnly.value)
const data = computed(() => editor.data.value)
const params = computed(() => paramsOf(data.value))
const tools = computed(() => editor.catalog?.tools?.value || [])
const toolNames = computed(() => editor.catalog?.toolNames?.value || [])
const tool = computed(() => findTool(tools.value, data.value.tool))
const catalogError = computed(() => editor.catalog?.toolsError?.value || '')
// A name the person's tool list does not have is not asked for (each letter typed would be a request).
const unknownTool = computed(() => !!data.value.tool && tools.value.length > 0 && !tool.value)
const toolHelp = computed(() => {
  if (tool.value) return tool.value.description || ''
  if (unknownTool.value) return 'This tool is not in your tool list. Check the name.'
  return 'Read-only tools run unattended; tools that need approval are blocked in workflows.'
})
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)

// ── the tool's inputs ──
const askName = computed(() => (data.value.tool && !unknownTool.value ? String(data.value.tool).trim() : ''))
const inputsState = computed(() => (askName.value ? toolInputsState(askName.value) : { loading: false, error: '', items: null }))
function load({ force = false } = {}) { if (askName.value) loadToolInputs(askName.value, { force }) }
let timer = null
watch(askName, (name, before) => {
  clearTimeout(timer)
  if (!name) return
  // The name as the step was opened is read at once; a name being typed after a short pause.
  if (before === undefined) load()
  else timer = setTimeout(load, 350)
}, { immediate: true })
const declared = computed(() => inputsAsParameters(inputsState.value.items, data.value))
const emptyHelp = computed(() => {
  if (!data.value.tool) return 'Choose a tool to see its inputs.'
  if (inputsState.value.items) return 'This tool takes no inputs the builder can list. Give them as keys and values.'
  return 'The tool\'s inputs could not be listed. Give them as keys and values.'
})
// A missing-input finding about an input the form does not draw (its list could not be read) is still said.
const unlisted = computed(() => {
  const names = new Set(declared.value.map((p) => p.name))
  return (editor.issues?.value || []).filter((i) => i.input && !names.has(i.input))
})

// ── Fill from previous step ──
const previous = computed(() => previousSteps(editor.node.value?.id, {
  nodes: editor.doc.nodes.value, edges: editor.doc.edges.value, sources: editor.sources.value,
}))
const previousNames = computed(() => previous.value.map((s) => s.label).join(', '))
const fillNote = ref('')
const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] || '')
async function fillFromPrevious() {
  if (ro.value) return
  const links = fillLinks(declared.value, params.value, previous.value).filter((l) => l.current !== l.token)
  if (!links.length) {
    const already = fillLinks(declared.value, params.value, previous.value).length
    fillNote.value = already ? 'Every matching input is already linked.' : `No input has the name of a field of ${previousNames.value}.`
    editor.announce(fillNote.value)
    return
  }
  let use = links
  const set = links.filter((l) => hasValue(l.current))
  if (set.length) {
    const replace = await confirm({
      title: 'Replace values you set?',
      message: `${list(set.map((l) => l.param.field || l.param.name))} ${set.length === 1 ? 'has' : 'have'} a value already. Replace ${set.length === 1 ? 'it' : 'them'} with a link to the previous step? Keep mine links only the inputs that are empty.`,
      confirmText: 'Replace', cancelText: 'Keep mine',
    })
    if (!replace) use = links.filter((l) => !hasValue(l.current))
  }
  if (!use.length) { fillNote.value = 'Nothing was changed: your values are kept.'; editor.announce(fillNote.value); return }
  let next = params.value
  for (const l of use) next = withParam(next, l.param, l.token)
  editor.patch(paramsPatch(next))
  fillNote.value = `Linked ${use.length === 1 ? '1 input' : `${use.length} inputs`}: ${list(use.map((l) => l.param.field || l.param.name))}.`
  editor.announce(fillNote.value)
}

// ── Edit as JSON: the same params as text ──
const jsonOn = ref(false)
const jsonText = ref('')
const jsonProblem = ref('')
const PROBLEM_KEY = 'tool_params_json'
const JSON_HELP = 'The same values as the form, as one JSON object.'
function setJson(on) {
  if (!on && jsonProblem.value) return
  if (on) jsonText.value = JSON.stringify(params.value, null, 2)
  jsonOn.value = on
}
function onJson(text) {
  jsonText.value = text
  let value
  if (!String(text).trim()) value = {}
  else {
    try { value = JSON.parse(text) } catch { value = undefined }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    jsonProblem.value = value === undefined ? 'This is not valid JSON. Fix it to save, or to go back to the form.' : 'Enter a JSON object, as in { "key": "value" }.'
    editor.setProblem(PROBLEM_KEY, jsonProblem.value)
    return
  }
  jsonProblem.value = ''
  editor.setProblem(PROBLEM_KEY, null)
  editor.patch(paramsPatch(value))
}
onBeforeUnmount(() => { clearTimeout(timer); editor.setProblem(PROBLEM_KEY, null) })
</script>

<style scoped>
.tp { display: grid; gap: 14px; min-width: 0; }
.tp-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.tp-mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.tp-in:hover:not(:disabled) { border-color: var(--vm-ink-faint); }
.tp-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.tp-warn { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 0; padding: 7px 9px; border-radius: 6px; background: var(--vm-red-soft); color: var(--vm-red-ink); font-size: 12px; }
.tp-warn :deep(svg), .tp-note :deep(svg), .tp-btn :deep(svg), .tp-errs :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; }
.tp-note { display: flex; gap: 6px; align-items: center; margin: 0; font-size: 12px; color: var(--vm-ink-soft); }
.tp-spin { animation: tp-spin 1s linear infinite; }
@keyframes tp-spin { to { transform: rotate(360deg); } }
.tp-btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 3px 9px; border: 1px solid var(--vm-line-2);
  border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 12px; cursor: pointer;
}
.tp-btn:hover:not(:disabled) { border-color: var(--vm-primary-line); background: var(--vm-primary-soft); }
.tp-btn:disabled { opacity: .55; cursor: not-allowed; }
.tp-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.tp-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px; }
.tp-bar-help { flex-basis: 100%; }
.tp-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.tp-switch { display: inline-flex; align-items: center; gap: 6px; min-height: 28px; margin-left: auto; font-size: 12px; color: var(--vm-ink-soft); cursor: pointer; }
.tp-switch input { width: 15px; height: 15px; accent-color: var(--vm-primary); }
.tp-switch input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.tp-errs { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.tp-errs li { display: flex; gap: 6px; align-items: flex-start; font-size: 12px; line-height: 1.45; color: var(--vm-red-ink); }
@media (prefers-reduced-motion: reduce) { .tp-spin { animation: none; } }
@media (pointer: coarse) { .tp-in, .tp-btn, .tp-switch { min-height: 44px; } }
</style>
