<script setup>
// The Deployments page's "Batch Processing" tab: run one of a project's models over that project's own photos (all of
// them, or one dataset version), follow it while it runs, and download what it found in each photo.
// Backend: training_models_data/batch_api.py (workspace/batches/, .../<id>/cancel/, .../<id>/results/).
// The list is read when the tab opens, and again every 3 seconds while a batch is queued or running.
// A project's Deploy page shows it with ``projectRef``: that project's batches, and a start for that project only.
// "A workflow" (VISION_WORKFLOWS_PLAN.md 5.3): a published workflow that starts with "Each camera frame" answers each
// photo instead of a model (options.workflows lists the ones this person may run); it is sent without a model.
// "Evaluate a workflow" (ADM-1448 Phase 5, purpose ``evaluate``): a workflow over the labelled photos of a dataset
// version, measured when it ends; its row shows precision, recall and mAP@0.5 (BatchEvaluation). A workflow batch says
// what it costs before it starts (batchApi.estimate, the server's figures and words).
// A workflow's frame Inputs (ADM-1448 Phase 4) are fields of the dialog (FrameInputFields.vue) when its row lists them
// (`inputs`), sent as `inputs`; a row that does not list them is run with the server's defaults.
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { Activity, Ban, Check, Download, ExternalLink, Images, Info, Layers, LoaderCircle, Plus, RefreshCw } from 'lucide-vue-next';
import DeploymentHeader from './DeploymentHeader.vue';
import DeploymentMetrics from './DeploymentMetrics.vue';
import DeploymentToolbar from './DeploymentToolbar.vue';
import BatchEvaluation from './BatchEvaluation.vue';
import FrameInputFields from './FrameInputFields.vue';
import UiButton from './UiButton.vue';
import UiBadge from './UiBadge.vue';
import UiDialog from './UiDialog.vue';
import { timeAgo } from '../api/workspace.js';
import {
  batchApi, DEFAULT_LIMIT, photoChoices, sourceOf, photosText, limitProblem, startProblem, modelLabel, batchSummary,
  batchState, isActive, anyActive, progressParts, progressText, changeNotes, POLL_MS, batchesOfProject, batchProjectProblem,
  batchWorkflows, batchWhat, NO_BATCH_WORKFLOW, EVALUATE, evaluationChoices, NO_LABELLED_VERSION, estimateText, isEvaluation,
} from '../api/batch.js';
import { WORKFLOW_BUILDER_PATH } from '../api/streaming.js';
import { inputFormValues, inputsPayload } from '../../../src/utils/frameInputs.js';

// projectRef: the project whose Deploy page this is ('' on the workspace Deployments page).
const props = defineProps({ projectRef: { type: String, default: '' } });

const page = ref(null); const error = ref(''); const loading = ref(false);
const said = ref(''); const announce = ref('');
const batches = computed(() => batchesOfProject(page.value?.batches, props.projectRef));
const listQuery = ref(''); const listStatus = ref('');
const listStates = computed(() => [...new Map(batches.value.map(b => [b.state, { value: b.state, label: batchState(b)[1] }])).values()]);
const visibleBatches = computed(() => batches.value.filter(b => (!listStatus.value || b.state === listStatus.value) && [b.project.name, batchWhat(b)].join(' ').toLowerCase().includes(listQuery.value.trim().toLowerCase())));
const batchMetrics = computed(() => [
  { label: 'Active batches', value: batches.value.filter(isActive).length, hint: 'Queued or processing', icon: Activity },
  { label: 'Completed batches', value: batches.value.filter(b => b.state === 'done').length, hint: 'Processing finished', icon: Check },
  { label: 'Total batches', value: batches.value.length, hint: props.projectRef ? 'In this project' : 'In this workspace', icon: Layers },
]);
const projects = computed(() => page.value?.options?.projects || []);
const limit = computed(() => Number(page.value?.limit) || DEFAULT_LIMIT);
const limitNote = computed(() => page.value?.limit_note || `A batch takes at most ${DEFAULT_LIMIT} photos for now.`);
const may = computed(() => page.value?.may || {});
const workflows = computed(() => batchWorkflows(page.value?.options));

