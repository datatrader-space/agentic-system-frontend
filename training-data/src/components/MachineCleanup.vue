<script setup>
// One machine's "Disk space" fold on the Your machines page (agent 1.9.12): AADML's own images on the machine, what uses
// each, and, for an Admin, removing the unused ones after confirming the list. The list is a read-only diagnostic
// (`images`); the removal is a CHANGE (backend: machine_diagnostics.CHANGES, machines_api `maintain/`; agent:
// ml/machine_agent/maintain.py) that removes only what is still unused when it runs, never another image or container.
import { computed, onUnmounted, ref } from 'vue';
import { ChevronDown, HardDrive, RefreshCw, Trash2 } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import UiBadge from './UiBadge.vue';
import UiDialog from './UiDialog.vue';
import {
  machinesApi, runDiagnostic, diagnosticWords, cleanupWhy, cleanupPlan, bytesWords, imageName, removalLine,
  containerWhat, MAINTAIN_POLL_MS, MAINTAIN_TRIES, machineLabel,
} from '../api/machines.js';

const props = defineProps({ machine: { type: Object, required: true } });
const open = ref(false);
const why = computed(() => cleanupWhy(props.machine));
const regionId = computed(() => `cleanup-${props.machine.id}`);
const said = ref('');
let gone = false;
onUnmounted(() => { gone = true; });

const list = ref({ busy: false, error: '', words: '', answer: null });
const plan = computed(() => cleanupPlan(list.value.answer));
const images = computed(() => list.value.answer?.images || []);
const total = computed(() => images.value.reduce((sum, image) => sum + (Number(image.size) || 0), 0));

async function look() {
  if (list.value.busy || why.value) return;
  list.value = { ...list.value, busy: true, error: '', words: '' };
  try {
    const request = await runDiagnostic(machinesApi, props.machine.id, 'images', {}, { isGone: () => gone });
    if (gone) return;
    list.value = { busy: false, error: '', words: diagnosticWords(request), answer: request?.state === 'answered' ? request.answer : list.value.answer };
    if (request?.state === 'answered') said.value = `${images.value.length} AADML image${images.value.length === 1 ? '' : 's'} on ${machineLabel(props.machine)}, ${plan.value.images.length} unused.`;
  } catch (e) {
    if (!gone) list.value = { ...list.value, busy: false, error: e.message };
  }
}
function toggle() {
  open.value = !open.value;
  if (open.value && !why.value && !list.value.answer && !list.value.busy) look();
}

// ── the removal: confirmed in the dialog, then asked of the machine ─────────────────────────────────────────────
const confirming = ref(null);                    // the plan the dialog shows (fixed while it is open)
const removal = ref({ busy: false, error: '', words: '', answer: null });
function ask() {
  if (plan.value.empty || removal.value.busy) return;
  confirming.value = { ...plan.value };
  removal.value = { busy: false, error: '', words: '', answer: null };
}
async function confirm() {
  const chosen = confirming.value;
  if (!chosen || removal.value.busy) return;
  removal.value = { busy: true, error: '', words: '', answer: null };
  try {
    const request = await runDiagnostic(machinesApi, props.machine.id, 'remove_unused',
      { images: chosen.images.map(image => image.id), containers: chosen.containers.map(container => container.id) },
      { change: true, isGone: () => gone, tries: MAINTAIN_TRIES, pollMs: MAINTAIN_POLL_MS });
    if (gone) return;
    confirming.value = null;
    removal.value = { busy: false, error: '', words: diagnosticWords(request), answer: request?.state === 'answered' ? request.answer : null };
    if (removal.value.answer) said.value = removalLine(removal.value.answer);
    look();
  } catch (e) {
    if (!gone) removal.value = { busy: false, error: e.message, words: '', answer: null };
  }
}
function cancel() { if (!removal.value.busy) confirming.value = null; }
const createdWords = value => (value ? new Date(value).toLocaleDateString() : '');
</script>

