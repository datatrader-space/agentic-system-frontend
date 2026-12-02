<script setup>
// The Upload, Annotate and Dataset pages of a project whose items are not photos: recordings, clips, texts, embedding
// pairs, tables or series (backend item_api.py; allKinds.isItemTask). Annotate lists what is left to label and opens
// the labeller; Dataset lists every item with its state and side, for approving, the golden set and deletion. Versions
// and Train are the project's own pages, as for photos: a dataset version freezes the approved items.
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { AudioLines, Clapperboard, FileText, Table2, Upload, Inbox } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import UiBadge from './UiBadge.vue';
import ItemUpload from './ItemUpload.vue';
import ItemLabeller from './ItemLabeller.vue';
import ItemAssignments from './ItemAssignments.vue';
import { itemsApi } from '../api/items.js';
import { loadClasses } from '../api/annotate.js';
import { itemMedia, itemStateWords } from '../allKinds.js';
const props = defineProps({ page: String, project: Object });
const emit = defineEmits(['navigate']);
const media = computed(() => itemMedia(props.project?.task));
const ICONS = { audio: AudioLines, video: Clapperboard, text: FileText, table: Table2, series: Table2 };
const store = reactive({ ref: props.project?.ref, classes: [] });
const rows = ref([]); const total = ref(0); const pageAt = ref(1); const pages = ref(1); const loading = ref(false); const error = ref('');
const filters = reactive({ state: props.page === 'annotate' ? 'none' : '', split: '' });
const open = ref(null); const said = ref('');
// Annotate's three views: the items to label, the assignments of items, and (for an approver) the review queue.
const view = ref('items'); const mayReview = computed(() => (props.project?.rights || []).includes('batch'));
const openList = ref(null);   // the list the open item was opened from (an assignment's items), for previous and next
async function load(at = 1) {
  if (props.page === 'upload' || view.value === 'assignments') return;
  loading.value = true; error.value = '';
  try {
    const body = view.value === 'review' ? await itemsApi.review(props.project.ref, at) : await itemsApi.list(props.project.ref, { ...filters, page: at });
    rows.value = body.items || []; total.value = body.total || 0; pageAt.value = body.page || 1; pages.value = body.pages || 1;
  } catch (e) { error.value = e.message; } finally { loading.value = false; }
}
onMounted(() => { load(); loadClasses(store).catch(e => { error.value = e.message; }); });
watch(view, () => { open.value = null; openList.value = null; load(1); });
watch(() => props.page, p => { open.value = null; view.value = 'items'; said.value = ''; filters.state = p === 'annotate' ? 'none' : ''; filters.split = ''; load(); });
watch(() => [filters.state, filters.split], () => load(1));
const list = computed(() => openList.value || rows.value);
const at = computed(() => list.value.findIndex(r => r.id === open.value?.id));
function openFrom(item, from) { openList.value = from || null; open.value = item; }
function changed(row) { rows.value = rows.value.map(r => (r.id === row.id ? row : r)); if (openList.value) openList.value = openList.value.map(r => (r.id === row.id ? { ...r, ...row } : r)); open.value = row; }
function deleted({ id, versions }) {
  rows.value = rows.value.filter(r => r.id !== id); total.value -= 1; open.value = null;
  said.value = versions.length ? `Deleted. These dataset versions hold it and keep it as they froze it: ${versions.join(', ')}.` : 'Deleted. No dataset version holds it.';
}
const STATES = [['', 'All'], ['none', 'Not labelled'], ['draft', 'Drafts'], ['done', 'To approve'], ['accepted', 'Approved']];
const emptyWords = computed(() => {
  if (props.page === 'annotate' && filters.state === 'none') return { title: 'Nothing left to label', text: 'Every item has a label, or none is uploaded yet. Upload more, or open the drafts to finish them.' };
  return { title: 'No items here yet', text: 'Upload recordings, clips, texts or tables on the Upload page, or import them with their labels.' };
});
const shown = row => row.name || (row.text || '').slice(0, 120) || '(empty)';
const SIDES = { train: 'Training', val: 'Validation', test: 'Test', '': 'No side yet' };
</script>
<template>
  <div class="item-project">
    <ItemUpload v-if="page === 'upload'" :project="project" @added="said = ''" @navigate="p => emit('navigate', p)" />
    <ItemLabeller v-else-if="open" :key="open.id" :project="project" :item="open" :classes="store.classes"
      :position="`${at + 1} of ${list.length}${openList ? ' in the assignment' : ' on this page'}`" :has-previous="at > 0" :has-next="at >= 0 && at < list.length - 1"
      @close="open = null; openList = null; load(pageAt)" @changed="changed" @deleted="deleted" @previous="open = list[at - 1]" @next="open = list[at + 1]" />
    <template v-else>
      <div v-if="page === 'annotate'" class="view-tabs" role="tablist" aria-label="Annotate"><button type="button" role="tab" :aria-selected="view === 'items'" @click="view = 'items'">Items</button><button type="button" role="tab" :aria-selected="view === 'assignments'" @click="view = 'assignments'">Assignments</button><button v-if="mayReview" type="button" role="tab" :aria-selected="view === 'review'" @click="view = 'review'">Review queue</button></div>
      <ItemAssignments v-if="page === 'annotate' && view === 'assignments'" :project="project" @open="openFrom" />
    </template>
    <template v-if="!open && page !== 'upload' && !(page === 'annotate' && view === 'assignments')">
      <div v-if="view !== 'review'" class="list-bar">
        <div class="state-tabs" role="tablist" aria-label="Show items"><button v-for="[value, words] in STATES" :key="value" type="button" role="tab" :aria-selected="filters.state === value" @click="filters.state = value">{{ words }}</button></div>
        <label v-if="page === 'dataset'" class="side">Side<select v-model="filters.split" class="text-input"><option value="">Every side</option><option value="train">Training</option><option value="val">Validation</option><option value="test">Test</option><option value="unassigned">No side yet</option></select></label>
        <UiButton @click="emit('navigate', 'upload')"><Upload :size="16" aria-hidden="true" /> Upload</UiButton>
      </div>
      <p v-if="said" class="said" role="status">{{ said }}</p>
      <p v-if="error" class="field-error" role="alert">{{ error }} <UiButton @click="load(pageAt)">Try again</UiButton></p>
      <p v-if="loading" role="status">Loading…</p>
      <ul v-else-if="rows.length" class="item-list" :aria-label="`${total} items`">
        <li v-for="row in rows" :key="row.id"><button type="button" class="item-row" @click="open = row">
          <component :is="ICONS[row.media] || FileText" :size="18" aria-hidden="true" />
          <span class="item-name">{{ shown(row) }}<small v-if="row.duration">{{ row.duration.toFixed(1) }} s</small></span>
          <span class="item-meta"><UiBadge :tone="row.state === 'accepted' ? 'green' : 'purple'">{{ itemStateWords(row.state) }}</UiBadge><UiBadge v-if="row.faults?.length">{{ row.faults.length }} to fix</UiBadge><UiBadge v-if="row.golden">Golden</UiBadge><small v-if="row.author">by {{ row.author }}</small><small>{{ SIDES[row.split || ''] }}</small></span>
        </button></li>
      </ul>
      <section v-else-if="!error" class="empty"><Inbox :size="30" aria-hidden="true" /><h2>{{ emptyWords.title }}</h2><p>{{ emptyWords.text }}</p><UiButton variant="primary" @click="emit('navigate', 'upload')"><Upload :size="16" aria-hidden="true" /> Upload {{ { audio: 'recordings', video: 'clips', text: 'texts', table: 'a table', series: 'a series' }[media] }}</UiButton></section>
      <nav v-if="pages > 1" class="pages" aria-label="Pages"><UiButton :disabled="pageAt <= 1" @click="load(pageAt - 1)">Previous</UiButton><span>Page {{ pageAt }} of {{ pages }} · {{ total }} items</span><UiButton :disabled="pageAt >= pages" @click="load(pageAt + 1)">Next</UiButton></nav>
    </template>
  </div>
