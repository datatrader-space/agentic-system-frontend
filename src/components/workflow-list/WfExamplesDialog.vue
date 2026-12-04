<!-- "Start from an example" (ADM-1448 Phase 4, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §3.5, D3): the camera examples
     gallery (WfExamplesGallery.vue, shared with the Templates page's Examples tab) in a dialog for the Workflows list.
     The dialog's title is the previewed example's name; copied({example, workflows}) is passed on, the frame workflow
     first. Closing the dialog drops the preview (the gallery is shown again on the next open). -->
<template>
  <AppDialog :open="open" :title="preview ? preview.name : 'Start from an example'" size="lg"
    :description="preview ? 'A read-only look at what this example makes.' : 'Camera workflows ready to copy into this workspace as drafts. Change anything in the builder.'"
    @update:open="onOpenChange">
    <WfExamplesGallery :busy="busy" @update:preview="preview = $event" @copied="emit('copied', $event)" />
  </AppDialog>
</template>

<script setup>
import { ref, watch } from 'vue'
import AppDialog from '../common/AppDialog.vue'
import WfExamplesGallery from './WfExamplesGallery.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  // The page is making a workflow some other way (New, Import, Duplicate): no copy starts meanwhile.
  busy: { type: Boolean, default: false },
})
const emit = defineEmits(['update:open', 'copied'])

const preview = ref(null)
watch(() => props.open, (now) => { if (!now) preview.value = null })

function onOpenChange(value) {
  // Closing while a copy is in flight would hide its result; the copy finishes and the page navigates.
  emit('update:open', value)
}
</script>
