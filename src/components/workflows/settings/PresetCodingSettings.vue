<!--
  The Coding agent step's own fields (ADM-1471 part B): the Let's Code project it works in (the Code workspace field of
  ADM-1466, required here), and whether the step opens a pull request after the agent's change, on which new branch.
  Data, exactly: { code_workspace: <project id>, pull_request: true | false, branch: '<name or {{ }} template>' | '',
  code_access: 'full' | 'read_only' (ADM-1548, absent = full) }. The server commits,
  pushes and opens the pull request with the project's own Source control rules, as the person.

  ADM-1520 (Automius, backend plan §3 and §5): the project may also depend on the run: "By Jira project" maps a value
  (the Jira issue's project key) to a project, "Template" reads a {{ }} value (CodeWorkspaceMapping.vue, automius.js).
  "Preview" starts the app in the project's sandbox after the agent's turn and links it: data
  preview: { command, port, cwd } (absent = off); the output carries preview_url, preview_expires_at or preview_error.
-->
<template>
  <div class="pcs">
    <div class="pcs-modes" role="radiogroup" aria-label="How the project is chosen">
      <button
        v-for="m in WORKSPACE_MODES" :key="m.value" type="button" role="radio" class="pcs-mode"
        :aria-checked="mode === m.value ? 'true' : 'false'" :disabled="editor.readOnly.value" @click="setMode(m.value)"
      >{{ m.label }}</button>
    </div>
    <CodeWorkspaceField v-if="mode === 'project'" title="Project" required :hint="PROJECT_HINT" />
    <CodeWorkspaceMapping v-else :key="mode" :mode="mode" />
    <!-- ADM-1548: Full, or Read only (reads, searches, runs tests; never edits, commits or pushes) -->
    <CodeAccessField />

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
      <!-- ADM-1548: a template too ({{ }} values as pills), e.g. one branch per Jira issue -->
      <WfVarField
        :id="`${uid}-branch`" label="Branch name" mono placeholder="fix/login-bug" :describedby="`${uid}-branch-help`"
        :disabled="editor.readOnly.value" v-bind="editor.bindCustom('Branch name', () => data.branch, (v) => editor.set('branch', v, 'Branch name'))"
      />
    </FieldShell>

    <!-- ADM-1520: a preview link of the change (backend plan §5) -->
    <label class="pcs-switch">
      <input type="checkbox" role="switch" :checked="!!preview" :aria-describedby="`${uid}-pv-help`" @change="togglePreview($event.target.checked)">
      <span><strong>Start a preview</strong></span>
    </label>
    <p :id="`${uid}-pv-help`" class="pcs-help">
      {{ preview
        ? "After the agent's turn the app is started in the project's sandbox and linked for 1 hour: the step's output has preview_url. If it does not start, the step still succeeds and says why (preview_error)."
        : 'Off: no preview is started.' }}
    </p>
    <div v-if="preview" class="pcs-pv">
      <FieldShell :id="`${uid}-pv-cmd`" title="Start command" required :errors="previewErrors('command')">
        <input
          :id="`${uid}-pv-cmd`" class="pcs-in" type="text" name="preview-command" autocomplete="off" spellcheck="false" translate="no"
          placeholder="npm run dev…" :value="preview.command || ''" @input="setPreview({ command: $event.target.value })"
        >
      </FieldShell>
      <FieldShell :id="`${uid}-pv-port`" title="Port" required :errors="previewErrors('port')">
        <input
          :id="`${uid}-pv-port`" class="pcs-in" type="number" inputmode="numeric" name="preview-port" min="1" max="65535" autocomplete="off"
          placeholder="3000" :value="preview.port ?? ''" @input="setPreview({ port: portValue($event.target.value) })"
        >
      </FieldShell>
      <FieldShell :id="`${uid}-pv-cwd`" title="Folder" help="Optional: the app's folder in the repository. Empty: the repository's root." :errors="previewErrors('cwd')">
        <input
          :id="`${uid}-pv-cwd`" class="pcs-in" type="text" name="preview-cwd" autocomplete="off" spellcheck="false" translate="no"
          placeholder="apps/web…" :value="preview.cwd || ''" :aria-describedby="`${uid}-pv-cwd-help`" @input="setPreview({ cwd: $event.target.value })"
        >
      </FieldShell>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, useId, watch } from 'vue'
import CodeWorkspaceField from './CodeWorkspaceField.vue'
import CodeWorkspaceMapping from './CodeWorkspaceMapping.vue'
import CodeAccessField from './CodeAccessField.vue'
import WfVarField from '../WfVarField.vue'
import { DEFAULT_FROM, WORKSPACE_MODES, workspaceMode } from '../automius'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'

