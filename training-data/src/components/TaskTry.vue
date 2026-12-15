<script setup>
// Try a model of the tasks every kind of project is served for (platform_api.FORM_PAYLOAD_NOTES): a text (its labels,
// or the things it finds marked in the text), a video clip (its actions with their scores), table rows (a prediction a
// row), a series (its forecast on a chart), a recording (the words it heard, or a sound's labels), words a voice says
// (the audio it made; ADM-1462, moved here from the Models page so the project's Test page tries them too), a tensor
// for a sealed torch module (the tensors it answers, ADM-1533 Phase 3), a photo for a sealed YOLO model (what it found
// drawn on it: boxes, outlines, points; its labels; its depth map; YOLO_ALL_MODELS_PLAN.md step 1) and a photo for keypoints (the points and skeleton drawn on it; boxes may
// be drawn first, else the server's detector finds the objects). ``call`` sends the input (the panel wakes the model
// first, counts free tries, and gives back the answer or throws the server's words).
import { computed, onBeforeUnmount, ref } from 'vue';
import { Upload, Send, Trash2, Download } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import ForecastChart from './ForecastChart.vue';
import { VIDEO_TYPES, AUDIO_TYPES, TRY_MAX_MB, heardOf, madeAudioOf, tableRows, tableAnswers, seriesBody, tensorBody, tensorAnswers, TENSOR_DTYPES, scoredLabels, entitySpans, keypointAnswer, boxFrom, yoloBody, yoloAnswer, YOLO_NAMES_MAX } from '../api/taskTry.js';
import { spanPieces } from '../allKinds.js';
const props = defineProps({ form: String, task: String, name: String, usable: Boolean, call: Function });
const busy = ref(false); const error = ref(''); const field = ref(''); const answer = ref(null); const sent = ref(null);
async function send(input, shown) {
  error.value = ''; field.value = ''; busy.value = true;
  try { const body = await props.call(input); if (body) { answer.value = body; sent.value = shown; } }
  catch (e) { error.value = e.message; field.value = e.field || ''; }
  finally { busy.value = false; }
}
const pct = s => `${Math.round(s * 1000) / 10}%`;
// text
const text = ref('');
const isEntities = computed(() => props.task === 'token-classification');
function sendText() { const t = text.value.trim(); if (!t) { error.value = 'Write the text.'; field.value = 'inputs'; return; } send({ inputs: t }, { text: t }); }
const pieces = computed(() => (isEntities.value && sent.value?.text ? spanPieces(sent.value.text, entitySpans(sent.value.text, answer.value?.output)) : []));
const textLabels = computed(() => (isEntities.value ? [] : scoredLabels(Array.isArray(answer.value?.output?.[0]) ? answer.value.output[0] : answer.value?.output)));
// video
function chooseVideo(event) {
  const picked = event.target.files?.[0]; event.target.value = ''; error.value = '';
  if (!picked) return;
  if (picked.size > TRY_MAX_MB * 1024 * 1024) { error.value = `The clip is larger than ${TRY_MAX_MB} MB.`; return; }
  send(picked, { name: picked.name });
}
const actions = computed(() => scoredLabels(answer.value?.output));
// audio: a recording, sent as a file
function chooseAudio(event) {
  const picked = event.target.files?.[0]; event.target.value = ''; error.value = '';
  if (!picked) return;
  if (!picked.type.startsWith('audio/')) { error.value = 'Choose a recording: WAV, MP3, FLAC, OGG, WebM or M4A.'; return; }
  if (picked.size > TRY_MAX_MB * 1024 * 1024) { error.value = `The recording is larger than ${TRY_MAX_MB} MB.`; return; }
  send(picked, { name: picked.name });
}
const soundLabels = computed(() => scoredLabels(answer.value?.output));
const heard = computed(() => heardOf(answer.value?.output));
// speech: words in, the audio the voice made out
const sayText = ref('');
function sayIt() {
  const t = sayText.value.trim();
  if (!t) { error.value = 'Write what it should say.'; field.value = 'inputs'; return; }
  if (t.length > 2000) { error.value = 'Write at most 2,000 characters.'; field.value = 'inputs'; return; }
  send({ inputs: t }, { text: t });
}
const madeAudio = computed(() => madeAudioOf(answer.value?.output));
// The made audio's length, as the browser read it (its ``loadedmetadata``); 0 until then.
const madeSeconds = ref(0);
function audioRead(event) { const d = event.target.duration; madeSeconds.value = Number.isFinite(d) ? d : 0; }
const audioFile = computed(() => `${String(props.name || 'model').replace(/[^a-z0-9.-]+/gi, '-')}-audio.wav`);
// A list of labels with scores: a text's, a clip's actions, a sound's.
const labelList = computed(() => (props.form === 'video' ? actions.value : props.form === 'audio' ? soundLabels.value : textLabels.value));
// A search and similarity model answers numbers, not labels: its vector, flattened (one text: a list of numbers, or a
// list of one list). Live, 2026-12-07: the vector was shown under "Labels".
const vector = computed(() => {
  const out = answer.value?.output;
  const flat = Array.isArray(out?.[0]) ? out[0] : out;
  return Array.isArray(flat) && flat.length && flat.every(v => typeof v === 'number') ? flat : null;
});
const answerTitle = computed(() => (props.form === 'video' ? 'What happens in it' : vector.value ? `Its vector (${vector.value.length} numbers)` : 'Labels'));
// table
const tableText = ref('');
function sendTable() { const made = tableRows(tableText.value); if (made.error) { error.value = made.error; field.value = 'rows'; return; } send({ rows: made.rows }, { rows: made.rows }); }
const predictions = computed(() => tableAnswers(answer.value?.output));
// The Scores column only when a prediction has scores (a category model's); a number is shown with its digits grouped.
const anyScores = computed(() => predictions.value.some(p => (p.scores || []).length));
const shownValue = v => (typeof v === 'number' ? v.toLocaleString() : v);
// tensor
const tensorText = ref(''); const dtype = ref('float32');
function sendTensor() { const made = tensorBody(tensorText.value, dtype.value); if (made.error) { error.value = made.error; field.value = made.field; return; } send(made.body, { inputs: made.body.inputs }); }
const tensors = computed(() => tensorAnswers(answer.value?.output));
const tensorFile = computed(() => (answer.value ? `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(answer.value.output))}` : ''));
// series
const series = ref({ itemId: '', values: '', horizon: '', quantiles: '0.1, 0.5, 0.9' });
function sendSeries() { const made = seriesBody(series.value); if (made.error) { error.value = made.error; field.value = made.field; return; } send(made.body, { values: made.body.series[0].values }); }
const forecasts = computed(() => (Array.isArray(answer.value?.output) ? answer.value.output : []));
// keypoints: a photo, boxes drawn on it in its own pixels (optional)
const photo = ref(null); const photoUrl = ref(''); const size = ref({ w: 1, h: 1 }); const boxes = ref([]); const start = ref(null); const cursor = ref(null);
function choosePhoto(event) {
  const picked = event.target.files?.[0]; event.target.value = ''; error.value = ''; answer.value = null; boxes.value = [];
  if (!picked) return;
  if (!/^image\/(jpeg|png|webp)$/.test(picked.type)) { error.value = 'Choose a JPEG, PNG or WebP photo.'; return; }
  if (photoUrl.value) URL.revokeObjectURL(photoUrl.value);
  photo.value = picked; photoUrl.value = URL.createObjectURL(picked);
  const image = new Image(); image.onload = () => { size.value = { w: image.naturalWidth, h: image.naturalHeight }; }; image.src = photoUrl.value;
}
onBeforeUnmount(() => { if (photoUrl.value) URL.revokeObjectURL(photoUrl.value); });
function at(event) { const r = event.currentTarget.getBoundingClientRect(); return [((event.clientX - r.left) / r.width) * size.value.w, ((event.clientY - r.top) / r.height) * size.value.h]; }
function press(event) { if (busy.value) return; start.value = at(event); cursor.value = start.value; event.currentTarget.setPointerCapture?.(event.pointerId); }
function drag(event) { if (start.value) cursor.value = at(event); }
function lift(event) {
  if (!start.value) return; const b = boxFrom(start.value, at(event)); start.value = null; cursor.value = null;
  if (b[2] - b[0] >= 4 && b[3] - b[1] >= 4) boxes.value = [...boxes.value, b];
}
const base64 = file => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] || ''); r.onerror = () => reject(new Error('The photo could not be read. Choose it again.')); r.readAsDataURL(file); });
async function sendPhoto() {
  if (!photo.value) { error.value = 'Choose a photo.'; return; }
  let image; try { image = await base64(photo.value); } catch (e) { error.value = e.message; return; }
  send({ image, ...(boxes.value.length ? { boxes: boxes.value } : {}) }, { url: photoUrl.value });
}
// a YOLO model: the photo chosen above, what to find (optional) and the confidence
const yoloWords = ref(''); const yoloThreshold = ref(0.25);
async function sendYolo() {
  if (!photo.value) { error.value = 'Choose a photo.'; field.value = 'image'; return; }
  let image; try { image = await base64(photo.value); } catch (e) { error.value = e.message; return; }
  const made = yoloBody({ image, words: yoloWords.value, threshold: yoloThreshold.value });
  if (made.error) { error.value = made.error; field.value = made.field; return; }
  send(made.body, { url: photoUrl.value });
}
const yolo = computed(() => (props.form === 'yolo' ? yoloAnswer(answer.value?.output, size.value.w, size.value.h) : null));
const found = computed(() => keypointAnswer(answer.value?.output));
const lines = o => found.value.skeleton.map(([a, b]) => [o.points[a], o.points[b]]).filter(([p, q]) => p && q);
const r = computed(() => Math.max(size.value.w, size.value.h) / 160);
const drawn = computed(() => (start.value && cursor.value ? boxFrom(start.value, cursor.value) : null));
</script>
<template>
  <div class="task-try">
    <form v-if="form === 'text'" class="try-form" novalidate @submit.prevent="sendText">
      <label class="field-label" for="try-text">Text</label>
      <textarea id="try-text" v-model="text" class="text-input" rows="4" maxlength="20000" :aria-invalid="field === 'inputs'" placeholder="e.g. Sara ordered two lamps to Lahore on Monday…" />
      <UiButton type="submit" variant="primary" :disabled="!usable || busy"><Send :size="15" aria-hidden="true" /> {{ busy ? 'Asking the model…' : isEntities ? 'Find things in it' : 'Label it' }}</UiButton>
    </form>
    <label v-else-if="form === 'video'" class="test-input" :class="{ off: !usable }"><Upload :size="26" aria-hidden="true" /><strong>{{ busy ? 'Watching the clip…' : sent ? 'Choose another clip' : 'Choose a clip' }}</strong><span>MP4, MOV, WebM, MKV or AVI, up to {{ TRY_MAX_MB }} MB. The clip is not kept.</span>
      <input type="file" :accept="VIDEO_TYPES" :disabled="!usable || busy" aria-label="Choose a clip to try" @change="chooseVideo"></label>
    <form v-else-if="form === 'table'" class="try-form" novalidate @submit.prevent="sendTable">
      <label class="field-label" for="try-rows">Rows</label>
      <textarea id="try-rows" v-model="tableText" class="text-input mono" rows="6" :aria-invalid="field === 'rows'" spellcheck="false" placeholder="size,rooms,city&#10;120,3,Lahore&#10;80,,Karachi…" aria-describedby="try-rows-help" />
      <small id="try-rows-help" class="muted">A CSV with the model’s columns in its first line, or a JSON list of rows. An empty cell is sent as missing.</small>
      <UiButton type="submit" variant="primary" :disabled="!usable || busy"><Send :size="15" aria-hidden="true" /> {{ busy ? 'Asking the model…' : 'Predict' }}</UiButton>
    </form>
    <form v-else-if="form === 'series'" class="try-form" novalidate @submit.prevent="sendSeries">
      <label class="field-label" for="try-values">Values, in time order</label>
      <textarea id="try-values" v-model="series.values" class="text-input mono" rows="3" :aria-invalid="field === 'values'" spellcheck="false" placeholder="112, 118, 132, 129, 121, 135, 148…" />
      <div class="row3">
        <label class="field-label">Series name<input v-model="series.itemId" class="text-input" autocomplete="off" placeholder="shop-1…"></label>
        <label class="field-label">Steps ahead<input v-model="series.horizon" class="text-input" type="number" min="1" step="1" inputmode="numeric" :aria-invalid="field === 'horizon'" placeholder="The model’s own"></label>
        <label class="field-label">Quantiles<input v-model="series.quantiles" class="text-input" autocomplete="off" :aria-invalid="field === 'quantiles'"></label>
      </div>
      <UiButton type="submit" variant="primary" :disabled="!usable || busy"><Send :size="15" aria-hidden="true" /> {{ busy ? 'Forecasting…' : 'Forecast' }}</UiButton>
    </form>
    <form v-else-if="form === 'tensor'" class="try-form" novalidate data-test="tensor-form" @submit.prevent="sendTensor">
      <label class="field-label" for="try-tensor">Tensor</label>
      <textarea id="try-tensor" v-model="tensorText" class="text-input mono" rows="5" :aria-invalid="field === 'inputs'" spellcheck="false" placeholder="[[0.1, 0.2, 0.3]]…" aria-describedby="try-tensor-help" />
      <small id="try-tensor-help" class="muted">Nested lists of numbers, as JSON, in the shape the model takes: up to 1,000,000 numbers.</small>
      <label class="field-label" for="try-dtype">Type</label>
      <select id="try-dtype" v-model="dtype" class="text-input" :aria-invalid="field === 'dtype'"><option v-for="d in TENSOR_DTYPES" :key="d" :value="d">{{ d }}</option></select>
      <UiButton type="submit" variant="primary" :disabled="!usable || busy" data-test="tensor-go"><Send :size="15" aria-hidden="true" /> {{ busy ? 'Asking the model…' : 'Run it' }}</UiButton>
    </form>
    <label v-else-if="form === 'audio'" class="test-input" :class="{ off: !usable }" data-test="audio-input"><Upload :size="26" aria-hidden="true" /><strong>{{ busy ? 'Listening…' : sent ? 'Choose another recording' : 'Choose a recording' }}</strong><span>WAV, MP3, FLAC, OGG, WebM or M4A, up to {{ TRY_MAX_MB }} MB. The recording is not kept.</span>
      <input type="file" :accept="AUDIO_TYPES" :disabled="!usable || busy" aria-label="Choose a recording to try" @change="chooseAudio"></label>
    <form v-else-if="form === 'speech'" class="try-form" novalidate data-test="speech-form" @submit.prevent="sayIt">
      <label class="field-label" for="say-text">What it should say</label>
      <textarea id="say-text" v-model="sayText" class="text-input" rows="4" maxlength="2000" :aria-invalid="field === 'inputs'" placeholder="Write a sentence or two" />
      <UiButton type="submit" variant="primary" :disabled="!usable || busy || !sayText.trim()" data-test="speech-go"><Send :size="15" aria-hidden="true" /> {{ busy ? 'Making the audio…' : 'Make the audio' }}</UiButton>
    </form>
    <div v-else-if="form === 'yolo'" class="try-form" data-test="yolo-form">
      <label class="test-input" :class="{ off: !usable }"><Upload :size="26" aria-hidden="true" /><strong>{{ photo ? 'Choose another photo' : 'Choose a photo' }}</strong><span>JPEG or PNG. The photo is not kept.</span>
        <input type="file" accept="image/jpeg,image/png" :disabled="!usable || busy" aria-label="Choose a photo to try" :aria-invalid="field === 'image'" @change="choosePhoto"></label>
      <label class="field-label" for="yolo-words">What to find (optional)</label>
      <input id="yolo-words" v-model="yoloWords" class="text-input" autocomplete="off" :aria-invalid="field === 'classes'" aria-describedby="yolo-words-help" placeholder="fish, person, boat…">
      <small id="yolo-words-help" class="muted">Up to {{ YOLO_NAMES_MAX }} names, separated by commas. A YOLOE or YOLO-World model finds what you name; another model keeps only those of its own classes. Empty: everything it knows.</small>
      <label class="field-label">Show what reaches {{ pct(yoloThreshold) }} confidence
        <input v-model.number="yoloThreshold" type="range" min="0.05" max="0.95" step="0.05" :disabled="busy" aria-label="Confidence the model must reach"></label>
      <div class="row"><UiButton variant="primary" :disabled="!usable || busy || !photo" data-test="yolo-go" @click="sendYolo"><Send :size="15" aria-hidden="true" /> {{ busy ? 'Asking the model…' : 'Run it on the photo' }}</UiButton></div>
    </div>
    <div v-else-if="task === 'keypoint-detection'" class="try-form">
      <label class="test-input" :class="{ off: !usable }"><Upload :size="26" aria-hidden="true" /><strong>{{ photo ? 'Choose another photo' : 'Choose a photo' }}</strong><span>JPEG, PNG or WebP. The photo is not kept.</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="!usable || busy" aria-label="Choose a photo to try" @change="choosePhoto"></label>
      <template v-if="photoUrl">
        <p class="muted">Drag a box around each person or object. A model trained with a detector of its own can also take the photo as it is and find them; one trained without needs the boxes.</p>
        <div class="kp-stage"><img :src="photoUrl" alt="The photo you chose" />
          <svg :viewBox="`0 0 ${size.w} ${size.h}`" preserveAspectRatio="none" @pointerdown="press" @pointermove="drag" @pointerup="lift" @pointercancel="start = null">
            <rect v-for="(b, i) in boxes" :key="'b' + i" :x="b[0]" :y="b[1]" :width="b[2] - b[0]" :height="b[3] - b[1]" class="asked" />
            <rect v-if="drawn" :x="drawn[0]" :y="drawn[1]" :width="drawn[2] - drawn[0]" :height="drawn[3] - drawn[1]" class="asked drawing" />
            <g v-for="(o, i) in found.objects" :key="'o' + i"><line v-for="([p, q], j) in lines(o)" :key="j" :x1="p.x" :y1="p.y" :x2="q.x" :y2="q.y" class="bone" /><circle v-for="(p, j) in o.points" :key="'p' + j" :cx="p.x" :cy="p.y" :r="r" class="joint"><title>{{ p.name }}{{ p.score !== null ? ` ${pct(p.score)}` : '' }}</title></circle></g>
          </svg></div>
        <div class="row"><UiButton variant="primary" :disabled="!usable || busy" @click="sendPhoto"><Send :size="15" aria-hidden="true" /> {{ busy ? 'Finding the points…' : boxes.length ? `Find the points in ${boxes.length} box${boxes.length === 1 ? '' : 'es'}` : 'Find the points' }}</UiButton>
          <UiButton v-if="boxes.length" :disabled="busy" @click="boxes = []"><Trash2 :size="15" aria-hidden="true" /> Clear the boxes</UiButton></div>
      </template>
    </div>
    <p v-if="error" class="field-error" role="alert">{{ error }}</p>
    <section v-if="answer" class="task-answer" aria-live="polite">
      <template v-if="form === 'text' && isEntities"><h3>Things found</h3>
        <p v-if="pieces.some(p => p.span)" class="marked"><template v-for="(p, i) in pieces" :key="i"><mark v-if="p.span" :data-label="p.span.label" :title="p.span.score !== null ? pct(p.span.score) : ''">{{ p.text }}</mark><template v-else>{{ p.text }}</template></template></p>
        <p v-else class="muted">Nothing was found in this text.</p></template>
      <template v-else-if="form === 'audio' && !soundLabels.length"><h3>What it heard</h3><p class="heard" data-test="heard">{{ heard || 'Nothing it could make out.' }}</p></template>
      <template v-else-if="form === 'speech'"><template v-if="madeAudio"><h3>The audio</h3><audio :key="madeAudio.length" :src="madeAudio" controls preload="metadata" data-test="made-audio" aria-label="The audio it made" @loadedmetadata="audioRead"></audio><p v-if="madeSeconds" class="audio-length" data-test="audio-length">Length: {{ madeSeconds < 10 ? madeSeconds.toFixed(1) : Math.round(madeSeconds) }} seconds</p>
        <a class="button" :href="madeAudio" :download="audioFile"><Download :size="15" aria-hidden="true" /> Download the audio</a></template>
        <p v-else class="muted">The model answered without audio.</p></template>
      <template v-else-if="form === 'text' || form === 'video' || form === 'audio'"><h3>{{ answerTitle }}</h3>
        <ol v-if="labelList.length" class="scores"><li v-for="s in labelList" :key="s.label"><span>{{ s.label }}</span><meter min="0" max="1" :value="s.score" :aria-label="`${s.label} ${pct(s.score)}`" /><strong>{{ pct(s.score) }}</strong></li></ol>
        <pre v-else class="raw">{{ JSON.stringify(answer.output, null, 2) }}</pre></template>
      <template v-else-if="form === 'table'"><h3>Predictions</h3>
        <table class="preds"><thead><tr><th scope="col">Row</th><th scope="col">Prediction</th><th v-if="anyScores" scope="col">Scores</th></tr></thead>
          <tbody><tr v-for="(p, i) in predictions" :key="i"><td>{{ i + 1 }}</td><td>{{ p.value !== undefined ? shownValue(p.value) : p.label || 'No prediction' }}</td><td v-if="anyScores">{{ (p.scores || []).map(([c, s]) => `${c} ${pct(s)}`).join(', ') }}</td></tr></tbody></table></template>
      <template v-else-if="form === 'tensor'"><h3>What it answered</h3>
        <div v-for="t in tensors" :key="t.name" class="tensor" data-test="tensor-answer"><p><strong>{{ t.name }}</strong> · shape [{{ t.shape.join(', ') }}] · {{ t.values.length.toLocaleString() }} numbers</p>
          <pre class="raw">{{ t.values.map(v => (v === null ? 'not a number' : v)).join(', ') }}</pre></div>
        <p v-if="!tensors.length" class="muted">The model answered no tensor.</p>
        <a v-if="tensorFile" class="button" :href="tensorFile" :download="`${String(name || 'model').replace(/[^a-z0-9.-]+/gi, '-')}-answer.json`"><Download :size="15" aria-hidden="true" /> Download the answer</a></template>
      <template v-else-if="form === 'yolo'">
        <h3>{{ yolo.objects.length ? `${yolo.objects.length} found` : yolo.labels.length ? 'What it sees' : yolo.depth ? 'Its depth map' : 'Nothing was found' }}</h3>
        <div v-if="sent?.url && yolo.objects.length" class="kp-stage" data-test="yolo-answer"><img :src="sent.url" alt="The photo you chose, with what the model found" />
          <svg :viewBox="`0 0 ${size.w} ${size.h}`" preserveAspectRatio="none" aria-hidden="true" class="shown">
            <g v-for="(o, i) in yolo.objects" :key="i">
              <rect :x="o.box[0]" :y="o.box[1]" :width="o.box[2] - o.box[0]" :height="o.box[3] - o.box[1]" class="asked" :class="{ dim: o.outline }" />
              <polygon v-if="o.outline" :points="o.outline.map(p => p.join(',')).join(' ')" class="outline" />
              <circle v-for="(p, j) in o.points" :key="'p' + j" :cx="p[0]" :cy="p[1]" :r="r" class="joint" />
            </g>
          </svg></div>
        <ul v-if="yolo.objects.length" class="objects"><li v-for="(o, i) in yolo.objects" :key="i">{{ o.label }}{{ o.score !== null ? ` ${pct(o.score)}` : '' }}{{ o.points.length ? `: ${o.points.length} points` : '' }}</li></ul>
        <ol v-if="yolo.labels.length" class="scores"><li v-for="s in yolo.labels" :key="s.label"><span>{{ s.label }}</span><meter min="0" max="1" :value="s.score" :aria-label="`${s.label} ${pct(s.score)}`" /><strong>{{ pct(s.score) }}</strong></li></ol>
        <template v-if="yolo.depth"><img :src="yolo.depth.url" alt="The depth map: the lowest depth dark, the highest light" class="depth" data-test="yolo-depth" /><p class="muted">From {{ yolo.depth.min.toPrecision(3) }} to {{ yolo.depth.max.toPrecision(3) }}, in the model's own units.</p></template>
        <p v-if="!yolo.objects.length && !yolo.labels.length && !yolo.depth" class="muted">Lower the confidence, or name what to find.</p></template>
      <template v-else-if="form === 'series'"><h3>Forecast</h3><ForecastChart v-for="(f, i) in forecasts" :key="i" :history="sent?.values || []" :answer="f" /></template>
      <template v-else><h3>{{ found.objects.length }} found</h3><ul class="objects"><li v-for="(o, i) in found.objects" :key="i">{{ o.label || 'Object' }}{{ o.score !== null ? ` ${pct(o.score)}` : '' }}: {{ o.points.length }} points</li></ul></template>
      <p class="muted">{{ answer.charged }}<template v-if="answer.billed_seconds"> · {{ answer.billed_seconds }} s</template></p>
    </section>
  </div>
