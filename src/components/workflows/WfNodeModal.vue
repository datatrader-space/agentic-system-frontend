<!--
  The compact step window (ADM-1413 plan §4). Opened by double-click or Enter on a step (WorkflowBuilder mounts it):

    <WfNodeModal v-model:open="nodeOpen" :node-id="openNodeId" :doc="doc" :history="history" :run="run" :catalog="catalog" />

  Props: open, nodeId, doc (useWorkflowDoc), history (useWorkflowHistory), run (useWorkflowRun), catalog
  (useWorkflowCatalog); optional `validation` = the last Validate answer { errors, warnings }, shown under the fields
  it names; `readOnly` (a viewer or runner: everything is shown, nothing can be changed, there is no Save) and `canRun`
  (false hides the tests of the draft); `askInputs` (the page's Run dialog). Emits only update:open.

  LAYOUT. A panel docked to the right of the screen, about 460 px wide and full height; Expand widens the SAME window to
  about 900 px (there is no second window). Below 640 px it is a full-width sheet. Focusing a field that takes earlier
  results opens the mapping panel (WfMappingPanel) to the LEFT of the window.
  - Header: the step's icon, "<app or category> · <action or step>", the step's name (click to rename), and the menu
    (Duplicate, Turn off, Delete), Expand, Help and Close buttons.
  - Tabs: Settings, Output (the last run's output as a tree, with an iteration picker), and Agent or Model on a Run
    agent or Model call step.
  - Footer: "Show advanced settings", the more menu (Test this step), Cancel and Save.

  SAVING (plan §4.5). Edits stay in the window (the node editor's draft) until Save, which writes them as ONE history
  entry, so one undo reverses the save. Cancel, Escape, Close and a click outside discard them, asking first (the app's
  confirm dialog) when anything changed. "Test this step" saves the draft first, then runs the DRAFT workflow as a dry
  run up to this step (D4). Duplicate waits for a save (it copies the saved step); Delete asks, then removes the step.

  Focus is trapped in the window (Reka Dialog), Esc asks to close, and focus goes back to the step on the canvas (the
  element that opened the window, useOpenerFocus).
-->
<template>
  <DialogRoot :open="open" @update:open="(v) => (v ? emit('update:open', true) : requestClose())">
    <DialogPortal>
      <DialogOverlay class="wfw-overlay" />
      <DialogContent
        class="wfw wf-tokens" :class="{ 'wfw--wide': wide, 'wfw--mapping': showMapping }"
        aria-modal="true" :aria-describedby="undefined"
        @open-auto-focus="onOpenAutoFocus" @close-auto-focus="onCloseAutoFocus"
        @escape-key-down="onEscape" @interact-outside="onOutside"
      >
        <WfMappingPanel
          v-if="showMapping" class="wfw-map" :last-run-error="lastRunError"
          @close="editor.mapOpen.value = false" @reload-last-run="loadLastRun"
        />

        <div class="wfw-main" @focusin="onFocusIn">
          <header class="wfw-head">
            <span class="wfw-icon" :style="{ color: accent, borderColor: accent }" aria-hidden="true"><Icon :icon="icon" /></span>
            <div class="wfw-titles">
              <p class="wfw-kind" translate="no">{{ kindLine }}</p>
              <form v-if="renaming" class="wfw-rename" @submit.prevent="finishRename(true)">
                <label class="wfw-sr" :for="`${uid}-rename`">Step name</label>
                <input
                  :id="`${uid}-rename`" ref="renameEl" v-model="renameValue" class="wfw-rename-in" type="text" name="step-name"
                  maxlength="120" autocomplete="off" :placeholder="def?.label || type"
                  @keydown.esc.stop.prevent="finishRename(false)" @blur="finishRename(true)"
                >
              </form>
              <DialogTitle v-else as-child>
                <h2 class="wfw-title">
                  <button v-if="!readOnly && editor.node.value" type="button" class="wfw-title-btn" :title="`Rename ${title}`" @click="startRename">
                    <span class="wfw-title-text">{{ title }}</span><Icon icon="lucide:pencil" class="wfw-pen" aria-hidden="true" />
                  </button>
                  <span v-else class="wfw-title-text">{{ title }}</span>
                </h2>
              </DialogTitle>
            </div>
            <div class="wfw-actions">
              <DropdownMenuRoot v-if="!readOnly && editor.node.value" v-model:open="menuOpen" :modal="false">
                <DropdownMenuTrigger class="wfw-icon-btn" aria-label="Step actions" title="Step actions">
                  <Icon icon="lucide:ellipsis" aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuContent class="wfb-root wfb-layer wfb-menu wfw-menu" align="end" :side-offset="6">
                    <DropdownMenuItem class="wfb-menu__item" :disabled="dirty" @select="duplicateStep">
                      <Icon icon="lucide:copy" aria-hidden="true" />{{ dirty ? 'Duplicate (save first)' : 'Duplicate' }}
                    </DropdownMenuItem>
                    <DropdownMenuItem v-if="canOff" class="wfb-menu__item" @select="toggleOff">
                      <Icon :icon="off ? 'lucide:circle-play' : 'lucide:circle-slash'" aria-hidden="true" />{{ off ? 'Turn on' : 'Turn off' }}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator class="wfb-menu__sep" />
                    <DropdownMenuItem class="wfb-menu__item is-danger" @select="deleteStep">
                      <Icon icon="lucide:trash-2" aria-hidden="true" />Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenuPortal>
              </DropdownMenuRoot>
              <button type="button" class="wfw-icon-btn" :aria-pressed="wide ? 'true' : 'false'" :aria-label="wide ? 'Make the window narrow' : 'Expand the window'" :title="wide ? 'Narrow' : 'Expand'" @click="wide = !wide">
                <Icon :icon="wide ? 'lucide:minimize-2' : 'lucide:maximize-2'" aria-hidden="true" />
              </button>
              <button type="button" class="wfw-icon-btn" :aria-expanded="helpOpen ? 'true' : 'false'" :aria-controls="`${uid}-help`" aria-label="Help for this step" title="Help" @click="helpOpen = !helpOpen">
                <Icon icon="lucide:circle-help" aria-hidden="true" />
              </button>
              <button type="button" class="wfw-icon-btn" aria-label="Close" title="Close" @click="requestClose">
                <Icon icon="lucide:x" aria-hidden="true" />
              </button>
            </div>
          </header>

          <div v-if="helpOpen" :id="`${uid}-help`" class="wfw-help" role="note">
            <p>{{ helpText }}</p>
            <p v-if="editor.node.value" class="wfw-help-id">Id <code translate="no">{{ editor.node.value.id }}</code>. Later steps read this one as <code translate="no">{{ selfToken }}</code>.</p>
          </div>

          <p v-if="!editor.node.value" class="wfw-gone" role="alert">This step is no longer in the workflow.</p>

          <template v-else>
            <div class="wfw-tabs" role="tablist" aria-label="Step window" @keydown="onTabKey">
              <button
                v-for="t in tabs" :id="`${uid}-tab-${t.id}`" :key="t.id" ref="tabEls" type="button" role="tab" class="wfw-tab"
                :aria-selected="tab === t.id ? 'true' : 'false'" :aria-controls="`${uid}-panel`" :tabindex="tab === t.id ? 0 : -1"
                @click="tab = t.id"
              >{{ t.label }}</button>
            </div>

            <div :id="`${uid}-panel`" class="wfw-body" role="tabpanel" :aria-labelledby="`${uid}-tab-${tab}`">
              <WfNodeOutputPane v-if="tab === 'output'" />
              <template v-else>
                <p v-if="off" class="wfw-off" role="status"><Icon icon="lucide:circle-slash" aria-hidden="true" /><span><strong>This step is turned off.</strong> {{ offText }}</span></p>
                <ul v-if="topIssues.length" class="wfw-issues">
                  <li v-for="i in topIssues" :key="i.message" :class="`wfw-issue--${i.level}`" :role="i.level === 'error' ? 'alert' : undefined">
                    <Icon :icon="i.level === 'error' ? 'lucide:circle-alert' : 'lucide:triangle-alert'" aria-hidden="true" />{{ i.message }}
                  </li>
                </ul>
                <InteropNote v-if="tab === 'settings'" />
                <NodeSettings :key="`${nodeId}:${tab}`" :tab="tab" />
              </template>
            </div>
          </template>

          <footer class="wfw-foot">
            <label class="wfw-adv">
              <input v-model="advanced" type="checkbox" role="switch" class="wfw-adv-in">
              <span class="wfw-adv-track" aria-hidden="true"><span class="wfw-adv-dot" /></span>
              Show advanced settings
            </label>
            <p class="wfw-status" role="status" :title="footStatus || undefined">{{ footStatus }}</p>
            <DropdownMenuRoot v-if="editor.node.value && canRun && !attached" v-model:open="moreOpen" :modal="false">
              <DropdownMenuTrigger class="wfw-btn" aria-label="More step actions" :disabled="run.running.value || run.starting.value">
                <Icon :icon="run.starting.value ? 'lucide:loader-circle' : 'lucide:flask-conical'" :class="{ 'wfw-spin': run.starting.value }" aria-hidden="true" />
                <Icon icon="lucide:chevron-up" aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuPortal>
                <DropdownMenuContent class="wfb-root wfb-layer wfb-menu wfw-menu" side="top" align="end" :side-offset="6">
                  <DropdownMenuItem class="wfb-menu__item" :disabled="run.running.value || run.starting.value" @select="testThisStep">
                    <Icon icon="lucide:flask-conical" aria-hidden="true" />{{ dirty && !readOnly ? 'Save and test this step' : 'Test this step' }}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenuPortal>
            </DropdownMenuRoot>
            <template v-if="readOnly || !editor.node.value">
              <button type="button" class="wfw-btn" @click="requestClose">Close</button>
            </template>
            <template v-else>
              <button type="button" class="wfw-btn" @click="requestClose">Cancel</button>
              <button type="button" class="wfw-btn wfw-btn--primary" :disabled="editor.hasProblems.value" @click="saveAndClose">Save</button>
            </template>
          </footer>
          <p class="wfw-sr" aria-live="polite">{{ editor.announcement.value }}</p>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, toRef, useId, watch } from 'vue'
import {
  DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle,
  DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger,
} from 'reka-ui'
import { Icon } from '@iconify/vue'
import { useOpenerFocus } from '@/components/common/appOverlayFocus'
import { confirm, confirmState } from '@/composables/useConfirm'
import { WF_CATEGORIES, wfCategory } from '@/config/wfNodeDefinitions'
import WfMappingPanel from './WfMappingPanel.vue'
import WfNodeOutputPane from './WfNodeOutputPane.vue'
import NodeSettings from './settings/NodeSettings.vue'
import InteropNote from './settings/InteropNote.vue'
import { createNodeEditor, provideNodeEditor } from './settings/nodeEditor'
import { findTool } from './settings/toolParams'
import { OFF_EXPLAINED, canTurnOff, nodeIcon, nodeIsOff } from './wfNodeData'
import { presetOf } from './agentPresets'
import { copyText, parseClip, pasteOps } from './wfClipboard'
import { isAttachedType } from './aiAttach'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  open: { type: Boolean, default: false },
  nodeId: { type: String, default: null },
  doc: { type: Object, required: true },
  history: { type: Object, required: true },
  run: { type: Object, required: true },
  catalog: { type: Object, default: null },
  validation: { type: Object, default: null },
  readOnly: { type: Boolean, default: false },
  canRun: { type: Boolean, default: true },
  // The page's Run dialog, opened for a test when the manual trigger declares an image input (ADM-1351).
  askInputs: { type: Function, default: null },
})
const emit = defineEmits(['update:open'])

