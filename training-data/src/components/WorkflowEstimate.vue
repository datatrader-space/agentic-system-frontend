<script setup>
// What labelling the chosen photos with a published workflow costs, said before anything runs (ADM-1448 Phase 5;
// backend app_api.detect_estimate, workflow_label.estimate). Read again when the workflow or the number of photos
// changes; a refusal (a workflow that cannot run now, one not offered here) is shown in the server's words and handed to
// the parent (``refused``), which keeps its run button off. Nothing is run or charged by this read. One component for the
// editor's Label Assist and the Auto Label screen, so the two never say it differently.
import { computed, ref, watch } from 'vue';
import { Wallet } from 'lucide-vue-next';
import { api } from '../api/annotate.js';
import { isWorkflowSource, workflowEstimateWords } from '../sourceFamilies.js';

const props = defineProps({
  projectRef: { type: String, required: true },
  source: { type: Object, default: null },
  photos: { type: Number, default: 1 },
});
const emit = defineEmits(['refused']);
const state = ref({ loading: false, body: null, error: '' });
const words = computed(() => workflowEstimateWords(state.value.body));
let asked = 0;

async function read() {
  const mine = ++asked;
  const source = props.source;
  if (!isWorkflowSource(source) || source.unavailable || !(props.photos > 0)) {
    state.value = { loading: false, body: null, error: '' }; emit('refused', ''); return;
  }
  state.value = { loading: true, body: null, error: '' };
  try {
    const body = await api.detectEstimate(props.projectRef, source.id, props.photos);
    if (mine !== asked) return;
    state.value = { loading: false, body, error: '' }; emit('refused', '');
  } catch (e) {
    if (mine !== asked) return;
    const error = e?.message || 'What this costs could not be read.';
    state.value = { loading: false, body: null, error };
    // A refusal stops the run; a lost answer (no connection, a timeout) only says so.
    emit('refused', e?.code === 'network' || e?.code === 'timeout' ? '' : error);
  }
}
watch(() => [props.projectRef, props.source?.id, props.source?.unavailable, props.photos], read, { immediate: true });
</script>

<template>
  <div v-if="state.loading || state.body || state.error" class="wf-estimate" aria-live="polite" data-test="wf-estimate">
    <p v-if="state.loading" class="wf-estimate-line"><Wallet :size="14" aria-hidden="true"/> Working out what this costs…</p>
    <p v-else-if="state.error" class="field-error" role="alert">{{ state.error }}</p>
    <template v-else>
      <p class="wf-estimate-line"><Wallet :size="14" aria-hidden="true"/> <span>{{ words.text }}</span></p>
      <p v-if="words.note" class="wf-estimate-note">{{ words.note }}</p>
    </template>
  </div>
</template>

<style scoped>
.wf-estimate{display:flex;flex-direction:column;gap:4px;padding:10px 12px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc}
.wf-estimate p{margin:0}
.wf-estimate-line{display:flex;align-items:flex-start;gap:6px;font-size:13px;line-height:1.5;color:#1e293b}
.wf-estimate-line svg{flex:none;margin-top:3px;color:var(--aadml-primary)}
.wf-estimate-note{font-size:12px;line-height:1.5;color:#475569}
</style>
