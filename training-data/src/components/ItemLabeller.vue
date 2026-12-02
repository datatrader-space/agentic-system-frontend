<script setup>
// Labelling one item that is not a photo (backend item_api.py items/<id>/ and items/<id>/label/): the recording or
// clip plays from a link valid 15 minutes; the label is the task's own (allKinds.itemLabelBody). "Save draft" keeps
// it; "Done" asks the server's checks and sends it for approval; an approver approves it, marks it golden, or a person
// who uploads deletes it on request with the reason. A label that is approved is not changed any more.
import { computed, onMounted, ref, watch } from 'vue';
import { ArrowLeft, Save, Check, CheckCheck, Star, Trash2, ChevronLeft, ChevronRight } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import UiBadge from './UiBadge.vue';
import UiDialog from './UiDialog.vue';
import SegmentTimeline from './SegmentTimeline.vue';
import TextSpans from './TextSpans.vue';
import { itemsApi, fileColumns } from '../api/items.js';
import { draftOf, itemLabelBody, itemDraftMissing, itemStateWords, PROBLEMS, FREQUENCIES, singleLabel, toggleLabel } from '../allKinds.js';
const props = defineProps({ project: Object, item: Object, classes: Array, position: String, hasPrevious: Boolean, hasNext: Boolean });
const emit = defineEmits(['close', 'changed', 'deleted', 'previous', 'next']);
const task = computed(() => props.project?.task || '');
const rights = computed(() => props.project?.rights || []);
const row = ref({ ...props.item }); const fileUrl = ref(''); const loadError = ref(''); const loaded = ref(false);
const draft = ref(draftOf(task.value, props.item?.label));
const faults = ref(props.item?.faults || []); const said = ref(''); const error = ref(''); const busy = ref(false);
const time = ref(0); const duration = ref(props.item?.duration ?? null); const player = ref(null);
const readonly = computed(() => row.value.state === 'accepted' || !rights.value.includes('label'));
const dirty = ref(false);
watch(draft, () => { dirty.value = true; said.value = ''; }, { deep: true });
async function load() {
  loadError.value = '';
  try {
    const body = await itemsApi.get(props.project.ref, props.item.id);
    row.value = body.item; fileUrl.value = body.file_url || ''; faults.value = body.item.faults || []; loaded.value = true;
    if (body.item.duration != null) duration.value = body.item.duration;
    draft.value = draftOf(task.value, body.item.label); setTimeout(() => { dirty.value = false; });
    if (body.item.media === 'table' || body.item.media === 'series') readColumns();
  } catch (e) { loadError.value = e.message; }
}
// A table's or a series' columns, read from the first line of its file (its link valid 15 minutes), for the choices.
const columns = ref([]); const columnsBusy = ref(false); const columnsError = ref('');
async function readColumns() {
  columnsBusy.value = true; columnsError.value = '';
  try { columns.value = await fileColumns(fileUrl.value); } catch (e) { columns.value = []; columnsError.value = e.message; } finally { columnsBusy.value = false; }
}
// A saved column the file no longer names is still listed, so the choice shows what the label holds.
const choicesWith = saved => (saved && !columns.value.includes(saved) ? [...columns.value, saved] : columns.value);
onMounted(load);
watch(() => props.item?.id, () => { fileUrl.value = ''; loaded.value = false; said.value = ''; error.value = ''; columns.value = []; columnsError.value = ''; load(); });
function seek(at) { if (player.value) { player.value.currentTime = at; player.value.play?.().catch(() => {}); } }
const missing = computed(() => itemDraftMissing(task.value, draft.value, row.value));
async function save(action) {
  error.value = ''; said.value = '';
  if (action === 'done' && missing.value) { error.value = missing.value; return; }
  busy.value = true;
  try {
    const body = await itemsApi.label(props.project.ref, row.value.id, itemLabelBody(task.value, draft.value), action);
    faults.value = body.faults || []; row.value = { ...row.value, state: body.state, faults: body.faults || [], label: body.document };
    dirty.value = false; emit('changed', row.value);
    said.value = body.faults?.length ? 'Saved as a draft. The checks found what to fix, listed below.'
      : body.state === 'done' ? 'Done: it waits for approval.' : 'Draft saved.';
  } catch (e) { error.value = e.message; } finally { busy.value = false; }
}
async function approve() {
  error.value = ''; busy.value = true;
  try { const body = await itemsApi.approve(props.project.ref, row.value.id); row.value = body.item; emit('changed', body.item); said.value = 'Approved: it goes into the next dataset version.'; }
  catch (e) { error.value = e.message; } finally { busy.value = false; }
}
async function golden() {
  error.value = ''; busy.value = true;
  try { const body = await itemsApi.golden(props.project.ref, row.value.id, !row.value.golden); row.value = body.item; emit('changed', body.item); said.value = body.item.golden ? 'In the golden set.' : 'Left the golden set.'; }
  catch (e) { error.value = e.message; } finally { busy.value = false; }
}
const deleting = ref(false); const reason = ref(''); const deleteError = ref('');
async function remove() {
  if (!reason.value.trim()) { deleteError.value = 'Give the reason for the deletion.'; return; }
  busy.value = true; deleteError.value = '';
  try {
    const body = await itemsApi.remove(props.project.ref, row.value.id, reason.value.trim()); deleting.value = false;
    emit('deleted', { id: row.value.id, versions: body.affected_versions || [] });
  } catch (e) { deleteError.value = e.message; } finally { busy.value = false; }
}
// A text classification project takes one label a text, or several (its ``multi_label``).
const single = computed(() => singleLabel(props.project));
const toggle = name => { draft.value.labels = toggleLabel(draft.value.labels, name, single.value); };
const label = computed(() => ({ audio: 'Recording', video: 'Clip', text: 'Text', table: 'Table', series: 'Series' })[row.value.media] || 'Item');
</script>
<template>
  <section class="item-labeller" :aria-label="`${label} ${row.name || ''}`">
    <header class="labeller-head">
      <UiButton @click="emit('close')"><ArrowLeft :size="16" aria-hidden="true" /> Back to the list</UiButton>
      <div class="title"><h2>{{ row.name || (row.text || '').slice(0, 60) || label }}</h2><span><UiBadge :tone="row.state === 'accepted' ? 'green' : 'purple'">{{ itemStateWords(row.state) }}</UiBadge><UiBadge v-if="row.golden">Golden</UiBadge><small v-if="row.split">{{ { train: 'Training', val: 'Validation', test: 'Test' }[row.split] }}</small></span></div>
      <div class="pager"><span>{{ position }}</span><button type="button" class="icon-button" aria-label="Previous item" :disabled="!hasPrevious" @click="emit('previous')"><ChevronLeft :size="18" aria-hidden="true" /></button><button type="button" class="icon-button" aria-label="Next item" :disabled="!hasNext" @click="emit('next')"><ChevronRight :size="18" aria-hidden="true" /></button></div>
    </header>
    <p v-if="loadError" class="field-error" role="alert">{{ loadError }} <UiButton @click="load">Try again</UiButton></p>
    <div class="labeller-body">
      <div v-if="row.media !== 'text' || task !== 'text_entities' || loadError" class="source">
        <audio v-if="row.media === 'audio' && fileUrl" ref="player" :src="fileUrl" controls preload="metadata" @timeupdate="time = $event.target.currentTime" @loadedmetadata="duration = duration ?? $event.target.duration">Your browser cannot play this recording.</audio>
        <video v-else-if="row.media === 'video' && fileUrl" ref="player" :src="fileUrl" controls preload="metadata" playsinline @timeupdate="time = $event.target.currentTime" @loadedmetadata="duration = duration ?? $event.target.duration">Your browser cannot play this clip.</video>
        <p v-else-if="(row.media === 'audio' || row.media === 'video') && !loadError" role="status">{{ loaded ? 'The file is not in storage, so it cannot be played. The label can still be read and changed.' : 'Loading the file…' }}</p>
        <blockquote v-if="row.media === 'text' && task !== 'text_entities'" class="item-text">{{ row.text }}</blockquote>
        <p v-if="row.media === 'table' || row.media === 'series'" class="field-help">{{ row.name }} · {{ (row.size_bytes / 1024).toFixed(0) }} KB. <a v-if="fileUrl" :href="fileUrl" rel="noopener">Download the CSV</a><template v-if="fileUrl">: the link works for 15 minutes.</template></p>
        <p v-if="row.duration" class="field-help">{{ row.duration.toFixed(2) }} seconds</p>
      </div>
      <form class="label-form" novalidate @submit.prevent="save('done')">
        <SegmentTimeline v-if="task === 'action'" v-model="draft.segments" :duration="duration || 0" :time="time" :classes="classes" :readonly="readonly" @seek="seek" />
        <template v-else-if="task === 'video_generation'">
          <label class="field-label" for="clip-caption">Caption</label>
          <textarea id="clip-caption" v-model="draft.caption" class="text-input" rows="4" maxlength="1000" :readonly="readonly" placeholder="What happens in the clip, in the words a prompt would use…" aria-describedby="clip-caption-count" />
          <small id="clip-caption-count" class="field-help">{{ (draft.caption || '').length }} of 1,000 characters.</small>
        </template>
        <template v-else-if="task === 'speech_to_text' || task === 'voice'">
          <label class="field-label" for="transcript">The words said</label>
          <textarea id="transcript" v-model="draft.transcript" class="text-input" rows="6" maxlength="20000" :readonly="readonly" placeholder="Write every word you hear, as it is said…" />
          <p v-if="task === 'voice' && row.speaker" class="field-help">Taken under the speaker’s recorded consent.</p>
        </template>
        <fieldset v-else-if="task === 'sound_classify'" class="choices"><legend>What is this sound?</legend>
          <label v-for="c in classes" :key="c.name"><input v-model="draft.label" type="radio" name="sound" :value="c.name" :disabled="readonly"><i :style="{ background: c.color }" aria-hidden="true" />{{ c.name }}</label>
          <p v-if="!classes?.length" class="field-help">The project has no sounds yet: add them on the Classes &amp; tags page.</p></fieldset>
        <fieldset v-else-if="task === 'text_classify'" class="choices"><legend>{{ single ? 'Label of this text (one)' : 'Labels of this text (one or more)' }}</legend>
          <label v-for="c in classes" :key="c.name"><input :type="single ? 'radio' : 'checkbox'" name="text-label" :checked="draft.labels?.includes(c.name)" :disabled="readonly" @change="toggle(c.name)"><i :style="{ background: c.color }" aria-hidden="true" />{{ c.name }}</label>
          <p v-if="!classes?.length" class="field-help">The project has no classes yet: add them on the Classes &amp; tags page.</p></fieldset>
        <TextSpans v-else-if="task === 'text_entities'" v-model="draft.entities" :text="row.text" :classes="classes" :readonly="readonly" />
        <template v-else-if="task === 'embeddings'">
          <label class="field-label" for="pair-positive">The text that matches</label><textarea id="pair-positive" v-model="draft.positive" class="text-input" rows="4" :readonly="readonly" />
          <label class="field-label" for="pair-negative">A text that does not match (optional)</label><textarea id="pair-negative" v-model="draft.negative" class="text-input" rows="3" :readonly="readonly" />
        </template>
        <template v-if="task === 'tabular' || task === 'forecast'">
          <p v-if="columnsBusy" class="field-help" role="status">Reading the columns from the file…</p>
          <p v-else-if="columnsError" class="field-error" role="alert">{{ columnsError }} <UiButton :disabled="!fileUrl" @click="readColumns">Read them again</UiButton></p>
          <p v-else-if="columns.length" class="field-help">{{ columns.length }} column{{ columns.length === 1 ? '' : 's' }}, read from the file’s first line.</p>
        </template>
        <template v-if="task === 'tabular'">
          <label class="field-label" for="table-target">Column to predict</label><select id="table-target" v-model="draft.target" class="text-input" :disabled="readonly || !columns.length"><option value="">Choose a column</option><option v-for="c in choicesWith(draft.target)" :key="c" :value="c">{{ c }}</option></select>
          <fieldset class="choices"><legend>It predicts</legend><label v-for="p in PROBLEMS" :key="p.value"><input v-model="draft.problem" type="radio" name="problem" :value="p.value" :disabled="readonly">{{ p.label }}</label></fieldset>
        </template>
        <div v-else-if="task === 'forecast'" class="series-grid">
          <label class="field-label">Time column<select v-model="draft.timestamp" class="text-input" :disabled="readonly || !columns.length"><option value="">Choose a column</option><option v-for="c in choicesWith(draft.timestamp)" :key="c" :value="c">{{ c }}</option></select></label>
          <label class="field-label">Values column<select v-model="draft.target" class="text-input" :disabled="readonly || !columns.length"><option value="">Choose a column</option><option v-for="c in choicesWith(draft.target)" :key="c" :value="c">{{ c }}</option></select></label>
          <label class="field-label">Series column (optional)<select v-model="draft.item_id" class="text-input" :disabled="readonly || !columns.length"><option value="">One series only</option><option v-for="c in choicesWith(draft.item_id)" :key="c" :value="c">{{ c }}</option></select></label>
          <label class="field-label">Steps ahead<input v-model="draft.horizon" class="text-input" type="number" min="1" step="1" inputmode="numeric" :readonly="readonly"></label>
          <label class="field-label">How often values come<select v-model="draft.frequency" class="text-input" :disabled="readonly"><option value="">Choose</option><option v-for="f in FREQUENCIES" :key="f.value" :value="f.value">{{ f.label }}</option></select></label>
        </div>
        <div v-if="faults.length" class="faults" role="alert"><strong>The checks found:</strong><ul><li v-for="(f, i) in faults" :key="i">{{ f.message }}</li></ul></div>
        <p v-if="error" class="field-error" role="alert">{{ error }}</p>
        <p v-if="said" class="said" role="status" aria-live="polite"><Check :size="15" aria-hidden="true" /> {{ said }}</p>
        <p v-if="row.state === 'accepted'" class="field-help">This label is approved and is not changed any more.</p>
        <div class="actions">
          <template v-if="!readonly"><UiButton :disabled="busy" @click="save('save')"><Save :size="15" aria-hidden="true" /> {{ busy ? 'Saving…' : 'Save draft' }}</UiButton><UiButton type="submit" variant="primary" :disabled="busy"><Check :size="15" aria-hidden="true" /> Done</UiButton></template>
          <UiButton v-if="rights.includes('batch') && row.state === 'done'" variant="primary" :disabled="busy || dirty" :title="dirty ? 'Save the changes first' : undefined" @click="approve"><CheckCheck :size="15" aria-hidden="true" /> Approve</UiButton>
          <UiButton v-if="rights.includes('batch')" :disabled="busy" :aria-pressed="row.golden" @click="golden"><Star :size="15" aria-hidden="true" /> {{ row.golden ? 'Leave the golden set' : 'Golden' }}</UiButton>
          <UiButton v-if="rights.includes('upload')" class="danger" :disabled="busy" @click="deleting = true; reason = ''; deleteError = ''"><Trash2 :size="15" aria-hidden="true" /> Delete on request</UiButton>
        </div>
      </form>
    </div>
    <UiDialog :open="deleting" :title="`Delete this ${label.toLowerCase()}`" @close="deleting = false">
      <p class="dialog-description">It is removed with its label, left out of every future dataset version and never taken in again. The versions that already hold it are named afterwards.</p>
      <label class="field-label">Reason<textarea v-model="reason" class="text-input" rows="3" maxlength="1000" placeholder="e.g. The customer asked for it to be deleted…" /></label>
      <p v-if="deleteError" class="field-error" role="alert">{{ deleteError }}</p>
      <div class="dialog-actions"><UiButton @click="deleting = false">Cancel</UiButton><UiButton variant="primary" class="danger-fill" :disabled="busy" @click="remove">{{ busy ? 'Deleting…' : 'Delete' }}</UiButton></div>
    </UiDialog>
  </section>
