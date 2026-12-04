<script setup>
// The workspace's Models page: the models trained in its projects (a Labeller's projects are left out), the published
// models with trying one as it is published, and how often each project's deployed model was called. Every rule is
// the backend's (app_api.py workspace/models/, published/<key>/…, workspace/deployments/).
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import { Activity, RefreshCw, ShieldCheck, Rocket, Boxes, Box, WandSparkles, ChartNoAxesCombined, Plus, Upload, Search, Play, Square, X, Check, Code, Copy, Clock, KeyRound, Globe, Wallet, Download, ImageIcon, Film } from 'lucide-vue-next';
import '../models-workspace.css';
import DeploymentHeader from './DeploymentHeader.vue';
import DeploymentMetrics from './DeploymentMetrics.vue';
import UiButton from './UiButton.vue';
import MachinePicker from './MachinePicker.vue';
import DownloadBar from './DownloadBar.vue';
import UiBadge from './UiBadge.vue';
import UiDialog from './UiDialog.vue';
import PipelineResult from './PipelineResult.vue';
import TaskTry from './TaskTry.vue';
import CameraTry from './CameraTry.vue';
import { cameraKind, cameraWhat } from '../api/cameraTry.js';
import { takesTaskTry } from '../api/taskTry.js';
import AssistantChat from './AssistantChat.vue';
import PredictionResult from './PredictionResult.vue';
import OpenModels from './OpenModels.vue';
import { takeAddAsk } from '../api/openModels.js';
import { anySnippet, callCostText, catalogue, useSnippet, USE_LANGUAGES, SDK_INSTALL } from '../api/models.js';
import { PHOTO_TYPES, percent, confidenceFloor } from '../api/trial.js';
import { workspaceApi, publishedApi, modelKeysApi, projectLink, trySteps, modelName, timeAgo, hostedTry, freeLeftAfter, freeTriesUsed, whenStarted, startingLine,
  mediaKindName, makesVideo, needsPhoto, sizeChoices, defaultSize, VIDEO_SECONDS, VIDEO_FPS, generateBody,
  isTryOn, tryOnBody, TRY_ON_CATEGORIES, GARMENT_PHOTO_TYPES, IMAGE_GUIDANCE } from '../api/workspace.js';

const emit = defineEmits(['create', 'navigate']);
// "Ready-to-use models" are AADML's own: used as they are, never trained here (a base model a run trains from is in
// its project's Train tab; the owner, 2026-10-28).
const tabs = [{ id: 'mine', name: 'My models', icon: Boxes }, { id: 'ready', name: 'Ready-to-use models', icon: WandSparkles }, { id: 'open', name: 'Open models', icon: Globe }, { id: 'usage', name: 'Usage', icon: ChartNoAxesCombined }];
// A Train page asked for its kind's proven base model (api/openModels askToAdd): the Open models tab opens with it searched.
const askedRepo = takeAddAsk();
const active = ref(askedRepo ? 'Open models' : 'My models');
const data = ref(null); const error = ref(''); const loading = ref(false); const statusFilter = ref('');
const words = ref(''); const project = ref(''); const kindFilter = ref(''); const familyFilter = ref('');

async function load() {
  if (loading.value) return;
  loading.value = true;
  try { data.value = await workspaceApi.models(); error.value = ''; }
  catch (e) { error.value = e.message; data.value = data.value || { models: [], catalogue: [], may: { try: false } }; }
  finally { loading.value = false; }
}
load();

const projects = computed(() => [...new Map((data.value?.models || []).map(m => [m.project.ref, m.project.name])).entries()]);
const models = computed(() => (data.value?.models || []).filter(m => (!project.value || m.project.ref === project.value) && (!statusFilter.value || m.state === statusFilter.value)
  && `${m.name} ${m.version} ${m.project.name} ${m.trains}`.toLowerCase().includes(words.value.trim().toLowerCase())));
const kinds = computed(() => [...new Set(catalogue(data.value?.catalogue).map(row => row.kind))]);
const shown = computed(() => catalogue(data.value?.catalogue, words.value, kindFilter.value, familyFilter.value));
// Ready now first and in full; coming soon apart and compact: what can be used today is what the page is for.
const readyRows = computed(() => shown.value.filter(row => !row.coming));
const comingRows = computed(() => shown.value.filter(row => row.coming));
const familyName = row => ((row.family || 'vision') === 'llm' ? 'Chat' : 'Photo');
const day = iso => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
watch(active, () => { statusFilter.value = ''; words.value = ''; kindFilter.value = ''; familyFilter.value = ''; project.value = ''; if (active.value === 'Usage' && !usage.value) loadUsage(); });

function moveTab(event) {
  let index = tabs.findIndex(item => item.name === active.value);
  if (event.key === 'Home') index = 0;
  else if (event.key === 'End') index = tabs.length - 1;
  else if (event.key === 'ArrowRight') index = (index + 1) % tabs.length;
  else if (event.key === 'ArrowLeft') index = (index - 1 + tabs.length) % tabs.length;
  else return;
  event.preventDefault(); active.value = tabs[index].name;
  event.currentTarget.parentElement.children[index]?.focus();
}
function clearFilters() { words.value = ''; project.value = ''; statusFilter.value = ''; kindFilter.value = ''; familyFilter.value = ''; }
const registryStates = computed(() => [...new Map((data.value?.models || []).map(m => [m.state, m.state_label])).entries()]);
const registryMetrics = computed(() => [
  { label: 'Trained models', value: data.value?.models?.length || 0, hint: 'In the current registry view', icon: Boxes },
  { label: 'Deployed versions', value: (data.value?.models || []).filter(m => m.live_in?.length).length, hint: 'Live in staging or production', icon: Rocket },
  { label: 'Projects', value: projects.value.length, hint: 'With registered models', icon: Box },
]);
const catalogMetrics = computed(() => [
  { label: 'Available now', value: catalogue(data.value?.catalogue).filter(row => !row.coming).length, hint: 'Published models to explore', icon: WandSparkles },
  { label: 'Model tasks', value: kinds.value.length, hint: 'Across the full catalogue', icon: Boxes },
  { label: 'Coming soon', value: catalogue(data.value?.catalogue).filter(row => row.coming).length, hint: 'Preview future capabilities', icon: Clock },
]);

// ── trying a published model ─────────────────────────────────────────────────────────────────────
const trying = ref(null); const state = ref(null); const busy = ref(false); const said = ref(''); const tryError = ref('');
// The GPU and location the person picks before a start (MachinePicker); the server reads the choice again.
const machine = ref('');
const picker = ref(null);
const startOn = () => (picker.value ? picker.value.confirm(() => act('start')) : act('start'));
const loadMachines = computed(() => { const key = trying.value?.key; return () => publishedApi.machines(key); });
const file = ref(null); const photoUrl = ref(''); const answer = ref(null); const asking = ref(false); const least = ref(0);
// The slider starts at the least confidence the model sends back (trial.js confidenceFloor).
const floor = computed(() => confidenceFloor(state.value));
watch(floor, f => { if (Number(least.value) < f) least.value = f; });
// A ready-to-use model on a platform server (``served: 'platform'``, SAM 3) is hosted by AADML (``state.hosted``;
// FIND_OBJECTS_AND_OWN_CLASSES_PLAN.md section 10): nothing to make ready or start, no place to choose; AADML alone starts
// and stops it. Trying it is free up to its tries a day (``free_left`` of ``free_per_day``); use in a project is charged
// per image (``price_per_image``). After today's free tries the server refuses in its own words (429 free_tries_used).
const onPlatform = computed(() => (state.value?.served || trying.value?.served) === 'platform');
// A workspace's own open model (its row has the Hub ``repo``; app_api.open_model_rows) is tried in the same side panel:
// on a server started when it is needed, charged by the second, never free. What it is called with follows its kind as
// the backend serves it (platform_servers.OPEN_SERVED) until its state says so.
const OPEN_CALLS = { chat: 'chat', photo: 'pipeline', image_gen: 'media', video_gen: 'media' };
const isOpen = computed(() => Boolean(trying.value?.repo));
const tryCall = computed(() => state.value?.call || trying.value?.call || (isOpen.value ? OPEN_CALLS[trying.value?.kind] || '' : ''));
const hosted = computed(() => hostedTry(state.value));
const freeUsed = ref('');
// What SAM 3 is asked to find, named by the person: nothing is filled in (owner, 2026-11-16 and 2026-11-19, ADM-1182).
// The server takes up to 8 names of up to 60 characters (platform_servers.MAX_CLASSES); a comma would split a name.
const MAX_CLASSES = 8;
const classes = ref([]);
const classText = ref('');
const findsByName = computed(() => onPlatform.value && state.value?.call === 'segment');
// The admin's chat and photo models hosted for everyone (ADM-1365 phase 2b): Try is free up to its tries a day too.
const readyChat = computed(() => onPlatform.value && state.value?.call === 'chat' && !isOpen.value);
// An open chat model: its messages go to its own server (published/<key>/chat/), not to a Try conversation.
const openChat = computed(() => isOpen.value && tryCall.value === 'chat');
// A video-understanding chat model (its hosted row's ``video``): its Try chat also takes one MP4 with a message.
const chatTakesVideo = computed(() => readyChat.value && (state.value?.video ?? trying.value?.video) === true);
// A chat model that reads photos (its hosted row's ``vision``): only then does its Try chat offer photos and say so.
const chatTakesPhotos = computed(() => readyChat.value && ((state.value?.vision ?? trying.value?.vision) === true || chatTakesVideo.value));
const readyPipeline = computed(() => onPlatform.value && state.value?.call === 'pipeline');
// An open audio model (owner, 2026-12-01): speech recognition takes a recording and answers its words; text to speech
// or to audio takes words and answers a WAV (the server's ``hf_form``: audio or speech).
const hfForm = computed(() => state.value?.hf_form || '');
const audioTry = computed(() => isOpen.value && (hfForm.value === 'audio' || hfForm.value === 'speech'));
const AUDIO_TYPES = 'audio/wav,audio/x-wav,audio/mpeg,audio/mp3,audio/flac,audio/ogg,audio/webm,audio/mp4,audio/x-m4a';
const AUDIO_MAX_MB = 24;
const sayText = ref(''); const audioAnswer = ref(null); const audioName = ref('');
// The made audio's length, as the browser read it from the WAV (its ``loadedmetadata``); 0 until then.
const madeSeconds = ref(0);
watch(audioAnswer, () => { madeSeconds.value = 0; });
function audioRead(event) { const d = event.target.duration; madeSeconds.value = Number.isFinite(d) ? d : 0; }
const heard = computed(() => {
  const out = audioAnswer.value?.output;
  if (!out || hfForm.value !== 'audio') return '';
  return typeof out === 'string' ? out : String(out.text ?? (Array.isArray(out) ? out.map(o => o?.label ? `${o.label} ${Math.round((o.score || 0) * 100)}%` : '').join(', ') : '')).trim();
});
const madeAudio = computed(() => {
  const out = audioAnswer.value?.output;
  return hfForm.value === 'speech' && out?.audio ? `data:${out.content_type || 'audio/wav'};base64,${out.audio}` : '';
});
async function chooseAudio(event) {
  const picked = event.target.files?.[0]; event.target.value = '';
  tryError.value = ''; audioAnswer.value = null;
  if (!picked) return;
  if (!picked.type.startsWith('audio/')) { tryError.value = 'Choose a recording: WAV, MP3, FLAC, OGG, WebM or M4A.'; return; }
  if (picked.size > AUDIO_MAX_MB * 1024 * 1024) { tryError.value = `The recording is larger than ${AUDIO_MAX_MB} MB.`; return; }
  audioName.value = picked.name;
  await askAudio(picked);
}
async function sayIt() {
  const text = sayText.value.trim();
  tryError.value = ''; audioAnswer.value = null;
  if (!text) { tryError.value = 'Write what it should say.'; return; }
  if (text.length > 2000) { tryError.value = 'Write at most 2,000 characters.'; return; }
  await askAudio({ inputs: text });
}
// The tasks every kind of project is served for (ALL_KINDS_TRAINING_PLAN.md P4): a text, a clip, table rows, a series,
// or a photo for keypoints, tried in TaskTry. The model is woken first; a free try is counted as for the other forms.
const tryTask = computed(() => state.value?.task || trying.value?.task || '');
const taskTry = computed(() => (isOpen.value || readyPipeline.value) && takesTaskTry(hfForm.value, tryTask.value));
async function taskCall(input) {
  if (!(await wakeFirst())) return null;
  try {
    const key = trying.value.key;
    const body = await sendWhenStarted(() => publishedApi.call(key, input));
    if (hosted.value) state.value = { ...state.value, free_left: freeLeftAfter(body, state.value.free_left) };
    return body;
  } catch (e) {
    if (hosted.value && freeTriesUsed(e)) { freeUsed.value = e.message; state.value = { ...state.value, free_left: 0 }; }
    await loadState();
    throw e;
  }
}
// A camera model AADML hosts (ADM-1445: the detector, face, sound, search and vision models): tried with what its kind
// takes at its own address (publishedApi.camera), never as a photo to the walls address. An idle one is started by the
// try (sendWhenStarted), and a free try is counted as for the other forms.
const cameraTryKind = computed(() => (onPlatform.value && tryCall.value === 'camera' ? cameraKind(trying.value) || cameraKind(state.value) : ''));
async function cameraCall(fields) {
  try {
    const key = trying.value.key;
    const body = await sendWhenStarted(() => publishedApi.camera(key, fields));
    if (hosted.value) state.value = { ...state.value, free_left: freeLeftAfter(body, state.value.free_left) };
    return body;
  } catch (e) {
    if (hosted.value && freeTriesUsed(e)) { freeUsed.value = e.message; state.value = { ...state.value, free_left: 0 }; }
    await loadState();
    throw e;
  }
}
async function askAudio(input) {
  if (!(await wakeFirst())) return;
  const key = trying.value.key;
  asking.value = true;
  try {
    const body = await sendWhenStarted(() => publishedApi.call(key, input));
    if (trying.value?.key === key) audioAnswer.value = body;
  } catch (e) {
    if (trying.value?.key === key) { tryError.value = e.message; await loadState(); }
  } finally { asking.value = false; }
}
// A hosted image or video generation model (ADM-1365 phase 2c): its Try is a form of words (and a photo for an
// image-to-* task) and the image or video it makes. Its row says so before the state is read.
const readyMedia = computed(() => tryCall.value === 'media');
// An open model's task is its row's (``task``); its state on the person's machine says no ``media_task``.
const mediaTask = computed(() => state.value?.media_task || trying.value?.media_task || (isOpen.value ? trying.value?.task || '' : ''));
const isVideo = computed(() => makesVideo(mediaTask.value));
// An image-to-image model offers "the photo's own" size first, and sends no size then (sizeChoices).
const sizes = computed(() => sizeChoices(mediaTask.value));
// A virtual try-on (FASHN VTON v1.5): a photo of the person and one of the garment, and what the garment is.
const tryingOn = computed(() => isTryOn(mediaTask.value));
const TRY_ON_PHOTOS = { person: 'person_image', garment: 'garment_image' };
const TRY_ON_WHAT = { person: 'The person to dress', garment: 'The garment' };
const tryOn = ref(emptyTryOn());
const tryOnUrls = ref({ person: '', garment: '' });
const gen = ref(emptyGen());
const genPhotoUrl = ref(''); const generating = ref(false); const genResult = ref(null); const genError = ref(''); const genField = ref('');
const genSeconds = ref(0); let genTimer = null; const genPrompt = ref('');
function emptyGen() { return { prompt: '', negative: '', size: defaultSize(mediaTask.value), seconds: VIDEO_SECONDS.start, fps: VIDEO_FPS.start, seed: '', guidance: '', photo: null }; }
function emptyTryOn() { return { person: null, garment: null, category: 'tops', garmentType: 'model' }; }
function forgetTryOn() {
  for (const url of Object.values(tryOnUrls.value)) if (url) URL.revokeObjectURL(url);
  tryOnUrls.value = { person: '', garment: '' }; tryOn.value = emptyTryOn();
}
function forgetGen() {
  if (genPhotoUrl.value) URL.revokeObjectURL(genPhotoUrl.value);
  genPhotoUrl.value = ''; genResult.value = null; genError.value = ''; genField.value = ''; gen.value = emptyGen();
  forgetTryOn();
  clearInterval(genTimer); generating.value = false;
}
watch(mediaTask, task => { gen.value.size = defaultSize(task); }, { immediate: true });
// One photo of a try-on (``which``: person or garment), checked as the other photo inputs are.
function chooseTryOnPhoto(which, event) {
  const picked = event.target.files?.[0]; event.target.value = '';
  genError.value = ''; genField.value = '';
  if (!picked) return;
  const field = TRY_ON_PHOTOS[which];
  if (!PHOTO_TYPES.includes(picked.type)) { showGenError('Choose a JPEG, PNG or WebP photo.', field); return; }
  if (picked.size > 15 * 1024 * 1024) { showGenError('The photo is larger than 15 MB.', field); return; }
  if (tryOnUrls.value[which]) URL.revokeObjectURL(tryOnUrls.value[which]);
  tryOn.value = { ...tryOn.value, [which]: picked };
  tryOnUrls.value = { ...tryOnUrls.value, [which]: URL.createObjectURL(picked) };
}
function removeTryOnPhoto(which) {
  if (tryOnUrls.value[which]) URL.revokeObjectURL(tryOnUrls.value[which]);
  tryOnUrls.value = { ...tryOnUrls.value, [which]: '' }; tryOn.value = { ...tryOn.value, [which]: null };
  nextTick(() => document.getElementById(`gen-${which}`)?.focus());
}
function chooseGenPhoto(event) {
  const picked = event.target.files?.[0]; event.target.value = '';
  genError.value = ''; genField.value = '';
  if (!picked) return;
  if (!PHOTO_TYPES.includes(picked.type)) { genError.value = 'Choose a JPEG, PNG or WebP photo.'; genField.value = 'image'; return; }
  if (picked.size > 15 * 1024 * 1024) { genError.value = 'The photo is larger than 15 MB.'; genField.value = 'image'; return; }
  if (genPhotoUrl.value) URL.revokeObjectURL(genPhotoUrl.value);
  gen.value.photo = picked; genPhotoUrl.value = URL.createObjectURL(picked);
}
function removeGenPhoto() {
  if (genPhotoUrl.value) URL.revokeObjectURL(genPhotoUrl.value);
  genPhotoUrl.value = ''; gen.value.photo = null; nextTick(() => document.getElementById('gen-photo')?.focus());
}
// The photo as base64 without its data: prefix, as the server takes it.
const photoBase64 = picked => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
  reader.onerror = () => reject(new Error('The photo could not be read. Choose it again.'));
  reader.readAsDataURL(picked);
});
const GEN_FIELDS = { image_guidance: 'gen-guidance', prompt: 'gen-prompt', negative_prompt: 'gen-negative', image: 'gen-photo', seconds: 'gen-seconds', fps: 'gen-fps', seed: 'gen-seed', width: 'gen-size-0', height: 'gen-size-0',
  person_image: 'gen-person', garment_image: 'gen-garment', category: 'gen-category', garment_photo_type: 'gen-garment-type-0' };
