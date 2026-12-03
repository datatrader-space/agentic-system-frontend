<script setup>
// The Upload page of a project whose items are not photos (backend item_api.py): recordings, clips, texts, embedding
// pairs, a table or a time series, one at a time or as an import, with where they come from (UploadProvenance). A voice
// project takes a recording only under its speaker's recorded consent (SpeakerConsent). Every refusal is the server's
// own words, shown next to the control it is about.
import { computed, ref } from 'vue';
import { Upload, FileText, FileArchive, Check, Table2, X } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import UploadProvenance from './UploadProvenance.vue';
import SpeakerConsent from './SpeakerConsent.vue';
import { itemsApi } from '../api/items.js';
import { itemMedia, ACCEPT, IMPORT_ACCEPT, IMPORT_WORDS, PROBLEMS, FREQUENCIES, csvHeader, guessTimeColumn, importWords, importProblems } from '../allKinds.js';
const props = defineProps({ project: Object });
const emit = defineEmits(['added', 'navigate']);
const task = computed(() => props.project?.task || '');
const media = computed(() => itemMedia(task.value));
const rights = computed(() => props.project?.rights || []);
const mayUpload = computed(() => rights.value.includes('upload'));
const mayApprove = computed(() => rights.value.includes('batch'));
const noun = computed(() => ({ audio: 'recordings', video: 'clips', text: task.value === 'embeddings' ? 'pairs' : 'texts', table: 'tables', series: 'series' })[media.value] || 'items');
const origin = ref('customer'); const consent = ref(''); const grouping = ref('file'); const groupName = ref('');
const speaker = ref('');
const common = () => ({ origin: origin.value, consent_source: consent.value.trim(), grouping: grouping.value, group: groupName.value.trim() });
function provenanceMissing() {
  if (origin.value === 'development' && !consent.value.trim()) return 'Describe where permission to use this data comes from (More options).';
  if (grouping.value === 'one' && !groupName.value.trim()) return 'Name the group (More options).';
  return '';
}
const results = ref([]);   // one line a file or text sent: {name, ok, words}
const error = ref(''); const errorField = ref(''); const busy = ref(false);
function refused(e) { error.value = e.message; errorField.value = e.field || ''; }
function clearError() { error.value = ''; errorField.value = ''; }

// ── recordings and clips ──
const files = ref([]); const fileInput = ref(null);
function pick(list) { files.value = [...files.value, ...Array.from(list || [])]; clearError(); }
async function sendFiles() {
  clearError(); const missing = provenanceMissing();
  if (missing) { error.value = missing; return; }
  if (task.value === 'voice' && !speaker.value) { error.value = 'Record the speaker’s consent first, then choose it for the recordings.'; errorField.value = 'speaker'; return; }
  if (!files.value.length) { error.value = `Choose the ${noun.value}.`; errorField.value = 'file'; return; }
  busy.value = true;
  for (const file of [...files.value]) {
    try {
      const body = await itemsApi.addFile(props.project.ref, file, { ...common(), ...(task.value === 'voice' ? { speaker: speaker.value } : {}) });
      results.value.unshift({ name: file.name, ok: true, words: body.created ? 'Added' : 'Already in the project' });
      files.value = files.value.filter(f => f !== file); emit('added');
    } catch (e) { results.value.unshift({ name: file.name, ok: false, words: e.message }); }
  }
  busy.value = false;
}

// ── texts and pairs ──
const text = ref(''); const positive = ref(''); const negative = ref('');
async function sendText() {
  clearError(); const missing = provenanceMissing();
  if (missing) { error.value = missing; return; }
  if (!text.value.trim()) { error.value = task.value === 'embeddings' ? 'Write the text to match.' : 'Write the text.'; errorField.value = 'text'; return; }
  if (task.value === 'embeddings' && !positive.value.trim()) { error.value = 'Write the text that matches.'; errorField.value = 'positive'; return; }
  busy.value = true;
  try {
    const body = await itemsApi.addText(props.project.ref, { ...common(), text: text.value,
      ...(task.value === 'embeddings' ? { positive: positive.value, negative: negative.value } : {}) });
    results.value.unshift({ name: text.value.slice(0, 60), ok: true, words: body.created ? 'Added' : 'Already in the project' });
    text.value = ''; positive.value = ''; negative.value = ''; emit('added');
  } catch (e) { refused(e); } finally { busy.value = false; }
}

