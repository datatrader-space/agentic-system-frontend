<!--
  A text field with a list to pick from (ADM-1448 Phase 2): the registry's `allowNew` on a `string` field with an
  `optionsKey` (a Raise event step's name, a Camera event trigger's event name). The person picks from the list or types
  a value the list does not have; the value typed is what is saved. ARIA 1.2 combobox: the input owns a listbox, the
  arrows move through the options, Enter picks one, Escape closes the list. Each option may carry a description and a
  kind (standard / custom / in_use), shown under its name.

  A value not in the list can be added to it when the list's state offers `add({ name, description })` (a promise of
  { ok, message }): "<addLabel>" opens a short form in place (an optional description, then Save or Cancel). When it
  cannot be added, `addBlocked` says why. Loading, a failed load (with Retry) and the add's answer are said in place.
-->
<template>
  <div class="wcb">
    <div class="wcb-box">
      <input
        :id="id" ref="input" class="wcb-in" type="text" role="combobox" autocomplete="off" spellcheck="false"
        :value="modelValue ?? ''" :placeholder="placeholder" :maxlength="maxlength || null" :disabled="disabled"
        aria-autocomplete="list" :aria-expanded="open ? 'true' : 'false'" :aria-controls="`${id}-list`"
        :aria-activedescendant="open && active >= 0 ? `${id}-opt-${active}` : null" :aria-describedby="describedby || null"
        @input="onInput" @focus="openList" @click="openList" @keydown="onKey" @blur="onBlur"
      >
      <button
        type="button" class="wcb-toggle" tabindex="-1" :disabled="disabled" :aria-label="open ? `Hide the list of ${label}` : `Show the list of ${label}`"
        @mousedown.prevent @click="open ? close() : openList(true)"
      >
        <Icon :icon="open ? 'lucide:chevron-up' : 'lucide:chevron-down'" aria-hidden="true" />
      </button>
    </div>
    <ul v-show="open" :id="`${id}-list`" class="wcb-list" role="listbox" :aria-label="label">
      <li
        v-for="(o, i) in shown" :id="`${id}-opt-${i}`" :key="o.value" role="option" class="wcb-opt"
        :class="{ active: i === active }" :aria-selected="isChosen(o) ? 'true' : 'false'"
        @mousedown.prevent="choose(o)" @mousemove="active = i"
      >
        <span class="wcb-opt-name">{{ o.label }}<span v-if="KIND_TEXT[o.kind]" class="wcb-kind">{{ KIND_TEXT[o.kind] }}</span></span>
        <small v-if="o.description" class="wcb-opt-desc">{{ o.description }}</small>
      </li>
      <li v-if="!shown.length" class="wcb-none" role="presentation">{{ loading ? 'Loading…' : (typed ? 'Nothing in the list matches. The name you typed is used.' : 'The list is empty. Type a name.') }}</li>
    </ul>

    <p v-if="error" class="wcb-line wcb-error" role="alert">
      <Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ error }}</span>
      <button type="button" class="wcb-btn" @click="$emit('retry')"><Icon icon="lucide:refresh-cw" aria-hidden="true" />Retry</button>
    </p>

    <template v-if="isNew && addLabel && !disabled">
      <div v-if="adding" class="wcb-add" role="group" :aria-label="addLabel">
        <label class="wcb-add-label" :for="`${id}-desc`">What it is (optional)</label>
        <input :id="`${id}-desc`" ref="desc" v-model="description" class="wcb-in" type="text" maxlength="300" autocomplete="off" placeholder="A bag left near the gate for a long time…" @keydown.enter.prevent="save">
        <div class="wcb-add-row">
          <button type="button" class="wcb-btn primary" :disabled="saving" @click="save">{{ saving ? 'Saving…' : `Save "${typed}"` }}</button>
          <button type="button" class="wcb-btn" :disabled="saving" @click="adding = false">Cancel</button>
        </div>
      </div>
      <p v-else class="wcb-line">
        <span>"{{ typed }}" is not in the list yet.</span>
        <button v-if="add" type="button" class="wcb-btn" @click="startAdd"><Icon icon="lucide:list-plus" aria-hidden="true" />{{ addLabel }}</button>
        <span v-else-if="addBlocked" class="wcb-muted">{{ addBlocked }}</span>
      </p>
    </template>
    <p class="wcb-line" :class="{ 'wcb-error': said && !saidOk }" aria-live="polite">{{ said }}</p>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  id: { type: String, required: true },
  label: { type: String, default: '' },
  modelValue: { type: [String, Number], default: '' },
  // [{ value, label, description?, kind? }] or [value, label] pairs or strings.
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: '' },
  describedby: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  maxlength: { type: Number, default: 0 },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  add: { type: Function, default: null },
  addLabel: { type: String, default: '' },
  addBlocked: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue', 'retry'])

