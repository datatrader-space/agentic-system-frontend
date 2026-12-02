<script setup>
// Assignments of items (backend item_api.py items/waiting/, items/assignments/; batches.create_items): a person who
// may make assignments gives the waiting items to a labeller; the labeller labels them and submits the assignment; an
// approver accepts it, sends some items back with the reason, or rejects it. An assignment is read and moved as one of
// photos is (assignments/<number>/, its ``holds`` 'items'). A labeller sees only their own assignments, and a label
// cannot be changed while its assignment waits for approval: the server says so in its words.
import { computed, onMounted, reactive, ref } from 'vue';
import { ArrowLeft, Send, CheckCheck, Undo2, X, Users } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import UiBadge from './UiBadge.vue';
import UiDialog from './UiDialog.vue';
import { itemsApi } from '../api/items.js';
import { loadLabellers } from '../api/annotate.js';
import { itemStateWords } from '../allKinds.js';
const props = defineProps({ project: Object });
const emit = defineEmits(['open']);
const mayAssign = computed(() => (props.project?.rights || []).includes('batch'));
const rows = ref([]); const waiting = ref(null); const people = ref([]); const error = ref(''); const loading = ref(true);
const form = reactive({ labeller: '', size: 25, name: '', instructions: '', shuffle: false }); const formError = ref(''); const busy = ref(false);
async function load() {
  loading.value = true; error.value = '';
  try {
    const board = await itemsApi.assignments(props.project.ref);
    rows.value = (board.assignments || []).filter(a => a.state !== 'rejected');
    if (mayAssign.value) {
      const [w, l] = await Promise.all([itemsApi.waiting(props.project.ref), loadLabellers({ ref: props.project.ref, labellers: null })]);
      waiting.value = w.total; people.value = l || [];
    }
  } catch (e) { error.value = e.message; } finally { loading.value = false; }
}
onMounted(load);
async function create() {
  formError.value = '';
  if (!form.labeller) { formError.value = 'Choose who labels these items.'; return; }
  if (!(Number(form.size) >= 1)) { formError.value = 'Give at least one item.'; return; }
  busy.value = true;
  try {
    const row = await itemsApi.assign(props.project.ref, { labeller: Number(form.labeller), size: Number(form.size), name: form.name.trim(), instructions: form.instructions.trim(), shuffle: form.shuffle ? '1' : '' });
    form.name = ''; form.instructions = ''; await load(); await openOne(row);
  } catch (e) { formError.value = e.message; } finally { busy.value = false; }
}
// One assignment, opened.
const open = ref(null); const openError = ref(''); const ask = ref(null); const why = ref(''); const backItems = ref([]); const askError = ref('');
async function openOne(row) {
  openError.value = '';
  try { open.value = await itemsApi.assignment(props.project.ref, row.number); } catch (e) { openError.value = e.message; }
}
const items = computed(() => open.value?.items || []);
function askStep(action) { ask.value = action; why.value = ''; askError.value = ''; backItems.value = items.value.filter(i => i.state !== 'accepted').map(i => i.id); }
async function step() {
  const action = ask.value; askError.value = '';
  if ((action === 'send-back' || action === 'reject') && !why.value.trim()) { askError.value = 'Give the reason.'; return; }
  if (action === 'send-back' && !backItems.value.length) { askError.value = 'Choose the items to send back.'; return; }
  busy.value = true;
  try {
    const body = action === 'return' ? { note: why.value.trim() } : action === 'send-back' ? { reason: why.value.trim(), items: backItems.value } : action === 'reject' ? { reason: why.value.trim() } : {};
    await itemsApi.step(props.project.ref, open.value.number, action, body);
    ask.value = null; await load(); await openOne(open.value);
  } catch (e) { askError.value = e.message; } finally { busy.value = false; }
}
const ASK = { return: ['Submit for review', 'The assignment goes to its approver. A note says what they should know.', 'Note (optional)', 'Submit'],
  accept: ['Accept this assignment', 'Every finished label of it is approved and its items go into the next dataset version. This cannot be undone.', '', 'Accept'],
  'send-back': ['Send items back', 'The chosen items go back to the labeller with your reason.', 'Reason', 'Send back'],
  reject: ['Reject this assignment', 'It is closed without using its labels: they are kept, never enter a dataset version, and its items wait for an assignment again.', 'Reason', 'Reject'] };
