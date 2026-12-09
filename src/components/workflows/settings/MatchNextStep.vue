<!--
  "Match the next step" on a Run agent step's output (ADM-1470, matchNextStep.js): shown when the step feeds a Tool
  step. One button per such step: it sets Output to Typed fields and fills the fields from the tool's inputs (name,
  type, required, allowed values). The fields the step had that the tool does not take are kept.
-->
<template>
  <div v-if="match.nextTools.value.length" class="mn">
    <button
      v-for="t in match.nextTools.value" :key="t.node.id" type="button" class="mn-btn"
      :disabled="editor.readOnly.value || busy" :aria-describedby="`${uid}-help`" @click="run(t)"
    >
      <Icon icon="lucide:wand-sparkles" aria-hidden="true" />Match the next step<span class="mn-tool" translate="no">{{ t.label }}</span>
    </button>
    <p :id="`${uid}-help`" class="mn-help">Sets Output to Typed fields with the inputs the next step's tool takes, so the agent answers with each one.</p>
    <p v-if="note" class="mn-note" :class="{ 'is-bad': bad }" :role="bad ? 'alert' : 'status'">{{ note }}</p>
  </div>
</template>

<script setup>
import { ref, useId } from 'vue'
import { Icon } from '@iconify/vue'
import { useNodeEditor } from './nodeEditor'
import { useMatchNextStep } from './matchNextStep'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const editor = useNodeEditor()
const match = useMatchNextStep(editor)
const uid = `mn-${useId()}`
const busy = ref(false)
const note = ref('')
const bad = ref(false)
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`

async function run(item) {
  if (busy.value || editor.readOnly.value) return
  busy.value = true
  try {
    const res = await match.apply(item)
    bad.value = !res.ok
    note.value = res.ok
      ? `Output is now Typed fields matching ${item.label}: ${count(res.added, 'field')} added${res.updated ? `, ${count(res.updated, 'field')} updated` : ''}.`
      : res.error
    editor.announce(note.value)
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.mn { display: grid; gap: 5px; min-width: 0; }
.mn-btn {
  justify-self: start; display: inline-flex; align-items: center; gap: 6px; max-width: 100%; min-height: 32px; padding: 5px 10px;
  border: 1px solid var(--vm-primary-line, var(--vm-line-2)); border-radius: 6px; background: var(--vm-primary-soft);
  color: var(--vm-link); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
}
.mn-btn:hover:not(:disabled) { border-color: var(--vm-primary); }
.mn-btn:disabled { opacity: .55; cursor: not-allowed; }
.mn-btn :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; }
.mn-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.mn-tool { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--vm-font-mono, ui-monospace, monospace); font-weight: 500; }
.mn-tool::before { content: '·'; margin-right: 6px; font-family: inherit; }
.mn-help, .mn-note { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.mn-note { color: var(--vm-ink-soft); }
.mn-note.is-bad { color: var(--vm-red-ink); }
@media (pointer: coarse) { .mn-btn { min-height: 44px; } }
</style>
