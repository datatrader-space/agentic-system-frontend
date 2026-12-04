<script setup>
// Where a model runs or trains: the ONE picker of every page that asks it (the Try panel, a test server, a deployment, a
// Train page; backend: training_models_data/placement.py, machine_servers.rows; agentic-docs/MACHINE_CHOICE_PLAN.md).
// One dropdown, in this order (owner, 2026-11-30: "first selection connected machine and runpod"; "use machine to run
// model not runpod"):
//   1. Your machines: each of the workspace's own machines the server lists (kind 'own_machine'), by its specs and name,
//      with its own words: "can run it now" and the fee, or why not (offline, too little free GPU memory, ...), then not
//      choosable. Never only the first: every machine is listed (live, 2026-11-30: three machines, one shown).
//   2. RunPod: Auto (or, on a page AADML always serves, AADML's own server: ``aadml``), then every GPU free now.
//   3. CPU: every CPU machine free now, or why none.
// A machine of the person's that can run it now is chosen first; else Auto. Auto, at Start, reads the machines free now
// again and shows the cheapest that can run the model where its files already are (owner, 2026-11-09: a new location
// needs a new volume) for the person to approve or cancel (owner, 2026-11-06); nothing starts without that approval and
// nothing is ever swapped for another machine on its own. The server reads every choice again before anything starts.
// A page calls ``confirm(start)`` instead of ``start()``.
import { computed, onMounted, ref, watch } from 'vue';
import { HardDrive, MapPin, RefreshCw, ShieldCheck } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import { machineLabel } from '../api/machines.js';
import { machineCostLine } from '../api/train.js';

