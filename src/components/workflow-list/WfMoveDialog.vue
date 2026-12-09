<!-- "Move to folder" of a workflow card (ADM-1413): the keyboard way to do what dragging the card onto a folder does.
     A radio list of No folder and every folder; Move sends the choice (emit move(folderId | null)). -->
<template>
  <AppDialog :open="open" :title="`Move “${workflow?.name || 'workflow'}” to a folder`" size="sm" @update:open="emit('update:open', $event)">
    <p v-if="!folders.length" class="wf-mv__faint">There are no folders yet. Create one with New folder beside the list.</p>
    <fieldset v-else class="wf-mv">
      <legend class="wf-mv__sr">Folder</legend>
      <label class="wf-mv__opt">
        <input v-model="choice" type="radio" name="wf-move-folder" value="" />
        <Icon icon="lucide:folder-x" aria-hidden="true" /> <span>No folder</span>
      </label>
      <label v-for="f in folders" :key="f.id" class="wf-mv__opt">
        <input v-model="choice" type="radio" name="wf-move-folder" :value="String(f.id)" />
        <Icon icon="lucide:folder" aria-hidden="true" /> <span class="wf-mv__name">{{ f.name }}</span>
      </label>
    </fieldset>
    <template #footer>
      <button type="button" class="wf-mv__btn" @click="emit('update:open', false)">Cancel</button>
      <button type="button" class="wf-mv__btn wf-mv__btn--primary" :disabled="busy || !folders.length || unchanged" @click="move">
        {{ busy ? 'Moving…' : 'Move' }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { Icon } from '@iconify/vue'
import AppDialog from '../common/AppDialog.vue'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  open: { type: Boolean, default: false },
  workflow: { type: Object, default: null },
  folders: { type: Array, default: () => [] },
  busy: { type: Boolean, default: false },
})
const emit = defineEmits(['update:open', 'move'])

const current = computed(() => (props.workflow?.folder?.id != null ? String(props.workflow.folder.id) : ''))
const choice = ref('')
watch(() => [props.open, props.workflow], () => { if (props.open) choice.value = current.value }, { immediate: true })
const unchanged = computed(() => choice.value === current.value)

function move() {
  if (unchanged.value) return
  const folder = props.folders.find((f) => String(f.id) === choice.value)
  emit('move', folder ? folder.id : null)
}
</script>

<style scoped>
.wf-mv { margin: 0; padding: 0; border: 0; display: flex; flex-direction: column; gap: 2px; max-height: 50vh; overflow-y: auto; overscroll-behavior: contain; }
.wf-mv__sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
.wf-mv__faint { font-size: 13px; color: var(--vm-ink-soft); }
.wf-mv__opt {
  display: flex; align-items: center; gap: 8px; min-height: 38px; padding: 0 10px; border-radius: 8px;
  font-size: 13px; color: var(--vm-ink); cursor: pointer;
}
.wf-mv__opt:hover { background: var(--vm-surface-soft); }
.wf-mv__opt:has(input:checked) { background: var(--vm-primary-soft); color: var(--vm-link); }
.wf-mv__opt input { accent-color: var(--vm-primary); width: 16px; height: 16px; }
.wf-mv__opt input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.wf-mv__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wf-mv__btn {
  display: inline-flex; align-items: center; height: 36px; padding: 0 14px; border: 1px solid var(--vm-line-2); border-radius: 8px;
  background: var(--vm-surface); color: var(--vm-ink-soft); font-size: 12px; font-weight: 850; cursor: pointer;
}
.wf-mv__btn:disabled { opacity: .6; cursor: not-allowed; }
.wf-mv__btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.wf-mv__btn--primary { border-color: transparent; background: var(--vm-primary); color: #fff; }
</style>
