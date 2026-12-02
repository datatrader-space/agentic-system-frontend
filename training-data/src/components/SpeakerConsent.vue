<script setup>
// A voice project's speakers (backend items.record_consent, Video Studio's likeness consent statement): a recording is
// taken only under a recorded, unrevoked consent, so the upload asks for one first. Revoking keeps the recordings out of
// every new dataset version; versions already made are not changed.
import { computed, onMounted, ref } from 'vue';
import { ShieldCheck, UserRound, Ban } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import UiBadge from './UiBadge.vue';
import UiDialog from './UiDialog.vue';
import { itemsApi, activeSpeakers } from '../api/items.js';
const props = defineProps({ project: Object, modelValue: String });
const emit = defineEmits(['update:modelValue']);
const rows = ref([]); const statement = ref(''); const version = ref(''); const loading = ref(true); const loadError = ref('');
const name = ref(''); const basis = ref(''); const agreed = ref(false); const busy = ref(false); const error = ref(''); const errorField = ref('');
const revoking = ref(null); const revokeError = ref('');
const active = computed(() => activeSpeakers(rows.value));
const may = computed(() => (props.project?.rights || []).includes('upload'));
async function load() {
  loading.value = true; loadError.value = '';
  try {
    const body = await itemsApi.speakers(props.project.ref);
    rows.value = body.speakers || []; statement.value = body.statement || ''; version.value = body.statement_version || '';
    if (!active.value.some(r => r.id === props.modelValue)) emit('update:modelValue', active.value[0]?.id || '');
  } catch (e) { loadError.value = e.message; } finally { loading.value = false; }
}
onMounted(load);
async function record() {
  error.value = ''; errorField.value = '';
  if (!name.value.trim()) { error.value = 'Name the speaker.'; errorField.value = 'speaker_name'; return; }
  if (!basis.value) { error.value = 'Choose whether this is you or someone whose written permission you hold.'; errorField.value = 'basis'; return; }
  if (!agreed.value) { error.value = 'Agree to the statement to record the consent.'; errorField.value = 'agree'; return; }
  busy.value = true;
  try {
    const body = await itemsApi.recordSpeaker(props.project.ref, name.value.trim(), basis.value);
    rows.value = [body.speaker, ...rows.value]; emit('update:modelValue', body.speaker.id);
    name.value = ''; basis.value = ''; agreed.value = false;
  } catch (e) { error.value = e.message; errorField.value = e.field || ''; } finally { busy.value = false; }
}
async function revoke() {
  const row = revoking.value; if (!row) return; busy.value = true; revokeError.value = '';
  try {
    const body = await itemsApi.revokeSpeaker(props.project.ref, row.id);
    rows.value = rows.value.map(r => (r.id === row.id ? body.speaker : r)); revoking.value = null;
    if (props.modelValue === row.id) emit('update:modelValue', active.value[0]?.id || '');
  } catch (e) { revokeError.value = e.message; } finally { busy.value = false; }
}
</script>
<template>
  <section class="panel speaker-consent" aria-labelledby="speaker-heading">
    <h2 id="speaker-heading"><ShieldCheck :size="18" aria-hidden="true" /> The speaker’s consent</h2>
    <p class="field-help">A voice model speaks in one person’s voice. Their recordings are taken only after their consent is recorded here, and each recording names it.</p>
    <p v-if="loading" role="status">Loading the speakers…</p>
    <p v-else-if="loadError" class="field-error" role="alert">{{ loadError }} <UiButton @click="load">Try again</UiButton></p>
    <template v-else>
      <fieldset v-if="rows.length" class="speaker-list"><legend>Recordings are taken under</legend>
        <div v-for="row in rows" :key="row.id" :class="['speaker-row', { revoked: row.revoked }]">
          <label><input type="radio" name="speaker" :value="row.id" :checked="modelValue === row.id" :disabled="row.revoked" @change="emit('update:modelValue', row.id)">
            <UserRound :size="16" aria-hidden="true" /><span><strong>{{ row.speaker_name }}</strong><small>{{ row.basis === 'self' ? 'Their own consent' : 'Written permission held' }} · agreed {{ new Date(row.agreed_at).toLocaleDateString() }} · {{ row.recordings }} recording{{ row.recordings === 1 ? '' : 's' }}</small></span></label>
          <UiBadge v-if="row.revoked">Revoked</UiBadge>
          <UiButton v-else-if="may" :aria-label="`Revoke the consent of ${row.speaker_name}`" @click="revoking = row; revokeError = ''"><Ban :size="14" aria-hidden="true" /> Revoke</UiButton>
        </div>
      </fieldset>
      <p v-else class="empty-line">No consent is recorded yet. Record the speaker’s consent below before uploading their recordings.</p>
      <form v-if="may" class="speaker-form" novalidate @submit.prevent="record">
        <h3>Record a speaker’s consent</h3>
        <blockquote class="consent-statement">{{ statement }}<small v-if="version">Statement version {{ version }}</small></blockquote>
        <label class="field-label" for="speaker-name">The speaker’s name</label>
        <input id="speaker-name" v-model="name" class="text-input" maxlength="200" autocomplete="off" :aria-invalid="errorField === 'speaker_name'" placeholder="e.g. Sara Khan…">
        <fieldset class="basis"><legend>Who is speaking?</legend>
          <label><input v-model="basis" type="radio" name="basis" value="self"> I am the speaker</label>
          <label><input v-model="basis" type="radio" name="basis" value="permission"> Someone whose written permission I hold</label>
        </fieldset>
        <label class="check-line"><input v-model="agreed" type="checkbox"> I agree to the statement above for this speaker</label>
        <p v-if="error" class="field-error" role="alert">{{ error }}</p>
        <UiButton type="submit" variant="primary" :disabled="busy">{{ busy ? 'Recording…' : 'Record consent' }}</UiButton>
      </form>
    </template>
    <UiDialog :open="!!revoking" :title="revoking ? `Revoke the consent of ${revoking.speaker_name}` : 'Revoke consent'" @close="revoking = null">
      <p class="dialog-description">No new recording is taken under it, and none of its {{ revoking?.recordings ?? 0 }} recordings goes into a new dataset version. Versions already made are not changed. This cannot be undone: a new consent is recorded again if the speaker agrees again.</p>
      <p v-if="revokeError" class="field-error" role="alert">{{ revokeError }}</p>
      <div class="dialog-actions"><UiButton @click="revoking = null">Keep it</UiButton><UiButton variant="primary" class="danger-fill" :disabled="busy" @click="revoke">{{ busy ? 'Revoking…' : 'Revoke consent' }}</UiButton></div>
    </UiDialog>
  </section>