</script>
<template>
  <div class="item-assignments">
    <p v-if="error" class="field-error" role="alert">{{ error }} <UiButton @click="load">Try again</UiButton></p>
    <template v-if="open">
      <UiButton @click="open = null; load()"><ArrowLeft :size="16" aria-hidden="true" /> All assignments</UiButton>
      <section class="panel"><h2>{{ open.name }} <UiBadge tone="purple">{{ open.state_label }}</UiBadge></h2>
        <p class="field-help">{{ open.labeller?.name || 'No labeller' }} · {{ open.done }} of {{ open.total }} labelled<template v-if="open.instructions"> · {{ open.instructions }}</template></p>
        <p v-if="open.sent_back" class="field-error" role="note">Sent back: {{ open.sent_back }}</p>
        <p v-if="open.return_note" class="field-help">Note from the labeller: {{ open.return_note }}</p>
        <div class="actions">
          <UiButton v-if="open.may?.return" variant="primary" @click="askStep('return')"><Send :size="15" aria-hidden="true" /> Submit for review</UiButton>
          <UiButton v-if="open.may?.review" variant="primary" @click="askStep('accept')"><CheckCheck :size="15" aria-hidden="true" /> Accept</UiButton>
          <UiButton v-if="open.may?.review" @click="askStep('send-back')"><Undo2 :size="15" aria-hidden="true" /> Send items back</UiButton>
          <UiButton v-if="open.may?.reject" class="danger" @click="askStep('reject')"><X :size="15" aria-hidden="true" /> Reject</UiButton>
        </div>
        <ul v-if="items.length" class="rows"><li v-for="it in items" :key="it.id"><button type="button" class="row" @click="emit('open', it, items)"><span class="n">{{ it.number }}</span><span class="name">{{ it.name || (it.text || '').slice(0, 100) }}</span><UiBadge :tone="it.state === 'accepted' ? 'green' : 'purple'">{{ itemStateWords(it.state) }}</UiBadge><small v-if="it.fix">To fix: {{ it.fix }}</small></button></li></ul>
        <p v-else class="field-help">This assignment holds no items.</p>
      </section>
    </template>
    <template v-else>
      <p v-if="openError" class="field-error" role="alert">{{ openError }}</p>
      <form v-if="mayAssign" class="panel give" novalidate @submit.prevent="create">
        <h2><Users :size="18" aria-hidden="true" /> Give items to a labeller</h2>
        <p class="field-help">{{ waiting === null ? 'Counting the items that wait…' : waiting ? `${waiting} item${waiting === 1 ? '' : 's'} wait for an assignment.` : 'No item waits for an assignment: upload more, or wait until a group is given to the new ones.' }}</p>
        <div class="give-grid">
          <label class="field-label">Labeller<select v-model="form.labeller" class="text-input"><option value="">Choose a person</option><option v-for="p in people" :key="p.id" :value="String(p.id)">{{ p.you ? `${p.name} (you)` : p.name }} · {{ p.role_label }}</option></select></label>
          <label class="field-label">How many items<input v-model="form.size" class="text-input" type="number" min="1" step="1" inputmode="numeric"></label>
          <label class="field-label">Name (optional)<input v-model="form.name" class="text-input" maxlength="80" autocomplete="off" placeholder="e.g. Calls of week 3…"></label>
        </div>
        <label class="field-label">Instructions (optional)<textarea v-model="form.instructions" class="text-input" rows="2" maxlength="2000" placeholder="What the labeller should look out for…" /></label>
        <label class="check-line"><input v-model="form.shuffle" type="checkbox"> Pick the items at random</label>
        <p v-if="formError" class="field-error" role="alert">{{ formError }}</p>
        <UiButton type="submit" variant="primary" :disabled="busy || !waiting">{{ busy ? 'Giving…' : 'Give these items' }}</UiButton>
      </form>
      <p v-if="loading" role="status">Loading…</p>
      <ul v-else-if="rows.length" class="rows panel-list"><li v-for="a in rows" :key="a.number"><button type="button" class="row" @click="openOne(a)"><span class="name"><strong>{{ a.name }}</strong><small>{{ a.labeller?.name || 'No labeller' }}</small></span><UiBadge tone="purple">{{ a.state_label }}</UiBadge><small>{{ a.done }} / {{ a.total }}</small></button></li></ul>
      <section v-else class="empty"><h2>No assignment yet</h2><p>{{ mayAssign ? 'Give the waiting items to a labeller above.' : 'An assignment given to you appears here.' }}</p></section>
    </template>
    <UiDialog :open="!!ask" :title="ask ? ASK[ask][0] : ''" @close="ask = null">
      <template v-if="ask"><p class="dialog-description">{{ ASK[ask][1] }}</p>
        <fieldset v-if="ask === 'send-back'" class="back-items"><legend>Items to send back</legend><label v-for="it in items.filter(i => i.state !== 'accepted')" :key="it.id"><input v-model="backItems" type="checkbox" :value="it.id"> {{ it.number }}. {{ it.name || (it.text || '').slice(0, 60) }}</label></fieldset>
        <label v-if="ASK[ask][2]" class="field-label">{{ ASK[ask][2] }}<textarea v-model="why" class="text-input" rows="3" maxlength="1000" /></label>
        <p v-if="askError" class="field-error" role="alert">{{ askError }}</p>
        <div class="dialog-actions"><UiButton @click="ask = null">Cancel</UiButton><UiButton variant="primary" :class="{ 'danger-fill': ask === 'reject' }" :disabled="busy" @click="step">{{ busy ? 'Working…' : ASK[ask][3] }}</UiButton></div></template>
    </UiDialog>
  </div>