const editor = createNodeEditor({
  nodeId: toRef(props, 'nodeId'), doc: props.doc, history: props.history, run: props.run, catalog: props.catalog,
  validation: () => props.validation, readOnly: () => props.readOnly, canRun: () => props.canRun,
  askInputs: (opts) => props.askInputs?.(opts),
})
provideNodeEditor(editor)
const run = props.run
const uid = `wfw-${useId()}`

const type = computed(() => editor.type.value)
const def = computed(() => editor.def.value)
// A built-in agent step (ADM-1471) is named and drawn as its preset, and has no Agent tab: its agent is fixed.
const preset = computed(() => presetOf(type.value, editor.data.value))
const title = computed(() => editor.data.value.label || preset.value?.label || def.value?.label || type.value || 'Step')
const icon = computed(() => nodeIcon(type.value, editor.data.value))
// The category colour token, with the app's ink when the builder's tokens are not in scope.
const accent = computed(() => `var(${WF_CATEGORIES[wfCategory(type.value)].token}, var(--vm-ink-soft))`)
const selfToken = computed(() => `{{nodes.${editor.node.value?.id}.output}}`)
const dirty = computed(() => editor.dirty.value)
const advanced = editor.advanced

// "<app or category> · <action or step>": a tool step names its tool's app and the tool; an MCP step its server.
const tool = computed(() => (type.value === 'action.tool' ? findTool(props.catalog?.tools?.value, editor.data.value.tool) : null))
function titleCase(s) { return String(s || '').replace(/[_-]+/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) }
const kindLine = computed(() => {
  const d = editor.data.value
  if (type.value === 'action.tool' && d.tool) {
    const app = tool.value?.category || tool.value?.provider || String(d.tool).split('_')[0]
    return `${titleCase(app)} · ${tool.value?.display_name || tool.value?.label || d.tool}`
  }
  if (type.value === 'action.mcp_tool' && (d.server_name || d.tool_name)) return `${d.server_name || 'MCP'} · ${d.tool_name || 'tool'}`
  return `${WF_CATEGORIES[wfCategory(type.value)].label} · ${preset.value?.label || def.value?.label || type.value}`
})
const helpText = computed(() => tool.value?.description || preset.value?.sub || def.value?.hint || def.value?.sub || 'This step has no help text.')
const helpOpen = ref(false)
const wide = ref(false)

