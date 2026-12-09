<!--
  "Allowed values" of one Agent step output field (ADM-1470): the values the agent's answer may give for it
  (output_schema[i].enum). The run checks the answer against them and sends it back to the agent when it gives another.
  Drawn inside the field's row: a small button that opens one text box under the row ("a, b, c"). A number field's values
  are saved as numbers. Empty removes the list.

    <OutputFieldEnum :index="i" />
-->
<template>
  <button
    type="button" class="oe-btn" :class="{ 'is-set': values.length }" :aria-expanded="open ? 'true' : 'false'" :aria-controls="boxId"
    :aria-label="`Allowed values of field ${index + 1}${values.length ? `: ${values.length} set` : ''}`"
    :title="values.length ? `Allowed values: ${values.join(', ')}` : 'Allowed values'" @click="open = !open"
  >
    <Icon icon="lucide:list-checks" aria-hidden="true" /><span v-if="values.length" class="oe-count">{{ values.length }}</span>
  </button>
  <div v-if="open" :id="boxId" class="oe-box">
    <label class="oe-label" :for="`${boxId}-in`">Allowed values of {{ field.name || `field ${index + 1}` }}</label>
    <input
      :id="`${boxId}-in`" class="oe-in" type="text" name="allowed-values" :value="text" placeholder="draft, published…" autocomplete="off" spellcheck="false"
      :disabled="editor.readOnly.value" :aria-describedby="`${boxId}-help`" @change="write($event.target.value)"
    >
    <p :id="`${boxId}-help`" class="oe-help">Separate the values with commas. Empty: any value. The agent must answer with one of them.</p>
  </div>
</template>

<script setup>
import { computed, ref, useId } from 'vue'
import { Icon } from '@iconify/vue'
import { useNodeEditor } from './nodeEditor'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({ index: { type: Number, required: true } })
const editor = useNodeEditor()
const boxId = `oe-${useId()}`
const open = ref(false)
const schema = computed(() => (Array.isArray(editor.data.value.output_schema) ? editor.data.value.output_schema : []))
const field = computed(() => schema.value[props.index] || {})
const values = computed(() => (Array.isArray(field.value.enum) ? field.value.enum : []))
const text = computed(() => values.value.map(String).join(', '))

/** "a, b" -> ['a', 'b'] (numbers for a number field); empty removes the list. */
function write(input) {
  const parts = [...new Set(String(input ?? '').split(',').map((x) => x.trim()).filter(Boolean))]
  const number = field.value.type === 'number'
  const list = number ? parts.map(Number).filter((n) => Number.isFinite(n)) : parts
  const next = schema.value.map((f, i) => {
    if (i !== props.index) return f
    const { enum: _old, ...rest } = f
    return list.length ? { ...rest, enum: list } : rest
  })
  editor.set('output_schema', next)
}
</script>

<style scoped>
.oe-btn {
  position: relative; display: grid; place-items: center; flex: none; width: 32px; height: 32px; border: 1px solid transparent;
  border-radius: 6px; background: none; color: var(--vm-ink-faint); cursor: pointer;
}
.oe-btn:hover, .oe-btn[aria-expanded="true"] { color: var(--vm-link); background: var(--vm-primary-soft); }
.oe-btn.is-set { color: var(--vm-link); }
.oe-btn :deep(svg) { width: 14px; height: 14px; }
.oe-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.oe-count {
  position: absolute; top: 1px; right: 1px; min-width: 14px; padding: 0 3px; border-radius: 999px; background: var(--vm-primary);
  color: var(--vm-surface); font-size: 9.5px; font-weight: 700; line-height: 14px;
}
.oe-box { display: grid; gap: 4px; flex-basis: 100%; padding: 0 0 4px; }
.oe-label { font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.oe-in {
  width: 100%; min-height: 32px; padding: 6px 8px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 12.5px;
}
.oe-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.oe-help { margin: 0; font-size: 12px; color: var(--vm-ink-faint); }
@media (pointer: coarse) { .oe-btn { width: 44px; height: 44px; } .oe-in { min-height: 44px; } }
</style>
