<!--
  A ticked list of what an AI Agent's resource Tool node may use (ADM-1471): its knowledge bases, a database's tables,
  an MCP server's tools. Every item is listed (the list scrolls, it is never cut); a filter box shows over a long list,
  and Tick all / Clear act on the rows shown. A chosen value the list no longer has stays ticked and is marked, so the
  person sees it and can untick it (the server refuses it: kb.unknown, database.unknown_table, mcp.unknown_tool).
  The value is the chosen values, in the list's order, the unknown ones after.

    <AiCheckList :id="id" :items="[{ value, label, hint?, disabled? }]" :model-value="chosen" noun="table"
                 :labelled-by="`${id}-title`" @update:model-value="pick" />
-->
<template>
  <div class="acl">
    <div v-if="items.length > FILTER_FROM" class="acl-filter">
      <Icon icon="lucide:search" class="acl-filter-ic" aria-hidden="true" />
      <input
        v-model="query" type="search" class="acl-filter-in" :name="`${id}-filter`" :aria-label="`Filter the ${nouns}`"
        :placeholder="`Filter the ${nouns}…`" :aria-controls="id" autocomplete="off" spellcheck="false"
      >
    </div>
    <div v-if="items.length > 1" class="acl-bar">
      <span class="acl-count" role="status" aria-live="polite">{{ countText }}</span>
      <span class="acl-acts">
        <button type="button" class="acl-link" :disabled="disabled || !canTick" @click="tickShown(true)">{{ query.trim() ? 'Tick all shown' : 'Tick all' }}</button>
        <button type="button" class="acl-link" :disabled="disabled || !canClear" @click="tickShown(false)">{{ query.trim() ? 'Clear shown' : 'Clear' }}</button>
      </span>
    </div>
    <ul :id="id" class="acl-list" role="group" :aria-labelledby="labelledBy || undefined" :aria-describedby="describedBy || undefined">
      <li v-for="it in shown" :key="String(it.value)">
        <label class="acl-row" :class="{ 'is-off': it.disabled }">
          <input
            type="checkbox" class="acl-box" :checked="isChosen(it.value)" :disabled="disabled || (it.disabled && !isChosen(it.value))"
            @change="toggle(it.value, $event.target.checked)"
          >
          <span class="acl-text">
            <span class="acl-label" translate="no">{{ it.label }}</span>
            <span v-if="it.hint" class="acl-hint">{{ it.hint }}</span>
          </span>
        </label>
      </li>
      <li v-for="v in unknown" :key="`unknown:${String(v)}`">
        <label class="acl-row is-unknown">
          <input type="checkbox" class="acl-box" checked :disabled="disabled" @change="toggle(v, $event.target.checked)">
          <span class="acl-text">
            <span class="acl-label" translate="no">{{ unknownLabel(v) }}</span>
            <span class="acl-hint">Not found any more: untick it, or the run is refused.</span>
          </span>
        </label>
      </li>
    </ul>
    <p v-if="query.trim() && !shown.length" class="acl-none" role="status">No {{ nouns }} match “{{ query.trim() }}”.</p>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { Icon } from '@iconify/vue'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  id: { type: String, required: true },
  items: { type: Array, default: () => [] },          // [{ value, label, hint?, disabled? }]
  modelValue: { type: Array, default: () => [] },
  noun: { type: String, default: 'item' },            // "table": "3 of 12 tables ticked", "Filter the tables"
  pluralNoun: { type: String, default: '' },          // when the plural is not noun + "s"
  labelledBy: { type: String, default: '' },
  describedBy: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  // The label of a chosen value the list no longer has (a saved name, or an id with its saved name).
  unknownLabel: { type: Function, default: (v) => String(v) },
})
const emit = defineEmits(['update:modelValue'])

// A list longer than this gets a filter box.
const FILTER_FROM = 8

