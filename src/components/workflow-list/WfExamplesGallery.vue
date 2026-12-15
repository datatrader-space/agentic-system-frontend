<!-- The camera examples gallery (ADM-1448 Phase 4, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §3.5, D3): the examples that
     replace the removed built-in templates. One component for both places that show it: the "Start from an example"
     dialog of the Workflows list (WfExamplesDialog.vue) and the Examples tab of the Templates page.
     The gallery lists them by group, each with the workflows it makes (trigger, name, steps in order) and what the
     person sets after copying; Preview shows one example's steps and the fields left empty on purpose; "Use this
     example" copies it as drafts into the ACTIVE workspace (the server's rule) and emits copied({example, workflows}),
     the frame workflow first (each row's `role`): the host opens it and says where the other is.
     `query` narrows the examples by every word (name, description, group, workflow names, steps); the preview's
     example is emitted as update:preview (null for the gallery), so a host can title itself.
     ADM-1553 G4: an example that asks `setup` values (a ticket example: the Jira project, the label, the Let's Code
     project) is set up first: "Set up" opens its preview with the form; with every field filled the copy also turns
     the workflows on ("Set up and turn on"), otherwise it makes drafts with what was given. The server checks every
     value; a refused one is shown under its field.
     Logic: workflowExamples.js. -->
<template>
  <div class="wfx">
    <p class="wfx-sr" role="status" aria-live="polite">{{ liveText }}</p>
    <p v-if="copyError" class="wfx-error" role="alert">{{ copyError }}</p>

    <!-- Preview of one example -->
    <div v-if="preview" class="wfx-preview">
      <button ref="backLink" type="button" class="wfx-link" @click="closePreview">
        <Icon icon="lucide:arrow-left" aria-hidden="true" /> All examples
      </button>
      <p v-if="preview.description" class="wfx-soft">{{ preview.description }}</p>
      <form v-if="fields.length" class="wfx-wf wfx-setup" aria-labelledby="wfx-setup-title" novalidate
        @submit.prevent="useExample(preview)">
        <h3 id="wfx-setup-title" class="wfx-wf__name">Set it up</h3>
        <div v-for="f in fields" :key="f.need" class="wfx-field">
          <label :for="`wfx-set-${f.need}`" class="wfx-field__label">{{ f.label }}</label>
          <select v-if="f.kind === 'code_project'" :id="`wfx-set-${f.need}`" v-model="values[f.need]" class="wfx-in"
            :aria-invalid="fieldErrors[f.need] ? 'true' : 'false'"
            :aria-describedby="`wfx-set-${f.need}-help${fieldErrors[f.need] ? ` wfx-set-${f.need}-err` : ''}`">
            <option value="">{{ projects.loading ? 'Loading your projects…' : 'Choose a project' }}</option>
            <option v-for="p in projectChoices" :key="p.id" :value="p.id" :disabled="p.disabled">{{ p.label }}</option>
          </select>
          <input v-else :id="`wfx-set-${f.need}`" v-model="values[f.need]" class="wfx-in" type="text"
            :name="f.need" autocomplete="off" spellcheck="false" :placeholder="f.placeholder ? `e.g. ${f.placeholder}…` : ''"
            :aria-invalid="fieldErrors[f.need] ? 'true' : 'false'"
            :aria-describedby="`wfx-set-${f.need}-help${fieldErrors[f.need] ? ` wfx-set-${f.need}-err` : ''}`">
          <p :id="`wfx-set-${f.need}-help`" class="wfx-soft wfx-field__help">{{ f.help }}</p>
          <p v-if="f.kind === 'code_project' && Array.isArray(projects.items) && !projects.items.length" class="wfx-field__err" role="status">
            You have no Let's Code project in this workspace. Clone your GitHub repository in Let's Code first.
          </p>
          <p v-if="f.kind === 'code_project' && projects.error" class="wfx-field__err" role="alert">
            {{ projects.error }} <button type="button" class="wfx-link" @click="loadCodeProjects({ force: true })">Try again</button>
          </p>
          <p v-if="fieldErrors[f.need]" :id="`wfx-set-${f.need}-err`" class="wfx-field__err" role="alert">{{ fieldErrors[f.need] }}</p>
        </div>
        <p class="wfx-soft">{{ complete
          ? 'Every field is set: the workflows are made and turned on.'
          : 'Leave a field empty to make drafts you finish in the builder.' }}</p>
      </form>
      <p v-if="detailLoading" class="wfx-state">Loading the example…</p>
      <div v-else-if="detailError" class="wfx-state" role="alert">
        <p>{{ detailError }}</p>
        <button type="button" class="wfx-btn" @click="loadDetail(preview)">Try again</button>
      </div>
      <template v-else-if="detail">
        <section v-for="(wf, wi) in detail.workflows" :key="wi" class="wfx-wf" :aria-labelledby="`wfx-pv-${wi}`">
          <h3 :id="`wfx-pv-${wi}`" class="wfx-wf__name">
            <span class="wfx-role">{{ roleLabel(wf.role) }}</span> {{ wf.name }}
          </h3>
          <p v-if="wf.description" class="wfx-soft">{{ wf.description }}</p>
          <ol class="wfx-pv-steps" :aria-label="`Steps of ${wf.name}`">
            <li v-for="s in stepsOf(wf, wi)" :key="s.id" class="wfx-pv-step">
              <Icon :icon="iconOf(s.type)" aria-hidden="true" class="wfx-pv-step__icon" />
              <span class="wfx-pv-step__label">{{ s.label }}</span>
              <span v-if="s.toSet" class="wfx-chip wfx-chip--wait">Set after copying</span>
            </li>
          </ol>
          <template v-if="toSetOf(wf, wi).length">
            <h4 class="wfx-h4">What to set after you copy it</h4>
            <ul class="wfx-toset">
              <li v-for="r in toSetOf(wf, wi)" :key="r.key">
                <strong>{{ r.step }}</strong>, {{ r.field }}<template v-if="r.text">: {{ r.text }}</template>
              </li>
            </ul>
          </template>
        </section>
        <section v-if="requiresList(detail.requires).length" class="wfx-wf" aria-labelledby="wfx-pv-req">
          <h3 id="wfx-pv-req" class="wfx-wf__name">Before it runs</h3>
          <ul class="wfx-req">
            <li v-for="r in requiresList(detail.requires)" :key="r.need">
              <Icon icon="lucide:square-check" aria-hidden="true" class="wfx-req__icon" /> <span>{{ r.text }}</span>
            </li>
          </ul>
        </section>
      </template>
      <div class="wfx-preview__foot">
        <button type="button" class="wfx-btn" @click="closePreview">Back</button>
        <button type="button" class="wfx-btn wfx-btn--primary" :disabled="isBusy" @click="useExample(preview)">
          {{ previewAction }}
        </button>
      </div>
    </div>

    <!-- The gallery -->
    <div v-else>
      <p v-if="loading" class="wfx-state">Loading examples…</p>
      <div v-else-if="loadError" class="wfx-state" role="alert">
        <p>{{ loadError }}</p>
        <button type="button" class="wfx-btn" @click="loadCatalog">Try again</button>
      </div>
      <p v-else-if="loaded && !examples.length" class="wfx-state">No examples are available yet.</p>
      <div v-else-if="loaded && !groups.length" class="wfx-state" role="status">
        <p>No example matches “{{ query.trim() }}”.</p>
        <button type="button" class="wfx-btn" @click="emit('clear-query')">Clear the search</button>
      </div>
      <section v-for="g in groups" :key="g.group" class="wfx-group" :aria-labelledby="groupId(g.group)">
        <h3 :id="groupId(g.group)" class="wfx-group__title">{{ g.group }}</h3>
        <ul class="wfx-grid" role="list">
          <li v-for="ex in g.examples" :key="ex.key" class="wfx-card" :aria-busy="copyingKey === ex.key ? 'true' : 'false'">
            <h4 class="wfx-card__name">{{ ex.name }}</h4>
            <p v-if="ex.description" class="wfx-soft wfx-card__desc">{{ ex.description }}</p>
            <p class="wfx-card__makes">Makes {{ (ex.workflows || []).length }} workflow{{ (ex.workflows || []).length === 1 ? '' : 's' }}:</p>
            <ul class="wfx-wfs">
              <li v-for="(wf, wi) in ex.workflows || []" :key="wi" class="wfx-wfs__row">
                <span class="wfx-role">{{ roleLabel(wf.role) }}</span>
                <span class="wfx-wfs__name">{{ wf.name }}</span>
                <ol class="wfx-steps" :aria-label="`Steps of ${wf.name}`">
                  <li v-for="(s, si) in wf.steps || []" :key="si">{{ s }}</li>
                </ol>
              </li>
            </ul>
            <div v-if="requiresList(ex.requires).length" class="wfx-card__req">
              <p class="wfx-card__makes">You set after copying:</p>
              <ul class="wfx-req">
                <li v-for="r in requiresList(ex.requires)" :key="r.need">
                  <Icon icon="lucide:square-check" aria-hidden="true" class="wfx-req__icon" /> <span>{{ r.text }}</span>
                </li>
              </ul>
            </div>
            <p v-else class="wfx-card__makes wfx-card__ready">Nothing to set: it runs as it is.</p>
            <div class="wfx-card__foot">
              <button type="button" class="wfx-btn" :aria-label="`Preview ${ex.name}`" @click="openPreview(ex)">
                <Icon icon="lucide:eye" aria-hidden="true" /> Preview
              </button>
              <button v-if="setupFields(ex).length" type="button" class="wfx-btn wfx-btn--primary" :disabled="isBusy"
                :aria-label="`Set up the example ${ex.name}`" @click="openPreview(ex)">
                Set up…
              </button>
              <button v-else type="button" class="wfx-btn wfx-btn--primary" :disabled="isBusy" :aria-label="`Use the example ${ex.name}`"
                @click="useExample(ex)">
                {{ copyingKey === ex.key ? 'Copying…' : 'Use this example' }}
              </button>
            </div>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, nextTick, onMounted } from 'vue'
