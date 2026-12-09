<!-- Labels (ADM-1413, plan §10.2). With a `workflow`, the workflow's labels: tick the ones it carries and Save
     (PUT labels). Without one, the workspace's labels to manage: rename, recolour, delete (after the app's confirm).
     Both can add a new label (a name and one of the server's colours). `org` is the page's useWorkflowOrganize().
     Emits update:open and saved(labels) after a workflow's labels were saved. -->
<template>
  <AppDialog :open="open" :title="title" size="sm" @update:open="emit('update:open', $event)">
    <p v-if="!org.labels.value.length" class="wf-lb__faint">No labels yet. Add the first one below.</p>

    <fieldset v-else-if="workflow" class="wf-lb__list">
      <legend class="wf-lb__sr">Labels of {{ workflow.name }}</legend>
      <label v-for="l in org.labels.value" :key="l.id" class="wf-lb__row wf-lb__row--pick">
        <input v-model="picked" type="checkbox" :value="String(l.id)" name="wf-labels" />
        <WfLabelChip :name="l.name" :color="l.color" />
      </label>
    </fieldset>

    <ul v-else class="wf-lb__list" role="list">
      <li v-for="l in org.labels.value" :key="l.id" class="wf-lb__row">
        <form v-if="editing === l.id" class="wf-lb__form" @submit.prevent="saveEdit(l)">
          <label class="wf-lb__sr" :for="`wf-lb-name-${l.id}`">Name of {{ l.name }}</label>
          <input :id="`wf-lb-name-${l.id}`" ref="editInput" v-model="editName" name="label-name" autocomplete="off" maxlength="60" class="wf-lb__input"
            @keydown.esc.prevent.stop="editing = null" />
          <ColorPick v-model="editColor" :colors="org.colors.value" :name="`wf-lb-color-${l.id}`" />
          <div class="wf-lb__actions">
            <button type="button" class="wf-lb__link" @click="editing = null">Cancel</button>
            <button type="submit" class="wf-lb__link" :disabled="!editName.trim()">Save</button>
          </div>
        </form>
        <template v-else>
          <WfLabelChip :name="l.name" :color="l.color" />
          <span class="wf-lb__count">{{ l.workflow_count ?? 0 }} workflow{{ (l.workflow_count ?? 0) === 1 ? '' : 's' }}</span>
          <template v-if="org.canEdit.value">
            <button type="button" class="wf-lb__icon" :aria-label="`Edit label ${l.name}`" @click="startEdit(l)"><Icon icon="lucide:pencil" aria-hidden="true" /></button>
            <button type="button" class="wf-lb__icon wf-lb__icon--danger" :aria-label="`Delete label ${l.name}`" @click="remove(l)"><Icon icon="lucide:trash-2" aria-hidden="true" /></button>
          </template>
        </template>
      </li>
    </ul>

    <form v-if="org.canEdit.value" class="wf-lb__form wf-lb__new" @submit.prevent="add">
      <label class="wf-lb__label" for="wf-lb-new">New label</label>
      <input id="wf-lb-new" v-model="newName" name="label-name" autocomplete="off" maxlength="60" class="wf-lb__input" placeholder="Label name…" />
      <ColorPick v-model="newColor" :colors="org.colors.value" name="wf-lb-new-color" />
      <div class="wf-lb__actions">
        <button type="submit" class="wf-lb__btn" :disabled="!newName.trim() || busy">Add label</button>
      </div>
    </form>

    <template v-if="workflow" #footer>
      <button type="button" class="wf-lb__btn" @click="emit('update:open', false)">Cancel</button>
      <button type="button" class="wf-lb__btn wf-lb__btn--primary" :disabled="busy" @click="save">{{ busy ? 'Saving…' : 'Save labels' }}</button>
    </template>
  </AppDialog>
</template>

<script setup>
import { ref, computed, watch, nextTick, h } from 'vue'
import { Icon } from '@iconify/vue'
import AppDialog from '../common/AppDialog.vue'
import WfLabelChip from './WfLabelChip.vue'
import { labelColor } from './labelColors'
import { confirm } from '@/composables/useConfirm'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  open: { type: Boolean, default: false },
  workflow: { type: Object, default: null },
  org: { type: Object, required: true },
})
const emit = defineEmits(['update:open', 'saved'])

// The colour choice: real radio buttons (arrow keys between them), each named, so the colour is never only a colour.
const ColorPick = {
  props: { modelValue: { type: String, default: 'gray' }, colors: { type: Array, default: () => [] }, name: { type: String, required: true } },
  emits: ['update:modelValue'],
  setup(p, { emit: up }) {
    return () => h('fieldset', { class: 'wf-lb__colors' }, [
      h('legend', { class: 'wf-lb__sr' }, 'Colour'),
      ...p.colors.map((c) => h('label', { class: 'wf-lb__swatch', title: c }, [
        h('input', {
          type: 'radio', name: p.name, value: c, checked: p.modelValue === c, 'aria-label': c,
          onChange: () => up('update:modelValue', c),
        }),
        h('span', { 'aria-hidden': 'true', style: { background: labelColor(c) } }),
      ])),
    ])
  },
}

const title = computed(() => (props.workflow ? `Labels of “${props.workflow.name}”` : 'Labels'))
const busy = ref(false)
const picked = ref([])
const newName = ref('')
const newColor = ref('gray')
const editing = ref(null)
const editName = ref('')
const editColor = ref('gray')
const editInput = ref(null)

watch(() => [props.open, props.workflow], () => {
  if (!props.open) return
  picked.value = (props.workflow?.labels || []).map((l) => String(l.id))
  newName.value = ''
  newColor.value = 'gray'
  editing.value = null
}, { immediate: true })

