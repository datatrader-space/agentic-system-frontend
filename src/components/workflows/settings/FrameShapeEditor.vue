<!--
  Draw a zone or a line on a camera's picture (ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §3.4, §10.2): one shared
  editor for the In zone and Time in zone steps (a zone: { name, points, anchor }, 3 to 50 points) and the Line counter
  step (a line: { name, points }, 2 points), and Speed and direction's road area (a road: { name, points }, exactly 4
  points: 1 and 2 across the road, 3 and 4 further along it; ADM-1490 four-point calibration, its width and length in
  metres are the step's own fields). Points are FRACTIONS of the frame, as a camera's saved zones are, so the
  picture only helps to place them: the step never depends on it.

  The picture is a still of one of the workspace's cameras (its newest frame), or a test photo chosen here (shown from
  this computer only, never uploaded), or the frame a host gives (`still`: the Run panel's paused test frame, ADM-1517). "Use a saved zone" copies the points of a zone or line saved on the chosen
  camera's Zones tab in Training Data.

  Mouse or touch: click the picture to add a point, drag a point to move it. Keyboard: every point is a button; the
  arrow keys move it by 1 % of the frame (Shift: 10 %), Delete or Backspace removes it; "Add a point in the middle" adds
  one without a pointer. The list under the picture shows every point as percentages, each editable and removable.

  Emits `update:modelValue` with the whole shape; it never writes on its own.
-->
<template>
  <div class="fse">
    <div class="fse-row">
      <div class="fse-field fse-grow">
        <label class="fse-label" :for="`${idBase}-name`">{{ kind === 'line' ? 'Line name' : kind === 'road' ? 'Road area name' : 'Zone name' }}</label>
        <input
          :id="`${idBase}-name`" class="fse-in" type="text" :maxlength="SHAPE_NAME_MAX" autocomplete="off" :disabled="disabled"
          :placeholder="kind === 'line' ? 'Door' : kind === 'road' ? 'Road' : 'Loading bay'" :value="shape.name" @input="emitShape({ name: $event.target.value })"
        >
      </div>
      <div v-if="kind === 'zone'" class="fse-field">
        <label class="fse-label" :for="`${idBase}-anchor`">An object is inside when</label>
        <select :id="`${idBase}-anchor`" class="fse-in" :value="shape.anchor" :disabled="disabled" @change="emitShape({ anchor: $event.target.value })">
          <option value="bottom">Where it stands is inside (bottom middle)</option>
          <option value="center">Its middle is inside</option>
        </select>
      </div>
    </div>

    <p v-if="foreign" class="fse-msg" role="status">{{ OTHER_WORKSPACE_TEXT }}</p>
    <div class="fse-row">
      <div class="fse-field fse-grow">
        <label class="fse-label" :for="`${idBase}-camera`">Draw on</label>
        <select :id="`${idBase}-camera`" class="fse-in" :value="cameraId" :disabled="disabled" @change="pickCamera($event.target.value)">
          <option value="">{{ photoUrl ? 'Your test photo' : still ? stillLabel : 'No picture' }}</option>
          <option v-for="c in cameras" :key="c.id" :value="String(c.id)">A still of {{ c.name }}</option>
        </select>
      </div>
      <div class="fse-field">
        <span class="fse-label" aria-hidden="true">&nbsp;</span>
        <label class="fse-btn" :class="{ 'is-off': disabled }">
          <Icon icon="lucide:image-up" aria-hidden="true" />Use a test photo
          <input class="fse-file" type="file" accept="image/jpeg,image/png,image/webp" :disabled="disabled" @change="pickPhoto($event)">
        </label>
      </div>
    </div>
    <p v-if="camerasList.loading" class="fse-help" role="status">Loading the workspace's cameras…</p>
    <p v-else-if="camerasList.error" class="fse-msg fse-msg--err" role="alert">
      {{ camerasList.error }} <button type="button" class="fse-link" @click="loadCameras({ force: true })">Try again</button>
    </p>
    <p v-if="photoError" class="fse-msg fse-msg--err" role="alert">{{ photoError }}</p>

    <div v-if="cameraId" class="fse-row fse-saved">
      <template v-if="saved.length">
        <div class="fse-field fse-grow">
          <label class="fse-label" :for="`${idBase}-saved`">{{ kind === 'line' ? 'Use a saved line of this camera' : 'Use a saved zone of this camera' }}</label>
          <select :id="`${idBase}-saved`" v-model="savedPick" class="fse-in" :disabled="disabled">
            <option value="">Choose…</option>
            <option v-for="z in saved" :key="z.id" :value="String(z.id)">{{ z.name }} ({{ z.points.length }} points)</option>
          </select>
        </div>
        <div class="fse-field">
          <span class="fse-label" aria-hidden="true">&nbsp;</span>
          <button type="button" class="fse-btn" :disabled="disabled || !savedPick" @click="useSaved">Copy its points</button>
        </div>
      </template>
      <p v-else-if="zonesList.loading" class="fse-help" role="status">Loading this camera's saved {{ kind === 'line' ? 'lines' : 'zones' }}…</p>
      <p v-else-if="zonesList.error" class="fse-msg fse-msg--err" role="alert">{{ zonesList.error }}</p>
      <p v-else-if="zonesList.items" class="fse-help">This camera has no saved {{ kind === 'line' ? 'line' : 'zone' }}. Draw one here, or on the camera's Zones tab in Training Data.</p>
    </div>

    <div
      ref="board" class="fse-board" :class="{ 'is-full': !left, 'is-off': disabled }" :style="boardStyle"
      @click="addAt" @pointermove="dragTo" @pointerup="endDrag" @pointercancel="endDrag"
    >
      <img v-if="picture && !broken" :src="picture" alt="" referrerpolicy="no-referrer" draggable="false" @load="measure" @error="broken = true">
      <span v-else class="fse-none">
        <Icon icon="lucide:image" aria-hidden="true" />
        <small>{{ broken ? 'The picture could not be shown. Choose another one, or place the points without it.' : 'Choose a camera or a test photo to draw on. You can also place the points without a picture.' }}</small>
      </span>
      <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
        <polyline v-if="kind === 'line' || points.length < 3" :points="zoneSvgPoints(points)" class="fse-shape" :class="{ 'is-line': kind === 'line' }" />
        <polygon v-else :points="zoneSvgPoints(points)" class="fse-shape" />
        <!-- A line's in side (ADM-843): an arrow across its middle, pointing to where crossing counts as "in". -->
        <line v-if="inSide" :x1="inSide.from[0] * 1000" :y1="inSide.from[1] * 1000" :x2="inSide.to[0] * 1000" :y2="inSide.to[1] * 1000" class="fse-in-arrow" />
        <polygon v-if="inSide" :points="inSide.head" class="fse-in-head" />
      </svg>
      <span v-if="inSide" class="fse-side fse-side-in" data-test="fse-in-label" :style="{ left: `${inSide.inAt[0] * 100}%`, top: `${inSide.inAt[1] * 100}%` }">IN</span>
      <span v-if="inSide" class="fse-side fse-side-out" data-test="fse-out-label" :style="{ left: `${inSide.outAt[0] * 100}%`, top: `${inSide.outAt[1] * 100}%` }">OUT</span>
      <!-- A road area's two measured sides: corner 1 to 2 is its width, corner 2 to 3 its length. -->
      <span
        v-for="e in roadEdges" :key="e.id" class="fse-side fse-side-road" :data-test="`fse-road-${e.id}`"
        :style="{ left: `${e.at[0] * 100}%`, top: `${e.at[1] * 100}%` }"
      >{{ e.text }}</span>
      <button
        v-for="(p, i) in points" :key="i" ref="handles" type="button" class="fse-point" :class="{ 'is-on': active === i }"
        :style="{ left: `${p[0] * 100}%`, top: `${p[1] * 100}%` }" :disabled="disabled"
        :aria-label="`Point ${i + 1}: ${pointText(p)}. Arrow keys move it, Delete removes it.`"
        @click.stop @focus="active = i" @keydown="pointKey($event, i)" @pointerdown.stop="startDrag($event, i)"
      >{{ i + 1 }}</button>
    </div>
    <p class="fse-help">{{ hint }}</p>

    <div class="fse-row">
      <button type="button" class="fse-btn" :disabled="disabled || !left" @click="addMiddle"><Icon icon="lucide:circle-plus" aria-hidden="true" />Add a point in the middle</button>
      <button v-if="kind === 'line'" type="button" class="fse-btn" :disabled="disabled || points.length !== 2" data-test="fse-swap" @click="emitShape({ points: [points[1], points[0]] })"><Icon icon="lucide:arrow-up-down" aria-hidden="true" />Swap in and out</button>
      <button type="button" class="fse-btn" :disabled="disabled || !points.length" @click="emitShape({ points: [] })"><Icon icon="lucide:eraser" aria-hidden="true" />Clear the points</button>
    </div>

    <ol v-if="points.length" class="fse-list" :aria-label="kind === 'line' ? 'The line\'s points' : kind === 'road' ? 'The road area\'s corners' : 'The zone\'s points'">
      <li v-for="(p, i) in points" :key="i" class="fse-item">
        <span class="fse-num">{{ kind === 'road' ? `Corner ${i + 1}` : `Point ${i + 1}` }}</span>
        <label class="fse-coord">x
          <input
            class="fse-in fse-pct" type="number" min="0" max="100" step="0.1" :value="pct(p[0])" :disabled="disabled"
            :aria-label="`Point ${i + 1} across, percent of the frame`" @change="setCoord(i, 0, $event.target.value)"
          >%</label>
        <label class="fse-coord">y
          <input
            class="fse-in fse-pct" type="number" min="0" max="100" step="0.1" :value="pct(p[1])" :disabled="disabled"
            :aria-label="`Point ${i + 1} down, percent of the frame`" @change="setCoord(i, 1, $event.target.value)"
          >%</label>
        <button type="button" class="fse-icon" :disabled="disabled" :aria-label="`Remove point ${i + 1}`" @click="remove(i)">
          <Icon icon="lucide:trash-2" aria-hidden="true" />
        </button>
      </li>
    </ol>
    <p v-if="problem" class="fse-msg" role="status">{{ problem }}</p>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Icon } from '@iconify/vue'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)
