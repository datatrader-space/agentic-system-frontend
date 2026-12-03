<script setup>
// One run of a language-model project or of a Picture and text project (a ChatTrainingRun; backend llm/app_api.py
// chat_training_run, chat_training_move, run_project_of): its state, progress, losses, what it used and cost, its
// attempts and the end of its log, with Cancel (asked first: it stops a job that costs money, ADM-1210) and Try again.
// Read again every 3 seconds while it has not ended. Used by LlmTrain.vue and TrainKindForm.vue (ADM-1437).
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { X, RotateCw, ArrowLeft } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import UiBadge from './UiBadge.vue';
import UiDialog from './UiDialog.vue';
import RunProvenance from './RunProvenance.vue';
import AttemptsTable from './AttemptsTable.vue';
import { llmApi, configSummary } from '../api/llm.js';
import { chatProgressText as progressText, chatRunUnfinished as unfinished, chatStateTone as stateTone } from '../api/train.js';
import './llm.css';

const props = defineProps({
  projectRef: { type: String, required: true },
  number: { type: Number, required: true },
  canTrain: { type: Boolean, default: false },
});
const emit = defineEmits(['back', 'changed']);
const opened = ref(null); const error = ref(''); const busy = ref(false); const cancelling = ref(false);
let timer = null;
function again() { clearTimeout(timer); if (unfinished(opened.value)) timer = setTimeout(load, 3000); }
async function load() {
  try { opened.value = await llmApi.trainingRun(props.projectRef, props.number); error.value = ''; }
  catch (e) { error.value = e.message; }
  again();
}
async function move(name) {
  busy.value = true; error.value = '';
  try { opened.value = await llmApi.trainingMove(props.projectRef, props.number, name); emit('changed'); again(); }
  catch (e) { error.value = e.message; }
  finally { busy.value = false; }
}
async function confirmCancel() { await move('cancel'); cancelling.value = false; }
// A picture and text run is named by its task; a language-model run by its method.
const kindOf = run => (run?.task === 'vision_qa' ? 'Picture and text' : run?.method_label);
onMounted(load);
watch(() => props.number, load);
onUnmounted(() => clearTimeout(timer));
</script>

<template>
  <div class="chat-run">
    <div class="studio-actions"><UiButton @click="emit('back')"><ArrowLeft :size="16" /> Back to training</UiButton>
      <div v-if="opened" class="dialog-actions">
        <UiButton v-if="canTrain && unfinished(opened) && !opened.cancel_requested" :disabled="busy" @click="cancelling = true"><X :size="15" /> Cancel</UiButton>
        <UiButton v-if="canTrain && ['failed', 'cancelled'].includes(opened.state)" :disabled="busy" @click="move('retry')"><RotateCw :size="15" /> Try again</UiButton>
      </div></div>
    <p v-if="error" class="field-error" role="alert">{{ error }}</p>
    <p v-if="!opened && !error" class="llm-loading">Loading…</p>
    <section v-if="opened" class="panel">
      <h2>Run {{ opened.number }} · {{ kindOf(opened) }} <UiBadge :tone="stateTone(opened.state)">{{ opened.state_label }}</UiBadge></h2>
      <p v-if="opened.cancel_requested && unfinished(opened)" class="field-help" role="status">Cancelling: the job is asked to stop and ends within about two minutes.</p>
      <p v-else-if="unfinished(opened) && opened.machine?.label" class="field-help" role="status">{{ opened.machine.label }}</p>
      <p v-if="opened.failure" class="field-error">{{ opened.failure }}</p>
      <dl class="llm-facts">
        <dt>Dataset</dt><dd>{{ opened.dataset_version }}</dd>
        <dt>Base model</dt><dd>{{ opened.base_model }}{{ opened.parent ? `, starting from ${opened.parent}` : '' }}</dd>
        <dt>Configuration</dt><dd>{{ opened.config_name }}: {{ configSummary(opened.config_given) }}</dd>
        <dt>Progress</dt><dd>{{ progressText(opened.progress) }}{{ opened.progress?.training_rows != null ? `, ${opened.progress.training_rows} rows` : '' }}</dd>
        <dt>Loss</dt><dd>{{ opened.metrics?.train_loss != null ? `training ${opened.metrics.train_loss.toFixed(3)}` : '—' }}{{ opened.metrics?.eval_loss != null ? `, validation ${opened.metrics.eval_loss.toFixed(3)}` : '' }}</dd>
        <dt>Model</dt><dd>{{ opened.model || 'none yet' }}</dd>
      </dl>
      <RunProvenance :used="opened.used" :cost="opened.cost" :machine="opened.machine" what="run"/>
      <h3>Attempts</h3>
      <AttemptsTable :attempts="opened.attempts || []" :caption="`The attempts of run ${opened.number}`" empty="No attempt yet: the run waits for a machine."/>
      <h3>Log</h3>
      <pre class="code-block llm-log">{{ opened.log || 'Nothing written yet.' }}</pre>
    </section>

    <UiDialog :open="cancelling && !!opened" :title="opened ? `Cancel run ${opened.number}` : 'Cancel run'" @close="cancelling = false">
      <p class="dialog-description">This stops the run's job and the machine it trains on. You can try it again afterwards.</p>
      <div class="dialog-actions"><UiButton @click="cancelling = false">Keep it running</UiButton><UiButton variant="primary" class="danger-fill" :disabled="busy" @click="confirmCancel">{{ busy ? 'Cancelling…' : 'Cancel run' }}</UiButton></div>
    </UiDialog>
  </div>
</template>

<style scoped>
.chat-run{display:grid;gap:16px}
.llm-log{max-height:360px;overflow:auto;font-size:11px}
</style>