async function add() {
  const name = newName.value.trim()
  if (!name || busy.value) return
  busy.value = true
  try {
    const label = await props.org.createLabel({ name, color: newColor.value })
    if (label) {
      newName.value = ''
      if (props.workflow && label.id != null) picked.value = [...picked.value, String(label.id)]
    }
  } finally {
    busy.value = false
  }
}

async function save() {
  if (busy.value) return
  busy.value = true
  try {
    const ids = props.org.labels.value.map((l) => l.id).filter((id) => picked.value.includes(String(id)))
    const data = await props.org.setLabels(props.workflow, ids)
    if (data) {
      emit('saved', Array.isArray(data.labels) ? data.labels : props.org.labels.value.filter((l) => ids.includes(l.id)))
      emit('update:open', false)
    }
  } finally {
    busy.value = false
  }
}

async function startEdit(l) {
  editing.value = l.id
  editName.value = l.name
  editColor.value = l.color || 'gray'
  await nextTick()
  const el = Array.isArray(editInput.value) ? editInput.value[0] : editInput.value
  el?.focus?.()
}

async function saveEdit(l) {
  const name = editName.value.trim()
  if (!name) return
  const payload = {}
  if (name !== l.name) payload.name = name
  if (editColor.value !== l.color) payload.color = editColor.value
  if (!Object.keys(payload).length) { editing.value = null; return }
  if (await props.org.updateLabel(l, payload)) editing.value = null
}

async function remove(l) {
  const n = l.workflow_count ?? 0
  const ok = await confirm({
    title: 'Delete label?',
    message: `Delete the label "${l.name}"? It is taken off ${n} workflow${n === 1 ? '' : 's'}; the workflows themselves stay.`,
    confirmText: 'Delete label',
    danger: true,
  })
  if (ok) await props.org.deleteLabel(l)
}
</script>

<style scoped>
.wf-lb__sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
.wf-lb__faint { font-size: 13px; color: var(--vm-ink-soft); }
.wf-lb__list { margin: 0; padding: 0; border: 0; list-style: none; display: flex; flex-direction: column; gap: 2px; max-height: 45vh; overflow-y: auto; overscroll-behavior: contain; }
.wf-lb__row { display: flex; align-items: center; gap: 8px; min-height: 38px; padding: 0 8px; border-radius: 8px; min-width: 0; }
.wf-lb__row--pick { cursor: pointer; }
.wf-lb__row--pick:hover { background: var(--vm-surface-soft); }
.wf-lb__row input[type="checkbox"] { accent-color: var(--vm-primary); width: 16px; height: 16px; flex-shrink: 0; }
.wf-lb__row input[type="checkbox"]:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.wf-lb__count { margin-left: auto; flex-shrink: 0; font-size: 11px; color: var(--vm-ink-faint); font-variant-numeric: tabular-nums; }
.wf-lb__icon {
  display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; flex-shrink: 0;
  border: none; border-radius: 6px; background: none; color: var(--vm-ink-soft); cursor: pointer;
}
.wf-lb__icon:hover { background: var(--vm-surface-soft); color: var(--vm-ink); }
.wf-lb__icon--danger:hover { background: var(--vm-red-soft); color: var(--vm-red-ink); }
.wf-lb__icon:focus-visible, .wf-lb__link:focus-visible, .wf-lb__btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wf-lb__form { display: flex; flex-direction: column; gap: 8px; width: 100%; padding: 6px 0; }
.wf-lb__new { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--vm-border); }
.wf-lb__label { font-size: 12px; font-weight: 700; color: var(--vm-ink-soft); }
.wf-lb__input {
  height: 34px; padding: 0 10px; border: 1px solid var(--vm-line-2); border-radius: 8px;
  background: var(--vm-surface); color: var(--vm-ink); font-size: 13px;
}
.wf-lb__input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 0; }
.wf-lb__actions { display: flex; justify-content: flex-end; gap: 6px; }
.wf-lb__link {
  min-height: 30px; padding: 0 8px; border: none; border-radius: 6px; background: none;
  color: var(--vm-link); font-size: 12px; font-weight: 700; cursor: pointer;
}
.wf-lb__link:disabled, .wf-lb__btn:disabled { opacity: .6; cursor: not-allowed; }
.wf-lb__btn {
  display: inline-flex; align-items: center; height: 34px; padding: 0 14px; border: 1px solid var(--vm-line-2); border-radius: 8px;
  background: var(--vm-surface); color: var(--vm-ink-soft); font-size: 12px; font-weight: 850; cursor: pointer;
}
.wf-lb__btn--primary { border-color: transparent; background: var(--vm-primary); color: #fff; }

.wf-lb__form :deep(.wf-lb__colors) { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; border: 0; }
.wf-lb__form :deep(.wf-lb__swatch) { position: relative; display: inline-flex; cursor: pointer; }
.wf-lb__form :deep(.wf-lb__swatch input) { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
.wf-lb__form :deep(.wf-lb__swatch span) {
  width: 24px; height: 24px; border-radius: 999px; border: 2px solid var(--vm-surface);
  box-shadow: 0 0 0 1px var(--vm-line-2);
}
.wf-lb__form :deep(.wf-lb__swatch input:checked + span) { box-shadow: 0 0 0 2px var(--vm-ink); }
.wf-lb__form :deep(.wf-lb__swatch input:focus-visible + span) { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
@media (hover: none), (pointer: coarse) {
  .wf-lb__icon { width: 44px; height: 44px; }
  .wf-lb__row { min-height: 44px; }
  .wf-lb__form :deep(.wf-lb__swatch span) { width: 32px; height: 32px; }
}
</style>