const KIND_TEXT = { custom: 'This workspace', in_use: 'Used by a workflow' }

const input = ref(null)
const desc = ref(null)
const open = ref(false)
const active = ref(-1)
const filtering = ref(false)          // true after typing: the list shows what matches; false after a pick or on open
const adding = ref(false)
const description = ref('')
const saving = ref(false)
const said = ref('')
const saidOk = ref(true)

const all = computed(() => props.options.map((o) => {
  if (Array.isArray(o)) return { value: o[0], label: String(o[1] ?? o[0]), description: o[2] || '', kind: '' }
  if (o && typeof o === 'object') return { value: o.value, label: String(o.label ?? o.value), description: o.description || '', kind: o.kind || '' }
  return { value: o, label: String(o), description: '', kind: '' }
}))
const typed = computed(() => String(props.modelValue ?? '').trim())
const lower = (v) => String(v ?? '').trim().toLowerCase()
const shown = computed(() => {
  const q = lower(typed.value)
  if (!filtering.value || !q) return all.value
  return all.value.filter((o) => lower(o.label).includes(q) || lower(o.value).includes(q))
})
// A name typed that the list does not have (names compare without regard to case, as the server compares them). A
// {{ template }} names no event of the list.
const isNew = computed(() => !!typed.value && !typed.value.includes('{{') && !all.value.some((o) => lower(o.value) === lower(typed.value)))
const isChosen = (o) => lower(o.value) === lower(typed.value)

watch(typed, () => { if (!adding.value) said.value = '' })
watch(isNew, (now) => { if (!now) adding.value = false })

function openList(all = false) {
  if (props.disabled) return
  if (all === true) filtering.value = false
  open.value = true
  active.value = shown.value.findIndex(isChosen)
}
function close() { open.value = false; active.value = -1 }
function onInput(event) {
  filtering.value = true
  emit('update:modelValue', event.target.value)
  open.value = true
  active.value = -1
}
function choose(o) {
  emit('update:modelValue', o.value)
  filtering.value = false
  close()
}
function onBlur() { close(); filtering.value = false }
function onKey(event) {
  const n = shown.value.length
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    if (!open.value) { openList(); return }
    if (!n) return
    const step = event.key === 'ArrowDown' ? 1 : -1
    active.value = active.value < 0 ? (step > 0 ? 0 : n - 1) : (active.value + step + n) % n
  } else if (event.key === 'Enter') {
    if (open.value && active.value >= 0 && shown.value[active.value]) { event.preventDefault(); choose(shown.value[active.value]) }
    else if (open.value) { event.preventDefault(); close() }
  } else if (event.key === 'Escape') {
    if (open.value) { event.preventDefault(); event.stopPropagation(); close() }
  } else if (event.key === 'Tab') close()
}