let timer = null; let gone = false;
function stopPolling() { clearTimeout(timer); timer = null; }
function schedule() {
  stopPolling();
  if (!gone && anyActive(batches.value)) timer = setTimeout(load, POLL_MS);
}
function take(body) {
  if (!body) return;
  const notes = changeNotes(page.value?.batches, body.batches);
  if (notes) announce.value = notes;
  page.value = body;
}
async function load() {
  if (loading.value) return;
  loading.value = true;
  try { take(await batchApi.list()); error.value = ''; }
  catch (e) { error.value = e.message; }
  finally { loading.value = false; schedule(); }
}
onMounted(load);
onUnmounted(() => { gone = true; stopPolling(); });

// ── "New batch" ────────────────────────────────────────────────────────────────────────────────────
const creating = ref(false); const starting = ref(false); const formError = ref(''); const fieldErrors = ref({});
const form = ref({ project: '', purpose: 'answer', by: 'model', model: '', workflow: '', photos: 'all' });
const evaluating = computed(() => form.value.purpose === EVALUATE);
const byWorkflow = computed(() => evaluating.value || form.value.by === 'workflow');
const chosenWorkflow = computed(() => workflows.value.find(w => w.id === String(form.value.workflow)) || null);
// The chosen workflow's frame Inputs, when its row lists them (null: the server's defaults), each at its default.
const frameInputs = computed(() => (byWorkflow.value ? chosenWorkflow.value?.inputs || [] : []));
const inputValues = ref({}); const inputsError = ref('');
watch(() => [byWorkflow.value, String(form.value.workflow || '')], () => { inputValues.value = inputFormValues(frameInputs.value); inputsError.value = ''; });
watch(inputValues, () => { inputsError.value = ''; });
const inputsSent = computed(() => inputsPayload(frameInputs.value, inputValues.value));
const inputErrors = computed(() => (inputsSent.value.ok ? {} : inputsSent.value.errors));
const chosenProject = computed(() => projects.value.find(p => p.ref === form.value.project) || null);
const models = computed(() => chosenProject.value?.models || []);
const chosenModel = computed(() => models.value.find(m => String(m.number) === String(form.value.model)) || null);
const choices = computed(() => (evaluating.value ? evaluationChoices(chosenProject.value) : photoChoices(chosenProject.value)));
const chosenPhotos = computed(() => choices.value.find(c => c.value === form.value.photos) || null);
const projectProblem = computed(() => batchProjectProblem(page.value?.options, props.projectRef));
const why = computed(() => projectProblem.value || startProblem({ may: may.value, project: chosenProject.value, by: form.value.by, model: chosenModel.value,
  workflow: chosenWorkflow.value, workflows: workflows.value, choice: chosenPhotos.value, limit: limit.value, purpose: form.value.purpose })
  || (byWorkflow.value && !inputsSent.value.ok ? 'An input of the workflow cannot be sent: fix the one marked.' : ''));
const summary = computed(() => (why.value ? '' : batchSummary(chosenProject.value, byWorkflow.value ? chosenWorkflow.value : chosenModel.value,
  chosenPhotos.value, { byWorkflow: byWorkflow.value, purpose: form.value.purpose })));

// What a workflow batch or an evaluation costs, read from the server whenever its choices change while the dialog is
// open (nothing is run or charged). A refusal is the server's words and keeps Start off; a lost answer only says so.
const estimate = ref({ loading: false, text: '', error: '', refused: false });
let estimateAsked = 0;
async function readEstimate() {
  const mine = ++estimateAsked;
  if (!creating.value || !byWorkflow.value || !chosenWorkflow.value || !chosenPhotos.value || why.value) { estimate.value = { loading: false, text: '', error: '', refused: false }; return; }
  estimate.value = { loading: true, text: '', error: '', refused: false };
  const { source, version } = sourceOf(form.value.photos);
  try {
    const body = await batchApi.estimate({ project: form.value.project, workflow: form.value.workflow, source, version, purpose: form.value.purpose });
    if (mine === estimateAsked) estimate.value = { loading: false, text: estimateText(body), error: '', refused: false };
  } catch (e) {
    if (mine === estimateAsked) estimate.value = { loading: false, text: '', error: e.message, refused: !(e.code === 'network' || e.code === 'timeout') };
  }
}
watch(() => [creating.value, form.value.purpose, form.value.by, form.value.project, String(form.value.workflow), form.value.photos, why.value], readEstimate);

