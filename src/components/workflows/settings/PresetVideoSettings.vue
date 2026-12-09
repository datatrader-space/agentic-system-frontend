<!--
  The Video agent step's own fields (ADM-1471 part B): the video model (the Video Studio agent's models, each with its
  price per second), the length, the resolution and the shape, and a cost line from the Studio's own estimate. The
  server applies these to every video the agent makes in the step, whatever the agent asks for.
  Data, exactly: { video_model: '<model id>' | '', duration: <seconds>, resolution: '' | '720p' | ..., aspect_ratio: '16:9' | ... }.
-->
<template>
  <div class="pvs">
    <FieldShell :id="`${uid}-model`" title="Video model" :help="modelHelp" :errors="errorsAt('data.video_model')">
      <select
        :id="`${uid}-model`" class="pvs-in" :value="data.video_model || ''" :disabled="foreign"
        :aria-describedby="`${uid}-model-help`" @change="chooseModel($event.target.value)"
      >
        <option value="">{{ list.loading ? 'Loading video models…' : 'Default video model' }}</option>
        <option v-for="o in modelOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
      </select>
      <p v-if="list.error" class="pvs-msg pvs-msg--err" role="alert">
        {{ list.error }} <button type="button" class="pvs-link" @click="loadVideoModels({ force: true })">Try again</button>
      </p>
    </FieldShell>

    <div class="pvs-row">
      <FieldShell :id="`${uid}-len`" title="Length" :errors="errorsAt('data.duration')">
        <select v-if="durations.length" :id="`${uid}-len`" class="pvs-in" :value="String(data.duration ?? '')" @change="setNumber('duration', $event.target.value, 'Length')">
          <option v-if="!durations.map(String).includes(String(data.duration ?? ''))" :value="String(data.duration ?? '')">{{ data.duration ? `${data.duration} s` : 'Choose' }}</option>
          <option v-for="d in durations" :key="d" :value="String(d)">{{ d }} s</option>
        </select>
        <input
          v-else :id="`${uid}-len`" class="pvs-in" type="number" min="1" max="60" step="1" inputmode="numeric"
          :value="data.duration ?? ''" @input="setNumber('duration', $event.target.value, 'Length')"
        >
      </FieldShell>
      <FieldShell :id="`${uid}-res`" title="Resolution" :errors="errorsAt('data.resolution')">
        <select :id="`${uid}-res`" class="pvs-in" :value="data.resolution || ''" @change="editor.set('resolution', $event.target.value, 'Resolution')">
          <option value="">The model's default</option>
          <option v-for="r in resolutions" :key="r" :value="r">{{ r }}</option>
        </select>
      </FieldShell>
      <FieldShell :id="`${uid}-shape`" title="Shape" :errors="errorsAt('data.aspect_ratio')">
        <select :id="`${uid}-shape`" class="pvs-in" :value="data.aspect_ratio || ''" @change="editor.set('aspect_ratio', $event.target.value, 'Shape')">
          <option value="">The model's default</option>
          <option v-for="a in shapes" :key="a" :value="a">{{ a }}</option>
        </select>
      </FieldShell>
    </div>

    <p class="pvs-cost" :class="{ 'pvs-msg--err': costError }" role="status" aria-live="polite">
      <Icon icon="lucide:receipt" aria-hidden="true" />
      <span>{{ costText }}</span>
    </p>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import FieldShell from './FieldShell.vue'
import { useNodeEditor } from './nodeEditor'
import { otherWorkspace } from './cameraLists'
import { loadVideoModels, quoteVideo, videoModelsState } from './presetLists'
import { costLine, routeChoices, routeOption } from '../agentPresets'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

// The settings offered while no model is chosen (the default video model decides what it can make).
const ANY_RESOLUTION = ['480p', '720p', '1080p']
const ANY_SHAPE = ['16:9', '9:16', '1:1']