async function startAdd() {
  adding.value = true
  said.value = ''
  description.value = ''
  await nextTick()
  desc.value?.focus()
}
async function save() {
  if (!props.add || saving.value || !isNew.value) return
  saving.value = true
  const answer = await props.add({ name: typed.value, description: description.value })
  saving.value = false
  saidOk.value = !!answer?.ok
  said.value = answer?.message || ''
  if (answer?.ok) { adding.value = false; input.value?.focus() }
}
</script>

<style scoped>
.wcb { display: grid; gap: 6px; min-width: 0; position: relative; }
.wcb-box { display: flex; align-items: stretch; min-width: 0; }
.wcb-in {
  flex: 1; width: 100%; min-width: 0; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.wcb-box .wcb-in { border-top-right-radius: 0; border-bottom-right-radius: 0; }
.wcb-in::placeholder { color: var(--vm-ink-faint); }
.wcb-in:hover { border-color: var(--vm-ink-faint); }
.wcb-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wcb-toggle {
  display: grid; place-items: center; width: 34px; border: 1px solid var(--vm-line-2); border-left: 0; border-radius: 0 6px 6px 0;
  background: var(--vm-surface); color: var(--vm-ink-faint); cursor: pointer;
}
.wcb-toggle:hover:not(:disabled) { color: var(--vm-ink); }
.wcb-toggle :deep(svg) { width: 14px; height: 14px; }
.wcb-list {
  position: absolute; z-index: 20; top: 38px; left: 0; right: 0; max-height: 260px; overflow-y: auto; margin: 0; padding: 4px;
  list-style: none; border: 1px solid var(--vm-line-2); border-radius: 8px; background: var(--vm-surface); box-shadow: var(--vm-shadow-m);
  overscroll-behavior: contain;
}
.wcb-opt { display: grid; gap: 1px; padding: 6px 8px; border-radius: 6px; cursor: pointer; }
.wcb-opt.active { background: var(--vm-primary-soft); }
.wcb-opt[aria-selected="true"] .wcb-opt-name { font-weight: 600; }
.wcb-opt-name { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--vm-ink); overflow-wrap: anywhere; }
.wcb-opt-desc { font-size: 12px; line-height: 1.4; color: var(--vm-ink-soft); }
.wcb-kind { padding: 0 6px; border-radius: 999px; background: var(--vm-surface-soft); color: var(--vm-ink-soft); font-size: 11px; font-weight: 500; }
.wcb-none { padding: 8px; font-size: 12px; color: var(--vm-ink-soft); }
.wcb-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0; font-size: 12px; line-height: 1.45; color: var(--vm-ink-soft); }
.wcb-line:empty { display: none; }
.wcb-line > :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; }
.wcb-error { color: var(--vm-red-ink); }
.wcb-muted { color: var(--vm-ink-faint); }
.wcb-btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 10px; border: 1px dashed var(--vm-line-2); border-radius: 6px;
  background: none; color: var(--vm-link); font: inherit; font-size: 12px; cursor: pointer;
}
.wcb-btn :deep(svg) { width: 14px; height: 14px; }
.wcb-btn:hover:not(:disabled) { background: var(--vm-primary-soft); border-color: var(--vm-primary-line); }
.wcb-btn:focus-visible, .wcb-toggle:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wcb-btn:disabled { opacity: .5; cursor: not-allowed; }
.wcb-btn.primary { border-style: solid; border-color: var(--vm-primary); background: var(--vm-primary); color: #fff; }
.wcb-btn.primary:hover:not(:disabled) { background: var(--vm-primary); filter: brightness(1.05); }
.wcb-add { display: grid; gap: 6px; padding: 10px; border: 1px solid var(--vm-line); border-radius: 8px; background: var(--vm-surface-soft); }
.wcb-add-label { font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.wcb-add-row { display: flex; gap: 6px; flex-wrap: wrap; }
@media (pointer: coarse) {
  .wcb-in { min-height: 44px; }
  .wcb-toggle { width: 44px; }
  .wcb-list { top: 48px; }
  .wcb-opt, .wcb-btn { min-height: 44px; }
}
</style>
