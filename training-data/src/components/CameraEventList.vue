<script setup>
// The workspace's camera event list (ADM-1448 Phase 2, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §11.2 "Events"; backend
// camera_event_types_api.py): the names a Raise event step gives its events and a Camera event trigger waits for. The
// standard events are every workspace's; a camera manager adds the workspace's own (a name and what it is), renames,
// describes and deletes them. The server says what it refuses in its own words (a name taken: 409 exists; a name a
// published workflow raises: 409 in_use) and those words are shown. A person who may not change the list sees it.
import { computed, onMounted, ref } from 'vue';
import { Pencil, Plus, Trash2 } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import UiDialog from './UiDialog.vue';
import { cameraEventTypes, eventUsesText } from '../api/streaming.js';

const body = ref(null); const loading = ref(false); const error = ref('');
const said = ref(''); const formError = ref(''); const busy = ref(false);
const events = computed(() => body.value?.events || []);
const standard = computed(() => events.value.filter(e => e.kind === 'standard'));
const custom = computed(() => events.value.filter(e => e.kind === 'custom'));
const inUse = computed(() => events.value.filter(e => e.kind === 'in_use'));
const mayChange = computed(() => body.value?.may?.change === true);
const nameLimit = computed(() => Number(body.value?.limits?.name) || 60);
const descLimit = computed(() => Number(body.value?.limits?.description) || 300);

async function load() {
  loading.value = true; error.value = '';
  try { body.value = await cameraEventTypes.list(); }
  catch (e) { error.value = e.message; }
  finally { loading.value = false; }
}
onMounted(load);

// Every change answers the list again with what it did in words.
async function act(call, after) {
  if (busy.value) return false;
  busy.value = true; formError.value = ''; said.value = '';
  try {
    const answer = await call();
    if (answer?.events) body.value = answer;
    said.value = answer?.said || '';
    after?.();
    return true;
  } catch (e) { formError.value = e.message; return false; }
  finally { busy.value = false; }
}

// ── add ──
const newName = ref(''); const newDesc = ref('');
function add() {
  const name = newName.value.trim();
  if (!name) { formError.value = 'Name the event.'; return; }
  act(() => cameraEventTypes.add({ name, description: newDesc.value.trim() }), () => { newName.value = ''; newDesc.value = ''; });
}

// ── edit ──
const editing = ref(null); const editName = ref(''); const editDesc = ref('');
function startEdit(e) { editing.value = e.id; editName.value = e.name; editDesc.value = e.description || ''; formError.value = ''; said.value = ''; }
function saveEdit(e) {
  const changes = {};
  if (editName.value.trim() !== e.name) changes.name = editName.value.trim();
  if (editDesc.value.trim() !== (e.description || '')) changes.description = editDesc.value.trim();
  if (!Object.keys(changes).length) { editing.value = null; return; }
  act(() => cameraEventTypes.change(e.id, changes), () => { editing.value = null; });
}

// ── delete, always confirmed first ──
const deleting = ref(null);
async function confirmDelete() {
  const e = deleting.value;
  if (!e) return;
  if (await act(() => cameraEventTypes.remove(e.id))) deleting.value = null;
}
</script>

