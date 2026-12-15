<script setup>
// Try a camera model AADML hosts (ADM-1445): an object detector or a face model (a photo, the boxes drawn on it), a pose
// model (ADM-1448: a photo, each person's box and body points drawn on it, COCO's lines between 17 points), a
// vision model (a photo and a question, its answer), a sound model (a recording, the sounds it names) or a search model
// (texts, their vectors). ``call`` sends the fields (the panel shows the start of an idle model, counts free tries and
// gives back the answer, or throws the server's words). The rules and the answer's shape are api/cameraTry.js. A
// detector that finds what it is told by words (``prompted``: YOLOE, YOLO-World) asks for them first, and a segment
// model's outline of each object is drawn on the photo.
import { computed, onBeforeUnmount, ref } from 'vue';
import { Upload, Send, Copy, Check } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import { CAMERA_INPUTS, DETECT_THRESHOLD, AUDIO_MAX_SECONDS, AUDIO_RATE, TEXTS_MAX, PROMPT_MAX, WORDS_MAX, cameraFields, cameraAnswer, encodeWav,
  audioRefusal, percent, poseCountLine } from '../api/cameraTry.js';
const props = defineProps({ kind: String, name: String, usable: Boolean, maxMb: { type: Number, default: 15 }, prompted: Boolean, call: Function });
const input = computed(() => CAMERA_INPUTS[props.kind] || '');
const busy = ref(false); const error = ref(''); const field = ref(''); const answer = ref(null); const charged = ref('');
async function send(values) {
  error.value = ''; field.value = '';
  const made = cameraFields(props.kind, { ...values, maxMb: props.maxMb, prompted: props.prompted, words: words.value });
  if (made.error) { error.value = made.error; field.value = made.field; return; }
  busy.value = true;
  try {
    const body = await props.call(made.fields);
    if (body) { answer.value = cameraAnswer(props.kind, body); charged.value = body.charged || ''; }
  } catch (e) { error.value = e.message; field.value = e.field || ''; }
  finally { busy.value = false; }
}
// A photo (detector, faces, vision): shown with what was found drawn on it.
const photo = ref(null); const photoUrl = ref('');
const threshold = ref(DETECT_THRESHOLD); const question = ref(''); const words = ref('');
function forgetPhoto() { if (photoUrl.value) URL.revokeObjectURL(photoUrl.value); photoUrl.value = ''; photo.value = null; }
onBeforeUnmount(forgetPhoto);
function choosePhoto(event) {
  const picked = event.target.files?.[0]; event.target.value = '';
  if (!picked) return;
  forgetPhoto(); answer.value = null; error.value = '';
  photo.value = picked; photoUrl.value = URL.createObjectURL(picked);
  if (input.value === 'photo' && (!props.prompted || words.value.trim())) sendPhoto();
}
const sendPhoto = () => send({ file: photo.value, prompt: question.value, threshold: props.kind === 'detector' ? threshold.value : null });
// A recording (sounds): read by the browser and sent as the WAV the model takes (16-bit, mono, 16,000 Hz), its first
// 10 seconds, so any recording the browser plays can be tried.
const recording = ref(''); const cut = ref(false);
async function toWav(file) {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context || typeof OfflineAudioContext === 'undefined') {
    throw new Error('This browser cannot read recordings. Choose a WAV file of 16-bit sound, mono, at 16,000 Hz.');
  }
  const context = new Context();
  let decoded;
  try { decoded = await context.decodeAudioData(await file.arrayBuffer()); }
  catch { throw new Error('The recording could not be read. Choose a WAV, MP3, OGG, FLAC or M4A file.'); }
  finally { context.close?.(); }
  const refused = audioRefusal(decoded.duration);
  if (refused) throw new Error(refused);
  const seconds = Math.min(decoded.duration, AUDIO_MAX_SECONDS);
  const offline = new OfflineAudioContext(1, Math.round(seconds * AUDIO_RATE), AUDIO_RATE);
  const source = offline.createBufferSource(); source.buffer = decoded; source.connect(offline.destination); source.start(0);
  const rendered = await offline.startRendering();
  return { blob: new Blob([encodeWav(rendered.getChannelData(0))], { type: 'audio/wav' }), cut: decoded.duration > AUDIO_MAX_SECONDS };
}
async function chooseRecording(event) {
  const picked = event.target.files?.[0]; event.target.value = '';
  if (!picked) return;
  answer.value = null; error.value = ''; recording.value = picked.name; cut.value = false;
  if (picked.size > 50 * 1024 * 1024) { error.value = 'The recording is larger than 50 MB.'; return; }
  let wav;
  try { wav = await toWav(picked); } catch (e) { error.value = e.message; field.value = 'file'; return; }
  cut.value = wav.cut;
  send({ file: wav.blob });
}
// Texts (search): one a line.
const texts = ref('');
const sentTexts = ref([]);
function sendTexts() { sentTexts.value = texts.value.split(/\r?\n/).map(t => t.trim()).filter(Boolean); send({ texts: texts.value }); }
const copied = ref(false);
async function copyVectors() {
  try { await navigator.clipboard.writeText(JSON.stringify(answer.value?.vectors || [])); copied.value = true; setTimeout(() => { copied.value = false; }, 2000); }
  catch { error.value = 'The vectors could not be copied. Select them and copy them yourself.'; }
}
const found = computed(() => answer.value?.items || []);
const people = computed(() => answer.value?.people || []);
const stroke = computed(() => Math.max(answer.value?.image?.width || 0, answer.value?.image?.height || 0) / 300 || 2);
</script>
<template>
  <div class="camera-try">
    <template v-if="input === 'photo' || input === 'photo_prompt'">
      <form v-if="kind === 'detector' && prompted" class="try-form" novalidate data-test="camera-words" @submit.prevent="sendPhoto">
        <label class="field-label" for="camera-words">What to find</label>
        <input id="camera-words" v-model="words" class="text-input" autocomplete="off" maxlength="500" :aria-invalid="field === 'classes'" aria-describedby="camera-words-help" placeholder="fish, person, boat…">
        <small id="camera-words-help" class="muted">This model finds what you name: up to {{ WORDS_MAX }} things, separated by commas.</small>
        <UiButton v-if="photo" type="submit" variant="primary" :disabled="!usable || busy"><Send :size="15" aria-hidden="true" /> {{ busy ? 'Asking the model…' : 'Find them' }}</UiButton>
      </form>
      <label v-if="kind === 'detector'" class="field-label">Show what reaches {{ percent(threshold) }} confidence
        <input v-model.number="threshold" type="range" min="0.05" max="0.99" step="0.05" :disabled="busy" aria-label="Confidence the model must reach"></label>
      <label class="test-input" :class="{ off: !usable }"><Upload :size="26" aria-hidden="true" />
        <strong>{{ busy && input === 'photo' ? 'Asking the model…' : photo ? 'Choose another photo' : 'Choose a photo' }}</strong>
        <span>JPEG, PNG or WebP, up to {{ maxMb }} MB. The photo is not kept.</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="!usable || busy" aria-label="Choose a photo to try" :aria-invalid="field === 'file'" @change="choosePhoto"></label>
      <form v-if="input === 'photo_prompt'" class="try-form" novalidate @submit.prevent="sendPhoto">
        <label class="field-label" for="camera-question">Your question about the photo</label>
        <textarea id="camera-question" v-model="question" class="text-input" rows="3" :maxlength="PROMPT_MAX" :aria-invalid="field === 'prompt'" placeholder="What is on the table? Is the door open?" />
        <UiButton type="submit" variant="primary" :disabled="!usable || busy || !photo"><Send :size="15" aria-hidden="true" /> {{ busy ? 'Asking the model…' : 'Ask about the photo' }}</UiButton>
      </form>
      <UiButton v-else-if="kind === 'detector' && !prompted && photo && answer" :disabled="!usable || busy" @click="sendPhoto"><Send :size="15" aria-hidden="true" /> Find again at {{ percent(threshold) }}</UiButton>
    </template>
    <template v-else-if="input === 'audio'">
      <label class="test-input" :class="{ off: !usable }"><Upload :size="26" aria-hidden="true" />
        <strong>{{ busy ? 'Listening…' : recording ? 'Choose another recording' : 'Choose a recording' }}</strong>
        <span>WAV, MP3, OGG, FLAC or M4A, at least half a second. Its first {{ AUDIO_MAX_SECONDS }} seconds are sent. The recording is not kept.</span>
        <input type="file" accept="audio/*" :disabled="!usable || busy" aria-label="Choose a recording to try" :aria-invalid="field === 'file'" @change="chooseRecording"></label>
      <p v-if="recording" class="muted">{{ recording }}<template v-if="cut">: only its first {{ AUDIO_MAX_SECONDS }} seconds were sent.</template></p>
    </template>
    <form v-else-if="input === 'texts'" class="try-form" novalidate @submit.prevent="sendTexts">
      <label class="field-label" for="camera-texts">Texts, one a line (up to {{ TEXTS_MAX }})</label>
      <textarea id="camera-texts" v-model="texts" class="text-input" rows="5" :aria-invalid="field === 'texts'" placeholder="A red sofa by the window&#10;Two chairs and a table" />
      <UiButton type="submit" variant="primary" :disabled="!usable || busy"><Send :size="15" aria-hidden="true" /> {{ busy ? 'Asking the model…' : 'Make the vectors' }}</UiButton>
    </form>
    <p v-if="error" class="field-error" role="alert">{{ error }}</p>
    <section v-if="answer" class="camera-answer" aria-live="polite" data-test="camera-answer">
      <template v-if="kind === 'detector' || kind === 'faces'">
        <h3>{{ found.length ? `${found.length} ${kind === 'faces' ? (found.length === 1 ? 'face' : 'faces') : 'found'}` : kind === 'faces' ? 'No face was found' : 'Nothing was found' }}</h3>
        <div v-if="photoUrl" class="stage"><img :src="photoUrl" alt="The photo you chose" />
          <svg v-if="answer.image" :viewBox="`0 0 ${answer.image.width} ${answer.image.height}`" preserveAspectRatio="none" aria-hidden="true">
            <g v-for="(o, i) in found" :key="i"><rect :x="o.box[0]" :y="o.box[1]" :width="o.box[2] - o.box[0]" :height="o.box[3] - o.box[1]" class="box" :class="{ outlined: o.outline }" :stroke-width="stroke" />
              <polygon v-if="o.outline" :points="o.outline.map(p => p.join(',')).join(' ')" class="outline" :stroke-width="stroke" /></g>
          </svg></div>
        <ul v-if="found.length" class="found"><li v-for="(o, i) in found" :key="i"><span>{{ o.label }}</span><strong v-if="o.score !== null">{{ percent(o.score) }}</strong></li></ul>
        <p v-else-if="kind === 'detector'" class="muted">Lower the confidence to see what the model is less sure of.</p>
      </template>
      <template v-else-if="kind === 'pose'">
        <h3>{{ poseCountLine(people) }}</h3>
        <div v-if="photoUrl" class="stage"><img :src="photoUrl" :alt="`The photo you chose: ${poseCountLine(people)}`" />
          <svg v-if="answer.image" :viewBox="`0 0 ${answer.image.width} ${answer.image.height}`" preserveAspectRatio="none" aria-hidden="true">
            <g v-for="(person, i) in people" :key="i">
              <rect :x="person.box[0]" :y="person.box[1]" :width="person.box[2] - person.box[0]" :height="person.box[3] - person.box[1]" class="box" :stroke-width="stroke" />
              <line v-for="([p, q], j) in person.lines" :key="'l' + j" :x1="p[0]" :y1="p[1]" :x2="q[0]" :y2="q[1]" class="bone" :stroke-width="stroke * 1.5" />
              <circle v-for="(p, j) in person.points" :key="'p' + j" :cx="p[0]" :cy="p[1]" :r="stroke * 2" class="joint" :stroke-width="stroke / 2" />
            </g>
          </svg></div>
        <ul v-if="people.length" class="found"><li v-for="(person, i) in people" :key="i"><span>Person {{ i + 1 }}: {{ person.points.length }} of {{ person.count }} points shown</span><strong v-if="person.score !== null">{{ percent(person.score) }}</strong></li></ul>
      </template>
      <template v-else-if="kind === 'vision'">
        <h3>Its answer</h3>
        <img v-if="photoUrl" :src="photoUrl" alt="The photo you asked about" class="thumb" />
        <p class="said">{{ answer.text || 'It gave no answer.' }}</p>
      </template>
      <template v-else-if="kind === 'sounds'">
        <h3>{{ answer.labels.length ? 'What it hears' : 'It named no sound' }}</h3>
        <ol class="scores"><li v-for="s in answer.labels.slice(0, 10)" :key="s.label"><span>{{ s.label }}</span><meter min="0" max="1" :value="s.score" :aria-label="`${s.label} ${percent(s.score)}`" /><strong>{{ percent(s.score) }}</strong></li></ol>
      </template>
      <template v-else>
        <h3>{{ answer.count }} {{ answer.count === 1 ? 'vector' : 'vectors' }} of {{ answer.dimensions }} numbers</h3>
        <table class="vectors"><thead><tr><th scope="col">Text</th><th scope="col">First numbers</th></tr></thead>
          <tbody><tr v-for="(p, i) in answer.preview" :key="i"><td>{{ sentTexts[i] || `Text ${i + 1}` }}</td><td class="mono">{{ p.join(', ') }}…</td></tr></tbody></table>
        <UiButton @click="copyVectors"><component :is="copied ? Check : Copy" :size="15" aria-hidden="true" /> {{ copied ? 'Copied' : 'Copy all the vectors' }}</UiButton>
      </template>
      <p v-if="charged" class="muted">{{ charged }}</p>
    </section>
  </div>
