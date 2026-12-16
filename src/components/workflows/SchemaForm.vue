<!--
  The schema-driven settings of a step (ADM-1333; ADM-1413 plan §4.3): the fields declared in the server's registry,
  inside the step window. It reads the step from the node editor (useNodeEditor) and NEVER changes it in place: a
  change goes into the window's draft, which Save writes as one history entry.

  - The fields are in collapsible sections: Required, Settings, then Optional (closed until "Show advanced settings" is
    on or one of them is set). Each field is a FieldShell: title, red star when required, control, help, and the
    validation findings that name it (`data.<key>`) under it.
  - A text field has a Map switch: on (the default), it takes {{ }} values from the mapping panel; off, a plain value.
  - `exclude`: keys drawn elsewhere (a Model call's model, on the Model tab).

    <SchemaForm :fields="wfFields(type)" :lists="{ tools }" :derive="(key, value) => ({ graph_name })" />

  - Text and textarea fields are WfVarField (variable pills, {{ or @ picker, drop and keyboard insert); a field with a
    `list` (tool names) is a plain input with suggestions; a password field is a plain password input.
  - An enum saves the option's DECLARED value, so a number stays a number (F5). A saved value the list no longer
    offers stays selected and is marked.
  - A number is saved as a number and min/max are enforced with an inline error (F5, NumberField).
  - Changing `operation` clears a media-route field in the same change (F4: the route list itself never clears it).
  - `derive(key, value, data)` returns companion keys to write with a change (graph_id → graph_name).
  - `showIf` is data from the server's registry (ADM-1351): { field: value | [values] }; see wfFieldShown.
  - A kv column with `options` is a select (a manual input's type: Text or Image); a new row takes its first option.
    A kv column of `type: 'boolean'` is a checkbox labelled with its `ph` (a manual input's Required, ADM-1466); a new
    row takes false.
  - An enum whose options come from a list the editor loads (`optionsKey`, e.g. visionModels) says while it loads and
    shows a failed load with a Retry; the saved value is kept.
  - A text field whose typed input (the registry's `inputs`) takes the `images` kind is a LIST of references (a Model
    call's Images): an inserted variable is set apart with ", " (WfVarField `separator`).
  - A `string` field with an `optionsKey` and `allowNew` (ADM-1448 Phase 2: a Raise event step's name) is a combobox
    (WfComboField): pick from the list or type a new value. When the list's state offers `add`, a value typed that
    the list does not have can be saved to it ("Save to the event list").
  - An enum whose loaded list is empty says so in plain words (the list's `empty` text, e.g. "No pose model runs
    yet.") instead of drawing an empty select.
  Slots: `field-<key>` ({ field, id }) replaces a field's control, keeping its label and help.
-->
<template>
  <div class="schema-form">
    <section v-for="sec in sections" :key="sec.id" class="sf-sec" :aria-labelledby="`${uid}-sec-${sec.id}`">
      <h4 class="sf-sec-h">
        <button
          :id="`${uid}-sec-${sec.id}`" type="button" class="sf-sec-btn" :aria-expanded="isOpen(sec) ? 'true' : 'false'"
          :aria-controls="`${uid}-secbody-${sec.id}`" @click="toggle(sec)"
        >
          <Icon :icon="isOpen(sec) ? 'lucide:chevron-down' : 'lucide:chevron-right'" aria-hidden="true" />{{ sec.title }}
          <span v-if="!isOpen(sec)" class="sf-sec-count">{{ sec.fields.length }}</span>
        </button>
      </h4>
      <div v-show="isOpen(sec)" :id="`${uid}-secbody-${sec.id}`" class="sf-sec-body">
        <template v-for="grp in sec.groups" :key="grp.name">
          <h5 v-if="grp.name" class="sf-group-h">{{ grp.name }}</h5>
          <template v-for="(f, fi) in grp.fields" :key="f.key || ('note' + fi)">
            <p v-if="f.type === 'note'" class="sf-note">{{ f.text }}</p>

            <FieldShell
              v-else :id="fieldId(f)" :title="f.title || f.key" :required="f.required === true" :help="f.help || ''"
              :errors="errorsOf(f)" :group="f.type === 'kv'" :mappable="isText(f)" :map="mapped(f)"
              :disabled="editor.readOnly.value" @update:map="(v) => setMapped(f, v)"
            >
              <slot :name="`field-${f.key}`" :field="f" :id="fieldId(f)">
              <WfComboField
                v-if="isCombo(f)"
                :id="fieldId(f)" :label="f.title || f.key" :model-value="data[f.key] ?? ''" :options="allLists[f.optionsKey] || []"
                :placeholder="f.placeholder || ''" :maxlength="f.maxLength || 0" :disabled="editor.readOnly.value"
                :describedby="describedBy(fieldId(f), { help: f.help, errors: errorsOf(f) }) || ''"
                :loading="!!listState(f)?.loading" :error="listState(f)?.error || ''"
                :add="listState(f)?.add || null" :add-label="listState(f)?.addLabel || ''" :add-blocked="listState(f)?.addBlocked || ''"
                @update:model-value="write(f, $event)" @retry="listState(f)?.retry()"
              />

              <WfVarField
                v-else-if="isText(f)"
                :id="fieldId(f)"
                :mappable="mapped(f)"
                :label="f.title || f.key"
                :multiline="f.type === 'textarea'"
                :rows="f.rows || 4"
                :mono="!!f.mono"
                :object-fields="!!f.object_fields"
                :placeholder="f.placeholder || ''"
                :describedby="describedBy(fieldId(f), { help: f.help, errors: errorsOf(f) }) || ''"
                :separator="listField(f) ? ', ' : ''"
                v-bind="editor.bindText(f.key)"
              />

              <template v-else-if="f.type === 'string' && f.list">
                <input
                  :id="fieldId(f)" class="sf-in" :class="{ mono: f.mono }" type="text" :list="`${uid}-list-${f.key}`"
                  :placeholder="f.placeholder" :value="f.list === true ? listText(f) : (data[f.key] ?? '')" autocomplete="off" spellcheck="false"
                  :aria-describedby="describedBy(fieldId(f), { help: f.help, errors: errorsOf(f) })"

                  @input="f.list === true ? writeList(f, $event.target.value) : write(f, $event.target.value)"
                >
                <datalist :id="`${uid}-list-${f.key}`">
                  <option v-for="opt in datalistOf(f)" :key="opt" :value="opt" />
                </datalist>
              </template>

              <input
                v-else-if="f.type === 'password'"
                :id="fieldId(f)" class="sf-in" type="password" :placeholder="f.placeholder" :value="data[f.key] ?? ''"
                autocomplete="new-password" :aria-describedby="describedBy(fieldId(f), { help: f.help, errors: errorsOf(f) })"

                @input="write(f, $event.target.value)"
              >

              <MediaRouteSelect
                v-else-if="f.type === 'media-route'"
                :id="fieldId(f)" :operation="data.operation" :model-value="data[f.key]"
                @update:model-value="write(f, $event)"
              />

              <p v-else-if="f.type === 'enum' && emptyList(f)" class="sf-empty" role="status">
                <Icon icon="lucide:info" aria-hidden="true" /><span>{{ listState(f).empty }}</span>
              </p>

              <select
                v-else-if="f.type === 'enum'"
                :id="fieldId(f)" class="sf-in" :value="enumIndex(f)"
                :aria-describedby="describedBy(fieldId(f), { help: f.help, errors: errorsOf(f) })"
                @change="pickEnum(f, $event.target.value)"
              >
                <option v-if="enumIndex(f) === ''" value="" disabled>{{ listState(f)?.loading ? 'Loading…' : (f.placeholder || 'Choose…') }}</option>
                <option v-if="enumIndex(f) === 'saved'" value="saved">Saved: {{ data[f.key] }} (no longer in the list)</option>
                <option v-for="(o, oi) in enumOptions(f)" :key="oi" :value="String(oi)">{{ o.label }}</option>
              </select>
              <p v-if="f.type === 'enum' && listState(f)?.error" class="sf-list-error" role="alert">
                <Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ listState(f).error }}</span>
                <button type="button" class="sf-add" @click="listState(f).retry()">
                  <Icon icon="lucide:refresh-cw" aria-hidden="true" />Retry
                </button>
              </p>

              <div v-else-if="f.type === 'kv'" class="sf-kv" role="group" :aria-label="f.title">
                <div v-for="(row, ri) in kvRows(f)" :key="ri" class="sf-kv-row">
                  <template v-for="c in f.cols" :key="c.key">
                    <label v-if="c.type === 'boolean'" class="sf-kv-check">
                      <input
                        type="checkbox" :checked="row[c.key] === true" :aria-label="`${f.title} ${ri + 1}: ${c.ph}`"
                        @change="kvSet(f, ri, c.key, $event.target.checked)"
                      ><span aria-hidden="true">{{ c.ph }}</span>
                    </label>
                    <select
                      v-else-if="Array.isArray(c.options)" class="sf-in sf-kv-select" :aria-label="`${f.title} ${ri + 1}: ${c.ph}`"
                      :value="kvOption(c, row[c.key])" @change="kvSet(f, ri, c.key, $event.target.value)"
                    >
                      <option v-for="o in colOptions(c)" :key="o.value" :value="o.value">{{ o.label }}</option>
                    </select>
                    <input
                      v-else class="sf-in" :class="{ mono: c.mono }" type="text"
                      :placeholder="c.ph" :aria-label="`${f.title} ${ri + 1}: ${c.ph}`" :value="row[c.key] ?? ''"
                      autocomplete="off" spellcheck="false"

                      @input="kvSet(f, ri, c.key, $event.target.value)"
                    >
                  </template>
                  <button type="button" class="sf-icon-btn" :aria-label="`Remove ${f.title} ${ri + 1}`" @click="kvDel(f, ri)">
                    <Icon icon="lucide:x" aria-hidden="true" />
                  </button>
                </div>
                <button type="button" class="sf-add" @click="kvAdd(f)">
                  <Icon icon="lucide:plus" aria-hidden="true" />{{ addLabel(f) }}
                </button>
              </div>

              <label v-else-if="f.type === 'boolean'" class="sf-switch" :for="fieldId(f)">
                <input :id="fieldId(f)" type="checkbox" :checked="!!data[f.key]" @change="write(f, $event.target.checked)">
                <span>{{ f.switchLabel || 'On' }}</span>
              </label>

              <NumberField
                v-else-if="f.type === 'number'"
                :id="fieldId(f)" :label="f.title || f.key" :model-value="data[f.key]"
                :min="f.min ?? null" :max="f.max ?? null" :integer="!!f.integer" :optional="f.optional !== false"
                :placeholder="f.placeholder || ''" :describedby="describedBy(fieldId(f), { help: f.help, errors: errorsOf(f) }) || ''"
                @update:model-value="write(f, $event)"
              />
              </slot>
            </FieldShell>
          </template>
        </template>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, reactive, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import WfVarField from './WfVarField.vue'
import WfComboField from './settings/WfComboField.vue'
import MediaRouteSelect from './MediaRouteSelect.vue'
import NumberField from './settings/NumberField.vue'
import FieldShell, { describedBy } from './settings/FieldShell.vue'
import { useNodeEditor } from './settings/nodeEditor'
import { wfFieldShown } from '@/config/wfNodeDefinitions'
import { splitList } from './automius'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  fields: { type: Array, default: () => [] },
  // Named lists besides the editor's own (graphs, scripts): e.g. { tools: ['GITHUB_…', …] }.
  lists: { type: Object, default: () => ({}) },
  derive: { type: Function, default: null },
  // Keys drawn elsewhere (a Model call's model is on the Model tab).
  exclude: { type: Array, default: () => [] },
})

const editor = useNodeEditor()
const uid = `sf-${useId()}`
const data = computed(() => editor.data.value)
const allLists = computed(() => ({ ...editor.lists.value, ...props.lists }))
// The load state of a list the editor fetches ({ loading, error, retry }), or null for a list that is simply there.
const listState = (f) => (f.optionsKey ? editor.listStates?.value?.[f.optionsKey] || null : null)
const fieldId = (f) => `${uid}-${f.key}`
const addLabel = (f) => String(f.addLabel || 'Add').replace(/^\+\s*/, '')
// A field that takes a list of images (its typed input accepts the `images` kind) holds several references.
const listField = (f) => {
  const kinds = editor.def?.value?.inputs?.[f.key]
  return Array.isArray(kinds) && kinds.includes('images')
}

// Sections (plan §4.3): Required (the registry marks `required`), then the step's other settings, then Optional (the
// registry's `optional`, or a title that says "(optional)"). Inside a section the registry's `group` and order are kept.
const SECTIONS = [{ id: 'required', title: 'Required' }, { id: 'settings', title: 'Settings' }, { id: 'optional', title: 'Optional' }]
function sectionOf(f) {
  if (f.required === true) return 'required'
  if (f.optional === true || /\(optional\)/i.test(f.title || '')) return 'optional'
  return 'settings'
}
function groupsOf(fields) {
  const map = new Map()
  fields.forEach((f) => {
    const name = f.group || ''
    if (!map.has(name)) map.set(name, { name, order: f.groupOrder ?? 0, fields: [] })
    map.get(name).fields.push(f)
  })
  const arr = [...map.values()]
  arr.forEach((g) => g.fields.sort((a, b) => (a.fieldOrder ?? a._i) - (b.fieldOrder ?? b._i)))
  arr.sort((a, b) => a.order - b.order)
  return arr
}
const sections = computed(() => {
  const shown = props.fields.map((f, i) => ({ ...f, _i: i }))
    .filter((f) => !props.exclude.includes(f.key) && wfFieldShown(f, data.value))
  return SECTIONS.map((sec) => {
    const fields = shown.filter((f) => sectionOf(f) === sec.id)
    return { ...sec, fields, groups: groupsOf(fields) }
  }).filter((sec) => sec.fields.some((f) => f.type !== 'note'))
})

// A section opens and closes; Optional starts closed unless "Show advanced settings" is on or one of its fields is set.
const toggled = reactive({})
const hasValue = (f) => { const v = data.value[f.key]; return !(v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) }
function isOpen(sec) {
  if (sec.id in toggled) return toggled[sec.id]
  return sec.id !== 'optional' || !!editor.advanced?.value || sec.fields.some(hasValue)
}
function toggle(sec) { toggled[sec.id] = !isOpen(sec) }

// The Map switch of a text field (plan §4.3): on, it takes {{ }} values from the mapping panel. On unless switched off.
const isCombo = (f) => f.type === 'string' && !!f.optionsKey && f.allowNew === true
const isText = (f) => f.type === 'textarea' || ((f.type === 'string' || !f.type) && !f.list && !isCombo(f))
const mapOff = reactive({})
const mapped = (f) => !mapOff[f.key]
function setMapped(f, on) { mapOff[f.key] = !on }

// Validation findings that name this field (path `data.<key>`), under it.
const errorsOf = (f) => (editor.issuesAt?.(`data.${f.key}`) || []).map((i) => i.message)

// A list-valued text field (the registry's `list: true`, ADM-1520: a Jira trigger's projects, labels, statuses): typed
// comma-separated, saved as a list of trimmed, distinct values; the text is kept as typed while it is being typed.
// Its suggestions are its `optionsKey` list's values. (`list: '<key>'` is the older datalist of a plain text field.)
const listTyped = ref({})
watch(() => editor.node?.value?.id, () => { listTyped.value = {} })
function listText(f) {
  const typed = listTyped.value[f.key]
  return typed !== undefined ? typed : splitList(data.value[f.key]).join(', ')
}
function writeList(f, text) {
  listTyped.value = { ...listTyped.value, [f.key]: text }
  write(f, splitList(text))
}
function datalistOf(f) {
  if (f.list !== true) return allLists.value[f.list] || []
  return (f.optionsKey ? allLists.value[f.optionsKey] || [] : []).map((o) => (Array.isArray(o) ? o[0] : (o && typeof o === 'object' ? o.value : o)))
}

function write(field, value) {
  const values = { [field.key]: value }
  if (field.key === 'operation' && value !== data.value.operation) {
    for (const f of props.fields) if (f.type === 'media-route') values[f.key] = ''
  }
  if (props.derive) Object.assign(values, props.derive(field.key, value, data.value) || {})
  editor.patch(values, field.title || field.key)
}

// ── enum: the option's declared value is saved, never the <select>'s text ──
function enumOptions(field) {
  const opts = field.optionsKey ? (allLists.value[field.optionsKey] || []) : (field.options || [])
  return opts.map((o) => {
    if (Array.isArray(o)) return { value: o[0], label: o[1] }
    if (o && typeof o === 'object') return { value: o.value, label: String(o.label ?? o.value) }
    return { value: o, label: String(o) }
  })
}
// A loaded list with nothing in it (and nothing saved): its own words instead of an empty select.
function emptyList(field) {
  const st = listState(field)
  return !!(st && st.empty && !st.loading && !st.error && !enumOptions(field).length && enumIndex(field) === '')
}
function enumIndex(field) {
  const v = data.value[field.key]
  if (v === '' || v === null || v === undefined) return ''
  const opts = enumOptions(field)
  let i = opts.findIndex((o) => o.value === v)
  if (i === -1) i = opts.findIndex((o) => String(o.value) === String(v))
  return i === -1 ? 'saved' : String(i)
}
function pickEnum(field, index) {
  if (index === '' || index === 'saved') return
  const opt = enumOptions(field)[Number(index)]
  if (opt) write(field, opt.value)
}

// ── key/value rows: the whole list is written each time ──
const kvRows = (field) => (Array.isArray(data.value[field.key]) ? data.value[field.key] : [])
const colOptions = (c) => c.options.map((o) => (Array.isArray(o) ? { value: o[0], label: o[1] } : { value: o, label: String(o) }))
// A row saved before the column existed (no type) shows the first option, which is what the engine reads it as.
const kvOption = (c, v) => (v === undefined || v === null || v === '' ? colOptions(c)[0]?.value ?? '' : v)
function kvAdd(field) {
  const row = Object.fromEntries((field.cols || []).map((c) => [c.key, c.type === 'boolean' ? false : Array.isArray(c.options) ? (colOptions(c)[0]?.value ?? '') : '']))
  write(field, [...kvRows(field), row])
}
function kvSet(field, ri, col, value) {
  write(field, kvRows(field).map((row, i) => (i === ri ? { ...row, [col]: value } : row)))
}
function kvDel(field, ri) { write(field, kvRows(field).filter((_, i) => i !== ri)) }
</script>

<style scoped>
.schema-form { display: grid; gap: 14px; }
.sf-sec { display: grid; gap: 10px; min-width: 0; }
.sf-sec + .sf-sec { padding-top: 12px; border-top: 1px solid var(--vm-line); }
.sf-sec-h { margin: 0; }
.sf-sec-btn {
  display: flex; align-items: center; gap: 6px; width: 100%; min-height: 30px; padding: 2px 0; border: 0; background: none;
  color: var(--vm-ink); font: inherit; font-size: 12.5px; font-weight: 600; text-align: left; cursor: pointer;
}
.sf-sec-btn :deep(svg) { width: 14px; height: 14px; color: var(--vm-ink-faint); }
.sf-sec-btn:hover :deep(svg) { color: var(--vm-ink); }
.sf-sec-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; border-radius: 4px; }
.sf-sec-count { padding: 0 6px; border-radius: 999px; background: var(--vm-surface-soft); color: var(--vm-ink-soft); font-size: 11px; font-weight: 500; }
.sf-sec-body { display: grid; gap: 14px; min-width: 0; }
.sf-group-h { margin: 6px 0 0; font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--vm-ink-faint); }
.sf-note { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.sf-note { color: var(--vm-ink-soft); }
.sf-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.sf-in.mono { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; }
.sf-in::placeholder { color: var(--vm-ink-faint); }
.sf-in:hover { border-color: var(--vm-ink-faint); }
.sf-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.sf-kv { display: grid; gap: 6px; }
.sf-kv-row { display: flex; gap: 6px; align-items: center; }
.sf-kv-row .sf-in { flex: 1; min-width: 0; }
.sf-kv-row .sf-kv-select { flex: 0 0 auto; width: auto; min-width: 84px; }
.sf-kv-check { display: inline-flex; flex: none; align-items: center; gap: 4px; min-height: 32px; font-size: 12px; color: var(--vm-ink-soft); white-space: nowrap; cursor: pointer; }
.sf-kv-check input { width: 16px; height: 16px; margin: 0; accent-color: var(--vm-primary); }
.sf-kv-check input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.sf-empty { display: flex; align-items: flex-start; gap: 6px; margin: 0; padding: 8px 10px; border: 1px dashed var(--vm-line-2); border-radius: 6px; font-size: 12px; line-height: 1.45; color: var(--vm-ink-soft); }
.sf-empty > :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; margin-top: 2px; }
.sf-list-error { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0; font-size: 12px; line-height: 1.45; color: var(--vm-red-ink); }
.sf-list-error > :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; }
.sf-icon-btn {
  display: grid; place-items: center; flex-shrink: 0; width: 32px; height: 32px; border: 1px solid transparent; border-radius: 6px;
  background: none; color: var(--vm-ink-faint); cursor: pointer;
}
.sf-icon-btn:hover { color: var(--vm-red-ink); background: var(--vm-red-soft); }
.sf-icon-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.sf-icon-btn :deep(svg), .sf-add :deep(svg) { width: 14px; height: 14px; }
.sf-add {
  justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 10px;
  border: 1px dashed var(--vm-line-2); border-radius: 6px; background: none; color: var(--vm-link); font: inherit; font-size: 12px; cursor: pointer;
}
.sf-add:hover { background: var(--vm-primary-soft); border-color: var(--vm-primary-line); }
.sf-add:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.sf-switch { display: flex; align-items: center; gap: 8px; min-height: 32px; font-size: 13px; color: var(--vm-ink-soft); cursor: pointer; }
.sf-switch input { width: 16px; height: 16px; accent-color: var(--vm-primary); }
@media (pointer: coarse) { .sf-in, .sf-kv-check { min-height: 44px; } .sf-icon-btn, .sf-add { min-width: 44px; min-height: 44px; } }
</style>
