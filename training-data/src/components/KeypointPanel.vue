<script setup>
// The named points of the selected box (Keypoint detection; COCO x, y, v): its class names them and how they join.
// Choose a point, then click the photo where it is; drag a placed point to move it (Select tool). Each point is seen,
// hidden behind something (its place guessed), or not marked.
import { computed } from 'vue';
import { Crosshair } from 'lucide-vue-next';
import { VISIBILITY } from '../allKinds.js';
const props = defineProps({ shape: Object, names: Array, placing: Number, readonly: Boolean });
const emit = defineEmits(['place', 'visibility']);
const points = computed(() => props.shape?.keypoints || []);
const marked = computed(() => points.value.filter(p => p[2] > 0).length);
</script>
<template>
  <section class="keypoints" aria-labelledby="kp-heading">
    <h4 id="kp-heading">Points of {{ shape.kind }} <small>{{ marked }} of {{ names.length }} marked</small></h4>
    <p v-if="placing !== null && placing !== undefined" class="placing" role="status">Click the photo where “{{ names[placing] }}” is. Esc stops.</p>
    <p v-else class="field-help">Choose a point, then click the photo where it is. With Select, drag a point to move it.</p>
    <ol class="kp-list">
      <li v-for="(name, i) in names" :key="name" :class="{ active: placing === i }">
        <button type="button" class="kp-place" :aria-pressed="placing === i" :disabled="readonly" :aria-label="`Place ${name}`" @click="emit('place', i)"><Crosshair :size="14" aria-hidden="true" /><span>{{ i + 1 }}. {{ name }}</span></button>
        <select class="text-input" :value="points[i]?.[2] ?? 0" :disabled="readonly || !(points[i]?.[2] > 0)" :aria-label="`${name}: seen, hidden or not marked`" @change="emit('visibility', i, Number($event.target.value))"><option v-for="v in VISIBILITY" :key="v.value" :value="v.value">{{ v.label }}</option></select>
      </li>
    </ol>
  </section>
</template>
<style scoped>
.keypoints{display:grid;gap:8px;margin:14px 0;padding:12px;border:1px solid var(--border);border-radius:12px;background:#fff}
.keypoints h4{font-size:13px;margin:0;display:flex;justify-content:space-between;gap:8px}.keypoints h4 small{color:var(--muted);font-weight:400}
.placing{font-size:12px;color:var(--aadml-primary);font-weight:600}.field-help{font-size:12px;color:#475569}
.kp-list{list-style:none;margin:0;padding:0;display:grid;gap:4px;max-height:42vh;overflow:auto}
.kp-list li{display:grid;grid-template-columns:minmax(0,1fr) 112px;gap:6px;align-items:center}
.kp-place{display:flex;align-items:center;gap:6px;min-height:44px;padding:0 8px;border:1px solid transparent;border-radius:8px;background:none;text-align:left;font-size:12px;cursor:pointer;min-width:0}
.kp-place span{overflow-wrap:anywhere;line-height:1.3;padding:4px 0}.kp-place[aria-pressed=true]{background:var(--aadml-tint);border-color:var(--aadml-focus)}
.kp-list .text-input{padding:6px;min-height:44px;font-size:12px}
</style>