function showGenError(words, field) {
  genError.value = words; genField.value = field || '';
  if (GEN_FIELDS[field]) nextTick(() => document.getElementById(GEN_FIELDS[field])?.focus());
}
async function generate() {
  if (generating.value || !trying.value) return;
  genError.value = ''; genField.value = ''; freeUsed.value = '';
  let made;
  if (tryingOn.value) {
    const photos = {};
    for (const which of Object.keys(TRY_ON_PHOTOS)) {
      try { photos[which] = tryOn.value[which] ? await photoBase64(tryOn.value[which]) : ''; }
      catch (e) { showGenError(e.message, TRY_ON_PHOTOS[which]); return; }
    }
    made = tryOnBody({ ...photos, category: tryOn.value.category, garmentType: tryOn.value.garmentType, seed: gen.value.seed });
  } else {
    let image = '';
    try { if (needsPhoto(mediaTask.value) && gen.value.photo) image = await photoBase64(gen.value.photo); }
    catch (e) { showGenError(e.message, 'image'); return; }
    const size = sizes.value.find(item => item.id === gen.value.size) || null;
    made = generateBody({ ...gen.value, image, size }, mediaTask.value);
  }
  if (made.error) { showGenError(made.error, made.field); return; }
  if (!(await wakeFirst())) return;
  const key = trying.value.key;
  generating.value = true; genSeconds.value = 0; clearInterval(genTimer);
  genTimer = setInterval(() => { genSeconds.value += 1; }, 1000);
  try {
    genSaid.value = '';
    const body = await sendWhenStarted(() => publishedApi.generate(key, made.body, { onState: (_status, said) => { genSaid.value = said; } }));
    if (trying.value?.key !== key) return;
    genResult.value = body; genPrompt.value = made.body.prompt || 'the person and the garment you chose';
    if (hosted.value) state.value = { ...state.value, free_left: freeLeftAfter(body, state.value.free_left) };
    nextTick(() => document.getElementById('gen-result')?.focus());
  } catch (e) {
    if (trying.value?.key !== key) return;
    // Today's free tries used: the server's words, where the free tries are said.
    if (freeTriesUsed(e)) { freeUsed.value = e.message; if (state.value) state.value = { ...state.value, free_left: 0 }; }
    else showGenError(e.message, e.field);
    await loadState();
  } finally { clearInterval(genTimer); if (trying.value?.key === key) generating.value = false; }
}
// While its model starts (it was idle), how far the start is, in the server's words (followGeneration's ``said``).
const genSaid = ref('');
const genWaiting = computed(() => (genSaid.value ? `${startingLine(genSaid.value)} (${genSeconds.value} s so far)` : isVideo.value
  ? `Generating the video… this can take a few minutes (${genSeconds.value} s so far).`
  : tryingOn.value ? `Dressing the person in the garment… (${genSeconds.value} s so far)`
    : `Generating the image… (${genSeconds.value} s so far)`));
