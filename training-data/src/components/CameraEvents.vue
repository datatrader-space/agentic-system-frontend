<script setup>
// Every camera event of the workspace, searched (SMART_CAMERA_AI_PLAN.md Phase E; backend camera_search.py): plain
// words ("empty desk", "forklift at the gate"), matched by meaning when AADML's embedder runs and as text always;
// filters (camera, class, a time range in Pakistan time, unusual only); Find similar; the timeline of every camera.
// Each event shows its name and the camera workflow that raised it (a Raise event step, ADM-1448; an event kept from
// before camera workflows shows its rule's words). A snapshot is shown through its 15-minute link; nothing here
// changes an event. "Event list" opens the workspace's list of event names (CameraEventList, ADM-1448 Phase 2): the
// standard events and the workspace's own, which a camera manager adds, renames and deletes there.
// The workspace's limit of workflow runs an hour its events may start (ADM-843): never silent. When events were not acted
// on in the last hour because of it, the page says how many; an Admin changes the limit here (1 to 600).
import { computed, onMounted, ref } from 'vue';
import { ImageOff, ListChecks, RefreshCw, Search, Sparkles } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import CameraEventList from './CameraEventList.vue';
import { cameraEvents, eventName, eventTime, eventWorkflow, matchedText, timelineDots, workflowLinkOf } from '../api/streaming.js';

const q = ref(''); const camera = ref(''); const klass = ref(''); const since = ref(''); const until = ref('');
const unusual = ref(false);
const page = ref(null); const loading = ref(false); const error = ref(''); const similarOf = ref(null);
const events = computed(() => page.value?.events || []);
const cameras = ref([]);
const line = ref(null);
const listOpen = ref(false);
const limit = ref(null); const limitDraft = ref(60); const limitOpen = ref(false); const limitBusy = ref(false);
const limitError = ref(''); const limitSaid = ref('');
async function saveLimit() {
  limitBusy.value = true; limitError.value = ''; limitSaid.value = '';
  try {
    limit.value = await cameraEvents.setLimit(Number(limitDraft.value));
    limitDraft.value = limit.value.per_hour;
    limitSaid.value = `Saved: camera events start at most ${limit.value.per_hour} workflow runs an hour.`;
  } catch (e) { limitError.value = e.message; }
  finally { limitBusy.value = false; }
}

function params(p = 1) {
  return { q: q.value.trim(), camera: camera.value, class: klass.value.trim(), since: since.value, until: until.value,
    unusual: unusual.value, page: p };
}
async function run(p = 1) {
  loading.value = true; error.value = ''; similarOf.value = null;
  try {
    page.value = await cameraEvents.search(params(p));
    if (page.value?.cameras) cameras.value = page.value.cameras;
    if (page.value?.limit) { limit.value = page.value.limit; limitDraft.value = page.value.limit.per_hour; }
  } catch (e) { error.value = e.message; }
  finally { loading.value = false; }
}
async function similar(e) {
  loading.value = true; error.value = '';
  try { const answer = await cameraEvents.similar(e.id); page.value = { events: answer?.events || [], count: (answer?.events || []).length, page: 1, pages: 1 }; similarOf.value = e; }
  catch (err) { error.value = err.message; }
  finally { loading.value = false; }
}
async function loadTimeline() {
  try { line.value = await cameraEvents.timeline({ since: since.value, until: until.value }); }
  catch (e) { error.value = e.message; }
}
onMounted(() => { run(1); loadTimeline(); });
const dots = computed(() => timelineDots(line.value));
</script>

