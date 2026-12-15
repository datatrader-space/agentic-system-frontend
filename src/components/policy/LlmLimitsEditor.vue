<script setup>
/**
 * ADM-1557: the ONE editor for the model limits (input tokens, images and their size, downscaling), used by every
 * layer that sets them: the platform (admin Guardrails), an organization (its Guardrails tab) and a workspace (its
 * Settings tab). It replaced OrgLlmDefaults.vue and the copy the workspace borrowed from the admin editor.
 *
 * - `layers` = null: the PLATFORM. A set value overrides the absolute default and is not capped; blank = that
 *   default (model B, agent/services/llm_policy.py: validate_platform_llm_policy).
 * - `layers` = [{ label, values }]: an ORGANIZATION or WORKSPACE, which may only TIGHTEN. A value is capped at the
 *   lowest of the layers above it and the absolute code guard; the server refuses anything above it anyway
 *   (validate_org_llm_policy / validate_workspace_llm_policy). Only the keys a layer below the platform may set
 *   are ever emitted: the platform-only switches (prompt caching, compaction, durable steps) are not theirs.
 */
import { computed, ref } from 'vue'
import { scopedLlmPolicy } from './llmLimitKeys'

const props = defineProps({
  modelValue: { type: Object, default: () => ({}) },   // the llm_policy dict of this layer
  absolute: { type: Object, default: () => ({}) },      // ABSOLUTE_* code guards (read-only)
  layers: { type: Array, default: null },                // [{ label: 'platform', values: {...} }, ...] or null
  errors: { type: Object, default: () => ({}) },        // { key: 'message' } from the API
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue', 'change'])

// The absolute code guards (agent/services/llm_policy.py: PLATFORM_LLM_INT_KEYS). Compile-time constants, kept here
// so a cap always shows even before the API sends them.
const ABSOLUTE_DEFAULTS = {
  max_input_tokens: 500000,
  max_images_per_turn: 20,
  max_image_bytes: 20971520,
  max_image_width: 8192,
  max_image_height: 8192,
}

const LIMIT_FIELDS = [
  { key: 'max_input_tokens', label: 'Max input tokens', unit: 'tokens',
    desc: 'The largest prompt (all context combined) sent to the model in one turn. The model’s own context window still applies on top of this.' },
  { key: 'max_images_per_turn', label: 'Max images per turn', unit: 'images',
    desc: 'How many images an agent accepts in one message. Images beyond this count are dropped.' },
  { key: 'max_image_bytes', label: 'Max image size', unit: 'bytes',
    desc: 'Max size of a SINGLE image sent to the model. Larger images are downscaled to fit. This is NOT the file-upload limit (that is a separate server setting).' },
  { key: 'max_image_width', label: 'Max image width', unit: 'px',
    desc: 'Max width, in pixels, of an image sent to the model. Wider images are downscaled to fit.' },
  { key: 'max_image_height', label: 'Max image height', unit: 'px',
    desc: 'Max height, in pixels, of an image sent to the model. Taller images are downscaled to fit.' },
]

const scoped = computed(() => Array.isArray(props.layers))
const fmt = (n) => (n === null || n === undefined || n === '' ? '' : Number(n).toLocaleString())

function absFor(key) {
  const a = props.absolute?.[key]
  return a === null || a === undefined ? ABSOLUTE_DEFAULTS[key] : Number(a)
}
// The cap a scoped layer may not exceed, and the layer that set it: the lowest of the layers above and the absolute.
function cap(key) {
  let best = { n: absFor(key), from: 'absolute default' }
  for (const layer of props.layers || []) {
    const v = layer?.values?.[key]
    if (v === null || v === undefined || v === '') continue
    if (Number(v) <= best.n) best = { n: Number(v), from: `${layer.label} limit` }
  }
  return best
}
function placeholderFor(key) {
  if (!scoped.value) return 'absolute default'
  const c = cap(key)
  return c.from === 'absolute default' ? `absolute default: ${fmt(c.n)}` : `${c.from.replace(/ limit$/, '')}: ${fmt(c.n)}`
}

// Only this layer's own keys leave a scoped editor; the platform keeps every other platform key it holds.
function base() {
  return scoped.value ? scopedLlmPolicy(props.modelValue) : { ...props.modelValue }
}
const capped = ref({})
function setNum(key, e) {
  const raw = e.target.value
  const next = base()
  if (raw === '' || raw === null) {
    delete next[key]                                    // blank = inherit the limit above (or the default)
    capped.value = { ...capped.value, [key]: false }
  } else {
    let v = Math.trunc(Number(raw))
    if (Number.isNaN(v)) return
    const c = scoped.value ? cap(key) : null
    if (c && v > c.n) {                                 // a scoped layer may only tighten
      v = c.n
      e.target.value = String(c.n)
      capped.value = { ...capped.value, [key]: true }
    } else {
      capped.value = { ...capped.value, [key]: false }
    }
    next[key] = v
  }
  emit('update:modelValue', next)
  emit('change')
}
function setDownscale(e) {
  emit('update:modelValue', { ...base(), image_downscale_enabled: !!e.target.checked })
  emit('change')
}
const downscale = computed(() => props.modelValue?.image_downscale_enabled !== false)
</script>

<template>
  <div class="llm-limits">
    <div class="llm-grid">
      <label v-for="f in LIMIT_FIELDS" :key="f.key" class="llm-field" :data-test="`llm-${f.key}`">
        <span class="llm-lbl">{{ f.label }} <span class="llm-unit">({{ f.unit }})</span></span>
        <small class="llm-desc">{{ f.desc }}</small>
        <input type="number" min="1" :step="1" :disabled="disabled"
               :max="scoped ? cap(f.key).n : undefined"
               :value="modelValue?.[f.key] ?? ''" :placeholder="placeholderFor(f.key)"
               @input="setNum(f.key, $event)" />
        <small class="llm-hint">
          <template v-if="scoped">max {{ fmt(cap(f.key).n) }} <em>({{ cap(f.key).from }})</em> · blank = that limit</template>
          <template v-else-if="absFor(f.key)">Blank = default {{ fmt(absFor(f.key)) }} {{ f.unit }}</template>
        </small>
        <small v-if="capped[f.key]" class="llm-capnote" :data-test="`capped-${f.key}`">
          Capped at the {{ cap(f.key).from }} ({{ fmt(cap(f.key).n) }}).
        </small>
        <small v-if="errors?.[f.key]" class="llm-err" :data-test="`err-${f.key}`">{{ errors[f.key] }}</small>
      </label>

      <label class="llm-field" data-test="llm-image_downscale_enabled">
        <span class="llm-toggle-row">
          <span class="llm-lbl">Downscale oversized images</span>
          <input type="checkbox" :checked="downscale" :disabled="disabled" @change="setDownscale" />
        </span>
        <small class="llm-desc">When ON, an image larger than the limits above is shrunk to fit before it is sent to the model. When OFF, an oversized image is rejected instead.</small>
      </label>
    </div>
    <p v-if="errors?._" class="llm-err" data-test="err-llm">{{ errors._ }}</p>
  </div>
</template>

<style scoped>
.llm-limits { display: flex; flex-direction: column; gap: 10px; }
.llm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; }
.llm-field { display: flex; flex-direction: column; gap: 5px; padding: 12px; border: 1px solid var(--vm-line-2, #e2e8f0); border-radius: 10px; background: var(--vm-surface-soft, #fbfcfe); }
.llm-lbl { font-size: 13px; font-weight: 600; }
.llm-unit { font-weight: 400; font-size: 11px; color: var(--vm-ink-faint, #94a3b8); }
.llm-desc { font-size: 11.5px; line-height: 1.5; color: var(--vm-ink-faint, #64748b); }
.llm-field input[type="number"] { margin-top: 2px; padding: 8px 10px; border: 1px solid var(--vm-line-2, #e2e8f0); border-radius: 8px; font-size: 14px; }
.llm-field input:disabled { opacity: .6; }
.llm-hint { font-size: 11px; color: var(--vm-ink-faint, #94a3b8); }
.llm-hint em { font-style: normal; }
.llm-capnote { font-size: 11px; font-weight: 600; color: var(--vm-amber-ink, #b45309); }
.llm-err { margin: 0; font-size: 11px; font-weight: 600; color: var(--vm-red-ink, #dc2626); }
.llm-toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
@media (max-width: 640px) { .llm-grid { grid-template-columns: 1fr; } }
</style>