// A changed project keeps the model and the photos only while they are still its own.
watch(() => form.value.project, () => {
  if (!models.value.some(m => String(m.number) === String(form.value.model))) form.value.model = models.value[0] ? String(models.value[0].number) : '';
  keepPhotos();
  fieldErrors.value = {};
});
// An evaluation measures a workflow against a labelled version only: its choices are those versions.
watch(() => form.value.purpose, () => { keepPhotos(); fieldErrors.value = {}; });
function keepPhotos() {
  if (choices.value.some(c => c.value === form.value.photos)) return;
  form.value.photos = evaluating.value ? (choices.value[0]?.value || '') : 'all';
}

function openCreate() {
  const first = props.projectRef ? projects.value.find(p => p.ref === props.projectRef)
    : projects.value.find(p => !p.running && (p.models || []).length) || projects.value[0];
  // A project without a trained model, or a server where model batches are off, starts on "A workflow" when there
  // is one to choose.
  const by = (!first?.models?.length || may.value.models === false) && workflows.value.length ? 'workflow' : 'model';
  form.value = { project: first?.ref || '', purpose: 'answer', by, model: first?.models?.[0] ? String(first.models[0].number) : '', workflow: workflows.value[0]?.id || '', photos: 'all' };
  const fits = photoChoices(first).find(c => !limitProblem(c.photos, limit.value));
  if (fits) form.value.photos = fits.value;
  inputValues.value = inputFormValues(workflows.value.find(w => w.id === form.value.workflow)?.inputs || []); inputsError.value = '';
  formError.value = ''; fieldErrors.value = {}; said.value = '';
  creating.value = true;
}
const FIELDS = { project: 'project', model: 'model', workflow: 'workflow', source: 'photos', version: 'photos' };
async function startBatch() {
  formError.value = ''; fieldErrors.value = {}; inputsError.value = '';
  if (why.value || starting.value) return;
  starting.value = true;
  try {
    const { source, version } = sourceOf(form.value.photos);
    const body = await batchApi.start({ project: form.value.project, source, version, purpose: form.value.purpose,
      ...(byWorkflow.value ? { workflow: form.value.workflow, inputs: inputsSent.value.inputs } : { model: Number(form.value.model) }) });
    take(body);
    said.value = body?.said || 'The batch has started.';
    announce.value = said.value;
    creating.value = false;
  } catch (e) {
    if (e.field === 'inputs') inputsError.value = e.message;
    else if (e.field && FIELDS[e.field]) fieldErrors.value = { [FIELDS[e.field]]: e.message };
    else formError.value = e.message;
    if (e.code === 'timeout' || e.code === 'network') load();       // a start whose answer was lost may have been made
  } finally { starting.value = false; schedule(); }
}

// ── Cancel, always confirmed first ────────────────────────────────────────────────────────────────
const cancelling = ref(null); const cancelBusy = ref(false); const cancelError = ref('');
function askCancel(b) { cancelling.value = b; cancelError.value = ''; }
async function confirmCancel() {
  if (!cancelling.value || cancelBusy.value) return;
  cancelBusy.value = true;
  try {
    const body = await batchApi.cancel(cancelling.value.id);
    take(body);
    said.value = body?.said || 'The batch is cancelled.'; announce.value = said.value;
    cancelling.value = null;
  } catch (e) {
    cancelError.value = e.message;
    if (e.code === 'timeout' || e.code === 'network') load();
  } finally { cancelBusy.value = false; schedule(); }
}

// ── Download ─────────────────────────────────────────────────────────────────────────────────────
const downloading = ref(null); const downloadError = ref({});
async function download(b) {
  if (downloading.value) return;
  downloading.value = b.id; downloadError.value = {};
  try { const name = await batchApi.download(b.id); announce.value = `Downloading ${name}.`; }
  catch (e) { downloadError.value = { [b.id]: e.message }; }
  finally { downloading.value = null; }
}

const sourceLabel = b => (b.source === 'version' ? `Dataset version ${b.source_label}` : 'All photos');
function whenText(b) {
  if (b.finished_at) return `${b.state === 'done' ? 'Finished' : 'Ended'} ${timeAgo(b.finished_at)}`;
  return `Started ${timeAgo(b.created_at)}`;
}
</script>