<template>
  <section class="ce" aria-label="Camera events">
    <div class="ce-top">
      <UiButton class="small" :aria-expanded="listOpen ? 'true' : 'false'" aria-controls="ce-event-list" data-test="ce-event-list" @click="listOpen = !listOpen">
        <ListChecks :size="14" aria-hidden="true"/> {{ listOpen ? 'Hide the event list' : 'Event list' }}
      </UiButton>
    </div>
    <div v-if="listOpen" id="ce-event-list"><CameraEventList /></div>
    <div v-if="limit" class="ce-limit" data-test="ce-limit">
      <p v-if="limit.not_acted_on" class="ce-limit-hit" role="alert">{{ limit.not_acted_on }} event{{ limit.not_acted_on === 1 ? ' was' : 's were' }} not acted on in the last hour: the limit of {{ limit.per_hour }} workflow runs an hour was reached.</p>
      <p class="ce-muted">Camera events start at most {{ limit.per_hour }} workflow runs an hour in this workspace.
        <button v-if="limit.may_change" type="button" class="ce-link" :aria-expanded="limitOpen ? 'true' : 'false'" aria-controls="ce-limit-form" @click="limitOpen = !limitOpen">Change the limit</button></p>
      <form v-if="limitOpen && limit.may_change" id="ce-limit-form" class="ce-limit-form" @submit.prevent="saveLimit">
        <label>Runs an hour <input v-model.number="limitDraft" class="text-input ce-small" type="number" min="1" :max="limit.most" required></label>
        <UiButton type="submit" class="small" :disabled="limitBusy">Save</UiButton>
        <span class="ce-muted">From 1 to {{ limit.most }}. Each run may spend from the workspace's balance.</span>
      </form>
      <p v-if="limitError" class="field-error" role="alert">{{ limitError }}</p>
      <p v-else-if="limitSaid" class="ce-muted" role="status">{{ limitSaid }}</p>
    </div>
    <form class="ce-bar" role="search" @submit.prevent="run(1); loadTimeline()">
      <label class="ce-q"><Search :size="15" aria-hidden="true"/><input v-model="q" class="text-input" maxlength="200" placeholder="Search in plain words: empty desk, forklift at the gate" aria-label="Search the events"></label>
      <select v-model="camera" class="text-input" aria-label="Camera"><option value="">All cameras</option><option v-for="c in cameras" :key="c.id" :value="String(c.id)">{{ c.name }}</option></select>
      <input v-model="klass" class="text-input ce-small" maxlength="64" placeholder="Class" aria-label="Class">
      <label class="ce-when">From <input v-model="since" class="text-input" type="datetime-local"></label>
      <label class="ce-when">To <input v-model="until" class="text-input" type="datetime-local"></label>
      <label class="ce-check"><input v-model="unusual" type="checkbox"> Unusual only</label>
      <UiButton type="submit" variant="primary" class="small" :disabled="loading"><RefreshCw :size="13" aria-hidden="true"/> Search</UiButton>
    </form>
    <p class="ce-muted">Times are Pakistan time. <template v-if="page && page.meaning_available === false">Words match as text only right now.</template><template v-else-if="page && page.by_meaning">Closest in meaning first.</template></p>

    <div v-if="dots.length" class="ce-line" aria-label="Timeline of every camera">
      <div v-for="c in dots" :key="c.id" class="ce-row">
        <span class="ce-row-name">{{ c.name }}</span>
        <span class="ce-strip"><span v-for="d in c.dots" :key="d.id" class="ce-dot" :class="{ unusual: d.unusual }" :style="{ left: `${d.left}%` }" :title="`${d.name} · ${d.when}`"></span></span>
      </div>
    </div>

    <p v-if="similarOf" class="ce-muted" role="status"><Sparkles :size="13" aria-hidden="true"/> Events like "{{ eventName(similarOf) }}" on {{ similarOf.camera?.name }}. <button type="button" class="ce-link" @click="run(1)">Back to the search</button></p>
    <p v-if="error" class="field-error" role="alert">{{ error }}</p>
    <p v-else-if="loading && !events.length" class="ce-muted" role="status">Searching…</p>
    <p v-else-if="page && !events.length" class="ce-muted" role="status">No event matches.</p>
    <ul v-if="events.length" class="ce-list" aria-label="Events">
      <li v-for="e in events" :key="e.id">
        <img v-if="e.snapshot_url" :src="e.snapshot_url" :alt="`Frame of ${e.camera?.name} at the event ${eventName(e)}`" referrerpolicy="no-referrer" loading="lazy">
        <span v-else class="ce-none"><ImageOff :size="18" aria-hidden="true"/></span>
        <span class="ce-text"><strong>{{ eventName(e) }}<span v-if="e.unusual" class="ce-tag">Unusual</span></strong>
          <small>{{ e.camera?.name }} · {{ eventTime(e) }}<template v-if="matchedText(e)"> · {{ matchedText(e) }}</template></small>
          <small v-if="eventWorkflow(e)" class="ce-wf">Raised by <a v-if="workflowLinkOf(eventWorkflow(e))" :href="workflowLinkOf(eventWorkflow(e))">{{ eventWorkflow(e).name }}</a><template v-else>{{ eventWorkflow(e).name }}</template></small>
          <small v-if="e.ai && e.ai.text">AI: {{ e.ai.text }}</small></span>
        <UiButton class="small" :disabled="loading" @click="similar(e)">Find similar</UiButton>
      </li>
    </ul>
    <div v-if="page && page.pages > 1 && !similarOf" class="ce-pager">
      <UiButton class="small" :disabled="loading || page.page <= 1" @click="run(page.page - 1)">Previous</UiButton>
      <span class="ce-muted">Page {{ page.page }} of {{ page.pages }} · {{ page.count }} events</span>
      <UiButton class="small" :disabled="loading || page.page >= page.pages" @click="run(page.page + 1)">Next</UiButton>
    </div>
  </section>