import {
  SHAPE_NAME_MAX, addPoint, arrowNudge, cleanPoints, movePoint, nudgePoint, pointText, pointsLeft, removePoint, zonePoint,
  zoneProblems, zoneSvgPoints,
} from '@/utils/frameShapes'
import {
  OTHER_WORKSPACE_TEXT, camerasState, loadCameras, loadZones, otherWorkspace, ownCameras, savedShapes, zonesState,
} from './cameraLists'

const props = defineProps({
  kind: { type: String, default: 'zone', validator: (v) => ['zone', 'line', 'road'].includes(v) },
  modelValue: { type: Object, default: null },
  idBase: { type: String, required: true },
  // The workflow's own workspace (meta.workspace): another workspace's cameras are never offered.
  workspace: { type: [Number, String, Object], default: null },
  disabled: { type: Boolean, default: false },
  // A picture the host gives to draw on (an object URL), and its name in the "Draw on" list.
  still: { type: String, default: '' },
  stillLabel: { type: String, default: 'The paused test frame' },
})
const emit = defineEmits(['update:modelValue'])

// The test photo the builder takes (the same as a run's image input: JPEG, PNG or WebP up to 15 MB).
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const PHOTO_MAX_BYTES = 15 * 1024 * 1024

const shape = computed(() => {
  const v = props.modelValue && typeof props.modelValue === 'object' ? props.modelValue : {}
  const out = { name: typeof v.name === 'string' ? v.name : '', points: cleanPoints(v.points) }
  if (props.kind === 'zone') out.anchor = v.anchor === 'center' ? 'center' : 'bottom'
  return out
})
const points = computed(() => shape.value.points)
// The in side of a line (the server's rule, camera_core.side_of): crossing onto the RIGHT-hand side walking from point
// 1 to point 2 on the picture (y grows downwards) counts as in. The arrow from the middle points that way (-dy, dx).
const inSide = computed(() => {
  if (props.kind !== 'line' || points.value.length !== 2) return null
  const [[ax, ay], [bx, by]] = points.value
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy)
  if (!len) return null
  const nx = -dy / len, ny = dx / len, mx = (ax + bx) / 2, my = (ay + by) / 2, arm = 0.08
  const clamp = v => Math.min(0.97, Math.max(0.03, v))
  const to = [mx + nx * arm, my + ny * arm]
  const head = [[to[0] + nx * 0.025, to[1] + ny * 0.025], [to[0] - ny * 0.02, to[1] + nx * 0.02], [to[0] + ny * 0.02, to[1] - nx * 0.02]]
  return { from: [mx - nx * arm, my - ny * arm], to, head: head.map(([x, y]) => `${x * 1000},${y * 1000}`).join(' '),
    inAt: [clamp(mx + nx * arm * 1.7), clamp(my + ny * arm * 1.7)], outAt: [clamp(mx - nx * arm * 1.7), clamp(my - ny * arm * 1.7)] }
})
const left = computed(() => pointsLeft(props.kind, points.value))
const problem = computed(() => zoneProblems({ name: shape.value.name || 'named', kind: props.kind, points: points.value }).points || '')
// A road area's measured sides, labelled at their middles: corner 1 to 2 (across, its width), 2 to 3 (along, its length).
const roadEdges = computed(() => {
  if (props.kind !== 'road') return []
  const p = points.value
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const out = []
  if (p.length >= 2) out.push({ id: 'width', text: 'width', at: mid(p[0], p[1]) })
  if (p.length >= 3) out.push({ id: 'length', text: 'length', at: mid(p[1], p[2]) })
  return out
})
const hint = computed(() => {
  if (props.kind === 'road') {
    return left.value
      ? 'Click four corners of a stretch of road you can measure, in order: 1 and 2 straight across the road (its width), then 3 further along the road on 2\'s side (its length), then 4 on 1\'s side.'
      : 'Drag a corner to move it. Give the real width (corner 1 to 2) and length (corner 2 to 3) in metres.'
  }
  if (props.kind === 'line') return left.value ? 'Click two points on the picture. Crossing toward the arrow counts as in, the other way as out.' : 'The arrow points to the in side: crossing that way counts as in, the other way as out. Drag a point to move the line, or Swap in and out.'
  return left.value ? 'Click the zone\'s corners on the picture, in order (3 to 50).' : 'The zone has 50 points, the most it can have.'
})