// ── a table or a series: its columns are read here from the header, for the choices; the server reads it again ──
const table = ref(null); const columns = ref([]); const tableInput = ref(null);
const target = ref(''); const problem = ref(''); const itemId = ref(''); const timestamp = ref(''); const horizon = ref(''); const frequency = ref('');
async function pickTable(list) {
  clearError(); const file = list?.[0]; if (!file) return;
  table.value = file;
  const head = await file.slice(0, 65536).text();
  columns.value = csvHeader(head);
  if (!columns.value.length) { error.value = 'The first line of the CSV names no columns.'; errorField.value = 'file'; }
  target.value = ''; itemId.value = ''; timestamp.value = media.value === 'series' ? guessTimeColumn(columns.value) : '';
}
const tableLabel = computed(() => (media.value === 'table'
  ? (target.value && problem.value ? { target: target.value, problem: problem.value } : null)
  : (timestamp.value && target.value && horizon.value && frequency.value
    ? { ...(itemId.value ? { item_id: itemId.value } : {}), timestamp: timestamp.value, target: target.value, horizon: Number(horizon.value), frequency: frequency.value } : null)));
async function sendTable() {
  clearError(); const missing = provenanceMissing();
  if (missing) { error.value = missing; return; }
  if (!table.value) { error.value = 'Choose a CSV file.'; errorField.value = 'file'; return; }
  busy.value = true;
  try {
    const body = await itemsApi.addFile(props.project.ref, table.value, { origin: origin.value, consent_source: consent.value.trim(), ...(tableLabel.value ? { label: tableLabel.value } : {}) });
    results.value.unshift({ name: table.value.name, ok: true, words: `${body.created ? 'Added' : 'Already in the project'}${body.item?.faults?.length ? `. The checks found: ${body.item.faults.map(f => f.message).join('; ')}` : body.item?.state === 'done' ? ', labelled: approve it on the Dataset page' : ', not labelled yet: label it on the Annotate page'}` });
    table.value = null; columns.value = []; emit('added');
  } catch (e) { refused(e); } finally { busy.value = false; }
}

