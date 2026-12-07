<!--
  The export choices of a workflow (ADM-1487): a labelled group of menu items, one per format (wfInterop.js
  INTEROP_FORMATS: AADML, n8n, Make.com, Zapier). Placed inside a Reka DropdownMenuContent by the builder's ⋮ menu and
  by the workflows page's Export button, so both offer the same four.

    <WfExportItems item-class="wfb-menu__item" label-class="wfb-menu__label" :disabled="loading" @export="(format) => …" />
-->
<template>
  <DropdownMenuLabel :class="labelClass">Export</DropdownMenuLabel>
  <DropdownMenuItem v-for="f in INTEROP_FORMATS" :key="f.id" :class="itemClass" :disabled="disabled" :title="f.hint"
    @select="emit('export', f.id)">
    <Icon :icon="f.icon" aria-hidden="true" />{{ f.file }}
  </DropdownMenuItem>
</template>

<script setup>
import { Icon } from '@iconify/vue'
import { DropdownMenuItem, DropdownMenuLabel } from 'reka-ui'
import { INTEROP_FORMATS } from './wfInterop'

defineProps({
  itemClass: { type: String, default: '' },
  labelClass: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['export'])
</script>