<template>
  <div class="clean">
    <button type="button" class="clean-toggle" :aria-expanded="open" :aria-controls="regionId" @click="toggle">
      <ChevronDown :size="15" aria-hidden="true" :class="{ 'is-open': open }"/> Disk space
    </button>
    <div v-if="open" :id="regionId" class="clean-body" role="region" :aria-label="`Disk space of ${machineLabel(machine)}`">
      <p class="visually-hidden" aria-live="polite">{{ said }}</p>
      <p v-if="why" class="clean-note">{{ why }}</p>
      <template v-else>
        <div class="clean-bar">
          <p class="clean-intro">AADML's own images on this machine. Removing the unused ones frees disk; nothing else on the machine is touched.</p>
          <UiButton :aria-label="`List the AADML images of ${machineLabel(machine)} again`" :disabled="list.busy" @click="look">
            <RefreshCw :size="14" aria-hidden="true" :class="{ spin: list.busy }"/> {{ list.busy ? 'Asking the machine…' : 'Refresh' }}
          </UiButton>
        </div>
        <p v-if="list.error" class="field-error" role="alert">{{ list.error }}</p>
        <p v-else-if="list.words" class="clean-note" role="status">{{ list.words }}</p>
        <p v-if="list.busy && !list.answer" class="clean-empty">Asking the machine for its images…</p>

        <template v-if="list.answer">
          <p class="clean-summary">
            <HardDrive :size="15" aria-hidden="true"/>
            <span>{{ images.length }} AADML image{{ images.length === 1 ? '' : 's' }}, {{ bytesWords(total) }}. <strong>{{ plan.images.length }} unused</strong>{{ plan.images.length ? ` (up to ${bytesWords(plan.bytes)})` : '' }}{{ plan.containers.length ? `, ${plan.containers.length} leftover container${plan.containers.length === 1 ? '' : 's'}` : '' }}.</span>
          </p>
          <p v-if="!images.length" class="clean-empty">No AADML image is on the machine.</p>
          <ul v-if="images.length" class="clean-list" :aria-label="`AADML images on ${machineLabel(machine)}`">
            <li v-for="image in images" :key="image.id" class="clean-row">
              <span class="clean-row-main">
                <strong>{{ imageName(image) }}</strong>
                <span>{{ bytesWords(image.size) }}<template v-if="createdWords(image.created)"> · made {{ createdWords(image.created) }}</template></span>
                <span v-if="image.in_use && image.why?.length" class="clean-why">{{ image.why.join('; ') }}</span>
              </span>
              <UiBadge :tone="image.in_use ? 'green' : 'neutral'">{{ image.in_use ? 'In use' : 'Unused' }}</UiBadge>
            </li>
          </ul>
          <template v-if="plan.containers.length">
            <h4 class="clean-head">Stopped leftover containers</h4>
            <ul class="clean-list">
              <li v-for="c in plan.containers" :key="c.id" class="clean-row">
                <span class="clean-row-main"><strong>{{ c.name || c.id.slice(0, 12) }}</strong><span>{{ containerWhat({ labels: { 'aadml.kind': c.kind, 'aadml.job': c.job } }) }} · {{ c.status || c.state }}</span></span>
                <UiBadge tone="neutral">Leftover</UiBadge>
              </li>
            </ul>
          </template>
          <div class="clean-actions">
            <UiButton :disabled="plan.empty || removal.busy" @click="ask">
              <Trash2 :size="14" aria-hidden="true"/> Remove unused…
            </UiButton>
          </div>
        </template>

        <section v-if="removal.answer || removal.words || removal.error" class="clean-result" :aria-labelledby="`${regionId}-result`">
          <h4 :id="`${regionId}-result`">The last removal</h4>
          <p v-if="removal.error" class="field-error" role="alert">{{ removal.error }}</p>
          <p v-else-if="removal.words" class="clean-note" role="status">{{ removal.words }}</p>
          <template v-if="removal.answer">
            <p class="clean-done" role="status">{{ removalLine(removal.answer) }}</p>
            <ul v-if="removal.answer.removed?.images?.length" class="clean-plain" aria-label="Removed images">
              <li v-for="image in removal.answer.removed.images" :key="image.id">Removed {{ imageName(image) }} ({{ bytesWords(image.size) }})</li>
            </ul>
            <ul v-if="removal.answer.failed?.length" class="clean-plain" aria-label="Not removed">
              <li v-for="f in removal.answer.failed" :key="f.id" class="clean-failed">Not removed: {{ f.name || imageName(f) }}: {{ f.error }}</li>
            </ul>
            <details v-if="removal.answer.kept?.length" class="clean-kept">
              <summary>Kept ({{ removal.answer.kept.length }}) and why</summary>
              <ul class="clean-plain">
                <li v-for="k in removal.answer.kept" :key="k.id">{{ k.names?.length ? imageName(k) : k.id.replace(/^sha256:/, '').slice(0, 12) }}: {{ k.why }}</li>
              </ul>
            </details>
          </template>
        </section>
      </template>
    </div>

    <UiDialog :open="!!confirming" :title="confirming ? `Remove unused images from ${machineLabel(machine)}?` : ''" @close="cancel">
      <template v-if="confirming">
        <p class="dialog-description">
          These go from the machine, up to {{ bytesWords(confirming.bytes) }} freed. Anything in use when the machine runs this is kept,
          and nothing that is not AADML's is touched. An image AADML needs again later is downloaded again.
        </p>
        <ul class="clean-plain clean-dialog-list" aria-label="What will be removed">
          <li v-for="image in confirming.images" :key="image.id">{{ imageName(image) }}, {{ bytesWords(image.size) }}</li>
          <li v-for="c in confirming.containers" :key="c.id">Leftover container {{ c.name || c.id.slice(0, 12) }}</li>
        </ul>
        <p v-if="removal.busy" class="clean-note" role="status">Removing… this can take a few minutes for large images.</p>
        <p v-if="removal.error" class="field-error" role="alert">{{ removal.error }}</p>
        <div class="dialog-actions">
          <UiButton :disabled="removal.busy" @click="cancel">Cancel</UiButton>
          <UiButton variant="primary" :disabled="removal.busy" @click="confirm">{{ removal.busy ? 'Removing…' : `Remove ${confirming.images.length + confirming.containers.length}` }}</UiButton>
        </div>
      </template>
    </UiDialog>
  </div>
