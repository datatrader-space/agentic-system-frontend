<!--
  A call's parameters as real fields (ADM-1413 plan §4.3), shared by the Run tool step (the tool list's `parameters`)
  and the MCP tool step (the MCP tool's `input_schema`, read with toolParams.paramsFromSchema):

    <ParamFields :parameters="[{ name, type, required, default, description, choices }]" empty-help="…" />

  - Required parameters first, then Optional ones (shown when "Show advanced settings" is on, or one is set).
  - Types become controls (toolParams.js paramControl): text, text area, number, switch, select, and a rows editor with
    a JSON view for a list or an object.
  - Each parameter has a Map switch. On, the field takes {{ }} values from the mapping panel (a mapped number or switch
    is a template the engine resolves when the step runs); off, a plain typed value. A parameter holding {{ }} starts on.
  - Values are saved in `data.params`, where the engine reads them (executor.py `_run_tool` and `_run_mcp_tool`), and
    `params_json` is removed in the same change (toolParams.js says why).
  - With no parameters declared, the params are edited as key and value rows (with the JSON view); `emptyHelp` says why.
  - Parameters saved that are not declared are kept and shown under "Other parameters", never dropped.
-->
<template>
  <div class="pf">
    <template v-if="parameters.length">
      <section v-for="sec in sections" :key="sec.id" class="pf-sec" :aria-labelledby="`${uid}-sec-${sec.id}`">
        <h4 class="pf-sec-h">
          <button
            :id="`${uid}-sec-${sec.id}`" type="button" class="pf-sec-btn" :aria-expanded="isOpen(sec) ? 'true' : 'false'"
            :aria-controls="`${uid}-secb-${sec.id}`" @click="toggle(sec)"
          >
            <Icon :icon="isOpen(sec) ? 'lucide:chevron-down' : 'lucide:chevron-right'" aria-hidden="true" />{{ sec.title }}
            <span v-if="!isOpen(sec)" class="pf-count">{{ sec.params.length }}</span>
          </button>
        </h4>
        <div v-show="isOpen(sec)" :id="`${uid}-secb-${sec.id}`" class="pf-sec-body">
          <FieldShell
            v-for="p in sec.params" :id="pid(p)" :key="p.name" :title="p.name" :required="!!p.required" :help="helpOf(p)"
            :group="!mapped(p) && ['list', 'object'].includes(paramControl(p))" :errors="errorsAt(`data.params.${p.name}`)"
            mappable :map="mapped(p)" :disabled="ro" @update:map="(on) => setMapped(p, on)"
          >
            <WfVarField
              v-if="mapped(p) || paramControl(p) === 'text' || paramControl(p) === 'textarea'"
              :id="pid(p)" :label="p.name" :mappable="mapped(p)" :multiline="paramControl(p) === 'textarea'" :rows="4"
              :model-value="textOf(p)" :placeholder="placeholderOf(p)" :disabled="ro"
              :describedby="describedBy(pid(p), { help: helpOf(p) }) || ''"
              @update:model-value="(v) => writeParam(p, v === '' ? undefined : v)"
            />
            <NumberField
              v-else-if="paramControl(p) === 'number'"
              :id="pid(p)" :label="p.name" :model-value="numberOf(p)" :integer="isIntegerParam(p)" optional
              :placeholder="p.default != null ? String(p.default) : ''" :describedby="describedBy(pid(p), { help: helpOf(p) }) || ''"
              @update:model-value="(v) => writeParam(p, v ?? undefined)"
            />
            <label v-else-if="paramControl(p) === 'switch'" class="pf-switch">
              <input
                :id="pid(p)" type="checkbox" role="switch" :checked="boolOf(p)" :disabled="ro"
                :aria-describedby="describedBy(pid(p), { help: helpOf(p) })" @change="writeParam(p, $event.target.checked)"
              >
              <span>{{ boolOf(p) ? 'On' : 'Off' }}</span>
            </label>
            <select
              v-else-if="paramControl(p) === 'select'" :id="pid(p)" class="pf-in" :value="choiceOf(p)" :disabled="ro"
              :aria-describedby="describedBy(pid(p), { help: helpOf(p) })" @change="pickChoice(p, $event.target.value)"
            >
              <option value="">{{ p.default != null ? `Default (${p.default})` : 'Not set' }}</option>
              <option v-if="choiceOf(p) && !p.choices.map(String).includes(choiceOf(p))" :value="choiceOf(p)">Saved: {{ choiceOf(p) }}</option>
              <option v-for="c in p.choices" :key="String(c)" :value="String(c)">{{ c }}</option>
            </select>
            <ParamRows
              v-else :id="pid(p)" :label="p.name" :kind="paramControl(p)" :model-value="paramValue(params, p)" :disabled="ro"
              :describedby="describedBy(pid(p), { help: helpOf(p) }) || ''"
              @update:model-value="(v) => writeParam(p, v)"
            />
          </FieldShell>
        </div>
      </section>

      <FieldShell v-if="extraKeys.length" :id="`${uid}-extra`" title="Other parameters" group help="Saved on this step but not declared by the tool. The tool may ignore them.">
        <ParamRows :id="`${uid}-extra`" label="Other parameter" kind="object" :model-value="extras" :disabled="ro" @update:model-value="writeExtras" />
      </FieldShell>
    </template>

    <FieldShell v-else :id="`${uid}-json`" title="Parameters" group :help="emptyHelp">
      <ParamRows :id="`${uid}-json`" label="Parameter" kind="object" :model-value="params" :disabled="ro" @update:model-value="writeAll" />
    </FieldShell>
  </div>
</template>

<script setup>
import { computed, reactive, useId } from 'vue'
import { Icon } from '@iconify/vue'
import WfVarField from '../WfVarField.vue'
import NumberField from './NumberField.vue'
import ParamRows from './ParamRows.vue'
import FieldShell, { describedBy } from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import { isIntegerParam, isTemplate, paramControl, paramValue, paramsOf, paramsPatch, rowText } from './toolParams'

const props = defineProps({
  parameters: { type: Array, default: () => [] },
  emptyHelp: { type: String, default: '' },
})

const editor = useNodeEditor()
const uid = `pf-${useId()}`
const ro = computed(() => editor.readOnly.value)
const params = computed(() => paramsOf(editor.data.value))
const pid = (p) => `${uid}-p-${p.name}`
const helpOf = (p) => [p.description, p.default != null && p.default !== '' ? `Default: ${typeof p.default === 'string' ? p.default : JSON.stringify(p.default)}.` : ''].filter(Boolean).join(' ')
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)

