<script setup>
// The moments of a video clip on a timeline (Action recognition; backend labels.item_document ``segments``): each a
// start, an end (seconds of the clip) and an action, one of the project's classes. A moment is marked from the player's
// time ("Start here", "End here") or typed; the timeline shows them all and a click on one seeks the player there.
import { computed, ref } from 'vue';
import { Plus, Trash2, Flag, FlagOff } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import { clock, seconds, sortedSegments } from '../allKinds.js';
const props = defineProps({ modelValue: Array, duration: Number, time: Number, classes: Array, readonly: Boolean });
const emit = defineEmits(['update:modelValue', 'seek']);
const list = computed(() => props.modelValue || []);
const span = computed(() => Math.max(props.duration || 0, ...list.value.map(s => Number(s.end) || 0), 0.001));
const colour = name => props.classes?.find(c => c.name === name)?.color || '#2563eb';
const pending = ref(null);   // a start marked, waiting for its end
const action = ref('');
const error = ref('');
function set(next) { emit('update:modelValue', sortedSegments(next)); }
function startHere() { error.value = ''; pending.value = seconds(props.time || 0); }
function endHere() {
  error.value = '';
  const end = seconds(props.time || 0);
  if (pending.value === null) { error.value = 'Mark where the moment starts first.'; return; }
  if (end <= pending.value) { error.value = `The end (${clock(end)}) comes after the start (${clock(pending.value)}): play on, then press End here.`; return; }
  if (!action.value) { error.value = 'Choose the action of this moment.'; return; }
  set([...list.value, { start: pending.value, end, label: action.value }]); pending.value = null;
}
function change(index, key, value) {
  const next = list.value.map((s, i) => (i === index ? { ...s, [key]: key === 'label' ? value : seconds(value) } : s));
  emit('update:modelValue', next);
}
function remove(index) { set(list.value.filter((_, i) => i !== index)); }
function addTyped() { set([...list.value, { start: seconds(props.time || 0), end: seconds(Math.min(span.value, (props.time || 0) + 1)), label: action.value || props.classes?.[0]?.name || '' }]); }
const at = value => `${Math.min(100, (Number(value) || 0) / span.value * 100)}%`;
</script>
<template>
  <section class="timeline" aria-label="Moments of the clip">
    <div class="track" role="group" :aria-label="`Timeline, ${clock(duration || 0)} long`">
      <button v-for="(s, i) in list" :key="i" type="button" class="segment" :style="{ left: at(s.start), width: `calc(${at(s.end)} - ${at(s.start)})`, background: colour(s.label) }"
        :aria-label="`${s.label || 'No action'} from ${clock(s.start)} to ${clock(s.end)}: play from here`" @click="emit('seek', s.start)"><span>{{ s.label }}</span></button>
      <i v-if="pending !== null" class="pending" :style="{ left: at(pending) }" aria-hidden="true" />
      <i class="playhead" :style="{ left: at(time) }" aria-hidden="true" />
    </div>
    <div class="scale" aria-hidden="true"><span>0:00.0</span><span>{{ clock(duration || 0) }}</span></div>
    <div v-if="!readonly" class="mark-row">
      <label class="field-label">Action<select v-model="action" class="text-input"><option value="">Choose the action</option><option v-for="c in classes" :key="c.name" :value="c.name">{{ c.name }}</option></select></label>
      <UiButton @click="startHere"><Flag :size="15" aria-hidden="true" /> Start here ({{ clock(time) }})</UiButton>
      <UiButton variant="primary" :disabled="pending === null" @click="endHere"><FlagOff :size="15" aria-hidden="true" /> End here</UiButton>
    </div>
    <p v-if="pending !== null" class="field-help" role="status">Started at {{ clock(pending) }}. Play to where it ends, then press End here.</p>
    <p v-if="!classes?.length" class="field-help">The project has no actions yet: add them on the Classes &amp; tags page.</p>
    <p v-if="error" class="field-error" role="alert">{{ error }}</p>
    <table v-if="list.length" class="moments">
      <caption>{{ list.length }} moment{{ list.length === 1 ? '' : 's' }}</caption>
      <thead><tr><th scope="col">Start (s)</th><th scope="col">End (s)</th><th scope="col">Action</th><th scope="col"><span class="sr-only">Remove</span></th></tr></thead>
      <tbody><tr v-for="(s, i) in list" :key="i">
        <td><input class="text-input" type="number" min="0" step="0.1" inputmode="decimal" :value="s.start" :disabled="readonly" :aria-label="`Start of moment ${i + 1}, seconds`" @change="change(i, 'start', $event.target.value)"></td>
        <td><input class="text-input" type="number" min="0" step="0.1" inputmode="decimal" :value="s.end" :disabled="readonly" :aria-label="`End of moment ${i + 1}, seconds`" @change="change(i, 'end', $event.target.value)"></td>
        <td><select class="text-input" :value="s.label" :disabled="readonly" :aria-label="`Action of moment ${i + 1}`" @change="change(i, 'label', $event.target.value)"><option value="">Choose</option><option v-for="c in classes" :key="c.name" :value="c.name">{{ c.name }}</option></select></td>
        <td><button v-if="!readonly" type="button" class="icon-button" :aria-label="`Remove moment ${i + 1}`" @click="remove(i)"><Trash2 :size="15" aria-hidden="true" /></button></td>
      </tr></tbody>
    </table>
    <p v-else class="field-help">No moment is marked yet. Play the clip, press Start here where the action begins and End here where it ends.</p>
    <UiButton v-if="!readonly" class="typed" @click="addTyped"><Plus :size="15" aria-hidden="true" /> Add a moment by typing its times</UiButton>
  </section>
</template>
<style scoped>
.timeline{display:grid;gap:10px}.track{position:relative;height:44px;background:#f1f5f9;border:1px solid var(--border);border-radius:8px;overflow:hidden}
.segment{position:absolute;top:6px;bottom:6px;border:0;border-radius:5px;color:#fff;font-size:11px;padding:0 6px;min-width:6px;cursor:pointer;overflow:hidden;text-align:left;opacity:.9}
.segment span{white-space:nowrap;text-shadow:0 1px 2px #0006}.segment:focus-visible{outline:3px solid var(--aadml-outline);outline-offset:1px}
.playhead{position:absolute;top:0;bottom:0;width:2px;background:#0f172a;pointer-events:none}.pending{position:absolute;top:0;bottom:0;width:2px;background:#dc2626;pointer-events:none}
.scale{display:flex;justify-content:space-between;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}
.mark-row{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end}.mark-row .field-label{margin:0;flex:1 1 180px}.button{min-height:44px}
.moments{width:100%;border-collapse:collapse;font-size:13px;table-layout:fixed}.moments th:nth-child(1),.moments th:nth-child(2){width:24%}.moments th:nth-child(4){width:52px}.moments .text-input{width:100%;box-sizing:border-box}.moments caption{text-align:left;font-weight:600;margin-bottom:6px}
.moments th{text-align:left;font-weight:500;color:var(--muted);padding:4px}.moments td{padding:4px}.moments .text-input{padding:10px;min-height:44px}
.moments .icon-button{width:44px;height:44px}.typed{justify-self:start}
.field-help{font-size:13px;color:#475569}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
@media(max-width:600px){.moments thead{display:none}.moments tr{display:grid;grid-template-columns:1fr 1fr 44px;gap:4px;border-bottom:1px solid var(--border);padding:6px 0}.moments td:nth-child(3){grid-column:1/3}}
</style>