const props = defineProps({
  load: { type: Function, required: true },          // () => Promise<{ machines, note, gpu_only, cpu_text }>
  modelValue: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  legend: { type: String, default: 'Where it runs' },
  // A page whose model runs where AADML always runs it unless the person picks one of their machines (a chat test
  // server, a chat deployment; agentic-docs/MACHINE_RUNPOD_PARITY_PLAN.md): { title, small, text, value } replaces Auto.
  // Choosing it sends ``value`` (a page that must tell "AADML's" from "nothing chosen" names one, e.g. 'aadml'; else '')
  // and starts at once (there is nothing to find).
  aadml: { type: Object, default: null },
  // A Train page: the run's time limit (seconds) and the server's start allowance (training() ``costs``
  // ``start_allowance_seconds``): the picker then says the most a run can cost on the machine chosen, the one Auto
  // would take now, or the one Auto found (api/train.js machineCostLine). Without both, nothing is said of it.
  maxRuntime: { type: Number, default: 0 },
  startAllowance: { type: Number, default: null },
  // Why this project's data may not go to the machines AADML rents (its data-use answers; training() ``rented_refused``),
  // '' when it may. Set: only the person's own machines are offered, no Auto and no rented GPU or CPU, and the reason
  // is said with how to change it (ADM-1462 A7; before, they were offered and the start was refused).
  rentedRefused: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue']);
const machines = ref(null); const note = ref(''); const gpuOnly = ref(''); const error = ref(''); const loading = ref(false);
// What the CPU group says when no CPU is offered and the server says why in a few words (``cpu_text``: a Train page,
// whose rented machines train on a GPU while a machine of the person's own may train on its CPU), else
// "this model needs a GPU".
const cpuText = ref('');
// 'auto': Auto (or AADML's own server) is chosen; 'pick': the machine ``modelValue`` names.
const mode = ref('auto');
const aadmlValue = () => props.aadml?.value || '';
const pending = ref(null);              // Auto's find, waiting for the person's approval: { machine, run }
const said = ref('');
const uid = Math.random().toString(36).slice(2, 9);
const AUTO = '__auto';
const NONE_HERE = 'No machine that can run this model is free now where its files are. Choose a GPU or a CPU in another location, or try again in a few minutes. Nothing was started.';

const byKind = k => (machines.value || []).filter(m => (m.kind || 'gpu') === k);
const own = computed(() => byKind('own_machine'));
const fits = m => m.kind !== 'own_machine' || m.fits !== false;
const chosen = computed(() => (machines.value || []).find(m => m.key === props.modelValue) || null);
// Auto's find: the cheapest machine where the files already are (the list comes that location first, cheapest first).
const autoFind = () => (machines.value || []).find(m => m.kind !== 'own_machine' && m.files_here) || null;
const firstOwn = () => own.value.find(fits) || null;

function money(value) { return `$${Number(value).toFixed(2)}`; }
// One of the person's machines by its label (the server's Machine.label, "TITAN (3198bb)"), what it has (machines.specs;
// owner, 2026-11-26), then its own words: it can run this now (and its fee), or why not.
const ownText = m => `${machineLabel(m)} · ${m.specs || `${m.gpu_name || 'CPU'}${m.memory_gb ? `, ${m.memory_gb} GB` : ''}`}: ${fits(m) ? `can run it now, ${m.price_text}` : m.why_not}`;
const rentedText = m => `${m.gpu_name}, ${m.memory_gb} GB, ${m.data_center}${m.soc2 ? ' (SOC 2)' : ' (not SOC 2)'}, ${money(m.usd_per_hour)} an hour${m.stock_text ? ` · ${m.stock_text}` : ''}`;
const none = computed(() => (props.aadml ? `not chosen here: ${props.aadml.title} runs it` : 'none free now'));
const autoText = computed(() => (props.aadml ? `${props.aadml.title} (${props.aadml.small})` : 'Auto: the cheapest free now, you approve it'));
const cpuNone = computed(() => `CPU: ${cpuText.value || (gpuOnly.value ? 'this model needs a GPU' : none.value)}`);
const selected = computed(() => (mode.value === 'auto' ? AUTO : props.modelValue));

// The value Auto (or AADML's own server) sends: AADML's value, else Auto's find now ('' when there is none).
function autoValue() { return props.aadml ? aadmlValue() : autoFind()?.key || ''; }
function sayAuto() {
  said.value = !props.aadml && !autoFind() && byKind('gpu').length + byKind('cpu').length ? NONE_HERE : '';
}

// Only the newest read changes the picker: an older one that answers late is dropped. Live, 2026-12-04 (ADM-1460): going
// from one project's Train page to another's asked first with the previous project's dataset version, and that refusal
// ("Choose the dataset version to train from.") arrived after the right answer and stayed until Read again.
let readSeq = 0;
async function read() {
  const seq = ++readSeq;
  loading.value = true; error.value = '';
  try {
    const found = await props.load();
    if (seq !== readSeq) return;
    machines.value = found.machines || []; note.value = found.note || ''; gpuOnly.value = found.gpu_only || '';
    cpuText.value = found.cpu_text || '';
    const still = mode.value === 'pick' ? machines.value.find(m => m.key === props.modelValue && fits(m)) : null;
    const mine = still ? null : firstOwn();
    if (still || mine) {
      mode.value = 'pick'; said.value = '';
      emit('update:modelValue', (still || mine).key);
    } else if (props.rentedRefused) {
      mode.value = 'pick'; said.value = '';
      emit('update:modelValue', '');
    } else {
      mode.value = 'auto';
      emit('update:modelValue', autoValue());
      sayAuto();
    }
  } catch (e) { if (seq === readSeq) { error.value = e.message; machines.value = machines.value || []; } }
  finally { if (seq === readSeq) loading.value = false; }
}
onMounted(read);
watch(() => props.load, read);

function choose(value) {
  pending.value = null; said.value = '';
  if (value === AUTO) {
    mode.value = 'auto';
    emit('update:modelValue', autoValue());
    sayAuto();
    return;
  }
  const m = (machines.value || []).find(x => x.key === value);
  if (!m || !fits(m)) return;                     // a machine that cannot take it is listed, never chosen
  mode.value = 'pick';
  emit('update:modelValue', m.key);
}
// What the page's Start does: a machine the person chose starts at once; Auto first reads what is free now, takes the
// cheapest that can run the model where its files are and asks the person to approve it.
async function confirm(run) {
  said.value = '';
  if (mode.value !== 'auto' || props.aadml) return run();
  await read();
  if (mode.value !== 'auto') return undefined;    // one of the person's machines can run it now: chosen, shown first
  const found = autoFind();
  if (!found) {
    said.value = byKind('gpu').length + byKind('cpu').length ? NONE_HERE
      : 'Auto found no machine that can run this model free now. Nothing was started.';
    return undefined;
  }
  emit('update:modelValue', found.key);
  pending.value = { machine: found, run };
  return undefined;
}
function approve() { const go = pending.value; pending.value = null; if (go) go.run(); }
function cancel() { pending.value = null; said.value = 'Nothing was started, and nothing was charged.'; }
const describe = m => `${m.gpu_name} (${m.kind === 'cpu' ? 'CPU' : 'GPU'}, ${m.memory_gb} GB) in ${m.data_center}, ${m.soc2 ? 'SOC 2' : 'not SOC 2'}, ${money(m.usd_per_hour)} an hour ($${Number(m.usd_per_second).toFixed(6)} a second), ${m.files_here ? 'its files are already there' : 'its files are copied there first'}`;
const ownChosen = computed(() => mode.value === 'pick' && chosen.value?.kind === 'own_machine');
const rentedChosen = computed(() => mode.value === 'pick' && chosen.value && chosen.value.kind !== 'own_machine');
// None of the person's machines can run it now: each says why, under the dropdown too (a long reason is cut in a
// dropdown on a narrow panel).
const ownNoneFits = computed(() => own.value.length > 0 && !own.value.some(fits));
// The most a run can cost where it would train: the machine Auto found (waiting for approval), the machine chosen, or
// the one Auto would take now. '' on AADML's own server (its page says its own price) and without a time limit.
const costText = computed(() => {
  if (!props.maxRuntime) return '';
  if (pending.value) return machineCostLine(pending.value.machine, props.maxRuntime, props.startAllowance);
  if (mode.value === 'pick') return machineCostLine(chosen.value, props.maxRuntime, props.startAllowance);
  return props.aadml ? '' : machineCostLine(autoFind(), props.maxRuntime, props.startAllowance, { auto: true });
});
defineExpose({ read, confirm, costText });
</script>

<template>
  <fieldset class="machine-picker" :disabled="disabled">
    <legend>{{ legend }}</legend>
    <p v-if="loading && !machines" class="muted">Reading which machines are free now…</p>
    <div v-else-if="error" class="machine-picker-state" role="alert">
      <span class="field-error">{{ error }}</span>
      <UiButton :disabled="loading" @click="read"><RefreshCw :size="14" aria-hidden="true"/> Read again</UiButton>
    </div>
    <div v-else-if="machines && !machines.length && !aadml" class="machine-picker-state">
      <span>No machine that can hold this model is free now.</span>
      <UiButton :disabled="loading" @click="read"><RefreshCw :size="14" aria-hidden="true"/> Read again</UiButton>
    </div>
    <template v-else-if="machines">
      <!-- One dropdown (owner, 2026-11-30): your machines first, each with its own words, then RunPod (Auto, then each
           GPU), then CPU. A machine this model cannot use is listed with the reason and cannot be chosen. -->
      <label class="sr-only" :for="`machine-${uid}`">{{ legend }}</label>
      <select :id="`machine-${uid}`" class="compact-select machine-select" :value="selected" @change="choose($event.target.value)">
        <optgroup label="Your machines">
          <option v-for="m in own" :key="m.key" :value="m.key" :disabled="!fits(m)">{{ ownText(m) }}</option>
          <option v-if="!own.length" disabled value="">None connected for this model</option>
        </optgroup>
        <optgroup v-if="!rentedRefused" :label="aadml ? aadml.title : 'RunPod'">
          <option :value="AUTO">{{ autoText }}</option>
          <option v-for="m in byKind('gpu')" :key="m.key" :value="m.key">{{ rentedText(m) }}</option>
          <option v-if="!byKind('gpu').length" disabled value="">GPU: {{ none }}</option>
        </optgroup>
        <optgroup v-if="!rentedRefused" label="CPU">
          <option v-for="m in byKind('cpu')" :key="m.key" :value="m.key">{{ rentedText(m) }}</option>
          <option v-if="!byKind('cpu').length" disabled value="">{{ cpuNone }}</option>
        </optgroup>
      </select>
      <ul v-if="ownNoneFits && mode === 'auto'" class="machine-own-why" aria-label="Why none of your machines can run it now">
        <li v-for="m in own" :key="m.key"><HardDrive :size="14" aria-hidden="true"/><span><strong>{{ machineLabel(m) }}</strong>: {{ m.why_not }}</span></li>
      </ul>
      <p v-if="rentedRefused" class="machine-rented-off" role="note" data-test="rented-refused">{{ rentedRefused }}</p>
      <p v-if="gpuOnly && !byKind('cpu').length && !rentedRefused" class="machine-gpu-only" role="note">{{ gpuOnly }}</p>
      <p v-if="mode === 'auto' && aadml && !rentedRefused" class="machine-auto">{{ aadml.text }}</p>
      <p v-else-if="mode === 'auto' && !rentedRefused" class="machine-auto">At Start, the cheapest machine free now that can run this model, where its files already are, is found and shown to you; it starts only when you approve it.</p>

      <div v-if="pending" class="machine-found" role="alertdialog" aria-labelledby="found-title" aria-describedby="found-text">
        <strong id="found-title">Auto found a machine</strong>
        <p id="found-text">{{ describe(pending.machine) }}. Use it?</p>
        <div class="machine-found-actions">
          <UiButton variant="primary" @click="approve">Use this machine</UiButton>
          <UiButton @click="cancel">Cancel</UiButton>
        </div>
      </div>
      <p v-if="said" class="machine-said" role="status" aria-live="polite">{{ said }}</p>
      <p v-if="costText" class="machine-cost" aria-live="polite">{{ costText }}</p>

      <p v-if="ownChosen" class="machine-chosen">
        <span><HardDrive :size="14" aria-hidden="true"/>{{ chosen.stock_text || 'Online' }}</span>
        <span v-if="chosen.specs">{{ chosen.specs }}</span>
        <span v-else>{{ chosen.gpu_name || 'CPU only' }}<template v-if="chosen.memory_gb">, {{ chosen.memory_gb }} GB</template></span>
        <strong>{{ chosen.price_text }}, charged by the second</strong>
        <span>What it needs goes to this machine. If the machine is offline it says so; nothing moves to RunPod.</span>
      </p>
      <p v-else-if="rentedChosen" class="machine-chosen">
        <span><MapPin :size="14" aria-hidden="true"/>{{ chosen.data_center }}</span>
        <span v-if="chosen.soc2" class="machine-soc2"><ShieldCheck :size="14" aria-hidden="true"/>SOC 2</span>
        <span v-else>not SOC 2</span>
        <span>{{ chosen.stock_text }}</span>
        <span>{{ chosen.files_here ? 'its files are here' : 'copies its files first (a few minutes)' }}</span>
        <strong>{{ money(chosen.usd_per_hour) }} an hour, ${{ Number(chosen.usd_per_second).toFixed(6) }} a second</strong>
      </p>
      <!-- The note is about the machines AADML rents (their data centers, whether each is SOC 2 Type II): it is not
           said of the person's own machine. -->
      <p class="machine-note muted"><template v-if="!ownChosen">{{ note }}</template>
        <button type="button" class="link-button" :disabled="loading" @click="read">Read again</button></p>
    </template>
  </fieldset>
</template>

<style scoped>
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
.machine-picker { border: 0; padding: 0; margin: 0 0 14px; min-width: 0; }
.machine-picker legend { font-weight: 600; margin-bottom: 8px; color: var(--aadml-navy); }
.machine-auto { margin: 0; font-size: 14px; color: var(--muted); }
.machine-found { margin: 10px 0 0; padding: 12px 14px; border: 1px solid var(--aadml-primary); border-radius: 12px;
  background: var(--aadml-tint); }
.machine-found p { margin: 6px 0 10px; }
.machine-found-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.machine-said { margin: 8px 0 0; font-size: 14px; }
.machine-cost { margin: 8px 0 0; font-size: 14px; color: var(--aadml-navy); font-weight: 600; }
.machine-select { width: 100%; min-height: 44px; margin-bottom: 8px; }
.machine-own-why { list-style: none; margin: 0 0 8px; padding: 0; display: grid; gap: 4px; font-size: 14px; color: var(--muted); }
.machine-own-why li { display: flex; gap: 6px; align-items: flex-start; min-width: 0; overflow-wrap: anywhere; }
.machine-own-why strong { color: var(--aadml-navy); }
.machine-chosen { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; margin: 8px 0 0; font-size: 14px; }
.machine-chosen span { display: inline-flex; align-items: center; gap: 4px; color: var(--muted); }
.machine-chosen .machine-soc2 { color: var(--aadml-teal); }
.machine-chosen strong { color: var(--aadml-navy); }
.machine-gpu-only { margin: 0 0 8px; font-size: 14px; color: var(--aadml-navy); }
.machine-note { font-size: 13px; margin: 8px 0 0; }
.machine-picker-state { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.link-button { background: none; border: 0; padding: 0 0 0 4px; color: var(--aadml-primary); cursor: pointer; font: inherit; }
.link-button:focus-visible { outline: 2px solid var(--aadml-focus); }
</style>