<template>
  <section class="batch" role="tabpanel" aria-labelledby="batch-heading" :aria-busy="loading">
    <DeploymentHeader title="Batch Processing" heading-id="batch-heading" eyebrow="MANY PHOTOS. ONE WORKFLOW." :icon="Layers" description="Run a model or a workflow across your project photos. Follow progress and download the predictions.">
      <UiButton variant="primary" :disabled="!page || may.start === false" @click="openCreate"><Plus :size="15" aria-hidden="true"/> New batch</UiButton>
    </DeploymentHeader>
    <DeploymentMetrics :items="batchMetrics" :loaded="!!page"/>
    <p class="bt-limit"><Info :size="17" aria-hidden="true"/><span>{{ limitNote }}</span></p>
    <p v-if="page && may.start === false && may.reason" class="bt-closed" role="status">{{ may.reason }}</p>
    <p v-else-if="page && may.models === false && may.models_reason" class="bt-closed" role="status" data-test="bt-models-off">{{ may.models_reason }} A workflow can still answer a batch: it is charged per model call.</p>
    <div v-if="said" class="notice" role="status"><Check :size="16" aria-hidden="true"/><span>{{ said }}</span></div>
    <div v-if="error" class="bt-error" role="alert">
      <span>{{ error }}</span>
      <UiButton :disabled="loading" @click="load"><RefreshCw :size="14" aria-hidden="true"/> Try again</UiButton>
    </div>

    <DeploymentToolbar v-if="page" title="Batches" v-model:query="listQuery" v-model:status="listStatus" :states="listStates" :count="visibleBatches.length" :total="batches.length" :loading="loading" @refresh="load"/>
    <div v-if="page && batches.length && !visibleBatches.length" class="deployment-no-results" role="status"><h3>No matching batches</h3><p>Try a different project, model, or status.</p></div>
    <p v-if="!page && !error" class="bt-muted">Loading batches…</p>
    <div v-else-if="page && !batches.length" class="bt-empty">
      <span class="bt-empty-icon"><Layers :size="22" aria-hidden="true"/></span>
      <h3>No batch yet</h3>
      <p>Choose a model or a workflow and a set of photos. It looks at each photo and you get one file with every answer.</p>
      <UiButton variant="primary" :disabled="may.start === false" @click="openCreate"><Plus :size="15" aria-hidden="true"/> New batch</UiButton>
    </div>
    <ul v-else-if="page && visibleBatches.length" class="bt-list" aria-label="Batches">
      <li v-for="b in visibleBatches" :key="b.id" class="bt-row" :class="b.state">
        <div class="bt-what">
          <strong>{{ b.project.name }}</strong>
          <span>{{ batchWhat(b) }} <UiBadge v-if="isEvaluation(b)" tone="purple">Evaluation</UiBadge></span>
          <small><Images :size="13" aria-hidden="true"/> {{ sourceLabel(b) }}</small>
          <small>{{ whenText(b) }}<template v-if="b.by">, by {{ b.by }}</template></small>
        </div>

        <div class="bt-progress">
          <div class="bt-meter" role="progressbar" :aria-label="`Progress of the batch of ${b.project.name}`"
               aria-valuemin="0" :aria-valuemax="b.total" :aria-valuenow="progressParts(b).processed" :aria-valuetext="progressText(b)">
            <span class="bt-done" :style="{ width: `${progressParts(b).done}%` }"></span>
            <span class="bt-failed" :style="{ width: `${progressParts(b).failed}%` }"></span>
          </div>
          <p class="bt-count"><span>{{ progressText(b) }}</span><span class="bt-pct" aria-hidden="true">{{ progressParts(b).percent }}%</span></p>
          <p v-if="(b.state === 'failed' || isEvaluation(b)) && b.error" class="bt-why">{{ b.error }}</p>
          <p v-if="isEvaluation(b) && isActive(b)" class="bt-help">Its precision, recall and mAP@0.5 are shown here when it ends.</p>
          <p v-else-if="isEvaluation(b) && b.state !== 'done' && !b.error" class="bt-help">An evaluation that does not finish measures nothing: part of a version is no measure of it.</p>
          <p v-if="downloadError[b.id]" class="field-error" role="alert">{{ downloadError[b.id] }}</p>
        </div>

        <div class="bt-state">
          <UiBadge :tone="batchState(b)[0]"><LoaderCircle v-if="isActive(b)" class="bt-spin" :size="12" aria-hidden="true"/>{{ batchState(b)[1] }}</UiBadge>
          <small v-if="isActive(b) && b.stage_label">{{ b.stage_label }}</small>
        </div>

        <BatchEvaluation v-if="isEvaluation(b) && b.metrics" class="bt-eval" :metrics="b.metrics" :name="batchWhat(b)"/>

        <div class="bt-acts">
          <UiButton v-if="b.may.download" :disabled="downloading === b.id" :aria-label="`Download results of the batch of ${b.project.name}`" @click="download(b)">
            <LoaderCircle v-if="downloading === b.id" class="bt-spin" :size="14" aria-hidden="true"/><Download v-else :size="14" aria-hidden="true"/> Download results
          </UiButton>
          <UiButton v-if="b.may.cancel" :aria-label="`Cancel the batch of ${b.project.name}`" @click="askCancel(b)"><Ban :size="14" aria-hidden="true"/> Cancel</UiButton>
        </div>
      </li>
    </ul>
    <p class="bt-sr" aria-live="polite">{{ announce }}</p>

    <UiDialog class="bt-dialog" :open="creating" title="New batch" @close="creating=false">
      <form class="bt-form" novalidate @submit.prevent="startBatch">
        <p class="dialog-description">Choose what answers each photo and the photos it should look at. Nothing starts until you press Start batch.</p>

        <fieldset class="bt-field">
          <legend>What the batch is for</legend>
          <div class="bt-choices">
            <label class="bt-choice" :class="{ chosen: !evaluating }">
              <input v-model="form.purpose" type="radio" name="bt-purpose" value="answer" aria-describedby="bt-purpose-run-help" data-test="bt-purpose-run">
              <span><strong>Run</strong><small id="bt-purpose-run-help">Look at each photo and save what is found, in one file to download.</small></span>
            </label>
            <label class="bt-choice" :class="{ chosen: evaluating, off: !workflows.length }">
              <input v-model="form.purpose" type="radio" name="bt-purpose" value="evaluate" :disabled="!workflows.length" aria-describedby="bt-purpose-eval-help" data-test="bt-purpose-evaluate">
              <span><strong>Evaluate against a labelled dataset version</strong><small id="bt-purpose-eval-help">A workflow looks at a version's labelled photos, and what it found is measured against the labels: precision, recall and mAP@0.5.</small></span>
            </label>
          </div>
        </fieldset>

        <fieldset v-if="!evaluating" class="bt-field">
          <legend>Answer each photo with</legend>
          <div class="bt-choices">
            <label class="bt-choice" :class="{ chosen: form.by === 'model', off: may.models === false }">
              <input v-model="form.by" type="radio" name="bt-by" value="model" :disabled="may.models === false" aria-describedby="bt-by-model-help" data-test="bt-by-model">
              <span><strong>A model of the project</strong><small id="bt-by-model-help">{{ may.models === false ? (may.models_reason || 'A model cannot answer a batch on this server.') : 'One of its trained models looks at each photo.' }}</small></span>
            </label>
            <label class="bt-choice" :class="{ chosen: form.by === 'workflow', off: !workflows.length }">
              <input v-model="form.by" type="radio" name="bt-by" value="workflow" :disabled="!workflows.length" aria-describedby="bt-by-workflow-help" data-test="bt-by-workflow">
              <span><strong>A workflow</strong><small id="bt-by-workflow-help">{{ workflows.length ? 'A published workflow that starts with "Each camera frame" answers each photo: the objects of its last Find or Filter step.' : NO_BATCH_WORKFLOW }}</small></span>
            </label>
          </div>
          <p v-if="!workflows.length" class="bt-help" data-test="bt-no-workflow">
            <a :href="WORKFLOW_BUILDER_PATH" target="_blank" rel="noopener noreferrer" class="bt-link">Open the Workflow Builder<span class="bt-sr"> (opens in a new tab)</span><ExternalLink :size="13" aria-hidden="true"/></a>
          </p>
        </fieldset>

        <div class="bt-row2">
          <div v-if="projectRef" class="bt-field">
            <span class="bt-label">Project</span>
            <p class="bt-fixed">{{ chosenProject ? chosenProject.name : 'This project' }}</p>
            <p v-if="projectProblem" class="field-error" role="alert">{{ projectProblem }}</p>
          </div>
          <div v-else class="bt-field">
            <label for="bt-project">Project</label>
            <select id="bt-project" v-model="form.project" class="text-input" :aria-invalid="!!fieldErrors.project" aria-describedby="bt-project-error">
              <option v-if="!projects.length" value="">No project you can run a batch in</option>
              <option v-for="p in projects" :key="p.ref" :value="p.ref">{{ p.name }}{{ p.running ? ' (a batch is running)' : '' }}</option>
            </select>
            <p id="bt-project-error" class="field-error" aria-live="polite">{{ fieldErrors.project }}</p>
          </div>
          <div v-if="byWorkflow" class="bt-field">
            <label for="bt-workflow">Workflow</label>
            <select id="bt-workflow" v-model="form.workflow" class="text-input" :aria-invalid="!!fieldErrors.workflow" aria-describedby="bt-workflow-error" data-test="bt-workflow">
              <option value="" disabled>Choose a workflow</option>
              <option v-for="w in workflows" :key="w.id" :value="w.id">{{ w.label }}</option>
            </select>
            <p id="bt-workflow-error" class="field-error" aria-live="polite">{{ fieldErrors.workflow }}</p>
          </div>
          <div v-else class="bt-field">
            <label for="bt-model">Model</label>
            <select id="bt-model" v-model="form.model" class="text-input" :disabled="!models.length" :aria-invalid="!!fieldErrors.model" aria-describedby="bt-model-error">
              <option v-if="!models.length" value="">No trained model</option>
              <option v-for="m in models" :key="m.number" :value="String(m.number)">{{ modelLabel(m) }}</option>
            </select>
            <p id="bt-model-error" class="field-error" aria-live="polite">{{ fieldErrors.model }}</p>
          </div>
        </div>

        <FrameInputFields v-if="byWorkflow && chosenWorkflow" v-model="inputValues" :inputs="frameInputs" :errors="inputErrors" :server-error="inputsError" id-prefix="bt-input"/>

        <fieldset class="bt-field">
          <legend>{{ evaluating ? 'Labelled dataset version' : 'Photos' }}</legend>
          <div class="bt-choices">
            <label v-for="c in choices" :key="c.value" class="bt-choice" :class="{ chosen: form.photos === c.value, over: !!limitProblem(c.photos, limit) }">
              <input v-model="form.photos" type="radio" name="bt-photos" :value="c.value" :aria-describedby="limitProblem(c.photos, limit) ? `bt-over-${c.value}` : undefined">
              <span><strong>{{ c.label }}</strong>
                <small>{{ evaluating ? `${photosText(c.photos)} labelled, of ${c.all}` : photosText(c.photos) }}</small>
                <small v-if="limitProblem(c.photos, limit)" :id="`bt-over-${c.value}`" class="bt-over">{{ c.photos ? `More than ${limit} photos` : 'No photos' }}</small></span>
            </label>
          </div>
          <p v-if="!choices.length" class="bt-help" :data-test="evaluating ? 'bt-no-labelled' : undefined">{{ !chosenProject ? 'Choose a project first.' : evaluating ? NO_LABELLED_VERSION : 'Choose a project first.' }}</p>
          <p class="bt-help">{{ limitNote }}</p>
          <p v-if="fieldErrors.photos" class="field-error" role="alert">{{ fieldErrors.photos }}</p>
        </fieldset>

        <p v-if="summary" class="bt-summary" aria-live="polite">{{ summary }}<template v-if="!byWorkflow"> If another model of this project is open on its Try page, it stops there.</template></p>
        <p v-if="estimate.loading" class="bt-estimate" role="status">Working out what this costs…</p>
        <p v-else-if="estimate.text" class="bt-estimate" aria-live="polite" data-test="bt-estimate">{{ estimate.text }}</p>
        <p v-else-if="estimate.error" class="field-error" role="alert" data-test="bt-estimate-error">{{ estimate.error }}</p>
        <p v-if="formError" class="field-error" role="alert">{{ formError }}</p>
        <div class="bt-actions">
          <p v-if="why" id="bt-why" class="bt-whynot">{{ why }}</p>
          <UiButton @click="creating=false">Cancel</UiButton>
          <UiButton type="submit" variant="primary" :disabled="!!why || starting || estimate.refused" :aria-describedby="why ? 'bt-why' : undefined">
            <LoaderCircle v-if="starting" class="bt-spin" :size="15" aria-hidden="true"/> {{ starting ? 'Starting…' : evaluating ? 'Start evaluation' : 'Start batch' }}
          </UiButton>
        </div>
      </form>
    </UiDialog>

    <UiDialog :open="!!cancelling" title="Cancel this batch?" @close="cancelling=null">
      <template v-if="cancelling">
        <p class="dialog-description">The photo being looked at now is finished, then no more are sent. What the model found so far is kept, and you can download it.</p>
        <p v-if="cancelError" class="field-error" role="alert">{{ cancelError }}</p>
        <div class="dialog-actions">
          <UiButton @click="cancelling=null">Keep it running</UiButton>
          <UiButton variant="primary" class="bt-danger" :disabled="cancelBusy" @click="confirmCancel"><Ban :size="14" aria-hidden="true"/> {{ cancelBusy ? 'Cancelling…' : 'Cancel batch' }}</UiButton>
        </div>
      </template>
    </UiDialog>
  </section>