</template>

<style scoped>
.clean{margin-top:2px}
.clean-toggle{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 4px;border:0;background:none;color:#52627b;font:inherit;font-size:13px;font-weight:550;cursor:pointer}
.clean-toggle:hover{color:var(--aadml-primary)}
.clean-toggle:focus-visible{outline:3px solid var(--aadml-outline);outline-offset:2px;border-radius:4px}
.clean-toggle svg{transition:transform .15s}
.clean-toggle svg.is-open{transform:rotate(180deg)}
.clean-body{border:1px solid #e3e8ef;border-radius:10px;background:#fff;padding:10px 12px;margin-top:4px;display:grid;gap:10px}
.clean-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.clean-intro,.clean-empty{font-size:12.5px;color:#475569;margin:0;max-width:70ch}
.clean-note{font-size:12.5px;color:#41506a;background:var(--aadml-tint);border:1px solid var(--aadml-soft);border-radius:8px;padding:8px 10px;margin:0}
.clean-summary{display:flex;align-items:center;gap:8px;font-size:12.5px;color:#1d2a42;margin:0}
.clean-summary svg{color:#52627b;flex:none}
.clean-head{margin:4px 0 0;font-size:13px;color:#0f172a}
.clean-list{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.clean-row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;padding:8px 10px;border:1px solid #e3e8ef;border-radius:8px;background:#f8f9fb}
.clean-row-main{display:grid;gap:2px;min-width:0}
.clean-row-main strong{font-size:12.5px;color:#1d2a42;overflow-wrap:anywhere}
.clean-row-main span{font-size:12px;color:#7b889e;overflow-wrap:anywhere}
.clean-row-main .clean-why{color:#52627b}
.clean-actions{display:flex;justify-content:flex-end}
.clean-result{border-top:1px solid #e9ecf2;padding-top:10px;display:grid;gap:6px}
.clean-result h4{margin:0;font-size:13px;color:#0f172a}
.clean-done{font-size:12.5px;color:#1d2a42;margin:0;font-weight:550}
.clean-plain{margin:0;padding-left:18px;font-size:12.5px;color:#41506a;display:grid;gap:3px;overflow-wrap:anywhere}
.clean-failed{color:#9f1239}
.clean-kept summary{min-height:44px;align-content:center;font-size:12.5px;color:#52627b;cursor:pointer}
.clean-kept summary:focus-visible{outline:3px solid var(--aadml-outline);outline-offset:2px}
.clean-dialog-list{max-height:240px;overflow:auto;margin:10px 0}
.spin{animation:spin 1s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media(prefers-reduced-motion:reduce){.spin{animation:none}.clean-toggle svg{transition:none}}
</style>
