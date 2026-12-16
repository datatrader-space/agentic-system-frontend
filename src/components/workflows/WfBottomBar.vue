<!--
  The builder's floating bottom bar (ADM-1413 plan §10.1).
    Run (split: Test the draft, Run published), Save (split: Save, Save and publish, Discard changes), Undo, Redo,
    Tidy up, Explain, Workflow settings, Versions, Notes (add a note), Add a step, Help (ADM-1570: the builder's Help, at the
    selected node's guide; shown to every role), and Collapse.
  Collapsed, it is a small bar with Run and Save and the button that opens it again (remembered in this browser).
  The keyboard shortcuts are the page's and do not change (Ctrl/⌘+Enter runs, Ctrl/⌘+S saves, N adds a step, ...).

  `role` follows the person's role (ADM-1339): a viewer sees no edit, Test or Run; a runner sees Run.
  `runBlocked` says why Run is not offered (a frame workflow, ADM-1351): Run stays focusable, aria-disabled and described
  by the page's note (`runBlockedBy`); Test the draft stays.
-->
<template>
  <div class="wfbb" :class="{ 'is-collapsed': collapsed }" role="toolbar" aria-label="Run, save and edit">
    <template v-if="can.run">
      <div class="wfbb-split">
        <button
          v-if="!running" type="button" class="wfb-btn is-primary wfbb-main" :class="{ 'is-blocked': !!runBlocked }" :disabled="disabled"
          :aria-disabled="runBlocked ? 'true' : undefined" :aria-describedby="runBlocked && runBlockedBy ? runBlockedBy : undefined"
          :title="runBlocked || `Run the published workflow (${mod}+Enter)`" @click="emit('run')"
        ><Icon icon="lucide:play" aria-hidden="true" />Run</button>
        <button v-else type="button" class="wfb-btn is-stop wfbb-main" :disabled="stopping" @click="emit('stop')">
          <Icon icon="lucide:square" aria-hidden="true" />{{ stopping ? 'Stopping…' : 'Stop' }}
        </button>
        <DropdownMenuRoot v-model:open="runMenu">
          <DropdownMenuTrigger class="wfb-btn is-primary wfbb-caret" aria-label="More ways to run" :disabled="disabled || running">
            <Icon icon="lucide:chevron-up" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent class="wfb-root wfb-layer wfb-menu" side="top" align="start" :side-offset="6">
              <DropdownMenuItem class="wfb-menu__item" @select="emit('test')"><Icon icon="lucide:flask-conical" aria-hidden="true" />Test the draft</DropdownMenuItem>
              <DropdownMenuItem class="wfb-menu__item" :disabled="!!runBlocked" @select="emit('run')"><Icon icon="lucide:play" aria-hidden="true" />Run published<kbd>{{ mod }}+Enter</kbd></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
      </div>
    </template>

    <div v-if="can.edit" class="wfbb-split">
      <button type="button" class="wfb-btn wfbb-main" :disabled="disabled || !dirty" :title="`Save (${mod}+S)`" @click="emit('save')">
        <Icon icon="lucide:save" aria-hidden="true" />Save
      </button>
      <DropdownMenuRoot v-model:open="saveMenu">
        <DropdownMenuTrigger class="wfb-btn wfbb-caret" aria-label="More ways to save" :disabled="disabled">
          <Icon icon="lucide:chevron-up" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent class="wfb-root wfb-layer wfb-menu" side="top" align="start" :side-offset="6">
            <DropdownMenuItem class="wfb-menu__item" :disabled="!dirty" @select="emit('save')"><Icon icon="lucide:save" aria-hidden="true" />Save<kbd>{{ mod }}+S</kbd></DropdownMenuItem>
            <DropdownMenuItem class="wfb-menu__item" :disabled="running" @select="emit('save-publish')"><Icon icon="lucide:upload" aria-hidden="true" />Save and publish</DropdownMenuItem>
            <DropdownMenuItem class="wfb-menu__item" :disabled="!dirty" @select="emit('discard')"><Icon icon="lucide:rotate-ccw" aria-hidden="true" />Discard changes</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
    </div>

    <template v-if="!collapsed">
      <span class="wfbb-sep" aria-hidden="true" />
      <template v-if="can.edit">
        <button type="button" class="wfb-icon-btn" :disabled="disabled || !canUndo" :aria-label="undoLabel ? `Undo ${undoLabel}` : 'Undo'" :title="`Undo (${mod}+Z)`" @click="emit('undo')"><Icon icon="lucide:undo-2" aria-hidden="true" /></button>
        <button type="button" class="wfb-icon-btn" :disabled="disabled || !canRedo" :aria-label="redoLabel ? `Redo ${redoLabel}` : 'Redo'" :title="`Redo (${mod}+Shift+Z)`" @click="emit('redo')"><Icon icon="lucide:redo-2" aria-hidden="true" /></button>
        <button type="button" class="wfb-btn wfbb-tidy" :disabled="disabled" aria-label="Tidy up" title="Lay the steps out neatly, left to right (Shift+Alt+T)" @click="emit('tidy')"><Icon icon="lucide:network" aria-hidden="true" />Tidy up</button>
      </template>
      <button type="button" class="wfb-icon-btn" :disabled="loading || explaining" :aria-label="explaining ? 'Explaining the workflow' : 'Explain the workflow'" title="Explain in plain words" @click="emit('explain')">
        <Icon :icon="explaining ? 'lucide:loader-circle' : 'lucide:message-square-text'" :class="{ 'wf-spin': explaining }" aria-hidden="true" />
      </button>
      <button type="button" class="wfb-icon-btn" :disabled="loading" aria-label="Workflow settings" title="Workflow settings" @click="emit('settings')"><Icon icon="lucide:settings-2" aria-hidden="true" /></button>
      <button type="button" class="wfb-icon-btn" :disabled="loading" aria-label="Versions" title="Versions" @click="emit('versions')"><Icon icon="lucide:history" aria-hidden="true" /></button>
      <template v-if="can.edit">
        <button type="button" class="wfb-icon-btn" :disabled="disabled" aria-label="Add a note" title="Add a note" @click="emit('note')"><Icon icon="lucide:sticky-note" aria-hidden="true" /></button>
        <button type="button" class="wfb-icon-btn wfbb-add" :disabled="disabled" aria-label="Add a step" title="Add a step (N)" @click="emit('add')"><Icon icon="lucide:plus" aria-hidden="true" /></button>
      </template>
      <button type="button" class="wfb-icon-btn" aria-label="Help" title="Help: how every node works" data-test="wfbb-help" @click="emit('help')"><Icon icon="lucide:circle-help" aria-hidden="true" /></button>
    </template>
    <button
      type="button" class="wfb-icon-btn" :aria-expanded="collapsed ? 'false' : 'true'" :aria-label="collapsed ? 'Show all the tools' : 'Collapse the bar'"
      :title="collapsed ? 'Show all the tools' : 'Collapse'" @click="emit('update:collapsed', !collapsed)"
    ><Icon :icon="collapsed ? 'lucide:chevrons-left-right' : 'lucide:chevrons-right-left'" aria-hidden="true" /></button>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { Icon } from '@iconify/vue'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import { workflowAbilities } from '@/utils/workflowAccess'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  role: { type: String, default: 'owner' },
  dirty: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  running: { type: Boolean, default: false },
  stopping: { type: Boolean, default: false },
  explaining: { type: Boolean, default: false },
  canUndo: { type: Boolean, default: false },
  canRedo: { type: Boolean, default: false },
  undoLabel: { type: String, default: '' },
  redoLabel: { type: String, default: '' },
  mod: { type: String, default: 'Ctrl' },
  collapsed: { type: Boolean, default: false },
  runBlocked: { type: String, default: '' },
  runBlockedBy: { type: String, default: '' },
})
const emit = defineEmits([
  'run', 'stop', 'test', 'save', 'save-publish', 'discard', 'undo', 'redo', 'tidy', 'explain', 'settings', 'versions',
  'note', 'add', 'help', 'update:collapsed',
])
const can = computed(() => workflowAbilities(props.role))
const runMenu = ref(false)
const saveMenu = ref(false)
</script>

<style scoped>
.wfbb {
  display: inline-flex; align-items: center; gap: 4px; min-height: 48px; padding: 6px; pointer-events: auto;
  border: 1px solid var(--wf-line); border-radius: 12px; background: color-mix(in srgb, var(--wf-surface) 94%, transparent);
  box-shadow: 0 6px 20px var(--wf-shadow-tint); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
}
.wfbb-split { display: inline-flex; align-items: stretch; }
.wfbb-split .wfbb-main { border-top-right-radius: 0; border-bottom-right-radius: 0; }
.wfbb-split .wfbb-caret { min-width: 30px; padding: 0 6px; margin-left: -1px; border-top-left-radius: 0; border-bottom-left-radius: 0; justify-content: center; }
.wfbb-sep { width: 1px; height: 22px; margin: 0 4px; background: var(--wf-line-2); }
.wfbb-add { background: var(--wf-accent-soft); color: var(--wf-accent-ink); }
@media (max-width: 640px) {
  .wfbb { flex-wrap: wrap; justify-content: center; max-width: calc(100vw - 24px); }
}
</style>
