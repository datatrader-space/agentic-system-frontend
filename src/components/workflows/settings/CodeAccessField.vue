<!--
  What an agent step may do in its Let's Code project (ADM-1548, AUTOMIUS_PARALLEL_LANES_PLAN.md): Full, or Read only
  (it reads, searches and runs tests, never edits, commits or pushes; a QA step that checks the Coding step's work).
  Data, exactly: { code_access: 'full' | 'read_only' } (absent = full). The server enforces it on every code tool call;
  this field only chooses it. Used by the Coding agent step and by a Run agent step with a Code workspace.
-->
<template>
  <FieldShell :id="`${uid}-ca`" title="Code access" :help="help" :errors="errorsAt('data.code_access')">
    <select
      :id="`${uid}-ca`" class="ca-in" name="code-access" :value="current" :disabled="editor.readOnly.value"
      :aria-describedby="`${uid}-ca-help`" @change="editor.set('code_access', $event.target.value, 'Code access')"
    >
      <option v-for="o in CODE_ACCESS" :key="o.value" :value="o.value">{{ o.label }}</option>
    </select>
  </FieldShell>
</template>

<script setup>
import { computed, useId } from 'vue'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'

const CODE_ACCESS = Object.freeze([
  { value: 'full', label: 'Full' },
  { value: 'read_only', label: 'Read only: reads, searches and runs tests, never edits, commits or pushes' },
])
const editor = useNodeEditor()
const uid = `ca-${useId()}`
const current = computed(() => (editor.data.value.code_access === 'read_only' ? 'read_only' : 'full'))
const help = computed(() => (current.value === 'read_only'
  ? 'The agent can look at the project and run its tests, but every edit, commit and push is refused.'
  : 'The agent can change the project\'s files.'))
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)
</script>

<style scoped>
.ca-in {
  width: 100%; min-height: 34px; padding: 6px 8px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.ca-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
@media (pointer: coarse) { .ca-in { min-height: 44px; } }
</style>