function emitShape(patch) {
  const next = { ...shape.value, ...patch }
  emit('update:modelValue', props.kind === 'zone' ? { name: next.name, points: next.points, anchor: next.anchor } : { name: next.name, points: next.points })
}

// ── the picture: a camera's still or a test photo ──
const foreign = computed(() => otherWorkspace({ workspace: props.workspace }))
const camerasList = computed(() => (foreign.value ? { loading: false, error: '', items: [] } : camerasState()))
const cameras = computed(() => ownCameras(camerasList.value.items))
const cameraId = ref('')
const photoUrl = ref('')
const photoError = ref('')
const broken = ref(false)
const ratio = ref(16 / 9)
const picture = computed(() => (cameraId.value ? cameras.value.find((c) => String(c.id) === cameraId.value)?.still || '' : photoUrl.value || props.still))
const boardStyle = computed(() => ({ aspectRatio: String(ratio.value) }))

function pickCamera(id) {
  cameraId.value = id
  broken.value = false
  savedPick.value = ''
  if (id) loadZones(id)
}
function dropPhoto() {
  if (photoUrl.value) { try { URL.revokeObjectURL(photoUrl.value) } catch { /* already gone */ } }
  photoUrl.value = ''
}
function pickPhoto(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  photoError.value = ''
  if (!file) return
  if (!PHOTO_TYPES.includes(file.type)) { photoError.value = 'Choose a JPEG, PNG or WebP photo.'; return }
  if (file.size > PHOTO_MAX_BYTES) { photoError.value = 'The photo is larger than 15 MB. Choose a smaller one.'; return }
  dropPhoto()
  photoUrl.value = URL.createObjectURL(file)
  cameraId.value = ''
  broken.value = false
}
function measure(event) {
  const img = event.target
  if (img?.naturalWidth > 0 && img?.naturalHeight > 0) ratio.value = img.naturalWidth / img.naturalHeight
}
watch(() => props.still, () => { broken.value = false })
onMounted(() => { if (!foreign.value) loadCameras() })
onBeforeUnmount(dropPhoto)