const PROJECT_HINT = "The Let's Code project the agent changes, with its code tools, in the project's sandbox."
const BRANCH_HELP = 'A new branch. It may use {{ }} values, for example automius/{{trigger.issue.key}}-{{trigger.issue.summary}}. Leave it empty for a new branch on each run (aadml/run-…).'
// Git's own rules for a branch name, as the server checks them (source_control.BRANCH_NAME).
const BRANCH_NAME = /^(?!\/)(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9._/-]{1,100}(?<!\/)(?<!\.lock)$/

const editor = useNodeEditor()
const uid = `pcs-${useId()}`
const data = computed(() => editor.data.value)

// How the project is chosen: read from the saved value, kept while a new template is still empty.
const mode = ref(workspaceMode(data.value.code_workspace))
watch(() => editor.node.value?.id, () => { mode.value = workspaceMode(data.value.code_workspace) })
function setMode(next) {
  if (next === mode.value || editor.readOnly.value) return
  const cur = data.value.code_workspace
  const id = workspaceMode(cur) === 'project' && cur ? String(cur) : null
  // One project carried into the mapping as its default, and back: a switch never loses the chosen project.
  if (next === 'mapping') editor.set('code_workspace', { from: DEFAULT_FROM, map: {}, default: id })
  else if (next === 'template') editor.set('code_workspace', '')
  else editor.set('code_workspace', workspaceMode(cur) === 'mapping' ? (cur.default || null) : null)
  mode.value = next
}
// The preview (plan §5): { command, port, cwd }, absent when off. Turning it on starts from the usual dev server.
const preview = computed(() => (data.value.preview && typeof data.value.preview === 'object' ? data.value.preview : null))
function togglePreview(on) { editor.set('preview', on ? { command: 'npm run dev', port: 3000, cwd: '' } : undefined) }
function setPreview(values) { editor.set('preview', { ...(preview.value || {}), ...values }) }
function portValue(raw) {
  const n = Number(raw)
  return raw === '' || !Number.isInteger(n) ? null : n
}
function previewErrors(key) {
  const found = (editor.issuesAt?.(`data.preview.${key}`) || []).map((i) => i.message)
  if (found.length || !preview.value) return found
  if (key === 'command' && !String(preview.value.command || '').trim()) return ['Write the command that starts the app.']
  if (key === 'port' && !(Number.isInteger(preview.value.port) && preview.value.port >= 1 && preview.value.port <= 65535)) return ['A port from 1 to 65535.']
  return []
}
const branchErrors = computed(() => {
  const found = (editor.issuesAt?.('data.branch') || []).map((i) => i.message)
  const b = String(data.value.branch || '').trim()
  // A template is checked by the server once its values are known, so only a plain name is checked here.
  return b && !b.includes('{{') && !BRANCH_NAME.test(b) && !found.length ? ['That branch name cannot be used.'] : found
})
</script>

<style scoped>
.pcs { display: grid; gap: 10px; }
.pcs-modes { display: inline-flex; justify-self: start; border: 1px solid var(--vm-line-2); border-radius: 6px; overflow: hidden; }
.pcs-mode {
  min-height: 32px; padding: 0 12px; border: 0; background: var(--vm-surface); color: var(--vm-ink-soft);
  font: inherit; font-size: 12.5px; cursor: pointer; transition: background-color .15s, color .15s;
}
.pcs-mode + .pcs-mode { border-left: 1px solid var(--vm-line-2); }
.pcs-mode[aria-checked="true"] { background: var(--vm-primary-soft); color: var(--vm-ink); font-weight: 600; }
.pcs-mode:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: -2px; }
@media (prefers-reduced-motion: reduce) { .pcs-mode { transition: none; } }
.pcs-switch { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; font-size: 13px; color: var(--vm-ink); cursor: pointer; }
.pcs-switch input { accent-color: var(--vm-primary); width: 16px; height: 16px; }
.pcs-switch input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.pcs-help { margin: -4px 0 0; font-size: 12px; line-height: 1.45; color: var(--vm-ink-faint); }
.pcs-in {
  width: 100%; min-height: 34px; padding: 6px 8px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
  font-family: var(--vm-font-mono, ui-monospace, monospace);
}
.pcs-pv { display: grid; grid-template-columns: minmax(0, 2fr) minmax(80px, 1fr); gap: 10px; }
.pcs-pv > :last-child { grid-column: 1 / -1; }
.pcs-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
@media (pointer: coarse) { .pcs-in, .pcs-switch, .pcs-mode { min-height: 44px; } }
</style>