// ── tabs: Settings, Output, and Agent / Model only where the step has them ──
// An AI Agent's attached node (ADM-1471, aiAttach.js) never runs: it has its settings only, and no test.
const attached = computed(() => isAttachedType(type.value))
const tabs = computed(() => (attached.value ? [{ id: 'settings', label: 'Settings' }] : [
  { id: 'settings', label: 'Settings' },
  ...(type.value === 'agent.run' && !preset.value ? [{ id: 'agent', label: 'Agent' }] : []),
  ...(type.value === 'llm.call' ? [{ id: 'model', label: 'Model' }] : []),
  { id: 'output', label: 'Output' },
]))
const tab = ref('settings')
const tabEls = ref([])
watch(() => props.nodeId, () => { tab.value = 'settings' })
function onTabKey(e) {
  const list = tabs.value
  const i = list.findIndex((t) => t.id === tab.value)
  let next = null
  if (e.key === 'ArrowRight') next = (i + 1) % list.length
  else if (e.key === 'ArrowLeft') next = (i - 1 + list.length) % list.length
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = list.length - 1
  if (next === null) return
  e.preventDefault()
  tab.value = list[next].id
  nextTick(() => tabEls.value[next]?.focus())
}

// Findings shown under their own field (a data.<key> path) are not repeated at the top.
const FIELD_PATH = /^data\.[A-Za-z_]/
const topIssues = computed(() => editor.issues.value.filter((i) => !FIELD_PATH.test(i.path || '')
  && i.code !== 'config.secret_missing' && i.code !== 'config.secret_var_unknown' && !String(i.code || '').startsWith('approvers.')))