</template>
<style scoped>
.speaker-consent h2{display:flex;align-items:center;gap:8px;font-size:17px}.speaker-consent>.field-help{margin:6px 0 14px}
.speaker-list{border:0;padding:0;margin:0 0 18px}.speaker-list legend{font-weight:600;font-size:13px;margin-bottom:8px}
.speaker-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid var(--border)}
.speaker-row label{display:flex;align-items:center;gap:10px;min-height:44px;cursor:pointer;min-width:0}.speaker-row label span{display:flex;flex-direction:column;min-width:0}
.speaker-row small{color:var(--muted);font-size:12px}.speaker-row.revoked{opacity:.65}.speaker-row.revoked label{cursor:default}
.empty-line{font-size:13px;color:#475569;margin-bottom:14px}
.speaker-form h3{font-size:15px;margin:6px 0 10px}.consent-statement{margin:0 0 14px;padding:12px 14px;border-left:3px solid var(--aadml-primary);background:var(--aadml-tint);border-radius:0 8px 8px 0;font-size:13px;line-height:1.6}
.consent-statement small{display:block;margin-top:6px;color:var(--muted)}
.basis{border:0;padding:0;margin:14px 0}.basis legend{font-weight:600;font-size:13px;margin-bottom:6px}.basis label{display:flex;align-items:center;gap:8px;min-height:44px;font-size:13px}
.check-line{display:flex;align-items:center;gap:8px;min-height:44px;font-size:13px;margin-bottom:8px}
</style>
