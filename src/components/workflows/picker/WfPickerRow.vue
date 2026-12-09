<!--
  One row of the apps picker (ADM-1413, plan §3.2): an app, an action or a built-in step. The row itself is a button
  (data-pick-row, so the picker's arrow keys move between rows); a star, when there is one, is its own button with
  aria-pressed. A disabled item stays focusable (aria-disabled) and shows why in place of its description.

    <WfPickerRow :icon="app.icon" :logo="app.logoUrl" :label="app.name" :description="app.category"
                 :badge="connectionState(app)" :starred="isStarred" star-label="Star GitHub" @activate="open" @star="toggle" />
-->
<template>
  <li class="wfp-row" :class="{ 'is-disabled': disabled }">
    <button
      type="button"
      class="wfp-row__main"
      data-pick-row
      :aria-disabled="disabled ? 'true' : undefined"
      :aria-describedby="description || reason ? descId : undefined"
      @click="onActivate"
    >
      <span class="wfp-row__icon" :class="{ 'is-step': tone && !color, 'is-brand': !!color }" :style="badgeStyle" aria-hidden="true">
        <Icon v-if="color" :icon="icon || 'lucide:box'" />
        <img v-else-if="logo && !logoFailed" :src="logo" alt="" width="20" height="20" loading="lazy" @error="logoFailed = true" />
        <Icon v-else :icon="icon || 'lucide:box'" />
      </span>
      <span class="wfp-row__text">
        <span class="wfp-row__label" :translate="brand ? 'no' : undefined">{{ label }}</span>
        <span v-if="reason || description" :id="descId" class="wfp-row__desc" :class="{ 'is-reason': !!reason }">
          <Icon v-if="reason" icon="lucide:circle-slash" aria-hidden="true" />{{ reason || description }}
        </span>
      </span>
      <span v-if="badge" class="wfp-badge" :class="badge === 'Connected' ? 'is-on' : 'is-off'">{{ badge }}</span>
      <Icon v-if="chevron" icon="lucide:chevron-right" class="wfp-row__chev" aria-hidden="true" />
    </button>
    <button
      v-if="starLabel"
      type="button"
      class="wfp-star"
      :class="{ 'is-on': starred }"
      :aria-pressed="starred ? 'true' : 'false'"
      :aria-label="starLabel"
      :title="starred ? 'Starred' : 'Star'"
      @click="emit('star')"
    ><Icon icon="lucide:star" aria-hidden="true" /></button>
  </li>
</template>

<script setup>
import { computed, ref, useId } from 'vue'
import { Icon } from '@iconify/vue'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  label: { type: String, required: true },
  description: { type: String, default: '' },
  icon: { type: String, default: '' },
  logo: { type: String, default: null },
  // The app's badge colour (wfAppColors.js): a round badge in it with a white mark.
  color: { type: String, default: '' },
  // A step's category colour token (--wf-cat-<id>), drawn as the step's tile.
  tone: { type: String, default: '' },
  badge: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  reason: { type: String, default: '' },
  starLabel: { type: String, default: '' },
  starred: { type: Boolean, default: false },
  chevron: { type: Boolean, default: false },
  // An app's or a service's name: never machine-translated.
  brand: { type: Boolean, default: false },
})
const emit = defineEmits(['activate', 'star'])
const descId = `wfp-row-${useId()}`
const logoFailed = ref(false)
const badgeStyle = computed(() => {
  if (props.color) return { '--wfp-brand': props.color }
  return props.tone ? { '--wfp-tone': `var(${props.tone})`, '--wfp-tone-soft': `var(${props.tone}-soft)` } : null
})

function onActivate() { if (!props.disabled) emit('activate') }
</script>
