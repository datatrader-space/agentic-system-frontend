<!--
  The Training Data agent step's own fields (ADM-1471 part B): the Training Data project it works in (a project of the
  page's active workspace the person has a role in) and, optionally, one of its dataset versions.
  Data, exactly: { training_project: <project id>, dataset: '<version name>' | null }. The server checks both again
  when the workflow is saved and when the step runs: a project of another workspace or person is refused.
-->
<template>
  <div class="pts">
    <FieldShell :id="`${uid}-project`" title="Project" required :help="projectHelp" :errors="errorsAt('data.training_project')">
      <select
        :id="`${uid}-project`" class="pts-in" :value="projectId" :disabled="foreign"
        :aria-describedby="`${uid}-project-help`" @change="chooseProject($event.target.value)"
      >
        <option value="">{{ projects.loading ? 'Loading your projects…' : 'Choose a project' }}</option>
        <option v-for="p in projectOptions" :key="p.id" :value="p.id">{{ p.label }}</option>
      </select>
      <p v-if="projects.error" class="pts-msg pts-msg--err" role="alert">
        {{ projects.error }} <button type="button" class="pts-link" @click="loadTrainingProjects({ force: true })">Try again</button>
      </p>
    </FieldShell>

    <FieldShell :id="`${uid}-dataset`" title="Dataset version" :help="DATASET_HELP" :errors="errorsAt('data.dataset')">
      <select
        :id="`${uid}-dataset`" class="pts-in" :value="data.dataset || ''" :disabled="foreign || !projectId"
        :aria-describedby="`${uid}-dataset-help`" @change="editor.set('dataset', $event.target.value || null, 'Dataset version')"
      >
        <option value="">{{ versions.loading ? 'Loading dataset versions…' : 'None' }}</option>
        <option v-for="v in versionOptions" :key="v.name" :value="v.name">{{ v.label }}</option>
      </select>
      <p v-if="versions.error" class="pts-msg pts-msg--err" role="alert">
        {{ versions.error }} <button type="button" class="pts-link" @click="loadDatasetVersions(projectId, { force: true })">Try again</button>
      </p>
    </FieldShell>
  </div>
</template>

<script setup>
import { computed, onMounted, useId, watch } from 'vue'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import { otherWorkspace } from './cameraLists'
import { datasetVersionsState, loadDatasetVersions, loadTrainingProjects, trainingProjectsState } from './presetLists'

const DATASET_HELP = 'Optional: a frozen dataset version of the project for the agent to use, for example to train on it.'
const NOT_LOADED = { loading: false, error: '', items: null }

const editor = useNodeEditor()
const uid = `pts-${useId()}`
const data = computed(() => editor.data.value)
const foreign = computed(() => otherWorkspace(editor.doc.meta))
const projects = computed(() => trainingProjectsState())
const projectId = computed(() => (data.value.training_project === null || data.value.training_project === undefined ? '' : String(data.value.training_project)))
const projectOptions = computed(() => {
  const out = (foreign.value ? [] : projects.value.items || []).map((p) => ({
    id: String(p.id), label: p.task_label ? `${p.name} · ${p.task_label}` : p.name,
  }))
  // A saved project that is no longer listed stays shown, marked, so it can be changed; the server refuses it.
  if (projectId.value && !out.some((p) => p.id === projectId.value)) out.push({ id: projectId.value, label: 'A project not found in this workspace' })

  return out
})
const projectHelp = computed(() => {
  if (foreign.value) return 'This workflow is in another workspace. Switch to that workspace to pick one of its projects.'
  if (projects.value.items && !projects.value.items.length) return 'No Training Data project here yet. Make one in Training Data first.'
  return 'A project of this workspace you have a role in. The agent acts with your role in it.'
})
const versions = computed(() => (projectId.value ? datasetVersionsState(projectId.value) : NOT_LOADED))
const versionOptions = computed(() => {
  const out = (versions.value.items || []).map((v) => ({
    name: v.name, label: [v.title || v.name, v.kind_label, Number.isFinite(v.photos) ? `${v.photos} items` : ''].filter(Boolean).join(' · '),
  }))
  if (data.value.dataset && !out.some((v) => v.name === data.value.dataset)) out.push({ name: data.value.dataset, label: `${data.value.dataset} (not found in the project)` })
  return out
})
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)

function chooseProject(value) {
  editor.set('training_project', value === '' ? null : String(value), 'Project')   // the project's UUID (ADM-1452)

  editor.set('dataset', null, 'Dataset version')       // a dataset version belongs to one project
}
watch(projectId, (id) => { if (id && !foreign.value) loadDatasetVersions(id) }, { immediate: true })
onMounted(() => { if (!foreign.value) loadTrainingProjects() })
</script>

<style scoped>
.pts { display: grid; gap: 12px; }
.pts-in {
  width: 100%; min-height: 34px; padding: 6px 8px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.pts-in:focus-visible, .pts-link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.pts-msg { margin: 4px 0 0; font-size: 12px; line-height: 1.45; color: var(--vm-ink-soft); }
.pts-msg--err { color: var(--vm-red-ink); }
.pts-link { padding: 0; border: 0; background: none; color: var(--vm-link); font: inherit; text-decoration: underline; cursor: pointer; }
@media (pointer: coarse) { .pts-in { min-height: 44px; } }
</style>