// The Try button: words to make something from, or both photos of a try-on.
const genReady = computed(() => (tryingOn.value ? Boolean(tryOn.value.person && tryOn.value.garment) : Boolean(gen.value.prompt.trim())));
const resultName = (kind, i = 0) => `${(trying.value?.key || 'generated').replace(/[^a-z0-9-]+/gi, '-')}-${genResult.value?.seed ?? 'result'}${i ? `-${i + 1}` : ''}.${kind}`;
onUnmounted(() => { clearInterval(genTimer); if (genPhotoUrl.value) URL.revokeObjectURL(genPhotoUrl.value); forgetTryOn(); });
function addClass() {
  const name = classText.value.replace(/,/g, ' ').trim().toLowerCase().slice(0, 60);
  classText.value = '';
  if (!name || classes.value.includes(name) || classes.value.length >= MAX_CLASSES) return;
  classes.value = [...classes.value, name];
}
function removeClass(name) { classes.value = classes.value.filter(c => c !== name); }
function classKey(event) {
  if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); addClass(); }
  else if (event.key === 'Backspace' && !classText.value && classes.value.length) classes.value = classes.value.slice(0, -1);
}
const classesSaid = computed(() => (classes.value.length ? classes.value.join(', ') : 'nothing yet'));
const steps = computed(() => trySteps(state.value, openUnit.value));
let pollFailed = false;
async function loadState() {
  const key = trying.value?.key;
  if (!key) return;
  // A failed read of where it stands is said until a later read answers, then cleared: the panel follows the state
  // every few seconds, and one read lost while AADML restarts must not stay on it for the whole try (live, 2026-11-12).
  try { const now = await publishedApi.state(key); if (trying.value?.key === key) { state.value = now; if (pollFailed) { tryError.value = ''; pollFailed = false; } } } catch (e) { tryError.value = e.message; pollFailed = true; }
}
// While it is being made ready or its test server starts, it is asked about again 3 s after each answer.
let timer = null; let alive = true;
function follow() {
  clearTimeout(timer);
  // Stopping on the person's machine is followed too: it goes back to Start once the machine has stopped it. A hosted
  // model AADML is starting is followed until it is on.
  const starting = ['preparing', 'starting', 'stopping'].includes(state.value?.phase);
  timer = alive && starting ? setTimeout(async () => { await loadState(); follow(); }, 3000) : null;
}
// What an action said stays while the model is where the action left it: "is starting" goes once it is ready.
let saidFor = '';
watch(() => state.value?.phase, now => { follow(); if (said.value && now !== saidFor) said.value = ''; });
function forget() { if (photoUrl.value) URL.revokeObjectURL(photoUrl.value); photoUrl.value = ''; file.value = null; answer.value = null; }
onUnmounted(() => { alive = false; clearTimeout(timer); forget(); });
function startTrying(row) {
  forget(); trying.value = row; state.value = null; said.value = ''; tryError.value = ''; freeUsed.value = ''; least.value = 0;
  classes.value = []; classText.value = ''; chatLines.value = []; chatText.value = ''; openAnswer.value = null; forgetGen();
  audioAnswer.value = null; sayText.value = ''; audioName.value = ''; loadState();
  // Every Try opens in the side panel (ADM-1365; an open model's too, 2026-11-30): focus moves into it, Escape or the
  // backdrop closes it.
  opener = document.activeElement; nextTick(() => document.getElementById('try-close')?.focus());
}
let opener = null;
function close() {
  trying.value = null; state.value = null; clearTimeout(timer); forget(); forgetGen(); load();
  nextTick(() => opener?.focus?.());
}
// Escape closes the panel wherever focus is (live check, 2026-11-26: after SAM 3's "Find these in the same photo" the
// button re-rendered, focus fell to the page and a handler on the panel never heard Escape). A dialog opened over the
// panel (Use model) closes first, on its own.
function onPanelKey(event) {
  if (event.key !== 'Escape' || event.defaultPrevented || !trying.value) return;
  if (document.querySelector('dialog[open]')) return;
  event.stopPropagation(); close();
}
watch(() => !!trying.value, open => {
  if (open) document.addEventListener('keydown', onPanelKey); else document.removeEventListener('keydown', onPanelKey);
});
onUnmounted(() => document.removeEventListener('keydown', onPanelKey));
// A hosted chat or vision model is tried in the existing chat, as every agent runs (ADM-1365): its own conversation with
// the plain Try agent, made when the first message is sent.
const openTryChat = () => publishedApi.tryConversation(trying.value.key);
async function act(action) {
  busy.value = true; tryError.value = ''; said.value = '';
  try { const now = await publishedApi.act(trying.value.key, action, action === 'start' ? machine.value : ''); said.value = now.said; saidFor = now.phase; state.value = now; }
  catch (e) { tryError.value = e.message; await loadState(); } finally { busy.value = false; }
}
async function choose(event) {
  const picked = event.target.files?.[0]; event.target.value = '';
  tryError.value = '';
  if (!picked) return;
  if (!PHOTO_TYPES.includes(picked.type)) { tryError.value = 'Choose a JPEG, PNG or WebP photo.'; return; }
  if (picked.size > (state.value?.max_mb || 15) * 1024 * 1024) { tryError.value = `The photo is larger than ${state.value?.max_mb || 15} MB.`; return; }
  forget(); file.value = picked; photoUrl.value = URL.createObjectURL(picked);
  await ask(picked);
}
async function ask(picked) {
  asking.value = true; tryError.value = ''; freeUsed.value = '';
  if (classText.value.trim()) addClass();               // a name typed and not yet added counts
  if (findsByName.value && !classes.value.length) { tryError.value = 'Name at least one thing to find.'; asking.value = false; return; }
  try {
    const key = trying.value.key; const named = findsByName.value ? classes.value : [];
    answer.value = await sendWhenStarted(() => publishedApi.predict(key, picked, named));
    if (hosted.value) state.value = { ...state.value, free_left: freeLeftAfter(answer.value, state.value.free_left) };
  } catch (e) {
    // Today's free tries used: the server's words, beside the photo the person just chose.
    if (freeTriesUsed(e)) { freeUsed.value = e.message; if (state.value) state.value = { ...state.value, free_left: 0 }; }
    else tryError.value = e.message;
    await loadState(); follow();
  } finally { asking.value = false; }
}
const ready = computed(() => state.value?.phase === 'ready');
// An open model idle on one of the workspace's machines (owner, 2026-12-01: it went idle after 30 minutes without a
// call, and starts by itself on the next try): the try form stays open, and a try starts it again on that machine,
// waits until it is ready, then goes on (wakeFirst).
const asleep = computed(() => (isOpen.value && state.value?.phase === 'idle' && state.value?.asleep_on) || null);
const usable = computed(() => ready.value || Boolean(asleep.value));
const waking = ref('');
// Where it runs shows the machine it is idle on, so the picker and the note never name two machines (live, 2026-12-01).
watch(asleep, now => { if (now) machine.value = `machine:${now.id}`; }, { immediate: true });
const WAKE_POLL_MS = 3000; const WAKE_MOST_MS = 20 * 60 * 1000;
async function wakeFirst() {
  if (ready.value) return true;
  const where = asleep.value;
  if (!where || !trying.value) return false;
  const key = trying.value.key;
  waking.value = `Starting it again on ${where.label}…`;
  try {
    const now = await publishedApi.act(key, 'start', `machine:${where.id}`);
    if (trying.value?.key !== key) return false;
    state.value = now;
    const until = Date.now() + WAKE_MOST_MS;
    while (alive && trying.value?.key === key && Date.now() < until && ['starting', 'preparing'].includes(state.value?.phase)) {
      await new Promise(resolve => setTimeout(resolve, WAKE_POLL_MS));
      await loadState();
    }
    if (state.value?.phase === 'ready') return true;
    tryError.value = state.value?.refused || `It did not start again on ${where.label}. Choose where it runs and start it.`;
    return false;
  } catch (e) {
    tryError.value = e.message; await loadState(); return false;
  } finally { waking.value = ''; }
}
// A try of a model that is starting (owner, 2026-12-03): a hosted model that was idle is started by the try itself,
// and one being started answers 503 ``starting``. The panel says how far the start is on the waking line and sends the
// try again once the model runs (whenStarted), never "Could not complete".
async function sendWhenStarted(send) {
  const key = trying.value?.key;
  try {
    return await whenStarted(send, {
      onStarting: words => { if (trying.value?.key === key) waking.value = words; },
      readState: async () => { await loadState(); return state.value; },
      stillWanted: () => alive && trying.value?.key === key,
    });
  } finally { if (trying.value?.key === key) waking.value = ''; }
}
// What one call of an open model is, in its words: a message, a photo, an image or a video.
const openUnit = computed(() => (openChat.value ? 'message' : readyMedia.value ? (isVideo.value ? 'video' : tryingOn.value ? 'try-on' : 'image')
  : hfForm.value === 'audio' ? 'recording' : hfForm.value === 'speech' ? 'text' : taskTry.value ? TASK_UNIT[hfForm.value] || 'photo' : 'photo'));
// What one call of a task Try (TaskTry) takes, in words.
const TASK_UNIT = { text: 'text', video: 'clip', table: 'table row', series: 'series' };
function publishedBadge(row) {
  const now = row.published?.state;
  return now === 'ready' ? ['green', 'Ready to try'] : now === 'preparing' ? ['purple', 'Being made ready'] : now === 'failed' ? ['amber', 'Making it ready failed'] : null;
}

// ── "Use model": how an app calls a ready-to-use model ─────────────────────────────────────────────
// Every call the model answers is charged per call to the app's maker (platform_api.py): the dialog says what a call costs.
const using = ref(null); const language = ref(USE_LANGUAGES[0]); const copied = ref(''); const useError = ref('');
const useUrl = computed(() => (using.value?.use ? `${location.origin}${using.value.use.path}` : ''));
// One call for every model (owner, 2026-12-01): the server's ``how`` and ``example`` (platform_api.with_how) make it.
const useCode = computed(() => (!useUrl.value ? '' : using.value.use.how ? anySnippet(language.value, location.origin, using.value.use)
  : useSnippet(language.value, useUrl.value, using.value.use.model, using.value.use.payload, using.value.use.call)));
const COPIED_WORDS = { install: 'the install command', code: 'the code', model: 'the model key', key: 'the API key' };
let copiedTimer = null;
function openUse(row) { using.value = row; copied.value = ''; useError.value = ''; startKeys(row); }

// ── an API key for this model, made here (backend model_keys.py): the person names an app and gets its key once ──
const keys = ref(null); const keysError = ref(''); const appName = ref(''); const making = ref(false);
const newKey = ref(null); const revoking = ref(null); const revokingBusy = ref(false);
let keysFor = '';
async function loadKeys() {
  const model = keysFor;
  try { const body = await modelKeysApi.list(model); if (model === keysFor) { keys.value = body; keysError.value = ''; } }
  catch (e) { if (model === keysFor) { keys.value = keys.value || { keys: [], may: { make: false } }; keysError.value = e.message; } }
}
function startKeys(row) {
  keysFor = row.use?.model || ''; keys.value = null; keysError.value = ''; newKey.value = null; revoking.value = null;
  appName.value = `${row.name} app`.slice(0, 120);
  if (keysFor) loadKeys();
}
async function makeKey() {
  const name = appName.value.trim();
  if (!name || making.value) return;
  making.value = true; keysError.value = ''; newKey.value = null;
  try { const body = await modelKeysApi.make(keysFor, name); newKey.value = { key: body.key, name: body.app.name }; await loadKeys(); }
  catch (e) { keysError.value = e.message; } finally { making.value = false; }
}
async function revokeKey() {
  if (!revoking.value || revokingBusy.value) return;
  revokingBusy.value = true; keysError.value = '';
  try {
    await modelKeysApi.revoke(revoking.value.id);
    if (newKey.value?.name === revoking.value.name) newKey.value = null;
    revoking.value = null; await loadKeys();
  } catch (e) { keysError.value = e.message; } finally { revokingBusy.value = false; }
}
// The key is shown once: closing the dialog forgets it.
watch(using, now => { if (!now) { newKey.value = null; revoking.value = null; keysFor = ''; } });
// "Copied" shows on the button that was used and is read out once; it goes back to "Copy" after 2 seconds.
async function copyUse(text, what) {
  try {
    await navigator.clipboard.writeText(text); copied.value = what; useError.value = '';
    clearTimeout(copiedTimer); copiedTimer = setTimeout(() => { copied.value = ''; }, 2000);
  } catch { useError.value = 'Copying was blocked by the browser. Select the text and copy it with Ctrl+C.'; }
}
onUnmounted(() => clearTimeout(copiedTimer));

// ── the workspace's own open models (the Open models tab's list): Use and Try it on a server started when needed
// The rows are the workspace's only (app_api.open_model_rows); trying one asks published/<key>/ like a platform model,
// in the same side panel (startTrying).
const openRows = computed(() => data.value?.open_models || []);
const chatLines = ref([]); const chatText = ref(''); const chatting = ref(false); const openAnswer = ref(null);
const openPhotoUrl = ref('');
onUnmounted(() => { if (openPhotoUrl.value) URL.revokeObjectURL(openPhotoUrl.value); });
async function sendChat() {
  const text = chatText.value.trim();
  if (!text || !trying.value) return;
  if (!(await wakeFirst())) return;
  chatLines.value.push({ role: 'user', content: text }); chatText.value = ''; chatting.value = true; tryError.value = '';
  try {
    const key = trying.value.key; const messages = chatLines.value.map(({ role, content }) => ({ role, content }));
    const body = await sendWhenStarted(() => publishedApi.chat(key, { messages }));
    chatLines.value.push({ role: 'assistant', content: body.choices?.[0]?.message?.content || '' });
    if (hosted.value) state.value = { ...state.value, free_left: freeLeftAfter(body, state.value.free_left) };
  } catch (e) {
    if (hosted.value && freeTriesUsed(e)) { freeUsed.value = e.message; state.value = { ...state.value, free_left: 0 }; }
    else tryError.value = e.message;
    chatLines.value.pop(); chatText.value = text; await loadState();
  } finally { chatting.value = false; }
}
async function chooseOpen(event) {
  const picked = event.target.files?.[0]; event.target.value = '';
  tryError.value = '';
  if (!picked) return;
  if (!PHOTO_TYPES.includes(picked.type)) { tryError.value = 'Choose a JPEG, PNG or WebP photo.'; return; }
  if (!(await wakeFirst())) return;
  if (openPhotoUrl.value) URL.revokeObjectURL(openPhotoUrl.value);
  openAnswer.value = null; openPhotoUrl.value = URL.createObjectURL(picked);
  asking.value = true;
  try {
    const key = trying.value.key;
    openAnswer.value = await sendWhenStarted(() => publishedApi.predict(key, picked));
    if (hosted.value) state.value = { ...state.value, free_left: freeLeftAfter(openAnswer.value, state.value.free_left) };
  } catch (e) {
    if (hosted.value && freeTriesUsed(e)) { freeUsed.value = e.message; state.value = { ...state.value, free_left: 0 }; }
    else tryError.value = e.message;
    await loadState();
  } finally { asking.value = false; }
}

// ── usage of the deployed models ─────────────────────────────────────────────────────────────────
const usage = ref(null); const usageError = ref(''); const usageLoading = ref(false); const usageQuery = ref('');
async function loadUsage() {
  if (usageLoading.value) return;
  usageLoading.value = true;
  try { usage.value = (await workspaceApi.deployments()).projects.filter(row => row.deployed || row.usage); usageError.value = ''; }
  catch (e) { usageError.value = e.message; usage.value = usage.value || []; }
  finally { usageLoading.value = false; }
}
const liveModels = row => row.environments.filter(e => e.live).map(e => `${e.label}: ${modelName(e.live.model)}`);
const visibleUsage = computed(() => (usage.value || []).filter(row => `${row.project.name} ${liveModels(row).join(' ')}`.toLowerCase().includes(usageQuery.value.trim().toLowerCase())));
const usageTotals = computed(() => (usage.value || []).reduce((sum, row) => ({ calls: sum.calls + (Number(row.usage?.calls) || 0), answered: sum.answered + (Number(row.usage?.answered) || 0) }), { calls: 0, answered: 0 }));
const usageMetrics = computed(() => [
  { label: 'Total calls', value: usageTotals.value.calls.toLocaleString(), hint: 'Last 7 days', icon: Activity },
  { label: 'Successful calls', value: usageTotals.value.answered.toLocaleString(), hint: 'Predictions returned', icon: Check },
  { label: 'Success rate', value: usageTotals.value.calls ? `${Math.round(1000 * usageTotals.value.answered / usageTotals.value.calls) / 10}%` : '—', hint: usageTotals.value.calls ? 'Across listed projects' : 'No calls in this period', icon: ChartNoAxesCombined },
]);
const usagePeak = computed(() => Math.max(1, ...(usage.value || []).map(row => Number(row.usage?.calls) || 0)));
const usageBars = computed(() => [...visibleUsage.value].sort((a, b) => (b.usage?.calls || 0) - (a.usage?.calls || 0)).slice(0, 8));
</script>