import { Icon } from '@iconify/vue'
import api from '../../services/api'
import { loadStepRegistry } from '../../config/wfStepRegistry'
import { wfDef, wfIcon } from '../../config/wfNodeDefinitions'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)
import { codeProjectsState, loadCodeProjects, projectOptions } from '../workflows/settings/codeProjects'
import {
  copyErrorText, filterExamples, frameFirst, groupExamples, loadErrorText, previewSteps, requiresList, roleLabel,
  setupComplete, setupErrorField, setupFields, setupPayload, setupProjectChoice, setupStart, toSetRows,
} from './workflowExamples'

const props = defineProps({
  // The host is making a workflow some other way (New, Import, Duplicate): no copy starts meanwhile.
  busy: { type: Boolean, default: false },
  // The host's search box, if it has one.
  query: { type: String, default: '' },
})
const emit = defineEmits(['copied', 'update:preview', 'clear-query'])

const examples = ref([])
const loading = ref(false)
const loaded = ref(false)
const loadError = ref('')
const groups = computed(() => groupExamples(filterExamples(examples.value, props.query)))

const preview = ref(null)          // the catalog row being previewed
const detail = ref(null)           // its full example (graphs and to_set)
const detailLoading = ref(false)
const detailError = ref('')
const registryTick = ref(0)        // bumped once the step registry is read, so labels and field titles refresh

