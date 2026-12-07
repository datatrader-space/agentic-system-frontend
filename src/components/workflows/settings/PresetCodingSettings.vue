<!--
  The Coding agent step's own fields (ADM-1471 part B): the Let's Code project it works in (the Code workspace field of
  ADM-1466, required here), and whether the step opens a pull request after the agent's change, on which new branch.
  Data, exactly: { code_workspace: <project id>, pull_request: true | false, branch: '<name>' | '' }. The server commits,
  pushes and opens the pull request with the project's own Source control rules, as the person.
-->
<template>
  <div class="pcs">
    <CodeWorkspaceField title="Project" required :hint="PROJECT_HINT" />

    <label class="pcs-switch">
      <input
        type="checkbox" role="switch" :checked="!!data.pull_request" :aria-describedby="`${uid}-pr-help`"
        @change="editor.set('pull_request', $event.target.checked, 'Open a pull request')"
      >
      <span><strong>Open a pull request</strong></span>
    </label>
    <p :id="`${uid}-pr-help`" class="pcs-help">
      {{ data.pull_request
        ? 'After the agent finishes, the step commits its changes on the branch below, pushes it and opens a pull request. The person running the workflow needs GitHub connected.'
        : 'Off: the changes wait in the project\'s Source control for you to review, commit and push.' }}
    </p>

    <FieldShell v-if="data.pull_request" :id="`${uid}-branch`" title="Branch name" :help="BRANCH_HELP" :errors="branchErrors">
      <input
        :id="`${uid}-branch`" class="pcs-in" type="text" autocomplete="off" spellcheck="false" translate="no"
        placeholder="fix/login-bug" :value="data.branch || ''" :aria-describedby="`${uid}-branch-help`"
        @input="editor.set('branch', $event.target.value, 'Branch name')"
      >
    </FieldShell>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import CodeWorkspaceField from './CodeWorkspaceField.vue'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'

const PROJECT_HINT = "The Let's Code project the agent changes, with its code tools, in the project's sandbox."
const BRANCH_HELP = 'A new branch. Leave it empty for a new branch on each run (aadml/run-…).'
// Git's own rules for a branch name, as the server checks them (source_control.BRANCH_NAME).
const BRANCH_NAME = /^(?!\/)(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9._/-]{1,100}(?<!\/)(?<!\.lock)$/

const editor = useNodeEditor()
const uid = `pcs-${useId()}`
const data = computed(() => editor.data.value)
const branchErrors = computed(() => {
  const found = (editor.issuesAt?.('data.branch') || []).map((i) => i.message)
  const b = String(data.value.branch || '').trim()
  return b && !BRANCH_NAME.test(b) && !found.length ? ['That branch name cannot be used.'] : found
})
</script>

<style scoped>
.pcs { display: grid; gap: 10px; }
.pcs-switch { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; font-size: 13px; color: var(--vm-ink); cursor: pointer; }
.pcs-switch input { accent-color: var(--vm-primary); width: 16px; height: 16px; }
.pcs-switch input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.pcs-help { margin: -4px 0 0; font-size: 12px; line-height: 1.45; color: var(--vm-ink-faint); }
.pcs-in {
  width: 100%; min-height: 34px; padding: 6px 8px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
  font-family: var(--vm-font-mono, ui-monospace, monospace);
}
.pcs-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
@media (pointer: coarse) { .pcs-in, .pcs-switch { min-height: 44px; } }
</style>