// Required first; Optional opens with "Show advanced settings" or when one of its parameters is set.
const sections = computed(() => [
  { id: 'required', title: 'Required', params: props.parameters.filter((p) => p.required) },
  { id: 'optional', title: 'Optional', params: props.parameters.filter((p) => !p.required) },
].filter((s) => s.params.length))
const toggled = reactive({})
function isOpen(sec) {
  if (sec.id in toggled) return toggled[sec.id]
  return sec.id !== 'optional' || !!editor.advanced.value || sec.params.some((p) => paramValue(params.value, p) !== undefined)
}
function toggle(sec) { toggled[sec.id] = !isOpen(sec) }

// The Map switch: text parameters start on; a typed one starts on only when it already holds a template.
const mapState = reactive({})
function mapped(p) {
  if (p.name in mapState) return mapState[p.name]
  const c = paramControl(p)
  return c === 'text' || c === 'textarea' || isTemplate(paramValue(params.value, p))
}
function setMapped(p, on) {
  mapState[p.name] = on
  // A template cannot be a plain number, switch or choice: switching Map off clears it so the typed control is honest.
  const v = paramValue(params.value, p)
  if (!on && isTemplate(v) && !['text', 'textarea'].includes(paramControl(p))) writeParam(p, undefined)
}

const textOf = (p) => { const v = paramValue(params.value, p); return v === undefined ? '' : rowText(v) }
const numberOf = (p) => { const v = paramValue(params.value, p); return typeof v === 'number' ? v : null }
const boolOf = (p) => { const v = paramValue(params.value, p); return v === undefined ? p.default === true : v === true }
const choiceOf = (p) => { const v = paramValue(params.value, p); return v === undefined ? '' : String(v) }
// A choice keeps its declared value (a number enum stays a number), never the <select>'s text.
function pickChoice(p, text) {
  if (!text) { writeParam(p, undefined); return }
  const c = p.choices.find((x) => String(x) === text)
  writeParam(p, c === undefined ? text : c)
}
function placeholderOf(p) {
  if (mapped(p) && paramControl(p) !== 'text' && paramControl(p) !== 'textarea') return `{{nodes.<id>.output.${p.name}}}`
  return p.default != null && p.default !== '' ? String(p.default) : ''
}

/** One parameter's new value (undefined removes it, so the tool's default applies). */
function writeParam(p, value) {
  const next = { ...params.value }
  if (value === undefined) delete next[p.name]
  else next[p.name] = value
  editor.patch(paramsPatch(next))
}
function writeAll(value) { editor.patch(paramsPatch(value || {})) }

const declaredNames = computed(() => new Set(props.parameters.map((p) => p.name)))
const extraKeys = computed(() => Object.keys(params.value).filter((k) => !declaredNames.value.has(k)))
const extras = computed(() => Object.fromEntries(extraKeys.value.map((k) => [k, params.value[k]])))
function writeExtras(value) {
  const kept = Object.fromEntries(Object.entries(params.value).filter(([k]) => declaredNames.value.has(k)))
  editor.patch(paramsPatch({ ...kept, ...(value || {}) }))
}
</script>

<style scoped>
.pf { display: grid; gap: 14px; min-width: 0; }
.pf-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.pf-in:hover:not(:disabled) { border-color: var(--vm-ink-faint); }
.pf-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.pf-sec { display: grid; gap: 10px; min-width: 0; }
.pf-sec + .pf-sec { padding-top: 12px; border-top: 1px solid var(--vm-line); }
.pf-sec-h { margin: 0; }
.pf-sec-btn {
  display: flex; align-items: center; gap: 6px; width: 100%; min-height: 30px; padding: 2px 0; border: 0; background: none;
  color: var(--vm-ink); font: inherit; font-size: 12.5px; font-weight: 600; text-align: left; cursor: pointer;
}
.pf-sec-btn :deep(svg) { width: 14px; height: 14px; color: var(--vm-ink-faint); }
.pf-sec-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; border-radius: 4px; }
.pf-count { padding: 0 6px; border-radius: 999px; background: var(--vm-surface-soft); color: var(--vm-ink-soft); font-size: 11px; font-weight: 500; }
.pf-sec-body { display: grid; gap: 14px; min-width: 0; }
.pf-switch { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; font-size: 13px; color: var(--vm-ink-soft); cursor: pointer; }
.pf-switch input { width: 16px; height: 16px; accent-color: var(--vm-primary); }
@media (pointer: coarse) { .pf-in { min-height: 44px; } .pf-switch { min-height: 44px; } }
</style>