const query = ref('')
const nouns = computed(() => props.pluralNoun || `${props.noun}s`)
const key = (v) => String(v)
const chosenKeys = computed(() => new Set((props.modelValue || []).map(key)))
const isChosen = (v) => chosenKeys.value.has(key(v))
const known = computed(() => new Set(props.items.map((i) => key(i.value))))
const unknown = computed(() => (props.modelValue || []).filter((v) => !known.value.has(key(v))))
const shown = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return props.items
  return props.items.filter((i) => { const t = `${i.label} ${i.hint || ''}`.toLowerCase(); return words.every((w) => t.includes(w)) })
})
const countText = computed(() => {
  const n = props.items.filter((i) => isChosen(i.value)).length
  return `${n} of ${props.items.length} ${props.items.length === 1 ? props.noun : nouns.value} ticked`
})
const canTick = computed(() => shown.value.some((i) => !i.disabled && !isChosen(i.value)))
const canClear = computed(() => shown.value.some((i) => isChosen(i.value)))

/** The chosen values in the list's order, the unknown ones kept after them. */
function emitChosen(keys) {
  const listed = props.items.filter((i) => keys.has(key(i.value))).map((i) => i.value)
  emit('update:modelValue', [...listed, ...unknown.value.filter((v) => keys.has(key(v)))])
}
function toggle(v, on) {
  const keys = new Set(chosenKeys.value)
  if (on) keys.add(key(v))
  else keys.delete(key(v))
  emitChosen(keys)
}
function tickShown(on) {
  const keys = new Set(chosenKeys.value)
  for (const i of shown.value) {
    if (on && !i.disabled) keys.add(key(i.value))
    if (!on) keys.delete(key(i.value))
  }
  emitChosen(keys)
}
</script>

<style scoped>
.acl { display: grid; gap: 6px; min-width: 0; }
.acl-filter { position: relative; }
.acl-filter-ic { position: absolute; top: 50%; left: 9px; width: 14px; height: 14px; color: var(--vm-ink-faint); transform: translateY(-50%); pointer-events: none; }
.acl-filter-in {
  width: 100%; min-height: 32px; padding: 6px 9px 6px 29px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 12.5px;
}
.acl-filter-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.acl-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 10px; }
.acl-count { font-size: 12px; color: var(--vm-ink-soft); }
.acl-acts { display: inline-flex; gap: 12px; }
.acl-link { padding: 0; border: 0; background: none; color: var(--vm-primary); font: inherit; font-size: 12px; text-decoration: underline; cursor: pointer; }
.acl-link:disabled { color: var(--vm-ink-faint); text-decoration: none; cursor: not-allowed; }
.acl-link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.acl-list {
  display: grid; gap: 1px; max-height: 280px; margin: 0; padding: 4px; overflow-y: auto; list-style: none;
  border: 1px solid var(--vm-line); border-radius: 8px; background: var(--vm-surface);
}
.acl-row { display: flex; align-items: flex-start; gap: 8px; min-height: 34px; padding: 6px 6px; border-radius: 6px; cursor: pointer; }
.acl-row:hover { background: var(--vm-surface-soft); }
.acl-row.is-off { cursor: not-allowed; opacity: .65; }
.acl-row.is-unknown { background: var(--vm-red-soft); }
.acl-box { flex: none; width: 15px; height: 15px; margin: 2px 0 0; accent-color: var(--vm-primary); cursor: inherit; }
.acl-box:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.acl-text { display: grid; gap: 1px; min-width: 0; }
.acl-label { font-size: 12.5px; color: var(--vm-ink); overflow-wrap: anywhere; }
.acl-hint { font-size: 11.5px; line-height: 1.45; color: var(--vm-ink-faint); overflow-wrap: anywhere; }
.is-unknown .acl-hint { color: var(--vm-red-ink); }
.acl-none { margin: 0; font-size: 12px; color: var(--vm-ink-soft); }
@media (pointer: coarse) { .acl-row, .acl-filter-in { min-height: 44px; } .acl-link { min-height: 44px; } }
</style>