// ── turned off (ADM-1343): into the draft, like every other change ──
const off = computed(() => nodeIsOff(editor.data.value))
const canOff = computed(() => canTurnOff(type.value))
const offText = computed(() => OFF_EXPLAINED[type.value] || OFF_EXPLAINED.default)
function toggleOff() { editor.set('disabled', off.value ? undefined : true) }

// ── rename in the header (into the draft) ──
const renaming = ref(false)
const renameValue = ref('')
const renameEl = ref(null)
function startRename() {
  renameValue.value = editor.data.value.label || ''
  renaming.value = true
  nextTick(() => { renameEl.value?.focus(); renameEl.value?.select() })
}
function finishRename(keep) {
  if (!renaming.value) return
  renaming.value = false
  if (keep) editor.set('label', renameValue.value.trim() || undefined)
}

// ── the mapping panel: open while a mappable field has focus; closed when focus moves to another control ──
const showMapping = computed(() => !props.readOnly && editor.mapOpen.value && !!editor.node.value && tab.value !== 'output')
function onFocusIn(e) {
  if (!e.target?.closest?.('[data-mapped="true"]')) editor.mapOpen.value = false
}
watch(() => props.open, (now) => { if (!now) editor.mapOpen.value = false })

// ── closing: a change asks first ──
const { remember, onOpenAutoFocus, onCloseAutoFocus } = useOpenerFocus()
watch(() => props.open, (now) => { if (now) remember() }, { immediate: true, flush: 'sync' })
function close() {
  editor.discard()
  renaming.value = false
  emit('update:open', false)
}
let asking = false
async function requestClose() {
  if (asking) return
  if (!dirty.value || props.readOnly) { close(); return }
  asking = true
  try {
    const ok = await confirm({
      title: 'Discard your changes?',
      message: `The changes to ${title.value} are not saved.`,
      confirmText: 'Discard changes',
      cancelText: 'Keep editing',
      danger: true,
    })
    if (ok) close()
  } finally {
    asking = false
  }
}
function onEscape(e) {
  e.preventDefault()
  if (renaming.value) return
  requestClose()
}
function onOutside(e) {
  e.preventDefault()
  // A press in the app's confirm (asked from here), in one of this window's menus, or in another dialog opened over
  // the window (the Run dialog a test asks for its photo in) is not a dismissal.
  const target = e.target?.closest ? e.target : null
  const otherLayer = target?.closest('[role="dialog"], [role="alertdialog"]')
  if (confirmState.open || target?.closest('.wfw-menu') || (otherLayer && !otherLayer.classList.contains('wfw'))) return
  requestClose()
}