</template>

<style scoped>
.batch{--bt-ink:#162139;--bt-muted:#4c5d74;--bt-line:#e3e8f1;--bt-fail:#b42318;--bt-fail-soft:#fdecee}
.bt-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap;margin-bottom:14px}
.bt-head h2{margin:0 0 4px}
.bt-head p{margin:0;max-width:620px;color:var(--bt-muted)}
.bt-head .button,.bt-empty .button{min-height:44px}
.bt-limit{display:flex;gap:10px;align-items:flex-start;margin:0 0 16px;padding:10px 14px;border:1px solid var(--aadml-soft);border-radius:10px;background:var(--aadml-tint);color:var(--bt-ink)!important;font-size:13px;line-height:1.55}
.bt-limit svg{margin-top:2px;color:var(--aadml-primary)}
.bt-closed{margin:0 0 16px;padding:10px 14px;border-radius:10px;background:#fff7e6;border:1px solid #f5dfb0;color:#6f4500!important;font-size:13px;line-height:1.55}
.bt-error{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0 0 16px;padding:10px 14px;border:1px solid #efc5ce;border-radius:10px;background:#fff5f6;color:#ad3449;font-size:13px}
.bt-error .button{min-height:44px}
.bt-muted{font-size:13px;color:#5f6d82}
.bt-empty{text-align:center;padding:30px 20px;border:1px solid var(--bt-line);border-radius:12px;background:#fff}
.bt-empty-icon{display:grid;place-items:center;width:46px;height:46px;margin:0 auto;border-radius:50%;background:#f1f4f8;color:var(--bt-muted)}
.bt-empty h3{margin:12px 0 6px;font-size:16px}
.bt-empty p{margin:0 auto 16px;max-width:520px}
/* the list: one row per batch, the meter in the middle carries the row */
.bt-list{list-style:none;margin:0;padding:0;border:1px solid var(--bt-line);border-radius:12px;background:#fff}
.bt-row{display:grid;grid-template-columns:minmax(180px,1.1fr) minmax(220px,1.6fr) 120px 180px;gap:16px 22px;align-items:start;padding:16px 18px;border-bottom:1px solid #eef0f4}
.bt-row:last-child{border-bottom:0}
.bt-what{display:flex;flex-direction:column;gap:3px;min-width:0}
.bt-what strong{color:var(--bt-ink);font-size:14px;overflow-wrap:anywhere}
.bt-what span{color:#22304a;font-size:13px}
.bt-what small{display:inline-flex;align-items:center;gap:5px;color:#5f6d82;font-size:12px;line-height:1.5}
.bt-progress{min-width:0}
.bt-meter{display:flex;height:12px;border-radius:6px;background:#eef1f6;overflow:hidden;box-shadow:inset 0 0 0 1px #e1e6ee}
.bt-done{background:var(--aadml-primary);transition:width .3s ease-out}
.bt-failed{background:repeating-linear-gradient(135deg,var(--bt-fail) 0 4px,#d4554a 4px 8px);transition:width .3s ease-out}
.bt-count{display:flex;justify-content:space-between;gap:12px;margin:7px 0 0!important;font-size:13px;color:#22304a!important;font-variant-numeric:tabular-nums}
.bt-pct{color:var(--bt-muted);font-weight:600}
.bt-why{margin:6px 0 0!important;font-size:12px!important;line-height:1.5!important;color:#a12c3c!important}
.bt-state{display:flex;flex-direction:column;align-items:flex-start;gap:6px}
.bt-state small{font-size:12px;color:#5f6d82}
.bt-state :deep(.badge--red){color:#a12c3c;background:var(--bt-fail-soft)}
.bt-acts{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.bt-acts .button{min-height:44px;padding:8px 14px;font-size:13px;white-space:nowrap}
.bt-spin{animation:bt-spin 1.1s linear infinite;margin-right:3px}
@keyframes bt-spin{to{transform:rotate(360deg)}}
.bt-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
/* the dialog */
.bt-dialog{width:min(640px,calc(100% - 32px))}
.bt-form{margin:0}
.bt-field{display:block;margin:18px 0 0;padding:0;border:0;min-width:0}
.bt-field > label,.bt-field > legend{display:block;font-size:13px;font-weight:600;color:#1d2a42;margin:0 0 8px;padding:0}
.bt-field .text-input{display:block;width:100%;max-width:none;min-height:44px;margin:0;padding:10px 12px;font-size:14px}
.bt-field .text-input[aria-invalid="true"]{border-color:#c0394c}
.bt-field .field-error{margin:6px 0 0}
.bt-field .field-error:empty{margin:0}
.bt-label{display:block;font-size:13px;font-weight:600;color:#1d2a42;margin:0 0 8px}
.bt-fixed{margin:0!important;padding:10px 12px;border:1px solid #e3e6ed;border-radius:7px;background:#f8f9fb;font-size:14px;color:#162139!important}
.bt-row2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 14px}
.bt-choices{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}
.bt-choice{display:flex;align-items:flex-start;gap:10px;min-height:44px;padding:12px 14px;border:1px solid #dce0e8;border-radius:9px;background:#fff;cursor:pointer;transition:border-color .15s,background-color .15s}
.bt-choice:hover{border-color:var(--aadml-focus)}
.bt-choice:focus-within{outline:2px solid var(--aadml-focus);outline-offset:2px}
.bt-choice.chosen{border-color:var(--aadml-focus);background:var(--aadml-tint)}
.bt-choice.over.chosen{border-color:#c0394c;background:#fff5f6}
.bt-choice input{margin-top:3px;width:16px;height:16px}
.bt-choice span{display:flex;flex-direction:column;gap:3px;min-width:0}
.bt-choice strong{font-size:14px;color:var(--bt-ink);overflow-wrap:anywhere}
.bt-choice small{font-size:12px;line-height:1.5;color:var(--bt-muted);font-variant-numeric:tabular-nums}
.bt-choice .bt-over{color:#a12c3c}
.bt-choice.off{cursor:not-allowed;background:#f8f9fb}
.bt-choice.off:hover{border-color:#dce0e8}
.bt-link{display:inline-flex;align-items:center;gap:6px;min-height:32px;color:var(--aadml-primary);font-weight:600;text-decoration:underline}
.bt-link:hover{color:var(--aadml-primary-dark)}
.bt-help{margin:8px 0 0!important;font-size:12px!important;line-height:1.5!important;color:#5f6d82!important}
.bt-estimate{margin:10px 0 0!important;padding:10px 14px;border:1px solid var(--aadml-soft);border-radius:9px;background:var(--aadml-tint);color:#22304a!important;font-size:13px;line-height:1.55}
.bt-eval{grid-column:1 / -1}
.bt-summary{margin:20px 0 0!important;padding:10px 14px;border-radius:9px;background:#f4f6fa;color:#22304a!important;font-size:13px;line-height:1.55}
.bt-actions{display:flex;align-items:center;justify-content:flex-end;gap:10px;margin-top:20px;flex-wrap:wrap}
.bt-actions .button,.dialog-actions .button{min-height:44px}
.bt-whynot{margin:0 auto 0 0!important;flex:1 1 220px;font-size:12px!important;line-height:1.5!important;color:#6f4500!important}
.button--primary.bt-danger{background:#b42318;border-color:#b42318}
.button--primary.bt-danger:hover:not(:disabled){background:#912018;border-color:#912018}
@media(max-width:900px){
  .bt-row{grid-template-columns:minmax(0,1fr) auto}
  .bt-progress{grid-column:1 / -1;grid-row:2}
  .bt-acts{grid-column:1 / -1;justify-content:flex-start}
}
@media(max-width:640px){
  .bt-head .button{width:100%}
  .bt-row{padding:14px}
  .bt-row2,.bt-choices{grid-template-columns:1fr}
  .bt-acts .button{flex:1 1 auto;justify-content:center}
  .bt-actions .button{flex:1 1 auto}
  .bt-whynot{flex-basis:100%}
}
@media(prefers-reduced-motion:reduce){.bt-done,.bt-failed,.bt-choice{transition:none}.bt-spin{animation:none}}
</style>