<template>
  <div class="models-workspace models-redesigned studio">
    <nav class="models-tabs" role="tablist" aria-label="Models views"><button v-for="item in tabs" :key="item.id" type="button" role="tab" :id="`models-tab-${item.id}`" :aria-controls="`models-panel-${item.id}`" :aria-selected="active===item.name" :tabindex="active===item.name ? 0 : -1" @keydown="moveTab" @click="active=item.name"><component :is="item.icon" :size="16" aria-hidden="true"/>{{ item.name }}</button></nav>
    <div v-if="error && active !== 'Open models' && active !== 'Usage'" class="models-error" role="alert"><span>{{ error }}</span><UiButton :disabled="loading" @click="load"><RefreshCw :size="14" aria-hidden="true"/> Try again</UiButton></div>

    <section v-if="active==='My models'" id="models-panel-mine" role="tabpanel" aria-labelledby="models-tab-mine" :aria-busy="loading">
      <DeploymentHeader title="My Models" heading-id="registry-heading" eyebrow="YOUR MODELS. READY FOR WHAT'S NEXT." :icon="Boxes" description="Find trained versions, check their status, and move from testing to deployment.">
        <UiButton variant="primary" @click="emit('create')"><Plus :size="16" aria-hidden="true"/> Create project</UiButton>
      </DeploymentHeader>
      <DeploymentMetrics :items="registryMetrics" :loaded="!!data && !error"/>
      <p v-if="!data" class="models-loading">Loading models…</p>
      <section v-else-if="!data.models.length && !error" class="models-empty">
        <span class="models-empty-icon"><Boxes :size="34"/></span>
        <h2>No trained models yet</h2>
        <p>A model is trained in a project from a frozen dataset version.<br class="wide-only"> Every model trained in a project you can see is listed here.</p>
        <div class="models-actions"><UiButton variant="primary" @click="emit('create')"><Plus :size="17"/>Create a project</UiButton><UiButton disabled title="Coming soon"><Upload :size="16"/>Upload weights · Coming soon</UiButton></div>
      </section>
      <template v-else-if="data.models.length">
        <div class="models-list-head"><div><h3>Model registry <span class="models-count">{{ models.length }} of {{ data.models.length }}</span></h3><p>Versions trained in projects you can access.</p></div><UiButton :disabled="loading" @click="load"><RefreshCw :size="14" aria-hidden="true"/> Refresh</UiButton></div>
        <div class="studio-actions models-filterbar">
          <div class="search-field"><Search :size="16"/><input v-model="words" aria-label="Search models" placeholder="Search models…"></div>
          <select v-model="project" class="compact-select" aria-label="Project"><option value="">All projects</option><option v-for="[ref, name] in projects" :key="ref" :value="ref">{{ name }}</option></select>
          <select v-model="statusFilter" class="compact-select" aria-label="Model status"><option value="">All statuses</option><option v-for="[value, label] in registryStates" :key="value" :value="value">{{ label }}</option></select>
          <UiButton v-if="words || project || statusFilter" @click="clearFilters">Clear filters</UiButton>
          <span class="models-upload-note"><Upload :size="14" aria-hidden="true"/> Weight uploads coming soon</span>
        </div>
        <div v-if="models.length" class="table-wrap registry-table">
          <table class="ws-table">
            <thead><tr><th>Model</th><th>Project</th><th>State</th><th>Answers in</th><th>Trained</th><th><span class="sr-only">Open</span></th></tr></thead>
            <tbody>
              <tr v-for="m in models" :key="`${m.project.ref}-${m.number}`">
                <td data-label="Model"><div class="model-name"><span class="model-row-icon"><Box :size="17" aria-hidden="true"/></span><strong>{{ m.name }} <span class="model-version">{{ m.version }}</span></strong></div> <UiBadge v-if="m.smoke">Smoke test</UiBadge><small v-if="m.trains">{{ m.trains }}</small></td>
                <td data-label="Project">{{ m.project.name }}</td>
                <td data-label="State"><UiBadge :tone="m.state==='rejected'?'neutral':'green'">{{ m.state_label }}</UiBadge></td>
                <td data-label="Answers in"><template v-if="m.live_in.length"><UiBadge v-for="env in m.live_in" :key="env" tone="purple">{{ env === 'production' ? 'Production' : 'Staging' }}</UiBadge></template><span v-else class="muted">Not deployed</span></td>
                <td data-label="Trained">{{ day(m.created_at) }}</td>
                <td class="row-actions"><a class="button" :href="projectLink(m.project.ref,'models')">Open</a><a v-if="m.may.try" class="button" :href="projectLink(m.project.ref,'test')">Test</a></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="!models.length" class="models-no-results" role="status"><Search :size="23" aria-hidden="true"/><h3>No matching models</h3><p>Try a different model name, project, or status.</p><UiButton @click="clearFilters">Clear filters</UiButton></div>
        <p v-if="data.models.length>=data.shown" class="muted">The newest {{ data.shown }} models are shown.</p>
      </template>
    </section>

    <section v-else-if="active==='Ready-to-use models'" id="models-panel-ready" role="tabpanel" aria-labelledby="models-tab-ready" :aria-busy="loading">
      <DeploymentHeader title="Ready-to-use Models" heading-id="catalog-heading" eyebrow="EXPLORE. TRY. INTEGRATE." :icon="WandSparkles" description="Explore AADML's published models. Try supported models or connect them to your apps."/>
      <DeploymentMetrics :items="catalogMetrics" :loaded="!!data && !error"/>
      <div class="models-info"><ShieldCheck :size="17" aria-hidden="true"/><p>Published models are used as provided. Models you train are managed in <button class="models-text-button" type="button" @click="active='My models'">My models</button>.</p></div>
      <div class="studio-actions models-filterbar">
        <div class="search-field"><Search :size="16"/><input v-model="words" aria-label="Search models" placeholder="Search models…"></div>
        <select v-model="familyFilter" class="compact-select" aria-label="Kind of model"><option value="">Photo and chat</option><option value="vision">Photo models</option><option value="llm">Chat models</option></select>
        <select v-model="kindFilter" class="compact-select" aria-label="Model task"><option value="">All tasks</option><option v-for="k in kinds" :key="k" :value="k">{{ k }}</option></select>
        <UiButton v-if="words || familyFilter || kindFilter" @click="clearFilters">Clear filters</UiButton>
      </div>
      <p v-if="!data" class="models-loading">Loading models…</p>
      <template v-else>
        <section v-if="readyRows.length" class="catalog-section" aria-labelledby="ready-now">
          <h2 id="ready-now">Ready now <span class="count">{{ readyRows.length }}</span></h2>
          <div class="model-catalog">
            <article v-for="row in readyRows" :key="row.name" class="panel catalog-card" :class="{ 'catalog-card--off': row.usable === false }" :data-test="`ready-card-${row.key}`">
              <div class="catalog-head"><Box :size="22" aria-hidden="true"/><UiBadge v-if="row.call === 'media'" tone="purple">{{ mediaKindName(row.media_task) || 'Generation' }}</UiBadge><UiBadge v-else>{{ familyName(row) }}</UiBadge><UiBadge>{{ row.kind }}</UiBadge><UiBadge v-if="publishedBadge(row)" :tone="publishedBadge(row)[0]">{{ publishedBadge(row)[1] }}</UiBadge><UiBadge v-if="row.admin_only" tone="amber">Admin only</UiBadge></div>
              <h3>{{ row.name }}</h3>
              <p class="model-meta">{{ row.publisher }}</p>
              <p>{{ row.description }}</p>
              <p class="licence-line"><span>Licence</span>{{ row.licence }}</p>
              <div v-if="row.research_only" class="catalog-tags"><UiBadge>Research or evaluation use only</UiBadge></div>
              <p v-if="row.not_tried" class="model-meta">{{ row.not_tried }}</p>
              <!-- Admin only (owner, 2026-11-26): listed for everyone, used by platform administrators alone. -->
              <p v-if="row.usable === false" class="model-meta admin-only-said" :id="`admin-only-${row.key}`">{{ row.admin_only_said }}</p>
              <div class="catalog-buttons">
                <UiButton v-if="row.use" variant="primary" :disabled="row.usable === false" :aria-describedby="row.usable === false ? `admin-only-${row.key}` : undefined" @click="openUse(row)"><Code :size="15" aria-hidden="true"/> Use model</UiButton>
                <UiButton :disabled="!data.may.try||!!row.not_tried||row.usable === false" :title="!data.may.try ? 'Your role in this workspace reads only: it starts nothing.' : row.usable === false ? row.admin_only_said : ''" @click="startTrying(row)"><Play :size="15" aria-hidden="true"/> Try it</UiButton>
              </div>
            </article>
          </div>
        </section>
        <details v-if="comingRows.length" class="coming-section">
          <summary class="coming-summary"><span>Coming soon <span class="count">{{ comingRows.length }}</span></span><span>Explore upcoming models</span></summary>
          <p class="section-note">Listed so you can plan around them. They can't be used or tried yet.</p>
          <ul class="coming-grid">
            <li v-for="row in comingRows" :key="row.name" class="coming-card">
              <div class="coming-head"><strong>{{ row.name }}</strong><UiBadge>{{ familyName(row) }}</UiBadge></div>
              <p class="coming-what" :title="row.description">{{ row.description }}</p>
              <p class="coming-meta">{{ row.publisher }}<br>{{ row.licence }}</p>
            </li>
          </ul>
        </details>
      </template>
      <div v-if="data&&!shown.length&&!error" class="models-no-results" role="status"><Search :size="23" aria-hidden="true"/><h3>No matching models</h3><p>Try another name, model family, or task.</p><UiButton @click="clearFilters">Clear filters</UiButton></div>
      <p v-if="data&&!data.may.try" class="muted">Your role in this workspace reads only, so it starts no model here.</p>
    </section>

    <OpenModels v-else-if="active==='Open models'" id="models-panel-open" role="tabpanel" aria-labelledby="models-tab-open" :usable="openRows" :initial-words="askedRepo" @use="openUse" @try="startTrying" @changed="load"/>

    <section v-else id="models-panel-usage" role="tabpanel" aria-labelledby="models-tab-usage" :aria-busy="usageLoading">
      <DeploymentHeader title="Model Usage" heading-id="usage-heading" eyebrow="UNDERSTAND YOUR INFERENCE ACTIVITY." :icon="ChartNoAxesCombined" description="Monitor calls and successful predictions across your projects over the last 7 days.">
        <UiButton :disabled="usageLoading" @click="loadUsage"><RefreshCw :size="14" aria-hidden="true"/> Refresh usage</UiButton>
      </DeploymentHeader>
      <DeploymentMetrics :items="usageMetrics" :loaded="!!usage && !usageError"/>
      <div v-if="usageError" class="models-error" role="alert"><span>{{ usageError }}</span><UiButton :disabled="usageLoading" @click="loadUsage">Try again</UiButton></div>
      <p v-if="!usage" class="models-loading">Loading usage…</p>
      <section v-else-if="!usage.length && !usageError" class="models-empty">
        <span class="models-empty-icon"><ChartNoAxesCombined :size="34"/></span>
        <h2>No model is deployed yet</h2>
        <p>Calls appear here once an app asks a project's deployed model for predictions.</p>
      </section>
      <template v-else-if="usage.length">
        <div class="models-list-head"><div><h3>Usage by project</h3><p>Open a project for usage by app, environment, and model version.</p></div><label class="search-field"><Search :size="16" aria-hidden="true"/><input v-model="usageQuery" type="search" aria-label="Search usage" placeholder="Search projects…"/></label></div>
        <figure v-if="usageBars.length && usageTotals.calls" class="usage-distribution"><figcaption>Call volume <span>Top {{ usageBars.length }} matching projects · last 7 days</span></figcaption><ol><li v-for="row in usageBars" :key="row.project.ref"><span class="usage-bar-name">{{ row.project.name }}</span><span class="usage-track"><span :style="{ width: `${100 * (row.usage?.calls || 0) / usagePeak}%` }"></span></span><strong>{{ (row.usage?.calls || 0).toLocaleString() }}<span class="sr-only"> calls</span></strong></li></ol></figure>
        <div v-if="!visibleUsage.length" class="models-no-results" role="status"><h3>No matching projects</h3><p>Try another project or model name.</p><UiButton @click="usageQuery=''">Clear search</UiButton></div>
        <div v-else class="table-wrap usage-table">
        <table class="ws-table">
          <thead><tr><th>Project</th><th>Answering now</th><th>Calls</th><th>Answered</th><th>Last call</th><th><span class="sr-only">Open</span></th></tr></thead>
          <tbody>
            <tr v-for="row in visibleUsage" :key="row.project.ref">
              <td data-label="Project"><strong>{{ row.project.name }}</strong></td>
              <td data-label="Answering now"><template v-if="liveModels(row).length"><span v-for="line in liveModels(row)" :key="line" class="line">{{ line }}</span></template><span v-else class="muted">Nothing live</span></td>
              <td data-label="Calls">{{ (row.usage?.calls ?? 0).toLocaleString() }}</td>
              <td data-label="Answered">{{ row.usage?.calls ? `${row.usage.answered.toLocaleString()} (${Math.round(1000 * row.usage.answered / row.usage.calls) / 10}%)` : '—' }}</td>
              <td data-label="Last call">{{ row.usage ? timeAgo(row.usage.last) : '—' }}</td>
              <td class="row-actions"><a class="button" :href="projectLink(row.project.ref,'models')">Open usage</a></td>
            </tr>
          </tbody>
        </table>
        </div>
      </template>
    </section>
    <!-- Every Try opens in this one side panel (ADM-1365, the owner, 2026-11-26), a ready-to-use model's and a workspace's
         open model's alike (2026-11-30): a hosted chat or vision model's is the existing chat; an open chat model's is
         its own chat; a generation model's is its form; every other model keeps its own Try (a photo, the answer). -->
    <div v-if="trying" class="try-backdrop" aria-hidden="true" @click="close"></div>
    <section v-if="trying" id="try-published" class="panel try-panel try-side" :class="{ 'try-side--chat': readyChat || openChat }"
               role="dialog" aria-modal="true" aria-labelledby="try-title">
      <header class="try-head"><div><h2 id="try-title">Try {{ trying.name }}{{ onPlatform ? '' : ' as it is published' }}</h2><p v-if="isOpen" data-test="try-open-words">{{ openChat ? `${trying.name} answers your messages.` : readyMedia && tryingOn ? `${trying.name} dresses the person in your photo in the garment you choose.` : readyMedia ? `${trying.name} makes ${isVideo ? 'a short video' : 'an image'} from your words${needsPhoto(mediaTask) ? ' and a photo you choose' : ''}.` : hfForm === 'audio' ? `${trying.name} writes down what it hears in your recording.` : hfForm === 'speech' ? `${trying.name} makes audio from your words.` : `${trying.name} answers your photo as its Hugging Face pipeline does.` }} Your workspace's own model, on a server started when it is needed. Each {{ openUnit }} is charged by the second it takes<template v-if="state?.price">, {{ state.price }}</template>.</p><p v-else-if="onPlatform&&readyChat">{{ trying.name }} answers your messages{{ chatTakesVideo ? ', and sees the photos or the video you add' : chatTakesPhotos ? ', and sees the photos you add' : '' }}. It runs on AADML, which alone starts and stops it; each message is a free try.</p><p v-else-if="readyMedia && tryingOn">{{ trying.name }} dresses the person in your photo in the garment you choose. It runs on AADML, which alone starts and stops it.</p><p v-else-if="readyMedia">{{ trying.name }} makes {{ isVideo ? 'a short video' : 'an image' }} from your words{{ needsPhoto(mediaTask) ? ' and a photo you choose' : '' }}. It runs on AADML, which alone starts and stops it.</p><p v-else-if="onPlatform && cameraTryKind">{{ cameraWhat(cameraTryKind, trying.name) }} It runs on AADML, which alone starts and stops it; trying it here is free.</p><p v-else-if="onPlatform">{{ readyPipeline ? `${trying.name} answers your photo as its Hugging Face pipeline does.` : findsByName ? `${trying.name} finds what you name in your photo.` : `${trying.name} marks ${trying.marks || 'walls, windows and doors'} in your photo.` }} It runs on AADML, which alone starts and stops it; trying it here is free.</p><p v-else>No training here first: the published model answers your photo. It marks {{ trying.marks || 'walls, windows and doors' }}.</p></div>
        <button id="try-close" class="icon-button" aria-label="Close trying this model" @click="close"><X :size="18"/></button></header>
      <div v-if="said" class="notice" role="status"><Check :size="16"/><span>{{ said }}</span></div>
      <p v-if="tryError" class="field-error" role="alert">{{ tryError }}</p>
      <div class="try-layout">
        <div>
          <ol v-if="!onPlatform" class="try-steps">
            <li v-for="(step, i) in steps" :key="step.key" :class="step.state">
              <span class="step-mark" aria-hidden="true"><Check v-if="step.state==='done'" :size="14"/><template v-else>{{ i + 1 }}</template></span>
              <div><strong>{{ step.label }}</strong><small>{{ step.state==='failed' ? 'Making it ready failed.' : step.hint }}</small></div>
            </li>
          </ol>
          <p v-if="!state" class="muted">Looking at where it stands…</p>
          <template v-else-if="hosted">
            <p :class="['hosted-phase', { on: hosted.on, idle: hosted.idle }]" role="status"><span class="hosted-dot" aria-hidden="true"></span><strong>{{ hosted.phase }}</strong></p>
            <p v-if="waking" class="waiting" role="status" data-test="waking"><span class="spinner" aria-hidden="true"></span>{{ waking }}</p>
            <p class="muted"><strong>{{ hosted.free }}.</strong> {{ hosted.price }}</p>
            <p v-if="freeUsed" class="field-error" role="alert">{{ freeUsed }}</p>
          </template>
          <template v-else>
            <p v-if="isOpen&&state.phase==='starting'" class="waiting"><span class="spinner" aria-hidden="true"></span>{{ state.machine ? `${state.machine.label}. The first time, ${state.machine.name} downloads the model and AADML's server for it` : 'Its server is starting; this takes a few minutes' }}.</p>
            <p v-else-if="state.phase==='preparing'||state.phase==='starting'" class="waiting"><span class="spinner" aria-hidden="true"></span>{{ state.phase==='preparing' ? 'Being made ready' : state.machine ? state.machine.label : 'Its test server is starting' }}<template v-if="state.since"> since {{ timeAgo(state.since) }}</template>.</p>
            <DownloadBar v-if="state.phase==='starting'" :download="state.machine?.download"/>
            <p v-if="state.phase==='stopping'" class="waiting"><span class="spinner" aria-hidden="true"></span>{{ state.machine?.label || 'Stopping' }}.</p>
            <p v-if="state.phase==='failed'&&state.published?.failure_reason" class="field-error">{{ state.published.failure_reason }}</p>
            <details v-if="state.log" class="json"><summary>The end of its log</summary><pre>{{ state.log }}</pre></details>
            <p v-if="state.refused" class="field-error">{{ state.refused }}</p>
            <p v-if="asleep&&!waking" class="muted" data-test="asleep">Idle on {{ asleep.label }}: nobody used it for {{ asleep.idle_minutes || 30 }} minutes, so its server was stopped to free the machine for other models. Your next try starts it again there, in a minute or two.</p>
            <p v-if="waking" class="waiting" role="status" data-test="waking"><span class="spinner" aria-hidden="true"></span>{{ waking }}</p>
            <p v-if="isOpen&&ready&&state.machine" class="muted">{{ state.machine.label }}: {{ state.machine.price_text }}, charged by the second of each call. Each {{ openUnit }} goes to {{ state.machine.name }} and is not kept. It stops by itself after {{ state.idle_minutes }} minutes without a call.</p>
            <p v-else-if="isOpen&&ready" class="muted">Its server is ready. It stops by itself after {{ state.idle_minutes }} minutes without a call.</p>
            <p v-else-if="ready&&state.machine" class="muted">{{ state.machine.label }}: {{ state.machine.price_text || 'the platform fee for your machine' }}, charged by the second it runs. Each photo you try goes to {{ state.machine.name }} and is not kept. It is yours alone, and stops by itself after {{ state.idle_minutes }} minutes without a photo.</p>
            <p v-else-if="ready" class="muted">Its test server is ready. {{ state.trial?.photos_tried || 0 }} photo{{ state.trial?.photos_tried===1?'':'s' }} tried. It stops by itself after {{ state.idle_minutes }} minutes without a photo.</p>
            <MachinePicker v-if="state.may.start" ref="picker" v-model="machine" :load="loadMachines" :disabled="busy"/>
            <p v-else-if="state.running_on" class="muted running-on">Runs on {{ state.running_on.gpu_name }} ({{ state.running_on.memory_gb }} GB) in {{ state.running_on.data_center }}, ${{ state.running_on.usd_per_hour }} an hour.</p>
            <div class="try-actions">
              <UiButton v-if="state.may.start" variant="primary" :disabled="busy||!machine" @click="startOn"><Play :size="14"/> {{ isOpen ? 'Start its server' : state.published?.state==='ready' ? 'Start its test server' : 'Make it ready and start' }}</UiButton>
              <UiButton v-if="state.may.stop" :disabled="busy" @click="act('stop')"><Square :size="14"/> {{ isOpen ? 'Stop its server' : 'Stop its test server' }}</UiButton>
            </div>
          </template>
          <!-- A hosted chat or vision model: the existing chat, run as every agent's conversation (ADM-1365 step 4). -->
          <AssistantChat v-if="state && readyChat" class="try-chat" :key="trying.key" :start-conversation="openTryChat"
                         :accepts-video="chatTakesVideo" :accepts-photos="chatTakesPhotos" :assistant-name="trying.name" :message-placeholder="`Message ${trying.name}…`" @settled="loadState"/>
          <!-- A workspace's open chat model: its messages go to its own server (published/<key>/chat/). -->
          <template v-else-if="state && openChat">
            <ol class="open-chat" aria-label="Conversation" aria-live="polite"><li v-for="(line, i) in chatLines" :key="i" :class="line.role"><strong>{{ line.role==='user' ? 'You' : trying.name }}</strong><span>{{ line.content }}</span></li></ol>
            <form class="open-chat-ask" @submit.prevent="sendChat"><input v-model="chatText" class="text-input" :disabled="!usable||chatting||!!waking" placeholder="Write a message…" aria-label="Your message"><UiButton type="submit" variant="primary" :disabled="!usable||chatting||!!waking||!chatText.trim()">{{ chatting ? 'Waiting for the answer…' : 'Send' }}</UiButton></form>
          </template>
          <!-- A hosted image or video generation model (ADM-1365 phase 2c): words (and a photo) in, an image or a video out. -->
          <form v-else-if="state && readyMedia" class="gen-form" novalidate :aria-busy="generating" data-test="gen-form" @submit.prevent="generate">
            <!-- A virtual try-on (FASHN VTON): a photo of the person, one of the garment, and what the garment is. -->
            <template v-if="tryingOn">
              <div class="tryon-photos">
                <div v-for="(what, which) in TRY_ON_WHAT" :key="which" class="tryon-photo" :data-test="`tryon-${which}`">
                  <span :id="`gen-${which}-label`" class="field-label">{{ what }}</span>
                  <div v-if="tryOnUrls[which]" class="gen-photo">
                    <img :src="tryOnUrls[which]" :alt="`${what}: ${tryOn[which]?.name || 'photo'}`">
                    <UiButton :id="`gen-${which}`" :disabled="generating" :aria-label="`Remove the photo ${tryOn[which]?.name || ''}`" @click="removeTryOnPhoto(which)"><X :size="14" aria-hidden="true"/> Remove</UiButton>
                  </div>
                  <label v-else class="test-input" :class="{off:generating}"><Upload :size="26" aria-hidden="true"/><strong>{{ which === 'person' ? 'Choose a photo of a person' : 'Choose a photo of the garment' }}</strong><span>JPEG, PNG or WebP, up to 15 MB. The photo is not kept.</span>
                    <input :id="`gen-${which}`" type="file" accept="image/jpeg,image/png,image/webp" :disabled="generating" :aria-labelledby="`gen-${which}-label`"
                           :aria-invalid="genField===TRY_ON_PHOTOS[which]" :aria-describedby="genField===TRY_ON_PHOTOS[which] ? 'gen-error' : undefined" @change="chooseTryOnPhoto(which, $event)"></label>
                </div>
              </div>
              <label class="field-label" for="gen-category">What the garment is
                <select id="gen-category" v-model="tryOn.category" class="text-input" :disabled="generating" :aria-invalid="genField==='category'">
                  <option v-for="item in TRY_ON_CATEGORIES" :key="item.id" :value="item.id">{{ item.label }}</option>
                </select></label>
              <fieldset class="gen-sizes" :disabled="generating">
                <legend class="field-label">How the garment is photographed</legend>
                <label v-for="(item, i) in GARMENT_PHOTO_TYPES" :key="item.id" class="gen-size" :class="{ on: tryOn.garmentType===item.id }">
                  <input :id="`gen-garment-type-${i}`" v-model="tryOn.garmentType" type="radio" name="gen-garment-type" :value="item.id">
                  <span><strong>{{ item.label }}</strong><small>{{ item.hint }}</small></span>
                </label>
              </fieldset>
            </template>
            <template v-else>
            <label class="field-label" for="gen-prompt">Describe {{ isVideo ? 'the video' : 'the image' }}</label>
            <textarea id="gen-prompt" v-model="gen.prompt" class="text-input gen-prompt" rows="4" maxlength="2000" :disabled="generating"
                      :placeholder="isVideo ? 'A paper boat drifting down a rainy street, slow camera pan' : 'A sunlit reading corner with a green armchair and plants'"
                      :aria-invalid="genField==='prompt'" :aria-describedby="genField==='prompt' ? 'gen-error' : undefined"></textarea>
            <label class="field-label" for="gen-negative">What to leave out <span class="muted">(optional)</span></label>
            <input id="gen-negative" v-model="gen.negative" class="text-input" maxlength="1000" autocomplete="off" :disabled="generating"
                   placeholder="blurry, text, watermark" :aria-invalid="genField==='negative_prompt'">
            <template v-if="needsPhoto(mediaTask)">
              <span id="gen-photo-label" class="field-label">The photo to start from</span>
              <div v-if="genPhotoUrl" class="gen-photo">
                <img :src="genPhotoUrl" :alt="`The photo chosen: ${gen.photo?.name || 'photo'}`">
                <UiButton id="gen-photo" :disabled="generating" :aria-label="`Remove the photo ${gen.photo?.name || ''}`" @click="removeGenPhoto"><X :size="14" aria-hidden="true"/> Remove</UiButton>
              </div>
              <label v-else class="test-input" :class="{off:generating}"><Upload :size="26" aria-hidden="true"/><strong>Choose a photo</strong><span>JPEG, PNG or WebP, up to 15 MB. The photo is not kept.</span>
                <input id="gen-photo" type="file" accept="image/jpeg,image/png,image/webp" :disabled="generating" aria-labelledby="gen-photo-label"
                       :aria-invalid="genField==='image'" @change="chooseGenPhoto"></label>
            </template>
            <fieldset class="gen-sizes" :disabled="generating">
              <legend class="field-label">Size</legend>
              <label v-for="(item, i) in sizes" :key="item.id" class="gen-size" :class="{ on: gen.size===item.id }">
                <input :id="`gen-size-${i}`" v-model="gen.size" type="radio" name="gen-size" :value="item.id">
                <span><strong>{{ item.label }}</strong><small>{{ item.width ? `${item.width} × ${item.height}` : 'size, kept' }}</small></span>
              </label>
            </fieldset>
            </template>
            <div class="gen-numbers">
              <template v-if="isVideo">
                <label class="field-label" for="gen-seconds">Seconds<input id="gen-seconds" v-model.number="gen.seconds" class="text-input" type="number" inputmode="numeric"
                       :min="VIDEO_SECONDS.min" :max="VIDEO_SECONDS.max" step="1" :disabled="generating" :aria-invalid="genField==='seconds'"></label>
                <label class="field-label" for="gen-fps">Frames a second<input id="gen-fps" v-model.number="gen.fps" class="text-input" type="number" inputmode="numeric"
                       :min="VIDEO_FPS.min" :max="VIDEO_FPS.max" step="1" :disabled="generating" :aria-invalid="genField==='fps'"></label>
              </template>
              <label v-if="mediaTask==='image-to-image'" class="field-label" for="gen-guidance">Keep to the photo <span class="muted">(1 to 10, optional)</span><input id="gen-guidance" v-model="gen.guidance" class="text-input" type="number" inputmode="decimal"
                     :min="IMAGE_GUIDANCE.min" :max="IMAGE_GUIDANCE.max" step="0.5" placeholder="The model's own" :disabled="generating" aria-describedby="gen-guidance-hint" :aria-invalid="genField==='image_guidance'"><small id="gen-guidance-hint" class="muted">1 lets the edit change the photo freely; higher keeps it closer to the photo.</small></label>
              <label class="field-label" for="gen-seed">Seed <span class="muted">(optional)</span><input id="gen-seed" v-model="gen.seed" class="text-input" type="number" inputmode="numeric"
                     min="0" step="1" placeholder="Any" :disabled="generating" aria-describedby="gen-seed-hint" :aria-invalid="genField==='seed'"></label>
            </div>
            <p id="gen-seed-hint" class="muted gen-hint">{{ tryingOn ? 'The same photos, choices and seed make the same image again.' : `The same words, size and seed make the same ${isVideo ? 'video' : 'image'} again.` }}</p>
            <p v-if="genError" id="gen-error" class="field-error" role="alert" data-test="gen-error">{{ genError }}</p>
            <UiButton type="submit" variant="primary" class="gen-go" :disabled="!usable||generating||!!waking||!genReady" data-test="gen-go">
              <component :is="isVideo ? Film : ImageIcon" :size="16" aria-hidden="true"/>{{ generating ? 'Generating…' : isVideo ? 'Generate the video' : tryingOn ? 'Try it on' : 'Generate the image' }}</UiButton>
            <p class="gen-status" role="status" aria-live="polite"><template v-if="generating"><span class="spinner" aria-hidden="true"></span>{{ genWaiting }}</template></p>
          </form>
          <CameraTry v-else-if="state && cameraTryKind" :key="trying.key" :kind="cameraTryKind" :name="trying.name" :usable="usable && !waking" :max-mb="state.max_mb || 15" :call="cameraCall" />
          <TaskTry v-else-if="state && taskTry" :key="trying.key" :form="hfForm" :task="tryTask" :name="trying.name" :usable="usable && !waking" :call="taskCall" />
          <template v-else-if="state && audioTry">
            <template v-if="hfForm==='audio'">
              <label class="test-input" :class="{off:!usable}" data-test="audio-input"><Upload :size="26"/><strong>{{ asking ? 'Listening…' : audioName ? 'Choose another recording' : 'Choose a recording' }}</strong><span>WAV, MP3, FLAC, OGG, WebM or M4A, up to {{ AUDIO_MAX_MB }} MB. The recording is not kept.</span>
                <input type="file" :accept="AUDIO_TYPES" :disabled="!usable||asking||!!waking" aria-label="Choose a recording to try" @change="chooseAudio"></label>
            </template>
            <form v-else class="gen-form" novalidate data-test="speech-form" @submit.prevent="sayIt">
              <label class="field-label" for="say-text">What it should say</label>
              <textarea id="say-text" v-model="sayText" class="text-input" rows="4" maxlength="2000" :disabled="!!waking" placeholder="Write a sentence or two"></textarea>
              <UiButton type="submit" variant="primary" :disabled="!usable||asking||!!waking||!sayText.trim()" data-test="speech-go">{{ asking ? 'Making the audio…' : 'Make the audio' }}</UiButton>
            </form>
            <section v-if="audioAnswer" class="audio-result" aria-live="polite" data-test="audio-result">
              <template v-if="hfForm==='audio'"><h3>What it heard</h3><p class="heard" data-test="heard">{{ heard || 'Nothing it could make out.' }}</p></template>
              <template v-else-if="madeAudio"><h3>The audio</h3><audio :src="madeAudio" controls preload="metadata" data-test="made-audio" aria-label="The audio it made" @loadedmetadata="audioRead"></audio><p v-if="madeSeconds" class="audio-length" data-test="audio-length">Length: {{ madeSeconds < 10 ? madeSeconds.toFixed(1) : Math.round(madeSeconds) }} seconds</p>
                <a class="button" :href="madeAudio" :download="`${trying.key}-audio.wav`"><Download :size="15" aria-hidden="true"/> Download the audio</a></template>
              <p class="muted">{{ audioAnswer.charged }}<template v-if="audioAnswer.billed_seconds"> · {{ audioAnswer.billed_seconds }} s</template></p>
            </section>
          </template>
          <template v-else-if="state && readyPipeline">
            <label class="test-input" :class="{off:!ready}"><Upload :size="26"/><strong>{{ asking ? 'Asking the model…' : 'Choose a photo' }}</strong><span>JPEG, PNG or WebP, up to {{ state.max_mb }} MB. The photo is not kept.</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="!usable||asking||!!waking" aria-label="Choose a photo to try" @change="chooseOpen"></label>
          </template>
          <template v-else-if="state">
            <div v-if="findsByName" class="find-classes">
              <label class="field-label" for="find-class-input">What to find <span class="muted">({{ classes.length }} of {{ MAX_CLASSES }})</span></label>
              <div class="class-chips" @click="$refs.classInput?.focus()">
                <span v-for="name in classes" :key="name" class="class-chip">{{ name }}<button type="button" :aria-label="`Remove ${name}`" @click.stop="removeClass(name)"><X :size="12"/></button></span>
                <input id="find-class-input" ref="classInput" v-model="classText" :disabled="classes.length>=MAX_CLASSES" :placeholder="classes.length>=MAX_CLASSES ? 'Up to 8 things' : 'Type a thing, then Enter'" maxlength="60" aria-describedby="find-class-hint" @keydown="classKey" @blur="addClass">
              </div>
              <p id="find-class-hint" class="muted">Name things in plain words, such as wall, sofa or plant. {{ trying.name }} looks for these: {{ classesSaid }}.</p>
              <UiButton v-if="file&&ready" :disabled="asking||!classes.length" @click="ask(file)"><Search :size="14"/> Find these in the same photo</UiButton>
            </div>
            <label class="test-input" :class="{off:!ready}">
              <Upload :size="26"/>
              <strong>{{ asking ? 'Asking the model…' : file ? 'Choose another photo' : 'Choose a photo' }}</strong>
              <span>JPEG, PNG or WebP, up to {{ state.max_mb }} MB, one at a time. The photo is not kept.</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="!ready||asking" aria-label="Choose a photo to try" @change="choose">
            </label>
            <label class="field-label">Show what reaches {{ percent(Number(least)) }} confidence
              <input v-model="least" type="range" :min="floor" max="1" step="0.05" aria-label="Confidence threshold"></label>
            <p v-if="floor" class="muted">The model sends back only what reaches {{ percent(floor) }}, so the slider starts there.</p>
          </template>
        </div>
        <div v-if="readyMedia">
          <section v-if="genResult" id="gen-result" class="gen-result" tabindex="-1" aria-labelledby="gen-result-title" data-test="gen-result">
            <h3 id="gen-result-title">{{ genResult.video ? 'The video' : genResult.images?.length > 1 ? 'The images' : 'The image' }}</h3>
            <figure v-if="genResult.video" class="gen-media">
              <video :src="genResult.video.url" controls playsinline preload="metadata" :width="genResult.video.width" :height="genResult.video.height"
                     :aria-label="`The video ${genResult.model?.name || trying.name} made`"></video>
              <figcaption>{{ genResult.video.seconds }} s at {{ genResult.video.fps }} frames a second, {{ genResult.video.width }} × {{ genResult.video.height }}
                <a class="button" :href="genResult.video.url" :download="resultName('mp4')" target="_blank" rel="noopener"><Download :size="15" aria-hidden="true"/> Download the video</a></figcaption>
            </figure>
            <figure v-for="(img, i) in genResult.images || []" :key="img.url" class="gen-media">
              <img :src="img.url" :width="img.width" :height="img.height" :alt="`Image ${i + 1} made from: ${genPrompt}`">
              <figcaption>{{ img.width }} × {{ img.height }}
                <a class="button" :href="img.url" :download="resultName('png', i)" target="_blank" rel="noopener"><Download :size="15" aria-hidden="true"/> {{ genResult.images.length > 1 ? `Download image ${i + 1}` : 'Download the image' }}</a></figcaption>
            </figure>
            <p class="muted" data-test="gen-charged">Seed {{ genResult.seed }}<template v-if="genResult.charged">. {{ genResult.charged }}</template></p>
          </section>
          <div v-else class="gen-empty" data-test="gen-empty"><component :is="isVideo ? Film : ImageIcon" :size="28" aria-hidden="true"/><p>{{ generating ? genWaiting : `Describe ${isVideo ? 'a video' : 'an image'}, then generate it: what ${trying.name} makes is shown here.` }}</p></div>
        </div>
        <div v-else-if="taskTry || audioTry || cameraTryKind"></div>
        <div v-else-if="readyPipeline"><PipelineResult v-if="openAnswer" :answer="openAnswer" :photo-url="openPhotoUrl"/></div>
        <div v-else-if="!readyChat&&!openChat"><PredictionResult :answer="answer" :photo-url="photoUrl" :asking="asking" :least="Number(least)" :waiting-text="onPlatform ? `Choose a photo: what ${trying.name} finds is drawn on it.` : 'Once its test server is ready, choose a photo: what the model finds is drawn on it.'"/></div>
      </div>
    </section>
    <UiDialog class="use-dialog" :open="!!using" :title="using ? `Use ${using.name}` : ''" @close="using=null">
      <template v-if="using">
        <p class="dialog-description">Call {{ using.name }} from your own code. {{ using.use.call==='chat' ? 'Each call is one chat completion, answered with the model\'s reply.' : 'Each call is one photo, answered with what the model found.' }}</p>
        <p v-if="using.use.cost_note" class="use-cost"><Wallet :size="16" aria-hidden="true"/><span>{{ callCostText(using.use) }}</span></p>
        <p v-if="using.use.serving_note" class="use-cost"><Clock :size="16" aria-hidden="true"/><span>{{ using.use.serving_note }}</span></p>
        <p v-if="using.use.payload_note" class="use-cost"><Code :size="16" aria-hidden="true"/><span>{{ using.use.payload_note }}</span></p>
        <p v-if="using.use.grant_note" class="use-cost"><KeyRound :size="16" aria-hidden="true"/><span>{{ using.use.grant_note }}</span></p>
        <section class="use-key" aria-labelledby="use-key-heading">
          <h3 id="use-key-heading"><KeyRound :size="16" aria-hidden="true"/>API key</h3>
          <p v-if="!keys" class="muted">Looking for your keys…</p>
          <template v-else>
            <form v-if="keys.may.make" class="use-key-form" @submit.prevent="makeKey">
              <label class="field-label">App name<input v-model="appName" class="text-input" maxlength="120" autocomplete="off" :aria-invalid="!!keysError" aria-describedby="use-key-help"></label>
              <UiButton type="submit" variant="primary" :disabled="making || !appName.trim()"><KeyRound :size="15" aria-hidden="true"/>{{ making ? 'Generating…' : 'Generate API key' }}</UiButton>
            </form>
            <p id="use-key-help" class="use-key-help">{{ keys.may.make ? (using.repo ? `The key calls ${using.name} only, and each call is charged to you.` : 'The key calls AADML\'s ready-to-use models, and each call is charged to you.') : 'Your role in this workspace reads only: it makes no API key.' }}</p>
            <p v-if="keysError" class="field-error" role="alert">{{ keysError }}</p>
            <div v-if="newKey" class="use-new-key" role="status">
              <div class="use-new-key-value"><code>{{ newKey.key }}</code><button type="button" class="copy-chip" :aria-label="copied==='key' ? 'API key copied' : 'Copy the API key'" @click="copyUse(newKey.key,'key')"><Check v-if="copied==='key'" :size="15" aria-hidden="true"/><Copy v-else :size="15" aria-hidden="true"/>{{ copied==='key' ? 'Copied' : 'Copy' }}</button></div>
              <p>The key of "{{ newKey.name }}". Copy it now: it is shown only once. AADML keeps only its fingerprint.</p>
            </div>
            <ul v-if="keys.keys.length" class="use-key-list" aria-label="Your API keys for this model">
              <li v-for="item in keys.keys" :key="item.id">
                <template v-if="revoking && revoking.id===item.id">
                  <span class="use-key-ask">Revoke "{{ item.name }}"? Apps using its key stop working at once.</span>
                  <span class="use-key-buttons"><UiButton :disabled="revokingBusy" @click="revoking=null">Cancel</UiButton><UiButton variant="danger" :disabled="revokingBusy" @click="revokeKey">{{ revokingBusy ? 'Revoking…' : 'Revoke key' }}</UiButton></span>
                </template>
                <template v-else>
                  <span class="use-key-name"><strong>{{ item.name }}</strong><small><code>{{ item.hint || 'No key' }}</code> · made {{ timeAgo(item.created_at) }} · {{ item.calls ? `${item.calls.toLocaleString()} call${item.calls===1?'':'s'}` : 'not used yet' }}</small></span>
                  <UiButton :aria-label="`Revoke the key of ${item.name}`" @click="revoking=item">Revoke</UiButton>
                </template>
              </li>
            </ul>
          </template>
        </section>
        <ol class="use-steps">
          <li>
            <h3><span class="use-step-no" aria-hidden="true">1</span>Choose your language</h3>
            <div class="segmented" role="radiogroup" aria-label="Language">
              <button v-for="l in USE_LANGUAGES" :key="l" type="button" role="radio" :aria-checked="language===l" :class="{on:language===l}" @click="language=l">{{ l }}</button>
            </div>
          </li>
          <li>
            <h3><span class="use-step-no" aria-hidden="true">2</span>Install</h3>
            <div v-if="language==='Python SDK'" class="command-row">
              <code>{{ SDK_INSTALL }}</code>
              <button type="button" class="copy-chip" :aria-label="copied==='install' ? 'Install command copied' : 'Copy the install command'" @click="copyUse(SDK_INSTALL,'install')"><Check v-if="copied==='install'" :size="15" aria-hidden="true"/><Copy v-else :size="15" aria-hidden="true"/>{{ copied==='install' ? 'Copied' : 'Copy' }}</button>
            </div>
            <p v-else class="step-note">Nothing to install: {{ language==='JavaScript' ? 'browsers and Node.js 18 or newer have fetch built in.' : 'curl comes with macOS, Linux and Windows 10 or newer.' }}</p>
          </li>
          <li>
            <h3><span class="use-step-no" aria-hidden="true">3</span>Copy and run the code</h3>
            <div class="use-code">
              <button type="button" class="copy-chip on-dark" :aria-label="copied==='code' ? 'Code copied' : 'Copy the code'" @click="copyUse(useCode,'code')"><Check v-if="copied==='code'" :size="15" aria-hidden="true"/><Copy v-else :size="15" aria-hidden="true"/>{{ copied==='code' ? 'Copied' : 'Copy' }}</button>
              <pre class="code-block" tabindex="0" :aria-label="`Code to call ${using.name} with ${language}`"><code>{{ useCode }}</code></pre>
            </div>
          </li>
        </ol>
        <dl class="use-facts">
          <div><dt>Model key</dt><dd><code>{{ using.use.model }}</code><button type="button" class="copy-icon" :aria-label="copied==='model' ? 'Model key copied' : 'Copy the model key'" @click="copyUse(using.use.model,'model')"><Check v-if="copied==='model'" :size="14" aria-hidden="true"/><Copy v-else :size="14" aria-hidden="true"/></button></dd></div>
          <div><dt>Licence</dt><dd>{{ using.licence || using.licence_name }}</dd></div>
        </dl>
        <p class="sr-only" aria-live="polite">{{ copied ? `Copied ${COPIED_WORDS[copied]}.` : '' }}</p>
        <p v-if="useError" class="field-error" role="alert">{{ useError }}</p>
        <div class="use-actions">
          <UiButton @click="using=null">Close</UiButton>
          <UiButton variant="primary" disabled title="Coming soon">Test API · Coming soon</UiButton>
        </div>
      </template>
    </UiDialog>
  </div>
