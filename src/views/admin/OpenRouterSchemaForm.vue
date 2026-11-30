<!--
  A form drawn from one of OpenRouter's own request schemas (backend ADM-1396, phases 2 and 3). The server pins the
  schema from OpenRouter's OpenAPI spec and checks the change against it again; this only helps the admin fill it in.

    <OpenRouterSchemaForm v-model="draft" :schema="schema" id-prefix="orm-guardrail" :omit="['workspace_id']" />

  - The value holds only the settings that are set: emptying a field removes it.
  - An object with many settings (OpenRouter's preset settings have dozens) shows the required ones and those
    already set, and "Add a setting" for the rest; each optional one can be taken off again.
  - A list of words is one per line; a list with fixed choices is a set of checkboxes; a setting OpenRouter
    describes only loosely (a free-form object, a list of objects) is JSON, checked when the field is left.
  - A oneOf whose branches differ by one field (a policy's type) asks for that first, then shows that branch.
  - A secret is a password field and is never prefilled.
-->
<template>
  <div class="osf" :class="{ 'osf-nested': depth > 0 }">
    <div v-if="branch" class="osf-field">
      <label class="osf-label" :for="`${idPrefix}-branch`">{{ titleOf(branch.name) }}</label>
      <select :id="`${idPrefix}-branch`" class="osf-in" :value="modelValue?.[branch.name] ?? ''" @change="pickBranch($event.target.value)">
        <option value="" disabled>Choose…</option>
        <option v-for="v in branch.values" :key="v" :value="v">{{ words(v) }}</option>
      </select>
    </div>

    <template v-for="f in shown" :key="f.name">
      <div class="osf-field" :data-test="`osf-${f.name}`">
        <div class="osf-label-row">
          <label v-if="f.control !== 'boolean' && f.control !== 'checks' && f.control !== 'object' && f.control !== 'branch'" class="osf-label" :for="fid(f)">
            {{ f.title }}<span v-if="f.required" class="osf-req" aria-hidden="true"> *</span><span v-if="f.required" class="osf-sr"> (required)</span>
          </label>
          <span v-else-if="f.control !== 'boolean'" :id="`${fid(f)}-label`" class="osf-label">{{ f.title }}<span v-if="f.required" class="osf-req" aria-hidden="true"> *</span></span>
          <button v-if="many && !f.required" type="button" class="osf-x" :aria-label="`Take off ${f.title}`" @click="takeOff(f.name)">
            <X :size="14" aria-hidden="true" />
          </button>
        </div>

        <select v-if="f.control === 'enum'" :id="fid(f)" class="osf-in" :value="enumIndex(f)" :aria-describedby="f.help ? hid(f) : undefined" @change="pickEnum(f, $event.target.value)">
          <option value="">{{ f.required ? 'Choose…' : 'Not set' }}</option>
          <option v-for="(o, i) in f.schema.enum" :key="i" :value="String(i)">{{ words(o) }}</option>
        </select>

        <p v-else-if="f.control === 'const'" class="osf-const">{{ words(f.schema.const) }}</p>

        <select v-else-if="f.control === 'boolean' && f.nullable" :id="fid(f)" class="osf-in osf-short" :value="boolValue(f)" :aria-describedby="f.help ? hid(f) : undefined" @change="pickBool(f, $event.target.value)">
          <option value="">Not set</option><option value="true">Yes</option><option value="false">No</option>
        </select>
        <label v-else-if="f.control === 'boolean'" class="osf-switch" :for="fid(f)">
          <input :id="fid(f)" type="checkbox" :checked="!!value(f)" :aria-describedby="f.help ? hid(f) : undefined" @change="set(f.name, $event.target.checked)">
          <span>{{ f.title }}</span>
        </label>

        <NumberField v-else-if="f.control === 'number'" :id="fid(f)" :label="f.title" :model-value="value(f) ?? null"
                     :min="f.schema.minimum ?? null" :max="f.schema.maximum ?? null" :integer="f.schema.type === 'integer'"
                     optional :describedby="f.help ? hid(f) : ''" @update:model-value="set(f.name, $event ?? undefined)" />

        <input v-else-if="f.control === 'secret'" :id="fid(f)" class="osf-in" type="password" autocomplete="new-password" spellcheck="false"
               :value="value(f) ?? ''" :placeholder="secretPlaceholder" :maxlength="f.schema.maxLength" :aria-describedby="f.help ? hid(f) : undefined"
               @input="set(f.name, $event.target.value)">

        <textarea v-else-if="f.control === 'textarea'" :id="fid(f)" class="osf-in" rows="3" :value="value(f) ?? ''" :maxlength="f.schema.maxLength"
                  :aria-describedby="f.help ? hid(f) : undefined" @input="set(f.name, $event.target.value)" />

        <input v-else-if="f.control === 'string'" :id="fid(f)" class="osf-in" type="text" autocomplete="off" spellcheck="false"
               :value="value(f) ?? ''" :maxlength="f.schema.maxLength" :placeholder="f.schema.format === 'date-time' ? '2026-12-01T00:00:00Z' : ''"
               :aria-describedby="f.help ? hid(f) : undefined" @input="set(f.name, $event.target.value)">

        <fieldset v-else-if="f.control === 'checks'" class="osf-checks" :aria-labelledby="`${fid(f)}-label`">
          <label v-for="o in itemEnum(f)" :key="o" class="osf-check">
            <input type="checkbox" :checked="(value(f) || []).includes(o)" @change="toggle(f, o, $event.target.checked)">
            <span>{{ words(o) }}</span>
          </label>
        </fieldset>

        <textarea v-else-if="f.control === 'list'" :id="fid(f)" class="osf-in osf-mono" rows="3" spellcheck="false"
                  :value="(value(f) || []).join('\n')" placeholder="One per line" :aria-describedby="f.help ? hid(f) : undefined"
                  @change="setList(f, $event.target.value)" />

        <div v-else-if="f.control === 'object' || f.control === 'branch'" class="osf-group" role="group" :aria-labelledby="`${fid(f)}-label`">
          <OpenRouterSchemaForm :model-value="value(f) || {}" :schema="f.raw" :id-prefix="fid(f)" :depth="depth + 1"
                                @update:model-value="set(f.name, Object.keys($event).length ? $event : undefined)" />
        </div>

        <template v-else>
          <textarea :id="fid(f)" class="osf-in osf-mono" rows="4" spellcheck="false" :value="jsonText(f)"
                    :aria-invalid="jsonErrors[f.name] ? 'true' : undefined" :aria-describedby="[f.help ? hid(f) : '', jsonErrors[f.name] ? `${fid(f)}-err` : ''].filter(Boolean).join(' ') || undefined"
                    placeholder="JSON" @change="setJson(f, $event.target.value)" />
          <p v-if="jsonErrors[f.name]" :id="`${fid(f)}-err`" class="osf-err" role="alert">{{ jsonErrors[f.name] }}</p>
        </template>

        <p v-if="f.help" :id="hid(f)" class="osf-help">{{ f.help }}</p>
      </div>
    </template>

    <div v-if="many && addable.length" class="osf-add">
      <label class="osf-sr" :for="`${idPrefix}-add`">Add a setting</label>
      <select :id="`${idPrefix}-add`" class="osf-in" value="" data-test="osf-add" @change="add($event)">
        <option value="">Add a setting…</option>
        <option v-for="f in addable" :key="f.name" :value="f.name">{{ f.title }}</option>
      </select>
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import { X } from 'lucide-vue-next'
import NumberField from '../../components/workflows/settings/NumberField.vue'
import { MANY_FIELDS, branchField, controlOf, helpOf, isEmpty, titleOf, unwrap } from './openRouterSchema'

defineOptions({ name: 'OpenRouterSchemaForm' })

const props = defineProps({
  schema: { type: Object, required: true },
  modelValue: { type: Object, default: () => ({}) },
  idPrefix: { type: String, required: true },
  // Top-level settings the page fills itself (the workspace) or does not offer.
  omit: { type: Array, default: () => [] },
  depth: { type: Number, default: 0 },
  // An existing item's secret is never shown: its field says how to keep it.
  secretPlaceholder: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue'])

const root = computed(() => unwrap(props.schema).schema)
const branch = computed(() => (props.depth < 3 ? branchField(root.value) : null))
// The object whose settings are drawn: the chosen branch of a oneOf, or the schema itself.
const active = computed(() => {
  if (!branch.value) return root.value
  const i = branch.value.values.indexOf(props.modelValue?.[branch.value.name])
  return i === -1 ? null : branch.value.branches[i]
})
const fields = computed(() => {
  const s = active.value
  if (!s) return []
  const required = new Set(s.required || [])
  return Object.entries(s.properties || {})
    .filter(([name]) => !props.omit.includes(name) && name !== branch.value?.name)
    .filter(([, raw]) => !/deprecated/i.test(String(unwrap(raw).schema.description || '').slice(0, 12)))
    .map(([name, raw]) => ({ name, raw, ...unwrap(raw), required: required.has(name), control: controlOf(name, raw, props.depth + 1),
      title: titleOf(name, raw), help: helpOf(raw) }))
    .sort((a, b) => Number(b.required) - Number(a.required))
})
const many = computed(() => fields.value.length > MANY_FIELDS)
const added = ref(new Set())
const shown = computed(() => (many.value
  ? fields.value.filter((f) => f.required || !isEmpty(props.modelValue?.[f.name]) || added.value.has(f.name))
  : fields.value))
const addable = computed(() => fields.value.filter((f) => !shown.value.includes(f)))
const jsonErrors = reactive({})

const fid = (f) => `${props.idPrefix}-${f.name}`
const hid = (f) => `${fid(f)}-help`
const value = (f) => props.modelValue?.[f.name]
const words = (v) => {
  const s = String(v)
  return s.charAt(0).toUpperCase() + s.slice(1).replace(/[_-]+/g, ' ')
}
const itemEnum = (f) => unwrap(f.schema.items || {}).schema.enum || []

function set(name, v) {
  const next = { ...(props.modelValue || {}) }
  if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete next[name]
  else next[name] = v
  emit('update:modelValue', next)
}
function pickBranch(v) {
  added.value = new Set()
  emit('update:modelValue', { [branch.value.name]: v })
}
function takeOff(name) {
  const s = new Set(added.value)
  s.delete(name)
  added.value = s
  set(name, undefined)
}
function add(e) {
  const name = e.target.value
  e.target.value = ''
  if (name) added.value = new Set([...added.value, name])
}
function enumIndex(f) {
  const i = f.schema.enum.findIndex((o) => o === value(f))
  return i === -1 ? '' : String(i)
}
function pickEnum(f, i) { set(f.name, i === '' ? undefined : f.schema.enum[Number(i)]) }
const boolValue = (f) => (value(f) === true ? 'true' : value(f) === false ? 'false' : '')
function pickBool(f, v) { set(f.name, v === '' ? undefined : v === 'true') }
function toggle(f, o, on) {
  const cur = new Set(value(f) || [])
  if (on) cur.add(o)
  else cur.delete(o)
  set(f.name, itemEnum(f).filter((x) => cur.has(x)))
}
function setList(f, text) {
  const item = unwrap(f.schema.items || {}).schema
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  set(f.name, item.type === 'string' ? lines : lines.map(Number).filter((n) => Number.isFinite(n)))
}
const jsonText = (f) => (value(f) === undefined ? '' : JSON.stringify(value(f), null, 2))
function setJson(f, text) {
  if (!text.trim()) {
    delete jsonErrors[f.name]
    set(f.name, undefined)
    return
  }
  try {
    set(f.name, JSON.parse(text))
    delete jsonErrors[f.name]
  } catch {
    jsonErrors[f.name] = 'This is not valid JSON, so it was not kept.'
  }
}
</script>

<style scoped>
.osf { display: grid; gap: 14px; min-width: 0; }
.osf-nested { gap: 12px; }
.osf-field { display: grid; gap: 5px; min-width: 0; }
.osf-label-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.osf-label { font-size: 13px; font-weight: 600; color: #334155; }
.osf-req { color: #b91c1c; }
.osf-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.osf-in { width: 100%; min-height: 44px; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #0f172a; font: inherit; font-size: 16px; }
.osf-in:focus-visible { outline: 2px solid #2563eb; outline-offset: 1px; border-color: #2563eb; }
.osf-in[aria-invalid="true"] { border-color: #dc2626; }
.osf-short { max-width: 200px; }
.osf-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13px; }
.osf-const { margin: 0; font-size: 14px; color: #0f172a; }
.osf-help { margin: 0; font-size: 12px; line-height: 1.5; color: #64748b; overflow-wrap: anywhere; }
.osf-err { margin: 0; font-size: 12px; color: #b91c1c; }
.osf-switch, .osf-check { display: flex; align-items: center; gap: 8px; min-height: 44px; font-size: 14px; color: #334155; cursor: pointer; }
.osf-switch input, .osf-check input { width: 18px; height: 18px; accent-color: #2563eb; flex: none; }
.osf-checks { display: flex; flex-wrap: wrap; gap: 0 16px; border: 0; margin: 0; padding: 0; }
.osf-group { padding: 12px 14px; border: 1px solid #e2e8f0; border-radius: 10px; background: #f8fafc; min-width: 0; }
.osf-x { display: grid; place-items: center; width: 44px; height: 44px; margin: -10px -10px -10px 0; border: 0; border-radius: 8px; background: none; color: #64748b; cursor: pointer; }
.osf-x:hover { color: #b91c1c; background: #fef2f2; }
.osf-x:focus-visible { outline: 2px solid #2563eb; outline-offset: 1px; }
.osf-add .osf-in { max-width: 320px; }
@media (max-width: 640px) { .osf-short, .osf-add .osf-in { max-width: none; } }
</style>