<template>
  <section class="cel" aria-labelledby="cel-h">
    <h3 id="cel-h" class="cel-h">Event list</h3>
    <p class="cel-muted">A Raise event step names its event from this list, and a Camera event trigger waits for one of them. Add your workspace's own events here or from a Raise event step.</p>
    <p v-if="error" class="field-error" role="alert">{{ error }} <UiButton class="small" @click="load">Try again</UiButton></p>
    <p v-else-if="loading && !body" class="cel-muted" role="status">Loading the event list…</p>

    <template v-if="body">
      <p v-if="!mayChange" class="cel-muted" data-test="cel-readonly">Only a camera manager of this workspace can change the event list.</p>

      <h4 class="cel-sub">This workspace's events</h4>
      <p v-if="!custom.length" class="cel-muted">None yet.</p>
      <ul v-else class="cel-list">
        <li v-for="e in custom" :key="e.id" class="cel-row" :data-test="`cel-custom-${e.name}`">
          <form v-if="editing === e.id" class="cel-edit" @submit.prevent="saveEdit(e)">
            <label class="cel-field">Name <input v-model="editName" class="text-input" :maxlength="nameLimit" autocomplete="off" required></label>
            <label class="cel-field">What it is <input v-model="editDesc" class="text-input" :maxlength="descLimit" autocomplete="off"></label>
            <span class="cel-actions">
              <UiButton type="submit" variant="primary" class="small" :disabled="busy">{{ busy ? 'Saving…' : 'Save' }}</UiButton>
              <UiButton class="small" :disabled="busy" @click="editing = null">Cancel</UiButton>
            </span>
          </form>
          <template v-else>
            <span class="cel-text"><strong>{{ e.name }}</strong>
              <small v-if="e.description">{{ e.description }}</small>
              <small v-if="eventUsesText(e)" class="cel-uses">{{ eventUsesText(e) }}</small></span>
            <span v-if="mayChange" class="cel-actions">
              <button type="button" class="icon-button cel-icon" :aria-label="`Edit ${e.name}`" :disabled="busy" @click="startEdit(e)"><Pencil :size="15" aria-hidden="true"/></button>
              <button type="button" class="icon-button cel-icon" :aria-label="`Delete ${e.name}`" :disabled="busy" @click="deleting = e; formError = ''"><Trash2 :size="15" aria-hidden="true"/></button>
            </span>
          </template>
        </li>
      </ul>

      <form v-if="mayChange" class="cel-add" @submit.prevent="add">
        <label class="cel-field">New event <input v-model="newName" class="text-input" :maxlength="nameLimit" placeholder="bag at the gate…" autocomplete="off" data-test="cel-new-name"></label>
        <label class="cel-field">What it is (optional) <input v-model="newDesc" class="text-input" :maxlength="descLimit" placeholder="A bag left near the gate for a long time…" autocomplete="off" data-test="cel-new-desc"></label>
        <UiButton type="submit" variant="primary" class="small" :disabled="busy"><Plus :size="14" aria-hidden="true"/> {{ busy ? 'Adding…' : 'Add event' }}</UiButton>
      </form>
      <p v-if="formError" class="field-error" role="alert" data-test="cel-error">{{ formError }}</p>
      <p class="cel-said" role="status">{{ said }}</p>

      <template v-if="inUse.length">
        <h4 class="cel-sub">Names used by workflows, not in the list</h4>
        <ul class="cel-list">
          <li v-for="e in inUse" :key="e.name" class="cel-row"><span class="cel-text"><strong>{{ e.name }}</strong><small class="cel-uses">{{ eventUsesText(e) }}</small></span></li>
        </ul>
      </template>

      <h4 class="cel-sub">Standard events</h4>
      <ul class="cel-chips" aria-label="Standard events">
        <li v-for="e in standard" :key="e.name" class="cel-chip"><strong>{{ e.name }}</strong><small>{{ e.description }}</small></li>
      </ul>
    </template>

    <UiDialog :open="!!deleting" title="Delete this event?" @close="deleting = null">
      <p class="dialog-description">"{{ deleting?.name }}" leaves this workspace's event list. Events already raised keep their name.</p>
      <p v-if="formError" class="field-error" role="alert">{{ formError }}</p>
      <div class="dialog-actions">
        <UiButton :disabled="busy" @click="deleting = null">Cancel</UiButton>
        <UiButton variant="primary" :disabled="busy" data-test="cel-confirm-delete" @click="confirmDelete">{{ busy ? 'Deleting…' : 'Delete' }}</UiButton>
      </div>
    </UiDialog>
  </section>
</template>

<style scoped>
.cel{display:grid;gap:8px;padding:14px;border:1px solid #eef1f5;border-radius:10px}
.cel-h{font-size:15px}
.cel-sub{margin:8px 0 0;font-size:13px;font-weight:650;color:#33415a}
.cel-muted{margin:0;font-size:13px;color:#5f6d82}
.cel-said{margin:0;font-size:13px;color:#27765a}
.cel-said:empty{display:none}
.cel-list{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.cel-row{display:flex;gap:10px;align-items:center;padding:8px 10px;border:1px solid #eef1f5;border-radius:8px}
.cel-text{display:grid;flex:1;min-width:0;overflow-wrap:anywhere}
.cel-text small{color:#5f6d82}
.cel-uses{color:#33415a!important}
.cel-actions{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.cel-icon{min-width:36px;min-height:36px}
.cel-edit,.cel-add{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;width:100%}
.cel-field{display:grid;gap:4px;flex:1 1 200px;font-size:12px;font-weight:600;color:#33415a}
.cel-field .text-input{padding:9px 10px}
.cel-chips{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:6px}
.cel-chip{display:grid;padding:6px 10px;border-radius:8px;background:#f6f8fb}
.cel-chip strong{font-size:13px;font-weight:600}
.cel-chip small{font-size:12px;color:#5f6d82}
@media (pointer: coarse){.cel-icon{min-width:44px;min-height:44px}}
</style>
