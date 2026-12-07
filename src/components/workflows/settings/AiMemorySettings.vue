<!--
  An AI Agent's Memory node (ADM-1471 part A, aiAttach.js). No Memory node = no memory.

    This run      the agent remembers its earlier calls in the same run (an Iterator's items, a step run again).
    Conversation  the agent remembers the last N turns of the conversation `key` names (a template such as
                  {{trigger.chat_id}}, or text), kept for this workflow in the run's workspace, never another's.

  Data: { mode: 'run' | 'conversation', key, turns } (turns 1 to 1000, 20 when unset).
-->
<template>
  <div class="am">
    <FieldShell :id="`${uid}-mode`" title="Remember" :help="mode === 'run' ? RUN_HELP : CONVERSATION_HELP">
      <select :id="`${uid}-mode`" class="am-in" name="memory-mode" :value="mode" :disabled="ro" :aria-describedby="`${uid}-mode-help`" @change="editor.set('mode', $event.target.value)">
        <option value="run">This run</option>
        <option value="conversation">Conversation</option>
      </select>
    </FieldShell>

    <template v-if="mode === 'conversation'">
      <FieldShell :id="`${uid}-key`" title="Conversation key" required :errors="keyErrors" :help="KEY_HELP">
        <WfVarField
          :id="`${uid}-key`" label="Conversation key" placeholder="{{trigger.chat_id}}" mono
          :describedby="describedBy(`${uid}-key`, { help: KEY_HELP, errors: keyErrors }) || ''"
          v-bind="editor.bindText('key')"
        />
      </FieldShell>
      <FieldShell :id="`${uid}-turns`" title="Turns to remember" :errors="turnsErrors" :help="TURNS_HELP">
        <NumberField
          :id="`${uid}-turns`" label="Turns to remember" :model-value="turnsValue" integer :min="1" :max="1000" placeholder="20"
          :describedby="describedBy(`${uid}-turns`, { help: TURNS_HELP, errors: turnsErrors }) || ''"
          @update:model-value="(v) => editor.set('turns', v ?? 20)"
        />
      </FieldShell>
    </template>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import WfVarField from '../WfVarField.vue'
import FieldShell, { describedBy } from './FieldShell.vue'
import NumberField from './NumberField.vue'
import { useNodeEditor } from './nodeEditor'

const RUN_HELP = 'The agent remembers its earlier calls in the same run, for example each item of an Iterator.'
const CONVERSATION_HELP = 'The agent remembers the last turns of a conversation across runs of this workflow, kept in this workspace.'
const TURNS_HELP = 'The last turns of the conversation the agent is given, from 1 to 1000.'
const KEY_HELP = 'Names the conversation: a value from the trigger or an earlier step, such as {{trigger.chat_id}}, or fixed text.'

const editor = useNodeEditor()
const uid = `am-${useId()}`
const ro = computed(() => editor.readOnly.value)
const mode = computed(() => (editor.data.value.mode === 'run' ? 'run' : 'conversation'))
const turnsValue = computed(() => {
  const n = editor.data.value.turns
  return n === undefined || n === null || n === '' ? 20 : n
})
const serverAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)
const keyErrors = computed(() => {
  const own = String(editor.data.value.key ?? '').trim() ? [] : ['Give the conversation a key, such as {{trigger.chat_id}}.']
  return [...new Set([...own, ...serverAt('data.key')])]
})
const turnsErrors = computed(() => {
  const n = Number(turnsValue.value)
  const own = Number.isInteger(n) && n >= 1 && n <= 1000 ? [] : ['Remember from 1 to 1000 turns.']
  return [...new Set([...own, ...serverAt('data.turns')])]
})
</script>

<style scoped>
.am { display: grid; gap: 14px; min-width: 0; }
.am-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.am-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
@media (pointer: coarse) { .am-in { min-height: 44px; } }
</style>
