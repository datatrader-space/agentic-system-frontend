<script setup>
// Draw boxes on a still picture and name each (ADM-843: a paused frame of a live camera; shared since ADM-1517 with the
// Workflow Builder's Run panel, "Find objects like this" on a paused test frame). Boxes are fractions of the
// picture, [x1, y1, x2, y2], as the server takes them; drag on the picture to draw one, then name it below. A box can
// be removed; at most `max`. Keyboard: each box's name field and Remove button are in order after the picture.
import { computed, ref, useId } from 'vue';
import { X } from 'lucide-vue-next';

const props = defineProps({
  src: { type: String, required: true },
  alt: { type: String, default: 'The paused frame' },
  modelValue: { type: Array, default: () => [] },
  max: { type: Number, default: 10 },
  names: { type: Array, default: () => [] },          // names offered (the project's classes), any name may be typed
});
const emit = defineEmits(['update:modelValue']);

const stage = ref(null);
const listId = `bd-names-${useId()}`;               // one list of names per drawer on the page
const drawing = ref(null);                              // { x1, y1, x2, y2 } while the pointer is down
const MIN = 0.01;
const boxes = computed(() => props.modelValue);
const full = computed(() => boxes.value.length >= props.max);

function at(event) {
  const rect = stage.value.getBoundingClientRect();
  const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
  return { x, y };
}
function down(event) {
  if (full.value || event.button !== 0) return;
  const { x, y } = at(event);
  drawing.value = { x1: x, y1: y, x2: x, y2: y };
  stage.value.setPointerCapture?.(event.pointerId);
}
function move(event) {
  if (!drawing.value) return;
  const { x, y } = at(event);
  drawing.value = { ...drawing.value, x2: x, y2: y };
}
function up() {
  const d = drawing.value;
  drawing.value = null;
  if (!d) return;
  const box = [Math.min(d.x1, d.x2), Math.min(d.y1, d.y2), Math.max(d.x1, d.x2), Math.max(d.y1, d.y2)];
  if (box[2] - box[0] < MIN || box[3] - box[1] < MIN) return;
  emit('update:modelValue', [...boxes.value, { box: box.map(v => Math.round(v * 10000) / 10000), name: boxes.value.at(-1)?.name || '' }]);
}
function rename(index, name) {
  emit('update:modelValue', boxes.value.map((b, i) => (i === index ? { ...b, name } : b)));
}
function remove(index) {
  emit('update:modelValue', boxes.value.filter((_b, i) => i !== index));
}
const style = b => ({ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${(b[2] - b[0]) * 100}%`, height: `${(b[3] - b[1]) * 100}%` });
const live = computed(() => (drawing.value ? [Math.min(drawing.value.x1, drawing.value.x2), Math.min(drawing.value.y1, drawing.value.y2),
  Math.max(drawing.value.x1, drawing.value.x2), Math.max(drawing.value.y1, drawing.value.y2)] : null));
</script>

<template>
  <div class="bd">
    <div ref="stage" class="bd-stage" :class="{ full }" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="drawing = null">
      <img :src="src" :alt="alt" class="bd-img" draggable="false">
      <span v-for="(b, i) in boxes" :key="i" class="bd-box" :style="style(b.box)"><span class="bd-tag">{{ i + 1 }}. {{ b.name || 'name it' }}</span></span>
      <span v-if="live" class="bd-box bd-drawing" :style="style(live)"></span>
    </div>
    <p class="bd-help">{{ full ? `At most ${max} boxes.` : 'Drag on the picture around each object, then name it.' }}</p>
    <ol v-if="boxes.length" class="bd-list">
      <li v-for="(b, i) in boxes" :key="i">
        <label>Box {{ i + 1 }}
          <input class="text-input" :value="b.name" maxlength="40" required :list="listId" name="box-name" autocomplete="off" placeholder="forklift…" @input="rename(i, $event.target.value)">
        </label>
        <button type="button" class="bd-remove" :aria-label="`Remove box ${i + 1}`" @click="remove(i)"><X :size="14" aria-hidden="true"/></button>
      </li>
    </ol>
    <datalist :id="listId"><option v-for="n in names" :key="n" :value="n"></option></datalist>
  </div>
</template>

<style scoped>
.bd{display:grid;gap:8px}
.bd-stage{position:relative;cursor:crosshair;touch-action:none;user-select:none;border-radius:8px;overflow:hidden;background:#0d1320}
.bd-stage.full{cursor:default}
.bd-img{display:block;width:100%;height:auto;pointer-events:none}
.bd-box{position:absolute;border:2px solid #22d3ee;box-shadow:0 0 0 1px #0d1320aa}
.bd-drawing{border-style:dashed}
.bd-tag{position:absolute;left:-2px;top:-20px;padding:1px 6px;background:#22d3ee;color:#0d1320;font-size:12px;font-weight:600;white-space:nowrap;border-radius:4px 4px 0 0}
.bd-help{margin:0;font-size:13px;color:var(--muted,#5b6475)}
.bd-list{margin:0;padding:0;list-style:none;display:grid;gap:6px}
.bd-list li{display:flex;align-items:end;gap:8px}
.bd-list label{display:grid;gap:2px;font-size:13px;flex:1}
.bd-list input{min-height:36px;padding:4px 8px;border:1px solid var(--border,#d6dbe4);border-radius:6px;font:inherit;background:var(--surface,#fff);color:inherit}
.bd-list input:focus-visible{outline:2px solid #17243b;outline-offset:1px}
.bd-remove{min-width:36px;min-height:36px;border:1px solid var(--border,#d6dbe4);border-radius:6px;background:transparent;cursor:pointer}
.bd-remove:focus-visible{outline:2px solid #17243b;outline-offset:2px}
</style>
