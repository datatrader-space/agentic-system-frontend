<script setup>
// The "Webcam" tab of the Add video source dialog (ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §10.7): this
// computer's own camera as a video source. The person names it, accepts the same consent as every camera, picks the
// camera (when there are several), sees it, and presses Start webcam: the camera is added (the phone kind with device
// "webcam", api/webcam.js) and this browser sends it exactly as a phone camera sends (api/phoneCamera.js publish, WebRTC
// WHIP to the camera's relay path), so every stream, recording and workflow treats it as a camera. It sends only while
// this tab stays open and this window shows: Stop, closing the window or closing the tab ends it.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { Check, LoaderCircle, Play, Square, Video } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import { CONSENT_TEXT, SOURCE_NAME_LIMIT, sourceFormProblems } from '../api/streaming.js';
import { publish, videoInputs, webcamConstraints, REFUSED_TEXT } from '../api/phoneCamera.js';
import { addWebcam, startWebcam } from '../api/webcam.js';

defineProps({
  consentText: { type: String, default: CONSENT_TEXT },
  projects: { type: Array, default: () => [] },       // [{ ref, name }]: the source's default project, optional
});
const emit = defineEmits(['added']);

const form = ref({ name: '', project: '', consent: false });
const problems = ref({});
const devices = ref([]); const deviceId = ref('');
const state = ref('idle');                            // idle | opening | adding | connecting | live | stopped
const problem = ref(''); const added = ref(null);     // added: { source, said } once the camera is added
const preview = ref(null);
let stream = null; let session = null; let target = null; let run = 0; let gone = false;

const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof globalThis.RTCPeerConnection === 'function';
const busy = computed(() => ['opening', 'adding', 'connecting'].includes(state.value));
const sending = computed(() => state.value === 'connecting' || state.value === 'live');
const stateText = computed(() => ({
  opening: 'Opening the camera…', adding: 'Adding the webcam…', connecting: 'Connecting to AADML…',
  live: 'Sending to AADML. Keep this tab open.', stopped: 'Stopped. Nothing is sent.',
}[state.value] || ''));

async function listCameras() {
  devices.value = await videoInputs();
  if (deviceId.value && !devices.value.some(d => d.id === deviceId.value)) deviceId.value = '';
}
onMounted(listCameras);

function cameraProblem(e) {
  if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return 'The camera was not allowed. Allow the camera for this site in the browser\'s settings, then press Start webcam again.';
  if (e?.name === 'NotReadableError') return 'The camera is in use by another app. Close it, then press Start webcam again.';
  if (e?.name === 'OverconstrainedError' || e?.name === 'NotFoundError') return 'This camera could not be opened. Choose another one.';
  return 'The camera could not be opened. Press Start webcam to try again.';
}
function show(next) {
  stream = next;
  if (preview.value) { preview.value.srcObject = next; preview.value.play?.()?.catch?.(() => { /* a muted preview */ }); }
}
function letGo() {
  const was = session; session = null;
  if (was) was.stop();
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  if (preview.value) preview.value.srcObject = null;
}

async function start() {
  if (busy.value || sending.value) return;
  problem.value = '';
  if (!target) {
    problems.value = sourceFormProblems(form.value, { pushing: true });
    if (Object.keys(problems.value).length) return;
  }
  const mine = ++run;
  state.value = 'opening';
  try { show(await navigator.mediaDevices.getUserMedia(webcamConstraints(deviceId.value))); }
  catch (e) { if (mine === run) { state.value = 'idle'; problem.value = cameraProblem(e); } return; }
  await listCameras();                                // the cameras' names, now that one is allowed
  if (mine !== run || gone) { letGo(); return; }
  if (!target) {
    state.value = 'adding';
    try {
      target = await addWebcam(form.value);
      added.value = { source: target.source, said: target.said };
      emit('added', added.value);
    } catch (e) {
      if (mine !== run) return;
      letGo(); state.value = 'idle';
      if (e?.field && ['name', 'consent', 'project'].includes(e.field)) problems.value = { ...problems.value, [e.field]: e.message };
      else problem.value = e?.message || 'The webcam could not be added. Try again.';
      if (e?.source) { added.value = { source: e.source, said: e.said || '' }; emit('added', added.value); }
      return;
    }
  } else {
    // Each Start after the first asks for a fresh credential: the camera's earlier one stops at once (the server's
    // webcam_start), so a token of an earlier session or another tab never sends again.
    state.value = 'connecting';
    try { target = { ...target, ...(await startWebcam(target.source.id)) }; }
    catch (e) {
      if (mine !== run) return;
      letGo(); state.value = 'stopped';
      problem.value = e?.message || 'The webcam could not be started again. Try again.';
      return;
    }
  }
  if (mine !== run || gone) { letGo(); return; }
  state.value = 'connecting';
  try {
    const made = await publish({
      whipUrl: target.whipUrl, secret: target.secret, stream,
      onState: s => {
        if (mine !== run) return;
        if (s === 'connected') state.value = 'live';
        else if (s === 'failed') { letGo(); state.value = 'stopped'; problem.value = 'The connection to AADML dropped. Press Start webcam to send again.'; }
      },
    });
    if (mine !== run || gone) { made.stop(); return; }
    session = made;
  } catch (e) {
    if (mine !== run) return;
    letGo(); state.value = 'stopped';
    problem.value = e?.code === 'refused' ? REFUSED_TEXT : (e?.message || 'The webcam could not be sent. Press Start webcam to try again.');
  }
}
function stop() {
  run += 1;
  letGo();
  if (state.value !== 'idle') state.value = 'stopped';
}
// Another camera, picked while sending: its picture goes on the sender already sending, so the session goes on.
async function pickCamera(id) {
  deviceId.value = id;
  if (!sending.value || !stream) return;
  const mine = run;
  let next;
  try { next = await navigator.mediaDevices.getUserMedia(webcamConstraints(id)); }
  catch (e) { problem.value = cameraProblem(e); return; }
  if (mine !== run || !session) { next.getTracks().forEach(t => t.stop()); return; }
  const old = stream;
  show(next);
  try { await session.sender?.replaceTrack?.(next.getVideoTracks()[0]); } catch { /* the next start sends it */ }
  old?.getTracks().forEach(t => t.stop());
}
const onLeave = () => stop();
onMounted(() => window.addEventListener('pagehide', onLeave));
onBeforeUnmount(() => { gone = true; window.removeEventListener('pagehide', onLeave); stop(); });
</script>