const editor = useNodeEditor()
const uid = `pvs-${useId()}`
const data = computed(() => editor.data.value)
const foreign = computed(() => otherWorkspace(editor.doc.meta))
const list = computed(() => videoModelsState())
const routes = computed(() => list.value.items || [])
const route = computed(() => routes.value.find((r) => String(r.model) === String(data.value.video_model || '')) || null)
const modelOptions = computed(() => {
  const out = routes.value.map(routeOption)
  // A saved model that is no longer offered stays shown, marked, so it can be changed; the server refuses it.
  if (data.value.video_model && !out.some((o) => o.value === data.value.video_model)) {
    out.unshift({ value: data.value.video_model, label: `${data.value.video_model} (not offered to you now)` })
  }
  return out
})
const durations = computed(() => routeChoices(route.value, 'duration'))
const resolutions = computed(() => (route.value ? routeChoices(route.value, 'resolution') : ANY_RESOLUTION))
const shapes = computed(() => (route.value ? routeChoices(route.value, 'aspect_ratio') : ANY_SHAPE))
const modelHelp = computed(() => (foreign.value
  ? 'This workflow is in another workspace. Switch to that workspace to pick its video models.'
  : 'The price is per second of video. The default is the platform\'s default video model.'))
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)

function setNumber(key, raw, title) {
  const n = Number(raw)
  editor.set(key, raw === '' || !Number.isFinite(n) ? undefined : Math.round(n), title)
}
function chooseModel(value) {
  editor.set('video_model', value, 'Video model')
  // Keep only settings the new model makes; the rest go back to its own default.
  const next = routes.value.find((r) => String(r.model) === value)
  if (!next) return
  const keep = (key, values) => { if (data.value[key] && values.length && !values.map(String).includes(String(data.value[key]))) editor.set(key, key === 'duration' ? values[0] : '') }
  keep('duration', routeChoices(next, 'duration'))
  keep('resolution', routeChoices(next, 'resolution'))
  keep('aspect_ratio', routeChoices(next, 'aspect_ratio'))
}

// The cost line: the Studio's own estimate for one video of these settings, asked again 400 ms after a change.
const quote = ref(null)
const costError = ref('')
const loadingCost = ref(false)
let timer = null
let sequence = 0
const costText = computed(() => {
  if (costError.value) return costError.value
  if (loadingCost.value && !quote.value) return 'Working out the cost…'
  return costLine(quote.value, data.value) || 'The cost shows here once the settings are chosen.'
})
function askCost() {
  clearTimeout(timer)
  if (foreign.value) return
  timer = setTimeout(async () => {
    const seq = ++sequence
    loadingCost.value = true
    try {
      const q = await quoteVideo({
        routeId: route.value?.route_id, duration: data.value.duration, resolution: data.value.resolution,
        aspectRatio: data.value.aspect_ratio,
      })
      if (seq !== sequence) return
      quote.value = q
      costError.value = ''
    } catch (err) {
      if (seq !== sequence) return
      quote.value = null
      const d = err?.response?.data
      costError.value = (d && (d.error || d.detail)) ? String(d.error || d.detail) : 'The cost could not be worked out right now.'
    } finally {
      if (seq === sequence) loadingCost.value = false
    }
  }, 400)
}
watch(() => [data.value.video_model, data.value.duration, data.value.resolution, data.value.aspect_ratio, route.value?.route_id], askCost)
onMounted(() => {
  if (!foreign.value) loadVideoModels()
  askCost()
})
onBeforeUnmount(() => { clearTimeout(timer); sequence += 1 })
</script>

<style scoped>
.pvs { display: grid; gap: 12px; }
.pvs-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
@media (max-width: 560px) { .pvs-row { grid-template-columns: 1fr; } }
.pvs-in {
  width: 100%; min-height: 34px; padding: 6px 8px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.pvs-in:focus-visible, .pvs-link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.pvs-msg { margin: 4px 0 0; font-size: 12px; line-height: 1.45; color: var(--vm-ink-soft); }
.pvs-msg--err { color: var(--vm-red-ink); }
.pvs-link { padding: 0; border: 0; background: none; color: var(--vm-link); font: inherit; text-decoration: underline; cursor: pointer; }
.pvs-cost {
  display: flex; gap: 8px; align-items: flex-start; margin: 0; padding: 8px 10px; border: 1px solid var(--vm-line);
  border-radius: 8px; font-size: 13px; line-height: 1.45; color: var(--vm-ink);
}
.pvs-cost :deep(svg) { flex: none; width: 16px; height: 16px; margin-top: 2px; color: var(--vm-ink-soft); }
@media (pointer: coarse) { .pvs-in { min-height: 44px; } }
</style>