function saveAndClose() {
  if (editor.hasProblems.value) { editor.announce('Fix the fields marked in red, then save.'); return }
  try {
    editor.save()
  } catch (err) {
    editor.announce(err?.message || 'The changes could not be saved.')
    return
  }
  close()
}

// ── the step menu ──
function duplicateStep() {
  const n = editor.node.value
  if (!n || dirty.value || props.readOnly) return
  const text = copyText(props.doc.nodes.value, props.doc.edges.value, [n.id], { keepSecrets: true })
  if (!text) return
  const { ops } = pasteOps(parseClip(text), {
    nodeIds: props.doc.nodes.value.map((x) => x.id), edgeIds: props.doc.edges.value.map((x) => x.id), offset: { x: 40, y: 40 },
  })
  props.history.run('Duplicate', ops)
  editor.announce(`Duplicated ${title.value}.`)
}
async function deleteStep() {
  const n = editor.node.value
  if (!n || props.readOnly) return
  const ok = await confirm({
    title: 'Delete this step?',
    message: `${title.value} and its connections are removed from the workflow. You can undo it.`,
    confirmText: 'Delete step',
    danger: true,
  })
  if (!ok) return
  props.history.run('Delete step', [{ op: 'remove_node', id: n.id }])
  close()
}

// ── the last run's outputs (contract C4) ──
const lastRunError = ref('')
let lastRunAsked = false
async function loadLastRun() {
  lastRunError.value = ''
  try {
    await run.loadLastRun()
  } catch {
    lastRunError.value = 'Could not load the last run.'
  }
}
watch(() => props.open, (now) => {
  if (!now) return
  if (!lastRunAsked) { lastRunAsked = true; loadLastRun() }
  props.catalog?.load?.()
}, { immediate: true })
// A test that just ended is the new last run.
watch(() => run.running.value, (now, before) => { if (before && !now) loadLastRun() })
onBeforeUnmount(() => editor.discard())

// ── tests run the DRAFT workflow (D4): the window's changes are saved first, as one entry ──
function testThisStep() {
  if (dirty.value && !props.readOnly) {
    if (editor.hasProblems.value) { editor.announce('Fix the fields marked in red, then test.'); return }
    editor.save()
  }
  editor.testUpTo(props.nodeId)
}

const footStatus = computed(() => {
  if (run.startError.value) return run.startError.value.message
  const live = run.live.value
  if (live) return `${live.dryRun ? 'Test' : 'Run'} #${live.id}${live.untilNode ? ` up to ${live.untilNode}` : ''}: ${live.status}.`
  if (dirty.value && !props.readOnly) return 'Unsaved changes'
  return ''
})
const menuOpen = ref(false)
const moreOpen = ref(false)
</script>

