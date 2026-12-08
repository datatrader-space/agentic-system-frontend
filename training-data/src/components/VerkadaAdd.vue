<script setup>
// Add the cameras of a Verkada organisation (ADM-843; backend verkada.py): no connector to install. The person gives
// the organisation's region, its ID and an API key that may use the Streaming API, asks for the organisation's
// cameras, ticks the ones to add and confirms the same consent as every camera. The key is sent only to AADML, kept
// sealed on each camera and never shown again; the form forgets it once the cameras are added.
import { computed, ref } from 'vue';
import { Cloud, LoaderCircle } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import { videoSources, CONSENT_TEXT } from '../api/streaming.js';

const props = defineProps({
  consentText: { type: String, default: CONSENT_TEXT },
  projects: { type: Array, default: () => [] },
});
const emit = defineEmits(['added']);

const REGIONS = [{ value: 'us', label: 'United States' }, { value: 'us-oh', label: 'United States (second region)' },
  { value: 'eu', label: 'Europe' }, { value: 'au', label: 'Australia' }, { value: 'gov', label: 'GovCloud' }];
const form = ref({ region: '', org_id: '', api_key: '', project: '', consent: false });
const cameras = ref(null); const chosen = ref([]);
const busy = ref(false); const error = ref(''); const fieldErrors = ref({}); const said = ref('');
const canFind = computed(() => form.value.region && form.value.org_id.trim() && form.value.api_key.trim() && !busy.value);
const canAdd = computed(() => chosen.value.length > 0 && form.value.consent && !busy.value);

async function find() {
  busy.value = true; error.value = ''; fieldErrors.value = {}; said.value = '';
  try {
    const answer = await videoSources.verkadaCameras({ region: form.value.region, org_id: form.value.org_id.trim(), api_key: form.value.api_key.trim() });
    cameras.value = answer?.cameras || [];
    chosen.value = [];
  } catch (e) {
    if (e?.field) fieldErrors.value = { [e.field]: e.message }; else error.value = e?.message || 'Verkada could not be asked.';
  } finally { busy.value = false; }
}
async function add() {
  busy.value = true; error.value = '';
  let added = 0; let last = null;
  for (const id of chosen.value) {
    const camera = cameras.value.find(c => c.camera_id === id);
    try {
      last = await videoSources.add({ kind: 'verkada', region: form.value.region, org_id: form.value.org_id.trim(),
        api_key: form.value.api_key.trim(), camera_id: id, name: camera?.name || '', project: form.value.project || null,
        consent: true });
      added += 1;
    } catch (e) {
      error.value = `${camera?.name || 'A camera'}: ${e?.message || 'it could not be added.'}`;
      break;
    }
  }
  busy.value = false;
  if (added) {
    said.value = `${added} Verkada camera${added === 1 ? ' is' : 's are'} added.`;
    form.value.api_key = ''; cameras.value = null; chosen.value = [];
    emit('added', { ...last, said: said.value });
  }
}
</script>

<template>
  <div class="vk">
    <p class="dialog-description">Add the cameras of a Verkada organisation, with no connector to install.</p>
    <p class="vs-help">In Verkada Command, an organisation admin makes an API key that may use the Streaming API (Organization Settings, API). The organisation ID is the ID of that organisation.</p>
    <form v-if="!cameras" class="vk-form" @submit.prevent="find">
      <div class="vs-row">
        <div class="vs-field"><label for="vk-region">Region</label>
          <select id="vk-region" v-model="form.region" class="text-input" required :aria-invalid="!!fieldErrors.region"><option value="" disabled>Choose a region</option><option v-for="r in REGIONS" :key="r.value" :value="r.value">{{ r.label }}</option></select>
          <p v-if="fieldErrors.region" class="field-error">{{ fieldErrors.region }}</p></div>
        <div class="vs-field"><label for="vk-org">Organisation ID</label>
          <input id="vk-org" v-model="form.org_id" class="text-input" type="text" autocomplete="off" spellcheck="false" required :aria-invalid="!!fieldErrors.org_id">
          <p v-if="fieldErrors.org_id" class="field-error">{{ fieldErrors.org_id }}</p></div>
      </div>
      <div class="vs-field"><label for="vk-key">API key</label>
        <input id="vk-key" v-model="form.api_key" class="text-input" type="password" autocomplete="off" required aria-describedby="vk-key-help" :aria-invalid="!!fieldErrors.api_key">
        <p id="vk-key-help" class="vs-help">Kept encrypted on each camera you add and never shown again.</p>
        <p v-if="fieldErrors.api_key" class="field-error">{{ fieldErrors.api_key }}</p></div>
      <UiButton type="submit" variant="primary" :disabled="!canFind"><LoaderCircle v-if="busy" class="spin" :size="14" aria-hidden="true"/><Cloud v-else :size="14" aria-hidden="true"/> Find the cameras</UiButton>
    </form>
    <div v-else class="vk-list">
      <p v-if="!cameras.length" class="vs-help" role="status">The organisation has no camera this key may stream.</p>
      <fieldset v-else>
        <legend>Cameras of the organisation</legend>
        <label v-for="c in cameras" :key="c.camera_id" class="vk-cam"><input v-model="chosen" type="checkbox" :value="c.camera_id"> <span><strong>{{ c.name }}</strong><small>{{ [c.site, c.model, c.status].filter(Boolean).join(' · ') }}</small></span></label>
      </fieldset>
      <div v-if="projects.length" class="vs-field"><label for="vk-project">Project (optional)</label>
        <select id="vk-project" v-model="form.project" class="text-input"><option value="">None</option><option v-for="p in projects" :key="p.ref" :value="p.ref">{{ p.name }}</option></select></div>
      <label class="vk-consent"><input v-model="form.consent" type="checkbox"> <span>{{ props.consentText }}</span></label>
      <div class="vk-acts">
        <UiButton variant="primary" :disabled="!canAdd" @click="add"><LoaderCircle v-if="busy" class="spin" :size="14" aria-hidden="true"/> Add {{ chosen.length || '' }} camera{{ chosen.length === 1 ? '' : 's' }}</UiButton>
        <UiButton :disabled="busy" @click="cameras = null">Back</UiButton>
      </div>
    </div>
    <p v-if="error" class="field-error" role="alert">{{ error }}</p>
    <p v-if="said" class="vs-help" role="status">{{ said }}</p>
  </div>
</template>

<style scoped>
.vk,.vk-form,.vk-list{display:grid;gap:10px}
.vk-list fieldset{border:0;padding:0;margin:0;display:grid;gap:6px;max-height:280px;overflow:auto}
.vk-list legend{font-weight:600;margin-bottom:6px}
.vk-cam{display:flex;gap:8px;align-items:flex-start;min-height:44px;padding:6px 0}
.vk-cam span{display:grid}
.vk-cam small{color:var(--muted,#5b6475)}
.vk-consent{display:flex;gap:8px;align-items:flex-start;font-size:14px}
.vk-acts{display:flex;gap:8px;flex-wrap:wrap}
.spin{animation:vk-spin 1.1s linear infinite}
@keyframes vk-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.spin{animation:none}}
</style>
