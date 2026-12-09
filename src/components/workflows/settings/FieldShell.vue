<!--
  One field of the step window (ADM-1413 plan §4.3): its title, a red star when it is required, the control (default
  slot), the help text under it and its problems under that (a validation finding or what the field itself found).

    <FieldShell :id="id" title="Owner" required help="The repository's owner." :errors="['Required']" mappable v-model:map="map">
      <input :id="id" ...>
    </FieldShell>

  `mappable` shows the small Map switch: on, the field takes {{ }} values from the mapping panel; off, a plain value.
  `group` titles a control made of several inputs (rows): the title is not a <label>, and the shell is a labelled group.
  The help and problem ids are `${id}-help` and `${id}-err`, for the control's aria-describedby (describedBy()).
-->
<template>
  <div class="fs" :class="{ 'fs--bad': errors.length }" :role="group ? 'group' : undefined" :aria-labelledby="group ? `${id}-title` : undefined">
    <div class="fs-head">
      <component :is="group ? 'span' : 'label'" :id="`${id}-title`" class="fs-title" :for="group ? undefined : id">
        {{ title }}<span v-if="required" class="fs-star" aria-hidden="true">*</span><span v-if="required" class="fs-sr"> (required)</span>
      </component>
      <label v-if="mappable" class="fs-map" :title="map ? 'Takes values from earlier steps' : 'A plain value'">
        <input
          type="checkbox" role="switch" class="fs-map-in" :checked="map" :disabled="disabled"
          :aria-label="`Map ${title} from earlier steps`" @change="$emit('update:map', $event.target.checked)"
        >
        <span class="fs-map-track" aria-hidden="true"><span class="fs-map-dot" /></span>
        <span class="fs-map-text">Map</span>
      </label>
    </div>
    <slot />
    <p v-if="help" :id="`${id}-help`" class="fs-help">{{ help }}</p>
    <ul v-if="errors.length" :id="`${id}-err`" class="fs-errs" role="alert">
      <li v-for="e in errors" :key="e"><Icon icon="lucide:circle-alert" aria-hidden="true" />{{ e }}</li>
    </ul>
  </div>
</template>

<script setup>
import { Icon } from '@iconify/vue'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

defineProps({
  id: { type: String, required: true },
  title: { type: String, required: true },
  required: { type: Boolean, default: false },
  help: { type: String, default: '' },
  errors: { type: Array, default: () => [] },
  mappable: { type: Boolean, default: false },
  map: { type: Boolean, default: false },
  group: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})
defineEmits(['update:map'])
</script>

<script>
/** The aria-describedby of a FieldShell's control: its help and its problems, when shown. */
export function describedBy(id, { help = '', errors = [] } = {}) {
  return [help ? `${id}-help` : '', errors.length ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined
}
</script>

<style scoped>
.fs { display: grid; gap: 5px; min-width: 0; }
.fs-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 22px; }
.fs-title { font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); }
.fs-star { margin-left: 2px; color: var(--vm-red-ink); }
.fs-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; }
.fs-help { margin: 0; font-size: 12px; line-height: 1.5; color: var(--vm-ink-faint); }
.fs-errs { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.fs-errs li { display: flex; gap: 6px; align-items: flex-start; font-size: 12px; line-height: 1.45; color: var(--vm-red-ink); }
.fs-errs :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; margin-top: 2px; }
.fs-map { position: relative; display: inline-flex; align-items: center; gap: 6px; min-height: 24px; font-size: 11.5px; color: var(--vm-ink-faint); cursor: pointer; }
.fs-map-in { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.fs-map-track {
  position: relative; width: 26px; height: 15px; border-radius: 999px; background: var(--vm-line-2);
  transition: background-color .15s ease;
}
.fs-map-dot {
  position: absolute; top: 2px; left: 2px; width: 11px; height: 11px; border-radius: 50%; background: var(--vm-surface);
  transition: transform .15s ease;
}
.fs-map-in:checked + .fs-map-track { background: var(--vm-primary); }
.fs-map-in:checked + .fs-map-track .fs-map-dot { transform: translateX(11px); }
.fs-map-in:checked ~ .fs-map-text { color: var(--vm-link); font-weight: 600; }
.fs-map-in:focus-visible + .fs-map-track { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.fs-map-in:disabled { cursor: not-allowed; }
@media (prefers-reduced-motion: reduce) { .fs-map-track, .fs-map-dot { transition: none; } }
@media (pointer: coarse) { .fs-map { min-height: 44px; } }
</style>