</template>
<style scoped>
.item-assignments{display:grid;gap:14px}.item-assignments h2{display:flex;gap:8px;align-items:center;font-size:17px;flex-wrap:wrap}.button{min-height:44px}
.field-help{font-size:13px;color:#475569;margin:6px 0}.give{display:grid;gap:6px}.give .button{justify-self:start}
.give-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}.check-line{display:flex;align-items:center;gap:8px;min-height:44px;font-size:13px}
.actions{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.danger{color:#b42318}
.rows{list-style:none;margin:10px 0 0;padding:0;border:1px solid var(--border);border-radius:12px;overflow:hidden;background:#fff}.rows li+li{border-top:1px solid var(--border)}
.row{display:flex;align-items:center;gap:10px;width:100%;min-height:52px;padding:8px 14px;border:0;background:none;text-align:left;cursor:pointer;color:inherit;flex-wrap:wrap}
.row:hover{background:var(--aadml-tint)}.row .name{flex:1;min-width:0;display:flex;flex-direction:column;overflow-wrap:anywhere;font-size:14px}.row small{color:var(--muted);font-size:12px}
.row .n{font-variant-numeric:tabular-nums;color:var(--muted);width:28px}
.empty{text-align:center;padding:32px 16px;background:#fff;border:1px dashed #cbd5e1;border-radius:12px}.empty p{font-size:13px;color:#475569}
.back-items{border:0;padding:0;margin:0 0 10px;display:grid;max-height:40vh;overflow:auto}.back-items legend{font-weight:600;font-size:13px;margin-bottom:4px}.back-items label{display:flex;gap:8px;align-items:center;min-height:44px;font-size:13px}
</style>