</template>
<style scoped>
.item-labeller{display:grid;gap:16px}.labeller-head{display:flex;align-items:center;gap:14px;flex-wrap:wrap}.title{flex:1;min-width:0}
.title h2{font-size:18px;overflow-wrap:anywhere}.title span{display:flex;gap:6px;align-items:center;margin-top:4px;flex-wrap:wrap}.title small{color:var(--muted);font-size:12px}
.pager{display:flex;align-items:center;gap:4px;font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}.pager .icon-button{width:44px;height:44px}
.labeller-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;align-items:start}.labeller-body>.label-form:only-child{grid-column:1/-1}
.source,.label-form{background:#fff;border:1px solid var(--border);border-radius:12px;padding:18px;min-width:0}
.source audio{width:100%}.source video{width:100%;max-height:60vh;border-radius:8px;background:#0f172a}
.item-text{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:15px;line-height:1.7;max-height:60vh;overflow:auto}
.label-form{display:grid;gap:10px}.field-label{margin-top:4px}.button{min-height:44px}
.choices{border:0;padding:0;margin:0;display:grid;gap:2px}.choices legend{font-weight:600;font-size:14px;margin-bottom:6px}
.choices label{display:flex;align-items:center;gap:10px;min-height:44px;font-size:14px;cursor:pointer}.choices i{width:12px;height:12px;border-radius:3px}
.series-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.faults{border:1px solid #efc5ce;background:#fff5f6;color:#ad3449;border-radius:8px;padding:10px 14px;font-size:13px}.faults ul{margin:6px 0 0;padding-left:18px}
.said{display:flex;gap:6px;align-items:center;font-size:13px;color:#166534}.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
.danger{color:#b42318}.field-help{font-size:13px;color:#475569}
@media(max-width:900px){.labeller-body{grid-template-columns:1fr}}@media(max-width:600px){.series-grid{grid-template-columns:1fr}}
</style>