</template>
<style scoped>
.task-try{display:grid;gap:12px;min-width:0}
/* The file choosers: the box is the target, the browser's own control is invisible over it (the panel's own styles are
   scoped to it and do not reach here). */
.test-input{position:relative;cursor:pointer;margin:4px 0;box-sizing:border-box;max-width:100%;min-width:0}.test-input.off{opacity:.5;cursor:not-allowed}
.test-input input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:inherit}.test-input span{font-size:12px;color:#475569}.try-form{display:grid;gap:8px}.try-form .button,.row .button{justify-self:start;min-height:44px}.row{display:flex;gap:8px;flex-wrap:wrap}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px}.muted{font-size:12px;color:#475569}
.row3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.heard{margin:0;padding:10px 12px;border:1px solid #e4e7ec;border-radius:8px;background:#f9fafb;white-space:pre-wrap}
.task-answer audio{width:100%;min-height:44px}.audio-length{margin:0;font-size:13px;color:#475569}.task-answer>.button{justify-self:start;min-height:44px}
.kp-stage{position:relative}.kp-stage img{width:100%;height:auto;display:block;border-radius:8px}.kp-stage svg{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair}
.asked{fill:#2563eb14;stroke:#2563eb;stroke-width:2;vector-effect:non-scaling-stroke}.drawing{stroke-dasharray:6 4}
.bone{stroke:#f59e0b;stroke-width:3;vector-effect:non-scaling-stroke}.shown{pointer-events:none}.dim{fill:none;stroke-dasharray:6 4}
.outline{fill:#16a34a33;stroke:#16a34a;stroke-width:2;vector-effect:non-scaling-stroke}.depth{width:100%;height:auto;display:block;border-radius:8px}.joint{fill:#2563eb;stroke:#fff;stroke-width:2;vector-effect:non-scaling-stroke}
.task-answer h3{font-size:14px;margin:0 0 8px}.scores{list-style:none;margin:0;padding:0;display:grid;gap:6px}.scores li{display:grid;grid-template-columns:minmax(0,1fr) 120px 60px;gap:8px;align-items:center;font-size:13px}
.scores span{overflow-wrap:anywhere}.scores strong{text-align:right;font-variant-numeric:tabular-nums}.scores meter{width:100%}
.marked{white-space:pre-wrap;line-height:2;font-size:14px}.marked mark{background:#dbeafe;border-bottom:2px solid #2563eb;border-radius:3px;color:inherit}
.marked mark::after{content:attr(data-label);font-size:10px;font-weight:600;color:#1d4ed8;margin-left:3px;vertical-align:super}
.preds{border-collapse:collapse;font-size:13px;width:100%}.preds th,.preds td{padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:left;font-variant-numeric:tabular-nums}
.objects{margin:0;padding-left:18px;font-size:13px}.tensor p{margin:0 0 4px;font-size:13px;font-variant-numeric:tabular-nums}.raw{font-size:12px;white-space:pre-wrap;max-height:240px;overflow:auto}
@media(max-width:600px){.row3{grid-template-columns:1fr}.scores li{grid-template-columns:minmax(0,1fr) 60px}.scores meter{display:none}}
</style>
