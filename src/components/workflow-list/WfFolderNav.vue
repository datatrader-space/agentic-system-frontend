<!-- The Workflows page's folders (ADM-1413, plan §10.2): All workflows, each folder with its count, No folder, and
     + New folder. A folder's menu renames it (in place) or deletes it (after the app's confirm). A workflow card dragged
     onto a row moves it there; the card's "Move to folder" is the keyboard way to do the same.

     Props: folders [{ id, name, workflow_count }], selected ('all' | 'none' | id), canEdit, loading, error, dragging.
     Emits: select(value), create(name), rename(folder, name), remove(folder), drop(folderId | null, workflowId), retry. -->
<template>
  <nav class="wf-folders" aria-label="Folders">
    <h2 class="wf-folders__title">Folders</h2>
    <p v-if="error" class="wf-folders__error" role="alert">
      {{ error }}
      <button type="button" class="wf-folders__link" @click="emit('retry')">Try again</button>
    </p>
    <ul class="wf-folders__list" role="list">
      <li>
        <button type="button" class="wf-folder" :class="{ 'is-on': selected === 'all' }" :aria-current="selected === 'all' ? 'true' : undefined"
          @click="emit('select', 'all')">
          <Icon icon="lucide:layers" aria-hidden="true" class="wf-folder__icon" />
          <span class="wf-folder__name">All workflows</span>
        </button>
      </li>
      <li v-if="loading" class="wf-folders__faint" role="status">Loading folders…</li>
      <li v-for="f in folders" :key="f.id" class="wf-folder-row"
        :class="{ 'is-drop': dropOn === f.id }"
        @dragover="onDragOver($event, f.id)" @dragleave="onDragLeave(f.id)" @drop="onDrop($event, f.id)">
        <form v-if="renaming === f.id" class="wf-folder-edit" @submit.prevent="saveRename(f)">
          <label class="wf-sr" :for="`wf-rename-${f.id}`">New name for {{ f.name }}</label>
          <input :id="`wf-rename-${f.id}`" ref="renameInput" v-model="draft" name="folder-name" autocomplete="off" maxlength="120"
            @keydown.esc.prevent="cancelRename" />
          <button type="submit" class="wf-folders__link" :disabled="!draft.trim()">Save</button>
          <button type="button" class="wf-folders__link" @click="cancelRename">Cancel</button>
        </form>
        <template v-else>
          <button type="button" class="wf-folder" :class="{ 'is-on': selected === f.id }" :aria-current="selected === f.id ? 'true' : undefined"
            @click="emit('select', f.id)">
            <Icon icon="lucide:folder" aria-hidden="true" class="wf-folder__icon" />
            <span class="wf-folder__name">{{ f.name }}</span>
            <span class="wf-folder__count" aria-hidden="true">{{ f.workflow_count ?? 0 }}</span>
            <span class="wf-sr">, {{ f.workflow_count ?? 0 }} workflow{{ (f.workflow_count ?? 0) === 1 ? '' : 's' }}</span>
          </button>
          <DropdownMenuRoot v-if="canEdit">
            <DropdownMenuTrigger class="wf-folder__menu" :aria-label="`Folder actions for ${f.name}`">
              <Icon icon="lucide:ellipsis-vertical" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent class="wf-menu" align="end" :side-offset="4">
                <DropdownMenuItem class="wf-menu__item" @select="startRename(f)"><Icon icon="lucide:pencil" aria-hidden="true" />Rename</DropdownMenuItem>
                <DropdownMenuItem class="wf-menu__item wf-menu__item--danger" @select="emit('remove', f)"><Icon icon="lucide:trash-2" aria-hidden="true" />Delete folder</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenuRoot>
        </template>
      </li>
      <li class="wf-folder-row" :class="{ 'is-drop': dropOn === 'none' }"
        @dragover="onDragOver($event, 'none')" @dragleave="onDragLeave('none')" @drop="onDrop($event, 'none')">
        <button type="button" class="wf-folder" :class="{ 'is-on': selected === 'none' }" :aria-current="selected === 'none' ? 'true' : undefined"
          @click="emit('select', 'none')">
          <Icon icon="lucide:folder-x" aria-hidden="true" class="wf-folder__icon" />
          <span class="wf-folder__name">No folder</span>
        </button>
      </li>
    </ul>
    <template v-if="canEdit">
      <form v-if="adding" class="wf-folder-edit mt-1" @submit.prevent="saveNew">
        <label class="wf-sr" for="wf-new-folder">Folder name</label>
        <input id="wf-new-folder" ref="newInput" v-model="draft" name="folder-name" autocomplete="off" maxlength="120"
          placeholder="Folder name…" @keydown.esc.prevent="adding = false" />
        <button type="submit" class="wf-folders__link" :disabled="!draft.trim()">Create</button>
        <button type="button" class="wf-folders__link" @click="adding = false">Cancel</button>
      </form>
      <button v-else type="button" class="wf-folder wf-folder--add" @click="startNew">
        <Icon icon="lucide:folder-plus" aria-hidden="true" class="wf-folder__icon" />
        <span class="wf-folder__name">New folder</span>
      </button>
    </template>
  </nav>
</template>

<script setup>
import { ref, nextTick } from 'vue'
import { Icon } from '@iconify/vue'
import { DropdownMenuRoot, DropdownMenuTrigger, DropdownMenuPortal, DropdownMenuContent, DropdownMenuItem } from 'reka-ui'
import { WORKFLOW_DRAG_TYPE as DRAG_TYPE } from './workflowDrag'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