const copyingKey = ref('')
const copyError = ref('')
const isBusy = computed(() => !!copyingKey.value || props.busy)

// The setup form of the previewed example (ADM-1553 G4).
const fields = computed(() => setupFields(preview.value))
const values = reactive({})
const fieldErrors = reactive({})
const complete = computed(() => setupComplete(fields.value, values))
const projects = computed(() => codeProjectsState())
const projectChoices = computed(() => projectOptions(projects.value.items).map(setupProjectChoice))
const previewAction = computed(() => {
  if (copyingKey.value === preview.value?.key) return fields.value.length ? 'Setting up…' : 'Copying…'
  if (!fields.value.length) return 'Use this example'
  return complete.value ? 'Set up and turn on' : 'Make drafts'
})
function resetSetup(ex) {
  for (const k of Object.keys(values)) delete values[k]
  for (const k of Object.keys(fieldErrors)) delete fieldErrors[k]
  const asked = setupFields(ex)
  Object.assign(values, setupStart(asked))
  if (asked.some((f) => f.kind === 'code_project')) loadCodeProjects({ force: true }).catch(() => {})
}

const liveText = computed(() => {
  if (copyingKey.value) return 'Copying the example…'
  if (loading.value) return 'Loading examples…'
  if (detailLoading.value) return 'Loading the example…'
  if (loaded.value && !preview.value) {
    const n = groups.value.reduce((sum, g) => sum + g.examples.length, 0)
    return `${n} example${n === 1 ? '' : 's'}`
  }
  return ''
})