</template>
<style scoped>
.camera-try{display:grid;gap:12px;min-width:0}
.test-input{position:relative;cursor:pointer;margin:4px 0;box-sizing:border-box;max-width:100%;min-width:0}.test-input.off{opacity:.5;cursor:not-allowed}
.test-input input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:inherit}.test-input span{font-size:12px;color:#475569}
.try-form{display:grid;gap:8px}.try-form .button{justify-self:start;min-height:44px}
.muted{font-size:12px;color:#475569;overflow-wrap:anywhere}.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
.camera-answer{display:grid;gap:10px}.camera-answer h3{font-size:14px;margin:0}
.stage{position:relative}.stage img{width:100%;height:auto;display:block;border-radius:8px}.stage svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.box{fill:#2563eb1a;stroke:#2563eb}.box.outlined{fill:none;stroke-dasharray:4 3}.outline{fill:#16a34a33;stroke:#16a34a}
.bone{stroke:#f59e0b;stroke-linecap:round}.joint{fill:#f59e0b;stroke:#fff}
.found{list-style:none;margin:0;padding:0;display:grid;gap:4px;font-size:13px}.found li{display:flex;justify-content:space-between;gap:8px;padding:6px 8px;border-radius:6px;background:#f8fafc}
.found strong{font-variant-numeric:tabular-nums}
.thumb{max-width:100%;max-height:220px;border-radius:8px;object-fit:contain;justify-self:start}
.said{white-space:pre-wrap;margin:0;font-size:14px;line-height:1.55}
.scores{list-style:none;margin:0;padding:0;display:grid;gap:6px}.scores li{display:grid;grid-template-columns:minmax(0,1fr) 120px 60px;gap:8px;align-items:center;font-size:13px}
.scores span{overflow-wrap:anywhere}.scores strong{text-align:right;font-variant-numeric:tabular-nums}.scores meter{width:100%}
.vectors{border-collapse:collapse;font-size:13px;width:100%;table-layout:fixed}.vectors th,.vectors td{padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:left;overflow-wrap:anywhere}
@media(max-width:600px){.scores li{grid-template-columns:minmax(0,1fr) 60px}.scores meter{display:none}}
</style>
