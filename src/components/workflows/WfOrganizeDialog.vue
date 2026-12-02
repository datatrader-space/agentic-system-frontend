<!--
  Move to folder, and Labels (ADM-1413 plan §10.2), from the builder's ⋮ menu.

    <WfOrganizeDialog v-model:open="open" mode="folder" | "labels" :graph-id="id" :doc="doc" />

  Folder: the workspace's folders (GET /api/workflow-folders/ -> { workspace, can_edit, folders }) and "No folder";
  OK moves the workflow (POST /api/workflow-graphs/<id>/folder/ { folder: <uuid> | null } -> { folder }).
  Labels: the workspace's labels (GET /api/workflow-labels/ -> { can_edit, colors, labels }) as check boxes; OK sets
  them (PUT /api/workflow-graphs/<id>/labels/ { labels: [<uuid>] } -> { labels }).
  Emits saved({ folder } | { labels }) with the server's answer, for the page's copy of the workflow.
  Folders and labels are made on the workflows page. When the server says the person cannot edit (`can_edit` false, or
  403 forbidden_role) they are shown, not changed; a refusal's `error` is shown as the server says it. Every row is listed.
-->
<template>
  <AppDialog :open="open" :title="mode === 'folder' ? 'Move to folder' : 'Labels'" :description="description" size="sm" @update:open="(v) => emit('update:open', v)">
    <div class="wfo wf-tokens">
      <p v-if="loading" class="wfo-help" role="status">Loading…</p>
      <p v-else-if="loadError" class="wfo-err" role="alert">{{ loadError }} <button type="button" class="wfo-link" @click="load">Try again</button></p>
      <template v-else>
        <p v-if="!canEdit" class="wfo-help">Your role in this workspace lets you see these, not change them.</p>
        <fieldset v-if="mode === 'folder'" class="wfo-set" :disabled="!canEdit || busy">
          <legend class="wf-sr">Folder</legend>
          <label class="wfo-row"><input type="radio" :name="`${uid}-f`" :checked="picked === null" @change="picked = null"> No folder</label>
          <label v-for="f in items" :key="f.id" class="wfo-row"><input type="radio" :name="`${uid}-f`" :checked="String(picked) === String(f.id)" @change="picked = f.id"> {{ f.name }}</label>
          <p v-if="!items.length" class="wfo-help">No folders yet. Make them on the workflows page.</p>
        </fieldset>
        <fieldset v-else class="wfo-set" :disabled="!canEdit || busy">
          <legend class="wf-sr">Labels</legend>
          <p v-if="!items.length" class="wfo-help">No labels yet. Make them on the workflows page.</p>
          <label v-for="l in items" :key="l.id" class="wfo-row">
            <input type="checkbox" :checked="pickedLabels.includes(String(l.id))" @change="toggleLabel(l.id, $event.target.checked)">
            <span class="wfo-dot" :class="`wfo-dot--${l.color}`" aria-hidden="true" />{{ l.name }}
          </label>
        </fieldset>
      </template>
      <p v-if="error" class="wfo-err" role="alert">{{ error }}</p>
    </div>
    <template #footer>
      <button type="button" class="wfo-btn" @click="emit('update:open', false)">{{ canEdit ? 'Cancel' : 'Close' }}</button>
      <button v-if="canEdit" type="button" class="wfo-btn wfo-btn--primary" :disabled="busy || loading || !!loadError" @click="ok">{{ busy ? 'Saving…' : 'OK' }}</button>
    </template>
  </AppDialog>
</template>

<script setup>
import { computed, ref, useId, watch } from 'vue'
import AppDialog from '@/components/common/AppDialog.vue'
import defaultApi from '@/services/api'
import { notify } from '@/composables/useNotify'

const props = defineProps({
  open: { type: Boolean, default: false },
  mode: { type: String, default: 'folder', validator: (v) => ['folder', 'labels'].includes(v) },
  graphId: { type: [String, Number], required: true },
  doc: { type: Object, required: true },
  api: { type: Object, default: () => defaultApi },
})
const emit = defineEmits(['update:open', 'saved'])