</template>

<style scoped>
.ce-limit{margin:8px 0;display:grid;gap:6px}
.ce-limit-hit{margin:0;padding:8px 10px;border-radius:8px;background:#fef3c7;color:#78350f;font-size:13px}
.ce-limit-form{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.ce-wf a{color:var(--aadml-primary);font-weight:600}
.ce-wf a:focus-visible{outline:2px solid var(--aadml-focus);outline-offset:2px}
.ce{display:grid;gap:12px;margin-top:12px}
.ce-top{display:flex;justify-content:flex-end}
.ce-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.ce-q{display:flex;align-items:center;gap:6px;flex:1 1 280px}
.ce-q input{flex:1}
.ce-small{max-width:140px}
.ce-when{display:flex;align-items:center;gap:4px;font-size:13px;color:#33415a}
.ce-check{display:flex;align-items:center;gap:6px;font-size:13px;color:#33415a}
.ce-muted{margin:0;font-size:13px;color:#5f6d82}
.ce-link{border:0;background:none;padding:0;color:var(--aadml-primary);font:inherit;text-decoration:underline;cursor:pointer}
.ce-line{display:grid;gap:4px;padding:10px;border:1px solid #eef1f5;border-radius:10px}
.ce-row{display:grid;grid-template-columns:140px 1fr;gap:8px;align-items:center}
.ce-row-name{font-size:12px;color:#33415a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ce-strip{position:relative;height:14px;border-radius:7px;background:#f1f5f9}
.ce-dot{position:absolute;top:3px;width:8px;height:8px;margin-left:-4px;border-radius:50%;background:var(--aadml-primary)}
.ce-dot.unusual{background:#d97706}
.ce-list{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.ce-list li{display:flex;gap:10px;align-items:center;padding:8px;border:1px solid #eef1f5;border-radius:10px}
.ce-list img,.ce-none{width:96px;height:54px;object-fit:cover;border-radius:6px;background:#0f172a;display:grid;place-items:center;color:#94a3b8;flex:none}
.ce-text{display:grid;flex:1;min-width:0}
.ce-text small{color:#5f6d82}
.ce-tag{margin-left:6px;padding:1px 6px;border-radius:6px;background:#fef3c7;color:#92400e;font-size:11px}
.ce-pager{display:flex;gap:8px;align-items:center}
@media (max-width: 700px){.ce-row{grid-template-columns:90px 1fr}}
</style>