// ── a camera's saved zones and lines ──
const zonesList = computed(() => (cameraId.value ? zonesState(cameraId.value) : { loading: false, error: '', items: null }))
// A road area copies a saved zone of exactly four points.
const saved = computed(() => savedShapes(zonesList.value.items, props.kind).filter((z) => props.kind !== 'road' || z.points.length === 4))
const savedPick = ref('')
function useSaved() {
  const z = saved.value.find((x) => String(x.id) === savedPick.value)
  if (!z) return
  const patch = { points: cleanPoints(z.points).slice(0, props.kind === 'line' ? 2 : props.kind === 'road' ? 4 : 50) }
  if (!String(shape.value.name || '').trim()) patch.name = String(z.name || '').slice(0, SHAPE_NAME_MAX)
  if (props.kind === 'zone' && (z.anchor === 'center' || z.anchor === 'bottom')) patch.anchor = z.anchor
  emitShape(patch)
}

// ── points ──
const board = ref(null)
const handles = ref([])
const active = ref(-1)
const dragging = ref(-1)
function at(event) {
  const box = board.value?.getBoundingClientRect?.()
  if (!box || !box.width || !box.height) return null
  return zonePoint(event.clientX - box.left, event.clientY - box.top, box.width, box.height)
}
function addAt(event) {
  if (props.disabled || !left.value) return
  const p = at(event)
  if (p) emitShape({ points: addPoint(props.kind, points.value, p) })
}
function addMiddle() {
  if (props.disabled || !left.value) return
  emitShape({ points: addPoint(props.kind, points.value, [0.5, 0.5]) })
  focusPoint(points.value.length)
}
function startDrag(event, i) {
  if (props.disabled) return
  dragging.value = i
  active.value = i
  try { event.target.setPointerCapture?.(event.pointerId) } catch { /* not capturable */ }
}
function dragTo(event) {
  if (dragging.value < 0) return
  const p = at(event)
  if (p) emitShape({ points: movePoint(points.value, dragging.value, p) })
}
function endDrag() { dragging.value = -1 }
function remove(i) {
  if (props.disabled) return
  emitShape({ points: removePoint(points.value, i) })
  focusPoint(Math.min(i, points.value.length - 2))
}
function pointKey(event, i) {
  if (props.disabled) return
  const move = arrowNudge(event.key, event.shiftKey)
  if (move) {
    event.preventDefault()
    emitShape({ points: nudgePoint(points.value, i, move[0], move[1]) })
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    remove(i)
  }
}
function focusPoint(i) {
  nextTick(() => { if (i >= 0) handles.value?.[i]?.focus?.() })
}
const pct = (v) => Math.round(v * 1000) / 10
function setCoord(i, axis, value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return
  const p = [...points.value[i]]
  p[axis] = n / 100
  emitShape({ points: movePoint(points.value, i, p) })
}