<style scoped>
.wfw-overlay { position: fixed; inset: 0; z-index: 1000; background: rgb(15 23 42 / .14); }
.wfw {
  --wfw-width: 460px;
  --wfw-map: 340px;
  position: fixed; z-index: 1001; top: 0; right: 0; bottom: 0;
  display: flex; max-width: 100vw;
  font-family: var(--vm-font-sans, Inter, system-ui, sans-serif); font-size: 13px; color: var(--vm-ink);
  outline: none;
}
.wfw--wide { --wfw-width: 900px; }
.wfw-map {
  width: var(--wfw-map); flex-shrink: 0; border-left: 1px solid var(--vm-line-2); background: var(--vm-surface-soft);
  box-shadow: var(--vm-shadow-l);
}
.wfw-main {
  position: relative; display: flex; flex-direction: column; width: var(--wfw-width); max-width: 100vw; min-height: 0;
  border-left: 1px solid var(--vm-line-2); background: var(--vm-surface); box-shadow: var(--vm-shadow-l);
}
.wfw-head { display: flex; align-items: flex-start; gap: 10px; padding: 12px 12px 10px 16px; border-bottom: 1px solid var(--vm-line); }
.wfw-icon {
  display: grid; place-items: center; flex-shrink: 0; width: 34px; height: 34px; margin-top: 2px; border: 1.5px solid;
  border-radius: 9px; background: var(--vm-surface);
}
.wfw-icon :deep(svg) { width: 18px; height: 18px; }
.wfw-titles { flex: 1; min-width: 0; }
.wfw-kind { margin: 0; font-size: 11.5px; color: var(--vm-ink-faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wfw-title { margin: 1px 0 0; font-size: 15px; font-weight: 600; line-height: 1.35; color: var(--vm-ink); }
.wfw-title-btn {
  display: inline-flex; align-items: center; gap: 6px; max-width: 100%; margin: -2px -6px; padding: 2px 6px; border: 0; border-radius: 6px;
  background: none; color: inherit; font: inherit; text-align: left; cursor: text;
}
.wfw-title-btn:hover { background: var(--vm-surface-soft); }
.wfw-title-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wfw-title-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wfw-pen { width: 13px; height: 13px; flex-shrink: 0; color: var(--vm-ink-faint); opacity: 0; }
.wfw-title-btn:hover .wfw-pen, .wfw-title-btn:focus-visible .wfw-pen { opacity: 1; }
.wfw-rename-in {
  width: 100%; min-height: 30px; margin-top: 1px; padding: 3px 7px; border: 1px solid var(--vm-primary-line); border-radius: 6px;
  background-color: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 15px; font-weight: 600;
}
.wfw-rename-in:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wfw-actions { display: flex; gap: 2px; flex-shrink: 0; }
.wfw-icon-btn {
  display: grid; place-items: center; width: 32px; height: 32px; border: 0; border-radius: 6px; background: none;
  color: var(--vm-ink-faint); cursor: pointer;
}
.wfw-icon-btn:hover { background: var(--vm-surface-soft); color: var(--vm-ink); }
.wfw-icon-btn[aria-pressed='true'], .wfw-icon-btn[aria-expanded='true'] { background: var(--vm-primary-soft); color: var(--vm-link); }
.wfw-icon-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wfw-icon-btn :deep(svg) { width: 16px; height: 16px; }
.wfw-help { padding: 10px 16px; border-bottom: 1px solid var(--vm-line); background: var(--vm-surface-soft); font-size: 12.5px; line-height: 1.5; color: var(--vm-ink-soft); }
.wfw-help p { margin: 0; }
.wfw-help .wfw-help-id { margin-top: 4px; font-size: 12px; color: var(--vm-ink-faint); }
.wfw-help code { font-family: var(--vm-font-mono, ui-monospace, monospace); overflow-wrap: anywhere; }
.wfw-tabs { display: flex; gap: 2px; padding: 0 12px; border-bottom: 1px solid var(--vm-line); }
.wfw-tab {
  min-height: 38px; padding: 6px 10px; border: 0; border-bottom: 2px solid transparent; background: none;
  color: var(--vm-ink-soft); font: inherit; font-size: 13px; cursor: pointer;
}
.wfw-tab:hover { color: var(--vm-ink); }
.wfw-tab[aria-selected='true'] { border-bottom-color: var(--vm-primary); color: var(--vm-ink); font-weight: 600; }
.wfw-tab:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: -2px; }
.wfw-body { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 14px 16px 18px; }
.wfw-gone { margin: 16px; color: var(--vm-red-ink); }
.wfw-issues { display: grid; gap: 6px; margin: 0 0 12px; padding: 0; list-style: none; }
.wfw-issues li { display: flex; gap: 6px; align-items: flex-start; padding: 7px 9px; border-radius: 6px; font-size: 12px; line-height: 1.45; }
.wfw-issues li :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; margin-top: 2px; }
.wfw-issue--error { background: var(--vm-red-soft); color: var(--vm-red-ink); }
.wfw-issue--warning { background: var(--vm-amber-soft); color: var(--vm-amber-ink); }
.wfw-off { display: flex; gap: 6px; align-items: flex-start; margin: 0 0 12px; padding: 7px 9px; border: 1px dashed var(--vm-line-2); border-radius: 6px; background: var(--vm-surface-soft); color: var(--vm-ink); font-size: 12px; line-height: 1.45; }
.wfw-off :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; margin-top: 2px; color: var(--vm-ink-soft); }
.wfw-foot {
  display: flex; align-items: center; gap: 8px; flex-wrap: nowrap; padding: 10px 12px 10px 16px;
  border-top: 1px solid var(--vm-line); background: var(--vm-surface-soft);
}
.wfw-adv { position: relative; display: inline-flex; align-items: center; gap: 8px; min-height: 32px; font-size: 12.5px; color: var(--vm-ink-soft); white-space: nowrap; cursor: pointer; }
.wfw-adv-in { position: absolute; left: 0; top: 50%; width: 30px; height: 18px; margin: -9px 0 0; opacity: 0; cursor: pointer; }
.wfw-adv-track { position: relative; width: 30px; height: 18px; border-radius: 999px; background: var(--vm-line-2); transition: background-color .15s ease; }
.wfw-adv-dot { position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: var(--vm-surface); transition: transform .15s ease; }
.wfw-adv-in:checked + .wfw-adv-track { background: var(--vm-primary); }
.wfw-adv-in:checked + .wfw-adv-track .wfw-adv-dot { transform: translateX(12px); }
.wfw-adv-in:focus-visible + .wfw-adv-track { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
/* One line, whatever its length (the whole text is its title): "Test #12 up to fetch: running." never wraps. */
.wfw-status { flex: 1 1 0; min-width: 0; margin: 0; overflow: hidden; font-size: 12px; color: var(--vm-ink-faint); text-align: right; white-space: nowrap; text-overflow: ellipsis; }
.wfw-btn {
  display: inline-flex; flex-shrink: 0; align-items: center; gap: 4px; min-height: 34px; padding: 6px 12px; border: 1px solid var(--vm-line-2);
  border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px; cursor: pointer;
}
.wfw-btn :deep(svg) { width: 15px; height: 15px; }
.wfw-btn:hover:not(:disabled) { background: var(--vm-surface-soft); border-color: var(--vm-ink-faint); }
.wfw-btn--primary { justify-content: center; min-width: 72px; border-color: var(--vm-primary); background: var(--vm-primary); color: var(--wf-on-accent, #fff); font-weight: 600; }
.wfw-btn--primary:hover:not(:disabled) { background: var(--vm-primary-d); border-color: var(--vm-primary-d); }
.wfw-btn:disabled { opacity: .55; cursor: not-allowed; }
.wfw-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.wfw-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (prefers-reduced-motion: no-preference) {
  .wfw-spin { animation: wfw-spin 1s linear infinite; }
  /* A fade only: nothing slides or zooms in the app (owner rule, src/noMotion.test.js). */
  .wfw[data-state='open'] { animation: wfw-fade .16s ease-out; }
}
@media (prefers-reduced-motion: reduce) { .wfw-adv-track, .wfw-adv-dot { transition: none; } }
@keyframes wfw-spin { to { transform: rotate(360deg); } }
@keyframes wfw-fade { from { opacity: 0; } to { opacity: 1; } }
/* Narrow screens: a full-width sheet; the mapping panel covers the window while it is open. */
@media (max-width: 640px) {
  .wfw, .wfw--wide { --wfw-width: 100vw; left: 0; }
  .wfw-main { width: 100vw; border-left: 0; }
  .wfw-map { position: absolute; inset: 0; z-index: 2; width: 100vw; border-left: 0; }
}
/* Between phone and desktop, the panel and the window share the screen. */
@media (min-width: 641px) and (max-width: 1240px) { .wfw--wide { --wfw-width: min(900px, 100vw); } .wfw--mapping { --wfw-map: min(340px, 36vw); } }
@media (pointer: coarse) { .wfw-btn, .wfw-tab { min-height: 44px; } .wfw-icon-btn { width: 44px; height: 44px; } }
</style>
