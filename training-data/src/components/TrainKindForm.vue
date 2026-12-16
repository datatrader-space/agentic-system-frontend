<script setup>
// The Train tab of a Search and similarity, Tabular prediction or Time-series forecasting project (training()
// ``examples``, example_runs.py) and of a Picture and text project (training() ``vision``, llm/runs.py), ADM-1437. What it
// offers comes from the server: the versions a run starts from, the base models of the workspace (each with whether it
// can be trained now and why not, never hidden; none for a tabular model), what may be set, and why AADML's machines
// cannot take a run now. Started by runs/ as every run (app_api.run_start routes it by the project's task), where the
// person chose in the one picker (MachinePicker, which says the most it can cost there); nothing starts before the person
// approves the machine. The server checks every value again. With ``kind`` 'yolo' it is a detect, segment, keypoints or
// classify project's YOLO run (training() ``yolo``, yolo_runs.py), on the person's own machines only.
import { computed, nextTick, ref, watch } from 'vue';
import { Cpu, Play, RefreshCw, Sparkles } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import SuggestedBases from './SuggestedBases.vue';
import UiBadge from './UiBadge.vue';
import UiDialog from './UiDialog.vue';
import MachinePicker from './MachinePicker.vue';
import ChatRunView from './ChatRunView.vue';
import { trainApi, startKeys, startRun, NO_ANSWER_START, runtimeCostLine, chatProgressText, chatStateTone as stateTone } from '../api/train.js';
import { needsLine } from '../api/anyModel.js';
import { unanswered } from '../api/models.js';
import { kindWords, kindFields, kindForm, kindSettingsBody, kindSettingsWords, kindVersionLabel, kindBaseLine,
  kindMachinesQuery } from '../api/kindTraining.js';

const props = defineProps({
  projectRef: { type: String, required: true },
  task: { type: String, required: true },
  training: { type: Object, required: true },
  kind: { type: String, default: '' },
});
const emit = defineEmits(['started', 'changed']);
const uid = Math.random().toString(36).slice(2, 8);

const yolo = computed(() => props.kind === 'yolo');
const vision = computed(() => !yolo.value && !!props.training.vision);
const offer = computed(() => (yolo.value ? props.training.yolo : props.training.vision || props.training.examples) || {});
const trainer = computed(() => (yolo.value ? 'yolo' : props.task));
// A YOLO run trains on the person's own machines only: the picker offers no rented machine, and says why.
const OWN_ONLY = 'A YOLO model trains on your own machines only: its base model’s file is a Python pickle, opened only in a sealed container there.';
const words = computed(() => kindWords(trainer.value) || { title: 'Train a model', about: '', base: 'Base model', noBase: '' });
const versions = computed(() => offer.value.versions || []);
const bases = computed(() => offer.value.bases || []);
const runtimes = computed(() => offer.value.runtimes || props.training.runtimes || []);
// A tabular model has no base and trains on a CPU: AADML's own machine, or one of the person's.
const needsBase = computed(() => yolo.value || vision.value || !!offer.value.base_model_needed);
const cpuOnly = computed(() => !!offer.value.cpu_only);
const fields = computed(() => kindFields(trainer.value, offer.value.settable));

const version = ref(''); const baseKey = ref(''); const runtime = ref(props.training.default_runtime || 3600);
const form = ref({});
watch(fields, list => { form.value = { ...kindForm(list), ...form.value }; }, { immediate: true });
watch(versions, list => { if (!list.some(v => v.name === version.value)) version.value = list[0]?.name || ''; }, { immediate: true });
watch(bases, list => { if (!list.some(b => b.key === baseKey.value)) baseKey.value = (list.find(b => b.trainable) || list[0])?.key || ''; }, { immediate: true });
const base = computed(() => bases.value.find(b => b.key === baseKey.value) || null);