const uid = `wfo-${useId()}`
const items = ref([])
const canEdit = ref(true)
const loading = ref(false)
const loadError = ref('')
const error = ref('')
const busy = ref(false)
const picked = ref(null)
const pickedLabels = ref([])
const description = computed(() => (props.mode === 'folder' ? 'Folders group workflows on the workflows page.' : 'Labels let you filter workflows on the workflows page.'))
const idOf = (v) => (v && typeof v === 'object' ? v.id : v)
// The server's `error` when it refused, else what failed in words.
const said = (e, fallback) => e?.response?.data?.error || (e?.response ? `${fallback} (error ${e.response.status}).` : `${fallback}. Check your connection.`)

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    const { data } = props.mode === 'folder' ? await props.api.getWorkflowFolders() : await props.api.getWorkflowLabels()
    const list = props.mode === 'folder' ? data?.folders : data?.labels
    if (!Array.isArray(list)) throw new Error('shape')
    items.value = list
    canEdit.value = data?.can_edit !== false
  } catch (e) {
    loadError.value = e?.message === 'shape' ? 'The server sent the list in a shape this page does not read.' : said(e, props.mode === 'folder' ? 'Could not load the folders' : 'Could not load the labels')
  } finally {
    loading.value = false
  }
}
watch(() => props.open, (now) => {
  if (!now) return
  error.value = ''
  picked.value = idOf(props.doc.meta.folder) ?? null
  pickedLabels.value = (props.doc.meta.labels || []).map((l) => String(idOf(l)))
  load()
}, { immediate: true })

function toggleLabel(id, on) {
  const k = String(id)
  pickedLabels.value = on ? [...pickedLabels.value.filter((x) => x !== k), k] : pickedLabels.value.filter((x) => x !== k)
}
async function ok() {
  busy.value = true
  error.value = ''
  try {
    if (props.mode === 'folder') {
      const { data } = await props.api.moveWorkflowToFolder(props.graphId, picked.value)
      emit('saved', { folder: data?.folder ?? null })
      notify.success(data?.folder ? `Moved to ${data.folder.name}.` : 'Removed from its folder.')
    } else {
      const ids = items.value.map((l) => l.id).filter((id) => pickedLabels.value.includes(String(id)))
      const { data } = await props.api.setWorkflowLabels(props.graphId, ids)
      emit('saved', { labels: Array.isArray(data?.labels) ? data.labels : items.value.filter((l) => ids.includes(l.id)) })
      notify.success(ids.length ? `Labels saved (${ids.length}).` : 'Labels removed.')
    }
    emit('update:open', false)
  } catch (e) {
    error.value = said(e, props.mode === 'folder' ? 'The workflow was not moved' : 'The labels were not saved')
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.wfo { display: grid; gap: 12px; }
.wfo-set { display: grid; gap: 2px; min-width: 0; margin: 0; padding: 0; border: 0; max-height: 320px; overflow: auto; }
.wfo-row { display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 4px 6px; border-radius: 6px; font-size: 13px; color: var(--vm-ink); cursor: pointer; }
.wfo-row:hover { background: var(--vm-surface-soft); }
.wfo-row input { accent-color: var(--vm-primary); }
.wfo-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--vm-line-2); }
.wfo-dot--red { background: var(--vm-red-ink); }
.wfo-dot--amber, .wfo-dot--orange, .wfo-dot--yellow { background: var(--vm-amber-ink); }
.wfo-dot--green { background: var(--vm-green-ink); }
.wfo-dot--blue { background: var(--vm-link); }
.wfo-dot--violet, .wfo-dot--purple { background: var(--vm-violet-ink); }
.wfo-help { margin: 0; font-size: 12px; color: var(--vm-ink-faint); }
.wfo-err { margin: 0; font-size: 12px; color: var(--vm-red-ink); }
.wfo-link { padding: 0; border: 0; background: none; color: var(--vm-link); font: inherit; text-decoration: underline; cursor: pointer; }
.wfo-btn { min-height: 34px; padding: 6px 14px; border: 1px solid var(--vm-line-2); border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px; cursor: pointer; }
.wfo-btn--primary { border-color: var(--vm-primary); background: var(--vm-primary); color: var(--wf-on-accent, #fff); font-weight: 600; }
.wfo-btn:disabled { opacity: .55; cursor: not-allowed; }
.wfo-btn:focus-visible, .wfo-row input:focus-visible, .wfo-link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
@media (pointer: coarse) { .wfo-btn, .wfo-row { min-height: 44px; } }
</style>
