<!--
  A Run agent step's Code workspace (ADM-1466, WORKFLOW_CODE_WORKSPACE_PLAN.md): one of the person's Let's Code projects,
  or None. With one, the step's agent works in that project's sandbox (the repository is there, with the code tools),
  the steps of a run that name the same project share its files, and what the agent changed waits in the project's
  Source control. Data, exactly: { code_workspace: <project id> | null }. The server checks the project when the
  workflow is saved and when the step runs.
-->
<template>
  <FieldShell :id="`${uid}-cw`" :title="title" :required="required" :help="help" :errors="errorsAt('data.code_workspace')">
    <select
      :id="`${uid}-cw`" class="cw-in" :value="current" :disabled="ro || foreign"
      :aria-describedby="`${uid}-cw-help`" @change="choose($event.target.value)"
    >
      <option value="">{{ list.loading ? 'Loading your projects…' : (required ? 'Choose a project' : 'None') }}</option>
      <option v-for="p in options" :key="p.id" :value="p.id" :disabled="p.disabled">{{ p.label }}</option>
    </select>
    <p v-if="foreign" class="cw-msg" role="status">{{ FOREIGN_TEXT }}</p>
    <p v-else-if="list.error" class="cw-msg cw-msg--err" role="alert">
      {{ list.error }} <button type="button" class="cw-link" @click="loadCodeProjects({ force: true })">Try again</button>
    </p>
  </FieldShell>
</template>

<script setup>
import { computed, onMounted, useId } from 'vue'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import { otherWorkspace } from './cameraLists'
import { codeProjectsState, loadCodeProjects, projectOptions } from './codeProjects'

// A Coding agent step (ADM-1471) uses the same field, required and titled Project.
const props = defineProps({
  title: { type: String, default: 'Code workspace' },
  required: { type: Boolean, default: false },
  hint: { type: String, default: "Optional: a Let's Code project the agent works in, with its code tools. Its changes wait in the project's Source control." },
})
const FOREIGN_TEXT = 'This workflow is in another workspace. Switch to that workspace to pick one of its projects.'

const editor = useNodeEditor()
const uid = `cw-${useId()}`
const ro = computed(() => editor.readOnly.value)
const foreign = computed(() => otherWorkspace(editor.doc.meta))
const list = computed(() => codeProjectsState())
const saved = computed(() => editor.data.value.code_workspace)
const current = computed(() => (saved.value === null || saved.value === undefined || saved.value === '' ? '' : String(saved.value)))
const projects = computed(() => (foreign.value ? [] : projectOptions(list.value.items)))
const options = computed(() => {
  const out = projects.value.map((p) => ({ id: p.id, label: p.ready ? p.name : `${p.name} (not ready yet)`, disabled: !p.ready && p.id !== current.value }))
  // A saved project that is no longer listed stays shown, marked, so it can be changed; the server refuses it.
  if (current.value && !out.some((p) => p.id === current.value)) out.push({ id: current.value, label: 'A project not found in your projects'
, disabled: false })
  return out
})
const help = computed(() => (list.value.items && !projects.value.length && !foreign.value
  ? "You have no Let's Code project yet. Clone or start one in Let's Code to give this step a repository."
  : props.hint))
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)

function choose(value) { editor.set('code_workspace', value === '' ? null : String(value)) }   // the project's UUID (ADM-1452)

onMounted(() => { if (!foreign.value) loadCodeProjects() })
</script>

<style scoped>
.cw-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.cw-in:focus-visible, .cw-link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.cw-msg { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-soft); }
.cw-msg--err { color: var(--vm-red-ink); }
.cw-link { padding: 0; border: 0; background: none; color: var(--vm-link); font: inherit; text-decoration: underline; cursor: pointer; }
@media (pointer: coarse) { .cw-in { min-height: 44px; } }
</style>