// Where it trains: the server's answer for THIS version, base and settings (a picture and text run's memory follows its
// batch and its longest example), with what the run needs.
const compute = ref(''); const picker = ref(null); const needs = ref(null);
const checked = computed(() => kindSettingsBody(form.value, fields.value));
const canAsk = computed(() => !!(version.value && (!needsBase.value || base.value?.trainable)));
const loadPlaces = computed(() => {
  const asked = kindMachinesQuery({ version: version.value, model: needsBase.value ? base.value?.key : '', yolo: yolo.value,
    settings: vision.value && !checked.value.error ? checked.value.settings : null });
  const ref_ = props.projectRef;
  return async () => {
    needs.value = null;
    const got = await trainApi.machines(ref_, asked);
    needs.value = got.needs || null;
    return got;
  };
});
// A tabular run goes on AADML's own CPU machine unless one of the person's machines is chosen (nothing to find).
const AADML_CPU = { title: 'AADML’s machine', small: 'a CPU', text: 'The run trains on a CPU machine of AADML’s; a tabular model needs no GPU.', value: '' };
const allowance = computed(() => props.training.costs?.start_allowance_seconds ?? null);
// The server's estimate when the run goes on AADML's own machine (no machine of the picker's: a tabular run).
const ownCost = computed(() => (cpuOnly.value && !compute.value ? runtimeCostLine(props.training.costs, runtime.value) : ''));
const costNow = () => picker.value?.costText || ownCost.value || 'Said with the machine it trains on, before anything starts';

const error = ref(''); const errorField = ref(''); const busy = ref(false); const reviewing = ref(false); const said = ref('');
const keys = startKeys();
let made = null;
const reviewRows = ref([]);
function review() {
  error.value = ''; errorField.value = ''; said.value = '';
  const body = checked.value;
  if (body.error) { error.value = body.error; errorField.value = body.field; nextTick(() => document.getElementById(`kind-${body.field}-${uid}`)?.focus()); return; }
  made = { ...(yolo.value ? { yolo: true } : {}), version: version.value, ...(needsBase.value ? { model: base.value.key } : {}), settings: body.settings, max_runtime: Number(runtime.value) };
  reviewRows.value = [
    ...(needsBase.value ? [[words.value.base, baseName(base.value)]] : []),
    ['Version', made.version],
    ['Settings', kindSettingsWords(made.settings, fields.value)],
    ['Maximum runtime', runtimes.value.find(r => r.value === made.max_runtime)?.label || `${made.max_runtime} s`],
    ['Runs on', compute.value ? (compute.value.startsWith('machine:') ? 'Your machine chosen under “Where it trains”' : 'The machine chosen under “Where it trains”')
      : cpuOnly.value ? 'AADML’s machine (a CPU)' : 'Auto: the machine it finds is shown for your approval'],
    ['Most it can cost', costNow()],
  ];
  reviewing.value = true;
}
function startNow() { reviewing.value = false; if (picker.value) picker.value.confirm(start); else start(); }
async function start() {
  if (!made) return;
  busy.value = true; error.value = ''; said.value = '';
  try {
    const run = await startRun(props.projectRef, made, keys, compute.value);
    if (vision.value) {
      // A picture and text run is a language-model run: it is listed below, not opened as a photo run.
      said.value = `Run ${run.number} started. Its state and progress are in the list below.`;
      emit('changed');
    } else {
      said.value = `Run ${run.number} started on ${run.version}.`;
      emit('started', run.number);
    }
  } catch (e) {
    error.value = unanswered(e) ? NO_ANSWER_START : e.message;
    if (unanswered(e)) emit('changed');
  } finally { busy.value = false; }
}

// A picture and text project's runs (llm/runs.run_as_dict), newest first.
const visionRuns = computed(() => (vision.value ? offer.value.runs || [] : []));
// The run opened (its number): ChatRunView shows it, with Cancel and Try again (llm/app_api run routes).
const opened = ref(null);
// A base as the form names it: an open model by its repository, a YOLO base by its title (yolo_runs.bases).
const baseName = b => b?.repo || b?.title || b?.key || '';
const describedBy = (...ids) => ids.filter(Boolean).join(' ') || undefined;
</script>