watch(() => props.kind, () => { savedPick.value = '' })
</script>

<style scoped>
.fse { display: grid; gap: 10px; min-width: 0; }
.fse-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; }
.fse-field { display: grid; gap: 5px; min-width: 0; }
.fse-grow { flex: 1 1 180px; }
.fse-label { font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.fse-in {
  width: 100%; min-height: 34px; padding: 7px 9px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.fse-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.fse-btn {
  position: relative; display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 6px 10px;
  border: 1px solid var(--vm-line-2); border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink);
  font: inherit; font-size: 12.5px; cursor: pointer;
}
.fse-btn:hover:not(:disabled):not(.is-off) { background: var(--vm-surface-soft); }
.fse-btn:disabled, .fse-btn.is-off { opacity: .5; cursor: not-allowed; }
.fse-btn:focus-visible, .fse-btn:focus-within, .fse-link:focus-visible, .fse-icon:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.fse-btn :deep(svg), .fse-icon :deep(svg) { width: 14px; height: 14px; }
.fse-file { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: inherit; }
.fse-board {
  position: relative; width: 100%; overflow: hidden; border-radius: 8px; background: #0f172a; cursor: crosshair; user-select: none;
  touch-action: none;
}
.fse-board.is-full, .fse-board.is-off { cursor: default; }
.fse-board img, .fse-board svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.fse-board img { object-fit: fill; }
.fse-none { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 6px; padding: 16px; color: #cbd5e1; text-align: center; font-size: 12px; }
.fse-none :deep(svg) { width: 22px; height: 22px; }
.fse-shape { fill: rgba(250, 204, 21, .18); stroke: #facc15; stroke-width: 5; }
.fse-shape.is-line { fill: none; stroke-width: 8; }
.fse-in-arrow { stroke: #16a34a; stroke-width: 6; }
.fse-in-head { fill: #16a34a; }
.fse-side { position: absolute; transform: translate(-50%, -50%); padding: 1px 6px; border-radius: 4px; font-size: 11px; font-weight: 700; letter-spacing: .04em; color: #fff; pointer-events: none; }
.fse-side-in { background: #16a34a; }
.fse-side-out { background: #475569; }
.fse-side-road { background: #1d4ed8; letter-spacing: 0; font-weight: 600; }
.fse-point {
  position: absolute; display: grid; place-items: center; width: 24px; height: 24px; margin: -12px 0 0 -12px; padding: 0;
  border: 2px solid #0f172a; border-radius: 50%; background: #facc15; color: #0f172a; font: 600 11px/1 var(--vm-font, inherit);
  cursor: grab; touch-action: none;
}
.fse-point.is-on { box-shadow: 0 0 0 3px #fff; }
.fse-point:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
.fse-point:disabled { cursor: default; }
.fse-list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.fse-item { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 4px 6px; border-radius: 6px; background: var(--vm-surface-soft); font-size: 12.5px; color: var(--vm-ink); }
.fse-num { min-width: 56px; font-weight: 600; }
.fse-coord { display: inline-flex; align-items: center; gap: 4px; color: var(--vm-ink-soft); }
.fse-pct { width: 76px; min-height: 30px; padding: 4px 6px; }
.fse-icon {
  display: grid; place-items: center; width: 30px; height: 30px; margin-left: auto; border: 1px solid transparent; border-radius: 6px;
  background: none; color: var(--vm-ink-faint); cursor: pointer;
}
.fse-icon:hover:not(:disabled) { color: var(--vm-red-ink); background: var(--vm-red-soft); }
.fse-icon:disabled { opacity: .4; cursor: not-allowed; }
.fse-help, .fse-msg { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.fse-msg { color: var(--vm-ink-soft); }
.fse-msg--err { color: var(--vm-red-ink); }
.fse-link { padding: 0; border: 0; background: none; color: var(--vm-link); font: inherit; text-decoration: underline; cursor: pointer; }
@media (pointer: coarse) { .fse-point { width: 36px; height: 36px; margin: -18px 0 0 -18px; } .fse-btn, .fse-icon { min-height: 44px; min-width: 44px; } }
</style>
