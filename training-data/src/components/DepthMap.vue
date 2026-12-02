<script setup>
// A depth model's answer (ml/hf_serve depth_map: a 16-bit greyscale PNG as base64 with its min and max) shown as a
// colour map beside the photo, with a legend of its two ends; hovering or focusing a point says its value.
import { onBeforeUnmount, ref, watch } from 'vue';
import { depthColour, DEPTH_GRADIENT, depthValue } from '../api/taskTry.js';
const props = defineProps({ depth: Object, photoUrl: String });
const coloured = ref(''); const grey = ref(null); const at = ref(null); let run = 0;
watch(() => props.depth?.png, async png => {
  const mine = ++run; coloured.value = ''; grey.value = null;
  if (!png) return;
  const image = new Image();
  image.onload = () => {
    if (mine !== run) return;
    const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true }); context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    grey.value = { data: new Uint8ClampedArray(pixels.data), width: canvas.width, height: canvas.height };
    for (let i = 0; i < pixels.data.length; i += 4) {
      const [r, g, b] = depthColour(pixels.data[i] / 255);
      pixels.data[i] = r; pixels.data[i + 1] = g; pixels.data[i + 2] = b; pixels.data[i + 3] = 255;
    }
    context.putImageData(pixels, 0, 0); coloured.value = canvas.toDataURL('image/png');
  };
  image.src = png;
}, { immediate: true });
onBeforeUnmount(() => { run += 1; });
function point(event) {
  const g = grey.value; if (!g) return;
  const rect = event.currentTarget.getBoundingClientRect();
  const x = Math.floor(((event.clientX - rect.left) / rect.width) * g.width); const y = Math.floor(((event.clientY - rect.top) / rect.height) * g.height);
  if (x < 0 || y < 0 || x >= g.width || y >= g.height) { at.value = null; return; }
  at.value = { x, y, value: depthValue(g.data[(y * g.width + x) * 4], props.depth) };
}
const fmt = v => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toPrecision(3));
</script>
<template>
  <figure class="depth-map">
    <div class="pair">
      <img v-if="photoUrl" :src="photoUrl" alt="The photo you chose" :width="depth.width || undefined" :height="depth.height || undefined">
      <img v-if="coloured" :src="coloured" :alt="`Its depth map, ${depth.width} × ${depth.height}: yellow is the lowest value, purple the highest`" :width="depth.width || undefined" :height="depth.height || undefined" @pointermove="point" @pointerleave="at = null">
      <p v-else role="status">Drawing the depth map…</p>
    </div>
    <figcaption>
      <div class="legend" aria-hidden="true"><span class="ramp" :style="{ background: DEPTH_GRADIENT }" /></div>
      <div class="ends"><span>{{ fmt(depth.min) }}</span><span>{{ fmt(depth.max) }}</span></div>
      <p class="muted">The model’s own units, from {{ fmt(depth.min) }} to {{ fmt(depth.max) }}; for most depth models they are relative, not metres.<span v-if="at" aria-live="polite"> At {{ at.x }}, {{ at.y }}: {{ fmt(at.value) }}.</span></p>
      <a class="button" :href="depth.png" download="depth.png">Download the 16-bit depth map</a>
    </figcaption>
  </figure>
</template>
<style scoped>
.depth-map{margin:0;display:grid;gap:10px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}.pair img{width:100%;height:auto;border-radius:8px;display:block}
.legend .ramp{display:block;height:10px;border-radius:5px}.ends{display:flex;justify-content:space-between;font-size:12px;font-variant-numeric:tabular-nums;color:#334155}
.muted{font-size:12px;color:#475569}.button{min-height:44px;justify-self:start}
@media(max-width:600px){.pair{grid-template-columns:1fr}}
</style>
