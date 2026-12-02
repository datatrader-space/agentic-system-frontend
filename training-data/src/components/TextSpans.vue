<script setup>
// Things marked in a text (Find things in text; backend labels.item_document ``entities``): select words with the
// mouse or by touch, choose the class, press Mark. Offsets are characters of the text; two marked things never overlap
// (allKinds.addSpan says why one cannot be marked). The keyboard alternative types the start and end characters.
import { computed, ref } from 'vue';
import { Highlighter, Trash2 } from 'lucide-vue-next';
import UiButton from './UiButton.vue';
import { addSpan, spanPieces } from '../allKinds.js';
const props = defineProps({ text: String, modelValue: Array, classes: Array, readonly: Boolean });
const emit = defineEmits(['update:modelValue']);
const box = ref(null); const label = ref(''); const error = ref(''); const chosen = ref(null);
const typedStart = ref(''); const typedEnd = ref('');
const pieces = computed(() => spanPieces(props.text || '', props.modelValue || []));
const colour = name => props.classes?.find(c => c.name === name)?.color || '#2563eb';
// The selection inside the text, as character offsets: the length of the text before each end of it.
function offsetOf(node, offset) {
  const range = document.createRange(); range.setStart(box.value, 0); range.setEnd(node, offset);
  return range.toString().length;
}
function readSelection() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !box.value?.contains(sel.anchorNode) || !box.value.contains(sel.focusNode)) { chosen.value = null; return; }
  chosen.value = { start: offsetOf(sel.anchorNode, sel.anchorOffset), end: offsetOf(sel.focusNode, sel.focusOffset) };
  error.value = '';
}
function mark(start, end) {
  const made = addSpan(props.modelValue || [], props.text || '', start, end, label.value);
  if (made.error) { error.value = made.error; return false; }
  emit('update:modelValue', made.spans); error.value = ''; chosen.value = null; window.getSelection()?.removeAllRanges();
  return true;
}
function markChosen() { if (!chosen.value) { error.value = 'Select the words to mark in the text first.'; return; } mark(chosen.value.start, chosen.value.end); }
function markTyped() {
  const a = Number(typedStart.value); const b = Number(typedEnd.value);
  if (!Number.isInteger(a) || !Number.isInteger(b)) { error.value = 'Type the first and the last character as whole numbers.'; return; }
  if (mark(a, b)) { typedStart.value = ''; typedEnd.value = ''; }
}
function remove(span) { emit('update:modelValue', (props.modelValue || []).filter(s => s !== span)); }
</script>
<template>
  <section class="text-spans" aria-label="Things marked in the text">
    <div ref="box" class="span-text" @mouseup="readSelection" @touchend="readSelection" @keyup="readSelection"><template v-for="(p, i) in pieces" :key="i"><mark v-if="p.span" :data-label="p.span.label" :style="{ '--c': colour(p.span.label) }">{{ p.text }}</mark><template v-else>{{ p.text }}</template></template></div>
    <div v-if="!readonly" class="mark-row">
      <label class="field-label">Class<select v-model="label" class="text-input"><option value="">Choose a class</option><option v-for="c in classes" :key="c.name" :value="c.name">{{ c.name }}</option></select></label>
      <UiButton variant="primary" @click="markChosen"><Highlighter :size="15" aria-hidden="true" /> Mark {{ chosen ? `“${(text || '').slice(Math.min(chosen.start, chosen.end), Math.max(chosen.start, chosen.end)).slice(0, 30)}”` : 'the selection' }}</UiButton>
    </div>
    <details v-if="!readonly" class="typed"><summary>Mark by character numbers</summary>
      <div class="mark-row"><label class="field-label">From character<input v-model="typedStart" class="text-input" type="number" min="0" inputmode="numeric"></label><label class="field-label">To character (not included)<input v-model="typedEnd" class="text-input" type="number" min="1" inputmode="numeric"></label><UiButton @click="markTyped">Mark</UiButton></div>
      <p class="field-help">The text has {{ (text || '').length }} characters; the first is 0.</p></details>
    <p v-if="!classes?.length" class="field-help">The project has no classes yet: add them on the Classes &amp; tags page.</p>
    <p v-if="error" class="field-error" role="alert">{{ error }}</p>
    <ul v-if="modelValue?.length" class="span-list" aria-label="Marked">
      <li v-for="s in modelValue" :key="`${s.start}-${s.end}`"><i :style="{ background: colour(s.label) }" aria-hidden="true" /><strong>{{ s.label }}</strong><span>“{{ (text || '').slice(s.start, s.end) }}”</span><small>{{ s.start }} to {{ s.end }}</small>
        <button v-if="!readonly" type="button" class="icon-button" :aria-label="`Remove ${s.label} “${(text || '').slice(s.start, s.end)}”`" @click="remove(s)"><Trash2 :size="15" aria-hidden="true" /></button></li>
    </ul>
    <p v-else class="field-help">Nothing is marked yet. Select a name, a place or an amount in the text, choose its class and press Mark.</p>
  </section>
</template>
<style scoped>
.text-spans{display:grid;gap:10px}
.span-text{white-space:pre-wrap;overflow-wrap:anywhere;font-size:15px;line-height:1.9;padding:14px;border:1px solid var(--border);border-radius:10px;background:#fff;max-height:50vh;overflow:auto}
mark{background:color-mix(in srgb,var(--c) 18%,#fff);border-bottom:2px solid var(--c);border-radius:3px;padding:1px 0;color:inherit}
mark::after{content:attr(data-label);font-size:10px;font-weight:600;color:var(--c);margin-left:3px;vertical-align:super}
.mark-row{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end}.mark-row .field-label{margin:0;flex:1 1 160px}.button{min-height:44px}
.typed summary{cursor:pointer;min-height:44px;display:flex;align-items:center;font-size:13px}
.span-list{list-style:none;padding:0;margin:0}.span-list li{display:flex;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid var(--border);font-size:13px;min-width:0}
.span-list i{width:10px;height:10px;border-radius:3px;flex-shrink:0}.span-list span{flex:1;min-width:0;overflow-wrap:anywhere}.span-list small{color:var(--muted);font-variant-numeric:tabular-nums}
.span-list .icon-button{width:44px;height:44px}.field-help{font-size:13px;color:#475569}
</style>