// ── imports ──
const importFile = ref(null); const importInput = ref(null); const approve = ref(false); const addClasses = ref(false);
const imported = ref(null);
async function sendImport() {
  clearError(); const missing = provenanceMissing();
  if (missing) { error.value = missing; return; }
  if (task.value === 'voice' && !speaker.value) { error.value = 'Record the speaker’s consent first, then choose it for the recordings.'; errorField.value = 'speaker'; return; }
  if (!importFile.value) { error.value = 'Choose the file to import.'; errorField.value = 'import'; return; }
  busy.value = true; imported.value = null;
  try {
    const body = await itemsApi.import(props.project.ref, importFile.value, { ...common(), approve: approve.value ? '1' : '', add_classes: addClasses.value ? '1' : '',
      ...(task.value === 'voice' ? { speaker: speaker.value } : {}) });
    imported.value = { words: importWords(body.summary), problems: importProblems(body.results) };
    importFile.value = null; emit('added');
  } catch (e) { error.value = e.message; errorField.value = 'import'; } finally { busy.value = false; }
}
const importsHere = computed(() => !!IMPORT_WORDS[task.value]);
// The tasks whose labels are the project's classes (backend families.CLASS_TASKS): only their imports name classes.
const namesClasses = computed(() => ['action', 'sound_classify', 'text_classify', 'text_entities'].includes(task.value));
</script>
<template>
  <div class="item-upload">
    <p v-if="!mayUpload" class="field-error" role="note">Your role in this project does not upload. Ask an Owner of the project for the Data preparer role.</p>
    <SpeakerConsent v-if="task === 'voice'" v-model="speaker" :project="project" />
    <section class="panel" aria-labelledby="item-upload-heading">
      <h2 id="item-upload-heading"><Upload :size="18" aria-hidden="true" /> Add {{ noun }}</h2>
      <template v-if="media === 'audio' || media === 'video'">
        <p class="field-help">{{ media === 'audio' ? 'WAV, FLAC, MP3 or OGG, up to 100 MB each.' : task === 'video_generation' ? 'MP4 or WebM clips of at most 10 seconds and 512 MB, from 128 pixels a side to 4096 × 2304. Each gets a caption on the Annotate page.' : 'MP4 or WebM, up to 1 GB each.' }} Each file is checked by its contents and written again without its metadata (location, device, names).</p>
        <input ref="fileInput" type="file" multiple :accept="ACCEPT[media]" hidden @change="pick($event.target.files); $event.target.value = ''">
        <div class="row"><UiButton :disabled="!mayUpload || busy" @click="fileInput.click()"><FileText :size="16" aria-hidden="true" /> Choose {{ noun }}</UiButton>
          <UiButton variant="primary" :disabled="!mayUpload || busy || !files.length || (task === 'voice' && !speaker)" @click="sendFiles">{{ busy ? 'Uploading…' : `Upload ${files.length || ''} ${noun}` }}</UiButton></div>
        <p v-if="task === 'voice' && !speaker" class="field-help" role="note">Uploading waits for a recorded consent: record it above, then choose it.</p>
        <ul v-if="files.length" class="chosen" aria-label="Chosen files"><li v-for="f in files" :key="f.name + f.size"><span>{{ f.name }}</span><small>{{ (f.size / 1048576).toFixed(1) }} MB</small><button type="button" class="icon-button" :aria-label="`Remove ${f.name}`" @click="files = files.filter(x => x !== f)"><X :size="15" aria-hidden="true" /></button></li></ul>
      </template>
      <form v-else-if="media === 'text'" class="text-form" novalidate @submit.prevent="sendText">
        <label class="field-label" for="item-text">{{ task === 'embeddings' ? 'Text (a question, a title…)' : 'Text' }}</label>
        <textarea id="item-text" v-model="text" class="text-input" rows="4" maxlength="100000" :aria-invalid="errorField === 'text'" placeholder="e.g. My order has not arrived…" />
        <template v-if="task === 'embeddings'">
          <label class="field-label" for="item-positive">The text that matches it</label>
          <textarea id="item-positive" v-model="positive" class="text-input" rows="3" :aria-invalid="errorField === 'positive'" placeholder="e.g. Orders arrive in 3 to 5 working days…" />
          <label class="field-label" for="item-negative">A text that does not match (optional)</label>
          <textarea id="item-negative" v-model="negative" class="text-input" rows="2" placeholder="e.g. How to reset a password…" />
        </template>
        <UiButton type="submit" variant="primary" :disabled="!mayUpload || busy">{{ busy ? 'Adding…' : task === 'embeddings' ? 'Add pair' : 'Add text' }}</UiButton>
        <p v-if="task !== 'embeddings'" class="field-help">Its labels are given on the Annotate page.</p>
      </form>
      <template v-else>
        <p class="field-help">A CSV file in UTF-8, its first line naming every column, up to 200 MB.{{ media === 'series' ? ' One row a time step: a time column (ISO 8601 dates), the values, and a series column when the file holds several series.' : ' One row an example.' }}</p>
        <input ref="tableInput" type="file" :accept="ACCEPT[media]" hidden @change="pickTable($event.target.files); $event.target.value = ''">
        <UiButton :disabled="!mayUpload || busy" @click="tableInput.click()"><Table2 :size="16" aria-hidden="true" /> {{ table ? table.name : 'Choose a CSV file' }}</UiButton>
        <div v-if="columns.length" class="column-grid">
          <template v-if="media === 'table'">
            <label class="field-label">Column to predict<select v-model="target" class="text-input"><option value="">Choose a column</option><option v-for="c in columns" :key="c" :value="c">{{ c }}</option></select></label>
            <fieldset class="problem"><legend>It predicts</legend><label v-for="p in PROBLEMS" :key="p.value"><input v-model="problem" type="radio" name="problem" :value="p.value"><span><strong>{{ p.label }}</strong><small>{{ p.about }}</small></span></label></fieldset>
          </template>
          <template v-else>
            <label class="field-label">Time column<select v-model="timestamp" class="text-input"><option value="">Choose a column</option><option v-for="c in columns" :key="c" :value="c">{{ c }}</option></select></label>
            <label class="field-label">Values to forecast<select v-model="target" class="text-input"><option value="">Choose a column</option><option v-for="c in columns" :key="c" :value="c">{{ c }}</option></select></label>
            <label class="field-label">Series column (optional)<select v-model="itemId" class="text-input"><option value="">One series only</option><option v-for="c in columns" :key="c" :value="c">{{ c }}</option></select></label>
            <label class="field-label">Steps ahead to forecast<input v-model="horizon" class="text-input" type="number" min="1" step="1" inputmode="numeric" placeholder="e.g. 7…"></label>
            <label class="field-label">How often values come<select v-model="frequency" class="text-input"><option value="">Choose</option><option v-for="f in FREQUENCIES" :key="f.value" :value="f.value">{{ f.label }}</option></select></label>
          </template>
        </div>
        <p v-if="table && !tableLabel" class="field-help">Without these choices the file is added unlabelled; choose them here or later on the Annotate page.</p>
        <UiButton variant="primary" :disabled="!mayUpload || busy || !table" @click="sendTable">{{ busy ? 'Uploading…' : 'Upload table' }}</UiButton>
      </template>
      <p v-if="error && errorField !== 'import'" class="field-error" role="alert">{{ error }}</p>
      <UploadProvenance v-model:origin="origin" v-model:consent="consent" v-model:grouping="grouping" v-model:group-name="groupName" :noun="noun" group="group" />
    </section>
    <section v-if="importsHere" class="panel" aria-labelledby="item-import-heading">
      <h2 id="item-import-heading"><FileArchive :size="18" aria-hidden="true" /> Import labelled {{ noun }}</h2>
      <p class="field-help">{{ IMPORT_WORDS[task] }}<template v-if="namesClasses"> A class the file names must be one of the project’s classes{{ mayApprove ? ', unless you let the import add it' : '' }}; nothing is guessed.</template> A label the checks find a fault in stays a draft to fix.</p>
      <input ref="importInput" type="file" :accept="IMPORT_ACCEPT[media]" hidden @change="importFile = $event.target.files?.[0] || null; clearError(); $event.target.value = ''">
      <UiButton :disabled="!mayUpload || busy" @click="importInput.click()"><FileArchive :size="16" aria-hidden="true" /> {{ importFile ? importFile.name : 'Choose the file' }}</UiButton>
      <label v-if="mayApprove" class="check-line"><input v-model="approve" type="checkbox"> Approve every label without a fault</label>
      <label v-if="mayApprove && namesClasses" class="check-line"><input v-model="addClasses" type="checkbox"> Add the classes the file names that the project does not have</label>
      <UiButton variant="primary" :disabled="!mayUpload || busy || !importFile" @click="sendImport">{{ busy ? 'Importing…' : 'Import' }}</UiButton>
      <p v-if="error && errorField === 'import'" class="field-error" role="alert">{{ error }}</p>
      <div v-if="imported" role="status" class="import-result"><p><Check :size="15" aria-hidden="true" /> {{ imported.words }}</p>
        <ul v-if="imported.problems.length" class="problems"><li v-for="(p, i) in imported.problems" :key="i"><strong>{{ p.name }}</strong>: {{ p.why }}</li></ul></div>
    </section>
    <section v-if="results.length" class="panel" aria-labelledby="item-results-heading">
      <h2 id="item-results-heading">Sent</h2>
      <ul class="results" aria-live="polite"><li v-for="(r, i) in results" :key="i" :class="{ refused: !r.ok }"><strong>{{ r.name }}</strong> <span>{{ r.words }}</span></li></ul>
      <UiButton @click="emit('navigate', 'annotate')">Label them on the Annotate page</UiButton>
    </section>
  </div>