defineProps({
  folders: { type: Array, default: () => [] },
  selected: { type: [String, Number], default: 'all' },
  canEdit: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  dragging: { type: Boolean, default: false },
})
const emit = defineEmits(['select', 'create', 'rename', 'remove', 'drop', 'retry'])

const draft = ref('')
const renaming = ref(null)
const adding = ref(false)
const renameInput = ref(null)
const newInput = ref(null)
const dropOn = ref(null)

const focusFirst = (r) => { const el = Array.isArray(r.value) ? r.value[0] : r.value; el?.focus?.() }

async function startRename(f) {
  adding.value = false
  renaming.value = f.id
  draft.value = f.name
  await nextTick()
  focusFirst(renameInput)
}
function cancelRename() { renaming.value = null; draft.value = '' }
function saveRename(f) {
  const name = draft.value.trim()
  if (!name) return
  renaming.value = null
  if (name !== f.name) emit('rename', f, name)
}

async function startNew() {
  renaming.value = null
  draft.value = ''
  adding.value = true
  await nextTick()
  focusFirst(newInput)
}
function saveNew() {
  const name = draft.value.trim()
  if (!name) return
  adding.value = false
  draft.value = ''
  emit('create', name)
}

const carriesWorkflow = (e) => Array.from(e.dataTransfer?.types || []).includes(DRAG_TYPE)
function onDragOver(e, target) {
  if (!carriesWorkflow(e)) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'move'
  dropOn.value = target
}
function onDragLeave(target) { if (dropOn.value === target) dropOn.value = null }
function onDrop(e, target) {
  dropOn.value = null
  if (!carriesWorkflow(e)) return
  e.preventDefault()
  const id = e.dataTransfer.getData(DRAG_TYPE)
  if (id) emit('drop', target === 'none' ? null : target, id)
}
</script>

<style scoped>
.wf-folders { min-width: 0; }
.wf-folders__title { margin: 0 0 6px; padding: 0 8px; font-size: 12px; font-weight: 800; color: var(--vm-ink-faint); }
.wf-folders__list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 2px; }
.wf-folders__faint { padding: 6px 8px; font-size: 12px; color: var(--vm-ink-faint); }
.wf-folders__error { margin: 0 0 8px; padding: 8px; border-radius: 8px; background: var(--vm-red-soft); color: var(--vm-red-ink); font-size: 12px; }
.wf-folders__link {
  display: inline-flex; align-items: center; min-height: 28px; padding: 0 6px; border: none; border-radius: 6px;
  background: none; color: var(--vm-link); font-size: 12px; font-weight: 700; cursor: pointer;
}
.wf-folders__link:disabled { opacity: .5; cursor: not-allowed; }
.wf-folders__link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wf-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }

.wf-folder-row { position: relative; display: flex; align-items: center; border-radius: 8px; }
.wf-folder-row.is-drop { outline: 2px dashed var(--vm-primary); outline-offset: -2px; background: var(--vm-primary-soft); }
.wf-folder {
  display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; min-height: 34px; padding: 0 8px;
  border: none; border-radius: 8px; background: none; color: var(--vm-ink-soft);
  font-size: 13px; font-weight: 600; text-align: left; cursor: pointer;
  transition: background-color .15s var(--vm-ease2), color .15s var(--vm-ease2);
}
.wf-folder:hover { background: var(--vm-surface-soft); color: var(--vm-ink); }
.wf-folder:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: -2px; }
.wf-folder.is-on { background: var(--vm-primary-soft); color: var(--vm-link); }
.wf-folder--add { width: 100%; margin-top: 4px; color: var(--vm-link); }
.wf-folder__icon { flex-shrink: 0; width: 15px; height: 15px; }
.wf-folder__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wf-folder__count { flex-shrink: 0; font-size: 11px; color: var(--vm-ink-faint); font-variant-numeric: tabular-nums; }
.wf-folder__menu {
  display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 28px; height: 28px;
  border: none; border-radius: 6px; background: none; color: var(--vm-ink-faint); cursor: pointer;
}
.wf-folder__menu:hover, .wf-folder__menu[data-state="open"] { background: var(--vm-surface-soft); color: var(--vm-ink); }
.wf-folder__menu:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: -2px; }
.wf-folder-edit { display: flex; align-items: center; gap: 2px; width: 100%; padding: 2px 0; }
.wf-folder-edit input {
  flex: 1; min-width: 0; height: 32px; padding: 0 8px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background: var(--vm-surface); color: var(--vm-ink); font-size: 13px;
}
.wf-folder-edit input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 0; }

.wf-menu {
  z-index: 60; min-width: 170px; padding: 4px; border: 1px solid var(--vm-line-2); border-radius: 8px;
  background: var(--vm-surface); box-shadow: var(--vm-shadow-m);
}
.wf-menu__item {
  display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 10px; border-radius: 6px;
  font-size: 13px; color: var(--vm-ink); cursor: pointer; outline: none;
}
.wf-menu__item[data-highlighted] { background: var(--vm-surface-soft); }
.wf-menu__item--danger { color: var(--vm-red-ink); }
.wf-menu__item--danger[data-highlighted] { background: var(--vm-red-soft); }

@media (hover: none), (pointer: coarse) {
  .wf-folder, .wf-menu__item { min-height: 44px; }
  .wf-folder__menu { width: 44px; height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  .wf-folder { transition: none; }
}
</style>
