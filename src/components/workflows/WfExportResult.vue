<!--
  What an export to another platform did with each step (ADM-1487), shown when some step needs checking there
  (wfInterop.js reportNeedsAttention). Used by the builder and the workflows page.

    <WfExportResult v-model:result="exportResult" />      result: { format, filename, report } | null
-->
<template>
  <AppDialog :open="!!result" :title="result ? `Exported for ${label}` : ''"
    :description="result ? `Saved ${result.filename}. Some steps need checking in ${label}.` : ''"
    size="lg" @update:open="(v) => { if (!v) emit('update:result', null) }">
    <WfInteropReport v-if="result" :report="result.report || {}" direction="export" />
  </AppDialog>
</template>

<script setup>
import { computed } from 'vue'
import AppDialog from '@/components/common/AppDialog.vue'
import WfInteropReport from './WfInteropReport.vue'
import { interopFormat } from './wfInterop'

const props = defineProps({ result: { type: Object, default: null } })
const emit = defineEmits(['update:result'])
const label = computed(() => interopFormat(props.result?.format)?.label || props.result?.format || '')
</script>