</template>

<style scoped>
.models-workspace{color:#152237}
.catalog-buttons{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:auto;padding-top:16px}
.catalog-buttons > :only-child{grid-column:1 / -1}
.catalog-section{margin-top:28px}
.catalog-section > h2{display:flex;align-items:center;gap:10px;font-size:16px;margin:0}
.section-note{margin:6px 0 0;font-size:13px;color:#5f6d82}
.licence-line{display:flex;flex-direction:column;gap:2px;padding-top:6px;font-size:13px;color:#33415a}
.licence-line span{font-size:12px;color:#6b778c}
.open-chat{list-style:none;padding:0;margin:14px 0;display:grid;gap:10px;max-height:360px;overflow:auto}
.open-chat li{display:grid;gap:3px;padding:10px 12px;border-radius:8px;background:#f5f7fa;font-size:13px;white-space:pre-wrap}
.open-chat li.user{background:var(--aadml-tint)}
.open-chat strong{font-size:12px;color:#5f6d82}
.open-chat-ask{display:flex;gap:8px}.open-chat-ask .text-input{flex:1}
.coming-grid{list-style:none;padding:0;margin:16px 0 0;display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;align-items:start}
.coming-card{padding:14px 16px;border:1px dashed #cfd5e1;border-radius:10px;background:#fafbfc}
.coming-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.coming-head strong{font-size:14px;color:#22304a}
.coming-what{margin:6px 0 8px;font-size:13px;color:#4d5a70;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.coming-meta{margin:0;font-size:12px;color:#6b778c;line-height:1.5}
.use-dialog{width:min(680px,calc(100% - 32px))}
.use-cost{display:flex;gap:8px;align-items:flex-start;margin:12px 0 4px;font-size:13px;line-height:1.55;color:#33415a}
.use-cost svg{flex-shrink:0;margin-top:2px;color:#5f6d82}
.use-steps{list-style:none;padding:0;margin:20px 0 0;display:grid;grid-template-columns:minmax(0,1fr);gap:20px}
.use-steps li{min-width:0}
.use-steps h3{display:flex;align-items:center;gap:10px;margin:0 0 10px;font-size:14px;color:#1d2a42}
.use-step-no{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#1d2a42;color:#fff;font-size:12px;font-weight:600}
.use-steps li > :not(h3){margin-left:34px}
.segmented{display:inline-flex;padding:3px;border-radius:9px;background:#f1f3f7;gap:2px;flex-wrap:wrap}
.segmented button{min-height:36px;padding:7px 14px;border:0;border-radius:7px;background:transparent;color:#4d5a70;font-size:13px;font-weight:550;transition:background-color .15s,color .15s}
.segmented button.on{background:#fff;color:var(--aadml-primary);box-shadow:0 1px 3px #1d2a4224}
.segmented button:hover:not(.on){color:#1d2a42}
.command-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 8px 8px 14px;border:1px solid #dfe3eb;border-radius:9px;background:#f8f9fb}
.command-row code{font-size:13px;color:#1d2a42;overflow-wrap:anywhere}
.step-note{margin:0;font-size:13px;color:#5f6d82}
.copy-chip{display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:6px 12px;border:1px solid #dfe3eb;border-radius:7px;background:#fff;color:#33415a;font-size:12px;font-weight:550;transition:background-color .15s,border-color .15s}
.copy-chip:hover{border-color:var(--aadml-focus);background:var(--aadml-tint)}
.copy-chip.on-dark{position:absolute;top:10px;right:10px;background:#2c3a50;border-color:#3e4d65;color:#e3e8f1}
.copy-chip.on-dark:hover{background:#38475f;border-color:#53637d}
.use-code{position:relative;min-width:0}
.use-code .code-block{margin:0;min-height:0;max-height:300px;overflow:auto;padding:52px 22px 20px;white-space:pre;font-size:12.5px;line-height:1.7}
.use-code .code-block:focus-visible{outline:3px solid var(--aadml-outline);outline-offset:2px}
.use-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:22px 0 0}
.use-key{margin:18px 0 0;padding:16px;border:1px solid #dbe3f0;border-radius:12px;background:#f8fafd}
.use-key h3{display:flex;align-items:center;gap:8px;margin:0 0 12px;font-size:14px;color:#1d2a42}
.use-key h3 svg{color:#2563eb}
.use-key-form{display:flex;align-items:flex-end;gap:10px;flex-wrap:wrap}
.use-key-form .field-label{flex:1 1 240px;margin:0}
.use-key-form .text-input{width:100%}
.use-key-help{margin:8px 0 0;font-size:12.5px;color:#475569;line-height:1.5}
.use-new-key{margin-top:12px;padding:12px;border:1px solid #bbf7d0;border-radius:10px;background:#f0fdf4}
.use-new-key-value{display:flex;align-items:center;gap:10px;min-width:0}
.use-new-key-value code{flex:1;min-width:0;padding:8px 10px;border-radius:7px;background:#fff;border:1px solid #d1e7d8;font-size:12.5px;overflow-wrap:anywhere;color:#14532d}
.use-new-key p{margin:8px 0 0;font-size:12.5px;color:#166534;line-height:1.5}
.use-key-list{list-style:none;margin:12px 0 0;padding:0;border:1px solid #e3e6ed;border-radius:10px;background:#fff}
.use-key-list li{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border-bottom:1px solid #eef0f4;flex-wrap:wrap}
.use-key-list li:last-child{border-bottom:0}
.use-key-name{display:flex;flex-direction:column;gap:2px;min-width:0}
.use-key-name strong{font-size:13.5px;color:#1d2a42;overflow-wrap:anywhere}
.use-key-name small{font-size:12px;color:#5f6d82}
.use-key-name code{font-size:12px}
.use-key-ask{font-size:13px;color:#7f1d1d;flex:1 1 220px}
.use-key-buttons{display:flex;gap:8px}
.use-key-buttons .button--danger{background:#b91c1c;border-color:#b91c1c;color:#fff}
.use-key-buttons .button--danger:hover:not(:disabled){background:#991b1b;border-color:#991b1b;color:#fff}
.use-facts > div{padding:12px 14px;border:1px solid #e3e6ed;border-radius:9px;min-width:0}
.use-facts dt{font-size:12px;color:#6b778c;margin-bottom:6px}
.use-facts dd{margin:0;display:flex;align-items:flex-start;gap:6px;font-size:13px;color:#22304a;overflow-wrap:anywhere;line-height:1.45}
.use-facts dd svg{margin-top:2px;color:#6b778c}
.use-facts code{font-size:13px}
.copy-icon{display:inline-grid;place-items:center;min-width:28px;min-height:28px;margin:-4px -4px -4px auto;border:0;border-radius:6px;background:transparent;color:#6b778c}
.copy-icon:hover{background:var(--aadml-tint);color:var(--aadml-primary)}
.use-actions{display:flex;align-items:center;justify-content:flex-end;gap:10px;margin-top:24px;flex-wrap:wrap}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media (prefers-reduced-motion: reduce){.segmented button,.copy-chip{transition:none}}
@media (max-width:640px){
  .use-facts{grid-template-columns:1fr}
  .use-key-form .button,.use-key-list .button,.use-new-key .copy-chip{min-height:44px}.use-key-form .button{width:100%}
  .use-steps li > :not(h3){margin-left:0}
  .catalog-buttons{grid-template-columns:1fr}
  .segmented{display:flex;flex-wrap:nowrap}
  .segmented button{flex:1 1 0;min-width:0;padding:7px 6px}
  .command-row{flex-wrap:wrap}
  .use-code .code-block{font-size:12px;padding:52px 16px 16px}
}
.models-tabs{display:flex;gap:16px;border-bottom:1px solid #e1e4ec;margin-bottom:22px}
.models-tabs button{display:flex;align-items:center;gap:8px;background:none;border:0;border-bottom:2px solid transparent;padding:14px 16px;color:#5f6d82;font-size:14px}
.models-tabs button[aria-pressed=true]{color:var(--aadml-primary);border-bottom-color:var(--aadml-primary)}
.models-tabs button:focus-visible{outline:2px solid var(--aadml-outline);outline-offset:2px}
.models-empty{min-height:340px;border:1px solid var(--aadml-outline);border-radius:7px;background:radial-gradient(ellipse at 60% 0,var(--aadml-soft) 0,transparent 55%),linear-gradient(30deg,#e1eafa,#fff 55%,var(--aadml-tint));display:flex;align-items:center;justify-content:center;flex-direction:column;text-align:center;padding:42px 24px;gap:18px;margin-bottom:30px}
.models-empty-icon{width:80px;height:80px;border:1px dashed var(--aadml-outline);color:var(--aadml-focus);display:grid;place-items:center;border-radius:8px}
.models-empty h2{font-size:24px;letter-spacing:-.4px}
.models-empty p{font-size:14px;line-height:1.6}
.models-actions{display:flex;gap:12px;flex-wrap:wrap;justify-content:center}
.models-loading,.muted{font-size:12px!important;color:#5f6d82!important}
.intro{margin:0 0 16px!important}
.compact-select{padding:9px 12px!important;font-size:12px}
.ws-table td{vertical-align:top;font-size:13px}
.ws-table td small{display:block;color:#5f6d82;font-size:11px;margin-top:4px;max-width:420px}
.ws-table td .badge{margin-right:4px}
.ws-table .line{display:block}
.row-actions{white-space:nowrap;text-align:right}
.row-actions .button{min-height:32px;padding:6px 12px;margin-left:6px}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.catalog-card{display:flex;flex-direction:column;gap:6px}
.catalog-card--off h3,.catalog-card--off>p{opacity:.72}
.admin-only-said{color:#92400e!important}
.catalog-card h3{margin:6px 0 0}
.catalog-card>p{min-height:0!important;margin:0!important}
.catalog-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.catalog-head>svg{color:var(--aadml-focus)}
.catalog-tags{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}
.catalog-card .button{margin-top:auto}
.model-meta{font-size:12px!important;color:#5f6d82!important}
.storage-line{display:flex;align-items:center;gap:6px}
.models-workspace.models-redesigned .catalog-card .storage-line.unpaid{color:#93610b!important;font-weight:600}
.badge--amber{color:#93610b;background:#fff4dc}
.try-panel{margin-bottom:26px;border-color:var(--aadml-outline)}
/* The Try side panel: over the page, from the right; a chat model's holds the chat, the rest their own Try. */
.try-backdrop{position:fixed;inset:0;z-index:40;background:#0f172a40}
.try-side{position:fixed;top:0;right:0;bottom:0;z-index:41;margin:0;width:min(760px,100vw);border-radius:14px 0 0 14px;overflow-y:auto;overscroll-behavior:contain;
  box-shadow:-18px 0 48px #0f172a26;display:flex;flex-direction:column}
.try-side--chat{width:min(560px,100vw)}
.try-side .try-layout{grid-template-columns:1fr;gap:20px}
.try-side--chat .try-layout{flex:1;min-height:0}
.try-side--chat .try-layout>div:first-child{display:flex;flex-direction:column;min-height:0;height:100%}
.try-chat{flex:1;min-height:420px}
@media(max-width:700px){.try-side,.try-side--chat{width:100vw;border-radius:0;padding:18px 16px}}
@media(prefers-reduced-motion:no-preference){.try-side{animation:try-in .2s ease-out}}
@keyframes try-in{from{transform:translateX(24px);opacity:.6}to{transform:none;opacity:1}}
.try-head{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;margin-bottom:12px}
.try-head h2{margin:0 0 6px!important}
.try-head p{margin:0;font-size:13px}
.try-layout{display:grid;grid-template-columns:minmax(0,380px) minmax(0,1fr);gap:28px}
.try-steps{list-style:none;padding:0;margin:0 0 16px;display:flex;flex-direction:column;gap:2px}
.try-steps li{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-bottom:1px solid #eef0f4}
.try-steps li:last-child{border-bottom:0}
.try-steps strong{display:block;font-size:13px}
.try-steps small{display:block;font-size:12px;color:#5f6d82;line-height:1.5;margin-top:3px}
.step-mark{flex-shrink:0;width:26px;height:26px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:600;border:1px solid #d4d9e3;color:#5f6d82;background:#fff}
.try-steps li.now .step-mark{border-color:var(--aadml-primary);color:var(--aadml-primary);background:var(--aadml-tint);box-shadow:0 0 0 4px var(--aadml-soft)}
.try-steps li.done .step-mark{border-color:#27765a;background:#27765a;color:#fff}
.try-steps li.failed .step-mark{border-color:#b42318;color:#b42318}
.try-steps li.next{opacity:.75}
.waiting{display:flex;align-items:center;gap:8px;font-size:13px!important;color:var(--aadml-primary)!important;margin:4px 0 12px!important}
.spinner{width:14px;height:14px;border-radius:50%;border:2px solid var(--aadml-soft);border-top-color:var(--aadml-primary);animation:spin 1s linear infinite;flex-shrink:0}
@keyframes spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.spinner{animation:none}}
.try-actions{display:flex;gap:10px;flex-wrap:wrap;margin:10px 0}
.audio-result{display:grid;gap:8px;margin-top:12px}.audio-result h3{margin:0;font-size:14px}.audio-result audio{width:100%;min-height:44px}.audio-result .audio-length{margin:0;font-size:13px;color:#475569}.audio-result .button{justify-self:start;min-height:44px}
.heard{margin:0;padding:10px 12px;border:1px solid #e4e7ec;border-radius:8px;background:#f9fafb;white-space:pre-wrap}
.hosted-phase{display:flex;align-items:center;gap:8px;margin:4px 0 8px;font-size:13px;color:#b54708}
.hosted-phase.on{color:#27765a}.hosted-phase.idle{color:#475569}
.hosted-dot{width:8px;height:8px;border-radius:50%;background:currentColor;flex-shrink:0}
.find-classes{margin:14px 0 4px}
.find-classes .field-label{display:block;margin-bottom:6px}
.find-classes>p{font-size:11px!important;margin:6px 0 10px!important}
.class-chips{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-height:42px;padding:6px 8px;border:1px solid #d9dce5;border-radius:8px;background:#fff;cursor:text}
.class-chips:focus-within{border-color:var(--aadml-primary);box-shadow:0 0 0 3px #2563eb1f}
.class-chip{display:inline-flex;align-items:center;gap:4px;padding:3px 4px 3px 9px;background:var(--aadml-soft);color:var(--aadml-primary);border:1px solid var(--aadml-outline);border-radius:6px;font-size:12px;line-height:1.4}
.class-chip button{display:grid;place-items:center;width:20px;height:20px;border:0;border-radius:4px;background:transparent;color:inherit;cursor:pointer}
.class-chip button:hover{background:#2563eb1a}
.class-chip button:focus-visible{outline:2px solid var(--aadml-primary);outline-offset:1px}
.class-chips input{flex:1;min-width:140px;border:0;outline:0;padding:6px 2px;font-size:13px;background:transparent}
.test-input{position:relative;cursor:pointer;margin:14px 0}
.test-input.off{opacity:.5;cursor:not-allowed}
.test-input input{position:absolute;inset:0;opacity:0;cursor:inherit}
.test-input span{font-size:11px;color:#5f6d82}
/* A generation model's Try (ADM-1365 phase 2c). */
.gen-form .field-label:first-child{margin-top:4px}
.gen-prompt{resize:vertical;min-height:96px;line-height:1.5}
.gen-form textarea:focus-visible{outline:3px solid var(--aadml-outline);outline-offset:3px}
.gen-photo{display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap}
.tryon-photos{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
.tryon-photo{display:flex;flex-direction:column;gap:6px;min-width:0}
.gen-photo img{max-width:min(100%,240px);max-height:180px;border-radius:8px;border:1px solid #e0e2ea;object-fit:contain;background:#f8f9fb}
.gen-sizes{border:0;padding:0;margin:0;display:flex;flex-wrap:wrap;gap:8px;min-width:0}
.gen-sizes legend{padding:0;width:100%}
.gen-size{position:relative;display:flex;align-items:center;min-height:44px;padding:8px 14px;border:1px solid #d9dce5;border-radius:8px;background:#fff;cursor:pointer;transition:border-color .15s,background-color .15s}
.gen-size input{position:absolute;opacity:0;inset:0;margin:0;cursor:pointer}
.gen-size span{display:flex;flex-direction:column;line-height:1.3}
.gen-size strong{font-size:13px;font-weight:600}
.gen-size small{font-size:11px;color:#5f6d82}
.gen-size:hover{border-color:var(--aadml-focus)}
.gen-size.on{border-color:var(--aadml-primary);background:var(--aadml-tint);color:var(--aadml-primary)}
.gen-size:focus-within{outline:3px solid var(--aadml-outline);outline-offset:2px}
.gen-sizes:disabled .gen-size{opacity:.55;cursor:not-allowed}
.gen-numbers{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:0 12px}
.gen-numbers .text-input{margin-top:8px;font-weight:400}
.gen-form .text-input{min-height:44px}
.gen-hint{font-size:11px!important;margin:6px 0 12px!important}
.gen-go{min-height:44px;width:100%}
.gen-status{display:flex;align-items:center;gap:8px;min-height:20px;margin:10px 0 0!important;font-size:13px!important;color:var(--aadml-primary)!important}
.gen-result{outline:0}
.gen-result:focus-visible{outline:3px solid var(--aadml-outline);outline-offset:4px;border-radius:8px}
.gen-result h3{margin:0 0 10px}
.gen-media{margin:0 0 14px}
.gen-media img,.gen-media video{display:block;width:100%;height:auto;max-height:70vh;object-fit:contain;border-radius:10px;border:1px solid #e0e2ea;background:#0f172a}
.gen-media img{background:#f8f9fb}
.gen-media figcaption{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:8px;font-size:12px;color:#5f6d82}
.gen-media .button{min-height:44px}
.gen-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;text-align:center;min-height:200px;padding:24px;border:1px dashed var(--aadml-outline);border-radius:10px;color:var(--aadml-primary);background:var(--aadml-tint)}
.gen-empty p{font-size:13px;max-width:36ch}
@media(prefers-reduced-motion:reduce){.gen-size{transition:none}}
.json summary{cursor:pointer;font-size:12px;color:var(--aadml-primary);margin-top:8px}
.json pre{max-height:240px;overflow:auto;background:#f8f9fb;border-radius:7px;padding:12px}
@media(max-width:1000px){.try-layout{grid-template-columns:1fr}}
@media(max-width:650px){
  .models-tabs{gap:0;overflow:auto}.models-tabs button{padding:12px 10px;font-size:12px;white-space:nowrap}
  .wide-only{display:none}.models-empty h2{font-size:21px}
  .ws-table thead{display:none}
  .ws-table,.ws-table tbody,.ws-table tr,.ws-table td{display:block;width:100%}
  .ws-table tr{border-bottom:1px solid #e9eaf0;padding:10px 0}
  .ws-table td{border:0!important;padding:6px 14px!important}
  .ws-table td[data-label]::before{content:attr(data-label);display:block;font-size:11px;color:#5f6d82;margin-bottom:2px}
  .row-actions{text-align:left}.row-actions .button{margin:0 6px 0 0}
}
</style>