<template>
  <div v-if="opened" class="kind-train">
    <ChatRunView :project-ref="projectRef" :number="opened" :can-train="!!training.can_train" @back="opened = null; emit('changed')" @changed="emit('changed')"/>
  </div>
  <div v-else class="kind-train">
    <div v-if="said" class="notice" role="status"><span>{{ said }}</span></div>
    <section class="panel training-config" :aria-labelledby="`kind-title-${uid}`" data-test="kind-train">
      <h2 :id="`kind-title-${uid}`"><Sparkles :size="18" aria-hidden="true"/> {{ words.title }}</h2>
      <p>{{ words.about }}</p>
      <p v-if="offer.unavailable" class="kind-note" role="note">{{ offer.unavailable }} A run on one of your own machines can still start.</p>
      <p v-if="!versions.length" class="field-error" role="note">No dataset version can be trained yet: label the items, then create a dataset version for training.</p>
      <fieldset v-if="needsBase" class="open-models">
        <legend>{{ words.base }}</legend>
        <p v-if="!bases.length">{{ words.noBase }}</p><SuggestedBases v-if="!bases.length && words.noBase" :suggested="props.training?.suggested || []"/>
        <label v-for="b in bases" :key="b.key" :class="['model-choice', { active: baseKey === b.key, unavailable: !b.trainable }]">
          <input v-model="baseKey" type="radio" :name="`kind-base-${uid}`" :value="b.key" :disabled="!b.trainable" :aria-describedby="`kind-base-${b.key}-${uid}`">
          <span class="open-model-text"><strong>{{ baseName(b) }}</strong>
            <small :id="`kind-base-${b.key}-${uid}`">{{ kindBaseLine(b) }}</small></span>
          <UiBadge :tone="b.research_only ? 'purple' : 'green'">{{ b.research_only ? 'Research only' : (b.licence || 'Licence') }}</UiBadge>
        </label>
      </fieldset>
      <div class="form-grid">
        <label class="field-label">Dataset version<select v-model="version" class="text-input"><option v-if="!versions.length" value="">No version can be trained yet</option><option v-for="v in versions" :key="v.name" :value="v.name">{{ kindVersionLabel(v) }}</option></select></label>
        <label class="field-label">Maximum runtime<select v-model="runtime" class="text-input" :aria-describedby="ownCost ? `kind-cost-${uid}` : undefined"><option v-for="r in runtimes" :key="r.value" :value="r.value">{{ r.label }}</option></select>
          <small v-if="ownCost" :id="`kind-cost-${uid}`" class="field-help">{{ ownCost }}</small></label>
      </div>
      <fieldset v-if="fields.length" class="kind-settings">
        <legend>Settings</legend>
        <p class="field-help">Leave a setting blank for the trainer’s own value.</p>
        <div class="form-grid">
          <template v-for="f in fields" :key="f.name">
            <label v-if="f.choices" class="field-label" :for="`kind-${f.name}-${uid}`">{{ f.label }}<select :id="`kind-${f.name}-${uid}`" v-model="form[f.name]" class="text-input" :aria-invalid="errorField===f.name"><option value="">The trainer’s own</option><option v-for="[value, label] in f.choices" :key="value" :value="value">{{ label }}</option></select></label>
            <label v-else class="field-label" :for="`kind-${f.name}-${uid}`">{{ f.label }}<input :id="`kind-${f.name}-${uid}`" v-model.lazy="form[f.name]" class="text-input" type="number" :min="f.min" :max="f.max" :step="f.whole ? 1 : 'any'" :inputmode="f.whole ? 'numeric' : 'decimal'" placeholder="The trainer’s own" :aria-invalid="errorField===f.name"></label>
          </template>
        </div>
      </fieldset>
      <div v-if="canAsk">
        <MachinePicker ref="picker" v-model="compute" :load="loadPlaces" :disabled="busy" legend="Where it trains" :aadml="cpuOnly ? AADML_CPU : null" :rented-refused="yolo ? OWN_ONLY : cpuOnly ? '' : (props.training?.rented_refused || '')" :max-runtime="Number(runtime)" :start-allowance="allowance"/>
        <p v-if="needsLine(needs)" class="kind-note" aria-live="polite"><Cpu :size="14" aria-hidden="true"/> {{ needsLine(needs) }}</p>
      </div>
      <p v-if="base?.research_only" class="kind-note">{{ baseName(base) }} is published for research or evaluation only ({{ base.licence }}): a model trained from it is marked research-only; check the licence before commercial use.</p>
      <p v-if="error" class="field-error" role="alert">{{ error }}</p>
      <p v-if="busy" class="dialog-description" role="status">Starting the run. Getting a machine for it can take up to a minute or two; keep this page open.</p>
      <UiButton variant="primary" :disabled="busy || !canAsk" :aria-describedby="describedBy(needsBase && base && !base.trainable ? `kind-base-${base.key}-${uid}` : '')" @click="review"><Play :size="15" aria-hidden="true"/> Review training</UiButton>
    </section>

    <section v-if="vision" class="panel training-config" :aria-labelledby="`kind-runs-${uid}`">
      <div class="kind-runs-head"><h2 :id="`kind-runs-${uid}`">Picture and text runs</h2><UiButton @click="emit('changed')"><RefreshCw :size="14" aria-hidden="true"/> Read again</UiButton></div>
      <p v-if="!visionRuns.length">No run yet.</p>
      <div v-else class="table-wrap">
        <table class="kind-runs">
          <thead><tr><th scope="col">Run</th><th scope="col">Base model</th><th scope="col">Version</th><th scope="col">State</th><th scope="col">Progress</th><th scope="col">Model</th><th scope="col"><span class="sr-only">Open</span></th></tr></thead>
          <tbody>
            <tr v-for="r in visionRuns" :key="r.number">
              <td>{{ r.number }}</td><td>{{ r.base_model }}</td><td>{{ r.dataset_version }}</td>
              <td><UiBadge :tone="stateTone(r.state)">{{ r.state_label }}</UiBadge><small v-if="r.failure" class="field-error kind-failure">{{ r.failure }}</small></td>
              <td>{{ chatProgressText(r.progress) }}</td><td>{{ r.model || '—' }}</td>
              <td><UiButton :aria-label="`View run ${r.number}`" @click="opened = r.number">View run</UiButton></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <UiDialog :open="reviewing" :title="words.title" @close="reviewing=false">
      <dl class="summary-list"><template v-for="[name, value] in reviewRows" :key="name"><dt>{{ name }}</dt><dd>{{ value }}</dd></template></dl>
      <p class="dialog-description">It stops at the time limit you chose. The machine is shown for your approval before anything starts.</p>
      <div class="dialog-actions"><UiButton @click="reviewing=false">Back</UiButton><UiButton variant="primary" :disabled="busy" @click="startNow">Start training</UiButton></div>
    </UiDialog>
  </div>
</template>

<style scoped>
.kind-train h2{display:flex;align-items:center;gap:8px}
.kind-note{display:flex;gap:6px;align-items:flex-start;font-size:12px;color:#4b5565!important;margin:8px 0}
.kind-settings{border:1px solid var(--aadml-soft);border-radius:8px;padding:10px 14px;margin:12px 0;min-width:0}
.kind-settings legend{font-size:12px;font-weight:600;padding:0 4px}
.kind-train .text-input{min-height:44px}
.kind-train :deep(.button){min-height:44px;white-space:normal;text-align:left}
.kind-runs-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.table-wrap{overflow-x:auto}
.kind-runs{width:100%;border-collapse:collapse;font-size:13px}
.kind-runs th,.kind-runs td{text-align:left;padding:8px;border-bottom:1px solid var(--aadml-soft);vertical-align:top}
.kind-failure{display:block;margin-top:4px}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
</style>