<template>
  <div class="wc">
    <p class="dialog-description">Use this computer's own camera, sent from this browser: nothing to install. Press Start webcam, allow the camera, and AADML gets its picture like any other camera.</p>
    <p class="notice wc-note" role="note"><Video :size="16" aria-hidden="true"/><span>It sends only while this tab stays open and this window is showing. Stop, closing this window or closing the tab ends it.</span></p>
    <p v-if="!supported" class="field-error" role="alert">This browser cannot send a camera. Use a recent Chrome, Edge, Firefox or Safari.</p>

    <div v-if="added" class="notice wc-added" role="status"><Check :size="16" aria-hidden="true"/><span>{{ added.said || `${added.source?.name || 'The webcam'} is added.` }}</span></div>

    <div class="wc-field">
      <label for="wc-name">Name</label>
      <input id="wc-name" v-model="form.name" class="text-input" type="text" autocomplete="off" :maxlength="SOURCE_NAME_LIMIT + 20" placeholder="Desk webcam"
             :disabled="!!added" :aria-invalid="!!problems.name" aria-describedby="wc-name-error">
      <p id="wc-name-error" class="field-error" aria-live="polite">{{ problems.name }}</p>
    </div>
    <div v-if="projects.length && !added" class="wc-field">
      <label for="wc-project">Default project <span class="wc-optional">(optional)</span></label>
      <select id="wc-project" v-model="form.project" class="text-input">
        <option value="">No default project</option>
        <option v-for="p in projects" :key="p.ref" :value="p.ref">{{ p.name }}</option>
      </select>
    </div>
    <div class="wc-field">
      <label for="wc-camera">Camera</label>
      <select id="wc-camera" class="text-input" :value="deviceId" :disabled="busy || !devices.length" @change="pickCamera($event.target.value)">
        <option value="">{{ devices.length ? 'The browser\'s choice' : 'No camera found yet' }}</option>
        <option v-for="d in devices" :key="d.id || d.label" :value="d.id">{{ d.label }}</option>
      </select>
    </div>
    <div v-if="!added" class="wc-field">
      <label class="wc-consent" :class="{ invalid: !!problems.consent }">
        <input id="wc-consent" v-model="form.consent" type="checkbox" required :aria-invalid="!!problems.consent" aria-describedby="wc-consent-error">
        <span>{{ consentText }}</span>
      </label>
      <p id="wc-consent-error" class="field-error" aria-live="polite">{{ problems.consent }}</p>
    </div>

    <div class="wc-preview">
      <video ref="preview" autoplay muted playsinline aria-label="What the webcam sees"></video>
      <span v-if="state === 'idle' || state === 'stopped'" class="wc-off" aria-hidden="true"><Video :size="22"/></span>
    </div>
    <p v-if="stateText" class="wc-help" role="status" aria-live="polite">{{ stateText }}</p>
    <p v-if="problem" class="field-error" role="alert">{{ problem }}</p>

    <span class="wc-acts">
      <UiButton v-if="!sending" variant="primary" :disabled="busy || !supported" @click="start">
        <LoaderCircle v-if="busy" class="spin" :size="15" aria-hidden="true"/><Play v-else :size="15" aria-hidden="true"/> Start webcam
      </UiButton>
      <UiButton v-else @click="stop"><Square :size="14" aria-hidden="true"/> Stop</UiButton>
    </span>
  </div>
</template>

<style scoped>
.wc{display:grid;gap:12px}
.wc-note{display:flex;gap:8px;align-items:flex-start}
.wc-preview{position:relative;width:100%;max-width:480px;aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:#0f172a}
.wc-preview video{width:100%;height:100%;object-fit:contain}
.wc-off{position:absolute;inset:0;display:grid;place-items:center;color:#cbd5e1}
.wc-acts{display:flex;flex-wrap:wrap;gap:8px}
.wc-added{margin:0}
.wc-field{display:block;min-width:0}
.wc-field > label:not(.wc-consent){display:block;font-size:13px;font-weight:600;color:#1d2a42;margin:0 0 6px}
.wc-optional{font-weight:400;color:#5f6d82}
.wc-field .text-input{display:block;width:100%;min-height:44px;margin:0;padding:10px 12px;font-size:14px}
.wc-field .text-input:focus-visible{outline:2px solid var(--aadml-focus);outline-offset:2px}
.wc-field .field-error{margin:6px 0 0}
.wc-field .field-error:empty{margin:0}
.wc-consent{display:flex;align-items:flex-start;gap:10px;padding:12px 14px;border:1px solid #dce0e8;border-radius:9px;background:#fbfcfe;font-size:13px;line-height:1.5;color:#22304a;cursor:pointer}
.wc-consent.invalid{border-color:#c0394c}
.wc-consent input{width:18px;height:18px;margin-top:1px;flex-shrink:0}
.wc-consent:focus-within{outline:2px solid var(--aadml-focus);outline-offset:2px}
.wc-help{margin:0;font-size:12px;line-height:1.5;color:#5f6d82}
</style>