</template>
<style scoped>
.item-upload{display:grid;gap:18px;max-width:900px}.item-upload h2{display:flex;align-items:center;gap:8px;font-size:17px;margin-bottom:8px}
.field-help{font-size:13px;color:#475569;margin:6px 0 12px;line-height:1.6}.row{display:flex;gap:10px;flex-wrap:wrap}.button{min-height:44px}
.chosen,.results,.problems{list-style:none;padding:0;margin:12px 0 0}.chosen li{display:flex;align-items:center;gap:10px;padding:4px 0;border-bottom:1px solid var(--border);font-size:13px;min-width:0}
.chosen li span{flex:1;min-width:0;overflow-wrap:anywhere}.chosen small{color:var(--muted)}.chosen .icon-button{width:44px;height:44px}
.text-form{display:grid;gap:4px}.text-form .button{justify-self:start;margin-top:12px}.field-label{margin-top:10px}
.column-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;margin:14px 0}
.problem{border:0;padding:0;margin:0}.problem legend{font-weight:600;font-size:13px;margin-bottom:6px}.problem label{display:flex;gap:8px;align-items:flex-start;min-height:44px;font-size:13px;cursor:pointer}
.problem label span{display:flex;flex-direction:column}.problem small{color:var(--muted)}
.check-line{display:flex;align-items:center;gap:8px;min-height:44px;font-size:13px}
.results li{padding:6px 0;border-bottom:1px solid var(--border);font-size:13px;overflow-wrap:anywhere}.results li.refused span{color:#b52f40}
.import-result{margin-top:12px;font-size:13px}.import-result p{display:flex;gap:6px;align-items:center}.problems li{font-size:12px;padding:3px 0;overflow-wrap:anywhere}
</style>