</template>
<style scoped>
.item-project{display:grid;gap:14px}.view-tabs{display:flex;gap:4px;border-bottom:1px solid var(--border)}
.view-tabs button{border:0;background:none;min-height:44px;padding:0 14px;font-size:14px;color:#475569;border-bottom:2px solid transparent;cursor:pointer}
.view-tabs button[aria-selected=true]{color:var(--aadml-primary);border-bottom-color:var(--aadml-primary);font-weight:600}.list-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.state-tabs{display:flex;flex-wrap:wrap;gap:4px;background:#f1f5f9;border-radius:10px;padding:4px}
.state-tabs button{border:0;background:none;border-radius:7px;padding:0 12px;min-height:40px;font-size:13px;color:#475569;cursor:pointer}
.state-tabs button[aria-selected=true]{background:#fff;color:var(--aadml-primary);font-weight:600;box-shadow:0 1px 3px #0f172a1a}
.side{display:flex;align-items:center;gap:8px;font-size:13px}.side .text-input{width:auto;min-height:44px;padding:8px}.button{min-height:44px}
.item-list{list-style:none;margin:0;padding:0;background:#fff;border:1px solid var(--border);border-radius:12px;overflow:hidden}
.item-list li+li{border-top:1px solid var(--border)}
.item-row{display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:10px 16px;border:0;background:none;text-align:left;cursor:pointer;color:inherit}
.item-row:hover{background:var(--aadml-tint)}.item-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px}
.item-name small{margin-left:8px;color:var(--muted);font-size:12px}.item-meta{display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end}.item-meta small{color:var(--muted);font-size:12px}
.empty{display:grid;justify-items:center;gap:8px;text-align:center;padding:40px 16px;background:#fff;border:1px dashed #cbd5e1;border-radius:12px}.empty p{font-size:13px;color:#475569;max-width:46ch}
.pages{display:flex;align-items:center;gap:10px;justify-content:center;font-size:13px;font-variant-numeric:tabular-nums}.said{font-size:13px;color:#166534}
@media(max-width:600px){.item-row{flex-wrap:wrap}.item-meta{width:100%;justify-content:flex-start}}
</style>