const groupId = (g) => `wfx-g-${String(g).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

async function loadCatalog() {
  if (loading.value) return
  loading.value = true
  loadError.value = ''
  try {
    const { data } = await api.getWorkflowExamples()
    examples.value = Array.isArray(data?.examples) ? data.examples : []
    loaded.value = true
  } catch (e) {
    loadError.value = loadErrorText(e, 'The examples')
  } finally {
    loading.value = false
  }
}
onMounted(loadCatalog)

// The step names and field titles come from the step registry, the builder's own; until it is read (or if it cannot
// be), the catalog's step labels stand in, and a field is named from its key.
const stepDef = (type) => { void registryTick.value; return wfDef(type) }
const iconOf = (type) => { void registryTick.value; return wfIcon(type) }
const catalogStepsOf = (wi) => preview.value?.workflows?.[wi]?.steps || []
const stepsOf = (wf, wi) => previewSteps(wf, { stepDef, catalogSteps: catalogStepsOf(wi) })
const toSetOf = (wf, wi) => toSetRows(wf, detail.value?.requires, { stepDef, catalogSteps: catalogStepsOf(wi) })

async function loadDetail(ex) {
  detailLoading.value = true
  detailError.value = ''
  detail.value = null
  loadStepRegistry().then(() => { registryTick.value += 1 }).catch(() => {})
  try {
    const { data } = await api.getWorkflowExample(ex.key)
    if (preview.value?.key !== ex.key) return
    detail.value = data?.example || null
    if (!detail.value) detailError.value = 'The server sent no example.'
  } catch (e) {
    if (preview.value?.key === ex.key) detailError.value = loadErrorText(e, 'This example')
  } finally {
    if (preview.value?.key === ex.key) detailLoading.value = false
  }
}

// The Preview button that was pressed is gone with the gallery: keyboard focus moves to "All examples", not the page.
const backLink = ref(null)
function openPreview(ex) {
  copyError.value = ''
  resetSetup(ex)
  preview.value = ex
  emit('update:preview', ex)
  loadDetail(ex)
  nextTick(() => backLink.value?.focus())
}
function closePreview() {
  preview.value = null
  detail.value = null
  detailError.value = ''
  detailLoading.value = false
  copyError.value = ''
  emit('update:preview', null)
}

async function useExample(ex) {
  if (isBusy.value || !ex?.key) return
  copyingKey.value = ex.key
  copyError.value = ''
  for (const k of Object.keys(fieldErrors)) delete fieldErrors[k]
  const asked = preview.value?.key === ex.key ? fields.value : []
  try {
    const { data } = await api.copyWorkflowExample(ex.key, setupPayload(asked, values))
    const workflows = frameFirst(data?.workflows)
    if (!workflows.length) {
      copyError.value = 'The server made no workflow from this example.'
      return
    }
    emit('copied', { example: ex, workflows, requires: data?.requires || ex.requires || {},
      published: data?.published === true, publishErrors: Array.isArray(data?.publish_errors) ? data.publish_errors : [] })
  } catch (e) {
    const field = setupErrorField(e)
    if (field && asked.some((f) => f.need === field)) {
      fieldErrors[field] = copyErrorText(e)
      nextTick(() => document.getElementById(`wfx-set-${field}`)?.focus())
    } else {
      copyError.value = copyErrorText(e)
    }
  } finally {
    copyingKey.value = ''
  }
}
</script>

<style scoped>
.wfx-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
.wfx-soft { font-size: 12px; line-height: 1.5; color: var(--vm-ink-soft); }
.wfx-state { padding: 24px 0; text-align: center; font-size: 13px; color: var(--vm-ink-soft); }
.wfx-state .wfx-btn { margin-top: 10px; }
.wfx-error {
  margin: 0 0 12px; padding: 10px 12px; border-radius: 8px;
  background: var(--vm-red-soft); color: var(--vm-red-ink); font-size: 12px; font-weight: 600; line-height: 1.5;
}
.wfx-group + .wfx-group { margin-top: 18px; }
.wfx-group__title { margin: 0 0 8px; font-size: 13px; font-weight: 850; color: var(--vm-ink); }
.wfx-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; margin: 0; padding: 0; list-style: none; }
@media (min-width: 720px) { .wfx-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.wfx-card {
  display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 14px;
  border: 1px solid var(--vm-border); border-radius: 10px; background: var(--vm-surface);
}
.wfx-card__name { margin: 0; font-size: 14px; font-weight: 700; color: var(--vm-ink); overflow-wrap: anywhere; }
.wfx-card__desc { margin: 0; }
.wfx-card__makes { margin: 4px 0 0; font-size: 11px; font-weight: 700; color: var(--vm-ink-faint); }
.wfx-card__ready { font-weight: 600; }
.wfx-card__foot { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; margin-top: auto; padding-top: 8px; }
.wfx-wfs { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.wfx-wfs__row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 6px; min-width: 0; font-size: 12px; }
.wfx-wfs__name { font-weight: 700; color: var(--vm-ink); overflow-wrap: anywhere; }
.wfx-role {
  display: inline-block; flex-shrink: 0; padding: 2px 6px; border-radius: 6px;
  background: var(--vm-primary-soft); color: var(--vm-link); font-size: 10px; font-weight: 700;
}
/* The steps in order, each named; the arrow between them is drawn, not read. */
.wfx-steps { display: flex; flex-wrap: wrap; gap: 2px 0; width: 100%; margin: 0; padding: 0; list-style: none; font-size: 11px; color: var(--vm-ink-soft); }
.wfx-steps li + li::before { content: '→'; content: '→' / ''; margin: 0 5px; color: var(--vm-ink-faint); }
.wfx-req { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; font-size: 12px; color: var(--vm-ink); }
.wfx-req li { display: flex; align-items: flex-start; gap: 6px; line-height: 1.45; }
.wfx-req__icon { flex-shrink: 0; width: 14px; height: 14px; margin-top: 2px; color: var(--vm-ink-faint); }

.wfx-preview { display: flex; flex-direction: column; gap: 10px; }
.wfx-preview__foot { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; padding-top: 4px; }
.wfx-wf { padding: 12px 14px; border: 1px solid var(--vm-border); border-radius: 10px; background: var(--vm-surface); }
.wfx-wf__name { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0 0 6px; font-size: 14px; font-weight: 700; color: var(--vm-ink); }
.wfx-h4 { margin: 12px 0 6px; font-size: 12px; font-weight: 850; color: var(--vm-ink); }
.wfx-pv-steps { display: flex; flex-direction: column; gap: 4px; margin: 8px 0 0; padding: 0; list-style: none; counter-reset: wfx-step; }
.wfx-pv-step {
  display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 10px; border-radius: 8px;
  background: var(--vm-surface-soft); font-size: 12px; color: var(--vm-ink); counter-increment: wfx-step;
}
.wfx-pv-step::before { content: counter(wfx-step); min-width: 14px; font-size: 11px; font-weight: 700; color: var(--vm-ink-faint); font-variant-numeric: tabular-nums; }
.wfx-pv-step__icon { flex-shrink: 0; width: 14px; height: 14px; color: var(--vm-link); }
.wfx-pv-step__label { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.wfx-setup { display: flex; flex-direction: column; gap: 10px; }
.wfx-setup .wfx-wf__name { margin: 0; }
.wfx-field { display: flex; flex-direction: column; gap: 4px; }
.wfx-field__label { font-size: 12px; font-weight: 700; color: var(--vm-ink); }
.wfx-field__help { margin: 0; }
.wfx-field__err { margin: 0; font-size: 12px; font-weight: 600; color: var(--vm-red-ink); }
.wfx-in {
  height: 36px; padding: 0 10px; border: 1px solid var(--vm-line-2); border-radius: 8px;
  background: var(--vm-surface); color: var(--vm-ink); font-size: 13px;
}
.wfx-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wfx-in[aria-invalid='true'] { border-color: var(--vm-red-ink); }
.wfx-toset { display: flex; flex-direction: column; gap: 4px; margin: 0; padding-left: 18px; font-size: 12px; line-height: 1.5; color: var(--vm-ink); }
.wfx-chip { flex-shrink: 0; font-size: 10px; font-weight: 600; border-radius: 6px; padding: 3px 7px; }
.wfx-chip--wait { background: var(--vm-amber-soft); color: var(--vm-amber-ink); }

.wfx-btn {
  display: inline-flex; align-items: center; gap: 6px; height: 36px; padding: 0 12px;
  border: 1px solid var(--vm-line-2); border-radius: 8px; background: var(--vm-surface);
  color: var(--vm-ink-soft); font-size: 12px; font-weight: 850; cursor: pointer;
  transition: background-color .15s var(--vm-ease2), color .15s var(--vm-ease2);
}
.wfx-btn:hover:not(:disabled) { background: var(--vm-surface-soft); color: var(--vm-ink); }
.wfx-btn:disabled { opacity: .6; cursor: not-allowed; }
.wfx-btn:focus-visible, .wfx-link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.wfx-btn--primary { border-color: transparent; background: var(--vm-primary); color: #fff; }
.wfx-btn--primary:hover:not(:disabled) { background: var(--vm-primary-d); color: #fff; }
.wfx-btn :deep(svg) { width: 14px; height: 14px; }
.wfx-link {
  display: inline-flex; align-items: center; gap: 4px; align-self: flex-start; min-height: 32px; padding: 0 6px;
  border: none; border-radius: 6px; background: none; color: var(--vm-link); font-size: 12px; font-weight: 700; cursor: pointer;
}
.wfx-link:hover { background: var(--vm-primary-soft); }
@media (hover: none), (pointer: coarse) {
  .wfx-btn, .wfx-link, .wfx-in { min-height: 44px; height: auto; }
}
@media (prefers-reduced-motion: reduce) {
  .wfx-btn { transition: none; }
}
</style>
