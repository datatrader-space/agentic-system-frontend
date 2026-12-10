<!--
  The builder's two floating header cards (ADM-1413 plan §10.1), in place of the old one-row toolbar.
    left   back, the AI side panel, the name (rename; F2), the status chip (Draft / Published vN / Paused), the
           person's role when shared, the save state, and Workflow settings
    right  Search steps (find a step by name and go to it), the trigger chip (the trigger's summary; opens that step's
           window), Publish, the Active switch, Help and the ⋮ menu (Share, Versions, Dashboard, Duplicate, Export, Import, Copy and
           Paste the workflow, Move to folder, Labels, Theme, Steps as a list, Validate, Shortcuts, Archive)

  ACTIVE. On = published and its triggers run; off = triggers paused. A workflow never published has no published
  version for its triggers to run, so the switch is disabled and says "Publish it first" (Publish is its own button).

  `role` is the person's role on the workflow (ADM-1339, utils/workflowAccess): a control the role cannot use is not
  shown. The server refuses those requests anyway.
-->
<template>
  <div class="wfh" role="group" aria-label="Workflow">
    <div class="wfh-card wfh-card--left" role="toolbar" aria-label="Workflow name and settings">
      <button type="button" class="wfb-icon-btn" aria-label="Back to workflows" title="Back to workflows" @click="emit('back')">
        <Icon icon="lucide:arrow-left" aria-hidden="true" />
      </button>
      <button
        v-if="can.edit" type="button" class="wfb-icon-btn" :aria-pressed="aiOpen ? 'true' : 'false'"
        :aria-label="aiOpen ? 'Close the AI builder' : 'Open the AI builder'" :title="aiOpen ? 'Close the AI builder' : 'Build with AI'" @click="emit('ai')"
      ><Icon icon="lucide:sparkles" aria-hidden="true" /></button>
      <input
        v-if="renaming" ref="nameInput" v-model="draft" class="wfb-name-input" aria-label="Workflow name" maxlength="200"
        autocomplete="off" spellcheck="false" data-wf-own-escape name="workflow-name"
        @keydown.enter.prevent="commit" @keydown.esc.prevent.stop="cancel" @blur="commit"
      />
      <button v-else-if="can.edit" type="button" class="wfb-name" :disabled="disabled" title="Rename workflow (F2)" @click="startRename">
        <span class="wfb-name__text" translate="no">{{ name || 'Untitled workflow' }}</span>
        <Icon icon="lucide:pencil" aria-hidden="true" />
        <span class="wf-sr">Rename workflow</span>
      </button>
      <span v-else class="wfb-name is-static"><span class="wfb-name__text" translate="no">{{ name || 'Untitled workflow' }}</span></span>
      <span v-if="statusText" class="wfb-pill" :class="`is-${status}`">{{ statusText }}</span>
      <span v-if="roleText" class="wfb-pill is-role" :title="roleTitle"><span class="wf-sr">Your role: </span>{{ roleText }}</span>
      <button v-if="can.edit && saveState === 'dirty'" type="button" class="wfb-save-state is-dirty" :aria-label="`Unsaved changes. Save (${mod}+S)`" :title="`Save (${mod}+S)`" @click="emit('save')">
        <Icon icon="lucide:circle-dot" aria-hidden="true" /><span class="wfb-save-state__text">Unsaved changes</span>
      </button>
      <span v-else-if="can.edit" class="wfb-save-state" role="status"><span class="wfb-save-state__text">{{ SAVE_TEXT[saveState] }}</span></span>
      <button type="button" class="wfb-icon-btn" aria-label="Workflow settings" title="Workflow settings" :disabled="loading" @click="emit('settings')">
        <Icon icon="lucide:settings-2" aria-hidden="true" />
      </button>
    </div>

    <div class="wfh-card wfh-card--right" role="toolbar" aria-label="Find, trigger and workflow actions">
      <div class="wfh-search" :class="{ 'is-open': searchOpen }">
        <button v-if="!searchOpen" type="button" class="wfb-icon-btn" aria-label="Search steps" title="Search steps" :disabled="loading" @click="openSearch">
          <Icon icon="lucide:search" aria-hidden="true" />
        </button>
        <template v-else>
          <Icon icon="lucide:search" class="wfh-search-ic" aria-hidden="true" />
          <input
            ref="searchEl" v-model="query" class="wfh-search-in" type="search" name="step-search" placeholder="Search steps…"
            aria-label="Search steps" autocomplete="off" spellcheck="false" data-wf-own-escape role="combobox"
            :aria-expanded="results.length ? 'true' : 'false'" :aria-controls="`${uid}-results`"
            :aria-activedescendant="results.length ? `${uid}-r${activeIdx}` : undefined"
            @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.enter.prevent="pick(results[activeIdx])"
            @keydown.esc.prevent.stop="closeSearch" @blur="onSearchBlur"
          />
          <ul v-if="query.trim()" :id="`${uid}-results`" class="wfh-results" role="listbox" aria-label="Matching steps">
            <li
              v-for="(r, i) in results" :id="`${uid}-r${i}`" :key="r.id" role="option" class="wfh-result"
              :aria-selected="i === activeIdx ? 'true' : 'false'" @mousedown.prevent="pick(r)"
            >
              <Icon :icon="r.icon" aria-hidden="true" /><span class="wfh-result-t">{{ r.title }}</span><span class="wfh-result-s">{{ r.type }}</span>
            </li>
            <li v-if="!results.length" class="wfh-empty" role="option" aria-disabled="true" aria-selected="false">No step matches "{{ query.trim() }}".</li>
          </ul>
        </template>
      </div>

      <button
        v-if="trigger" type="button" class="wfh-chip" :title="`Open the trigger: ${trigger.text}`" :disabled="loading"
        @click="emit('open-trigger', trigger.nodeId)"
      >
        <Icon :icon="trigger.icon" aria-hidden="true" /><span class="wfh-chip-t">{{ trigger.text }}</span>
        <span v-if="trigger.more" class="wfh-chip-more">+{{ trigger.more }}</span>
        <span class="wf-sr">Open the trigger's settings</span>
      </button>

      <button v-if="can.edit" type="button" class="wfb-btn" :disabled="disabled || running" title="Publish the saved draft as the version triggers run" @click="emit('publish')">
        <Icon icon="lucide:upload" aria-hidden="true" />Publish
      </button>

      <label v-if="can.edit" class="wfh-active" :class="{ 'is-on': active === 'on', 'is-draft': active === 'draft' }" :title="activeTitle">
        <input
          type="checkbox" role="switch" class="wfh-active-in" :checked="active === 'on'" :disabled="disabled || active === 'draft'"
          :aria-describedby="`${uid}-active-help`" @change="emit('active', $event.target.checked)"
        >
        <span class="wfh-active-track" aria-hidden="true"><span class="wfh-active-dot" /></span>
        <span class="wfh-active-t">{{ active === 'on' ? 'Active' : 'Inactive' }}</span>
        <span :id="`${uid}-active-help`" class="wf-sr">{{ activeTitle }}</span>
      </label>

      <button type="button" class="wfb-icon-btn" aria-label="Help" title="Help" @click="emit('help')"><Icon icon="lucide:circle-help" aria-hidden="true" /></button>

      <DropdownMenuRoot v-model:open="menuOpen">
        <DropdownMenuTrigger class="wfb-icon-btn" aria-label="More workflow actions" title="More">
          <Icon icon="lucide:ellipsis-vertical" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent class="wfb-root wfb-layer wfb-menu" align="end" :side-offset="6">
            <DropdownMenuItem v-if="can.share" class="wfb-menu__item" :disabled="loading" @select="emit('share')"><Icon icon="lucide:users" aria-hidden="true" />Share</DropdownMenuItem>
            <DropdownMenuItem class="wfb-menu__item" :disabled="loading" @select="emit('versions')"><Icon icon="lucide:history" aria-hidden="true" />Versions</DropdownMenuItem>
            <!-- ADM-1520: the workflow's dashboard page (runs, cost, QA pass rate, failures, time per task) -->
            <DropdownMenuItem class="wfb-menu__item" :disabled="loading" @select="emit('dashboard')"><Icon icon="lucide:layout-dashboard" aria-hidden="true" />Dashboard</DropdownMenuItem>
            <DropdownMenuItem class="wfb-menu__item" :disabled="disabled" @select="emit('duplicate')"><Icon icon="lucide:copy" aria-hidden="true" />Duplicate workflow</DropdownMenuItem>
            <DropdownMenuSeparator class="wfb-menu__sep" />
            <!-- ADM-1487: export for AADML or in n8n's, Make.com's or Zapier's own format (wfInterop.js). -->
            <WfExportItems item-class="wfb-menu__item" label-class="wfb-menu__label" :disabled="loading" @export="(f) => emit('export', f)" />
            <DropdownMenuItem v-if="can.edit" class="wfb-menu__item" :disabled="disabled" @select="emit('import')"><Icon icon="lucide:upload" aria-hidden="true" />Import (AADML, n8n, Make.com, Zapier)…</DropdownMenuItem>
            <DropdownMenuItem class="wfb-menu__item" :disabled="loading" @select="emit('copy')"><Icon icon="lucide:clipboard-copy" aria-hidden="true" />Copy to clipboard</DropdownMenuItem>
            <DropdownMenuItem v-if="can.edit" class="wfb-menu__item" :disabled="disabled" @select="emit('paste')"><Icon icon="lucide:clipboard-paste" aria-hidden="true" />Paste from clipboard</DropdownMenuItem>
            <template v-if="can.edit">
              <DropdownMenuSeparator class="wfb-menu__sep" />
              <DropdownMenuItem class="wfb-menu__item" :disabled="disabled" @select="emit('folder')"><Icon icon="lucide:folder-input" aria-hidden="true" />Move to folder…</DropdownMenuItem>
              <DropdownMenuItem class="wfb-menu__item" :disabled="disabled" @select="emit('labels')"><Icon icon="lucide:tags" aria-hidden="true" />Labels…</DropdownMenuItem>
            </template>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger class="wfb-menu__item"><Icon icon="lucide:sun-moon" aria-hidden="true" />Theme<Icon icon="lucide:chevron-right" class="wfh-sub-ic" aria-hidden="true" /></DropdownMenuSubTrigger>
              <DropdownMenuPortal>
                <DropdownMenuSubContent class="wfb-root wfb-layer wfb-menu" :side-offset="4">
                  <DropdownMenuRadioGroup :model-value="theme" @update:model-value="(v) => emit('theme', v)">
                    <DropdownMenuRadioItem v-for="t in THEMES" :key="t.value" class="wfb-menu__item" :value="t.value">
                      <Icon :icon="t.icon" aria-hidden="true" />{{ t.label }}
                      <DropdownMenuItemIndicator class="wfh-check"><Icon icon="lucide:check" aria-hidden="true" /></DropdownMenuItemIndicator>
                    </DropdownMenuRadioItem>
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuPortal>
            </DropdownMenuSub>
            <DropdownMenuSeparator class="wfb-menu__sep" />
            <DropdownMenuItem class="wfb-menu__item" :disabled="loading" @select="emit('outline')"><Icon icon="lucide:list-tree" aria-hidden="true" />Steps as a list</DropdownMenuItem>
            <DropdownMenuItem v-if="can.edit" class="wfb-menu__item" :disabled="disabled" @select="emit('validate')"><Icon icon="lucide:shield-check" aria-hidden="true" />Validate</DropdownMenuItem>
            <DropdownMenuItem class="wfb-menu__item" @select="emit('shortcuts')"><Icon icon="lucide:keyboard" aria-hidden="true" />Shortcuts<kbd>?</kbd></DropdownMenuItem>
            <template v-if="can.archive">
              <DropdownMenuSeparator class="wfb-menu__sep" />
              <DropdownMenuItem class="wfb-menu__item is-danger" :disabled="disabled || running" @select="emit('archive')"><Icon icon="lucide:archive" aria-hidden="true" />Archive workflow</DropdownMenuItem>
            </template>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import {
  DropdownMenuContent, DropdownMenuItem, DropdownMenuItemIndicator, DropdownMenuPortal, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent,
  DropdownMenuSubTrigger, DropdownMenuTrigger,
} from 'reka-ui'
import { ROLE_HELP, ROLE_LABELS, workflowAbilities } from '@/utils/workflowAccess'
import { findSteps } from './wfFrameBar'
import WfExportItems from './WfExportItems.vue'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  name: { type: String, default: '' },
  status: { type: String, default: 'draft' },
  version: { type: Number, default: 1 },
  saveState: { type: String, default: 'saved' },   // loading | error | saving | dirty | saved | conflict
  loading: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  running: { type: Boolean, default: false },
  mod: { type: String, default: 'Ctrl' },
  role: { type: String, default: 'owner' },
  // 'on' | 'off' | 'draft' (wfFrameBar.activeState)
  active: { type: String, default: 'draft' },
  // { nodeId, text, icon, more } or null (wfFrameBar.triggerChip)
  trigger: { type: Object, default: null },
  nodes: { type: Array, default: () => [] },
  aiOpen: { type: Boolean, default: false },
  theme: { type: String, default: 'light' },     // the theme choice: light | dark | system
})
const emit = defineEmits([
  'back', 'ai', 'rename', 'save', 'settings', 'focus-step', 'open-trigger', 'publish', 'active', 'help',
  'share', 'versions', 'duplicate', 'export', 'import', 'copy', 'paste', 'folder', 'labels', 'theme',
  'outline', 'validate', 'shortcuts', 'archive', 'dashboard',
])

const THEMES = [
  { value: 'system', label: 'Same as this device', icon: 'lucide:monitor' },
  { value: 'light', label: 'Light', icon: 'lucide:sun' },
  { value: 'dark', label: 'Dark', icon: 'lucide:moon' },
]
const uid = `wfh-${useId()}`
const can = computed(() => workflowAbilities(props.role))
const roleText = computed(() => (props.loading || props.role === 'owner' ? '' : ROLE_LABELS[props.role] || ''))
const roleTitle = computed(() => (roleText.value ? `Shared with you as ${roleText.value}. ${ROLE_HELP[props.role] || ''}`.trim() : ''))
const SAVE_TEXT = { loading: 'Loading…', error: 'Not loaded', saving: 'Saving…', saved: 'Saved', conflict: 'Changed elsewhere' }
const statusText = computed(() => {
  if (props.loading || props.saveState === 'error') return ''
  if (props.status === 'published') return `Published v${props.version}`
  if (props.status === 'paused') return 'Paused'
  // Edited since it was published: the published version still runs; these edits are not live until published.
  if (props.active === 'on') return 'Unpublished changes'
  return 'Draft'
})
const activeTitle = computed(() => ({
  on: 'Active: triggers run the published version. Switch off to pause them.',
  off: 'Inactive: triggers are paused. Switch on to run the published version again.',
  draft: 'Publish it first: a draft has no published version for its triggers to run.',
}[props.active] || ''))

// ── rename ──
const renaming = ref(false)
const draft = ref('')
const nameInput = ref(null)
function startRename() {
  if (props.disabled || !can.value.edit) return
  draft.value = props.name
  renaming.value = true
  nextTick(() => { nameInput.value?.focus(); nameInput.value?.select() })
}
function commit() {
  if (!renaming.value) return
  renaming.value = false
  const v = draft.value.trim()
  if (v && v !== props.name) emit('rename', v)
}
function cancel() { renaming.value = false }

// ── search steps ──
const searchOpen = ref(false)
const query = ref('')
const activeIdx = ref(0)
const searchEl = ref(null)
const results = computed(() => findSteps(props.nodes, query.value))
watch(query, () => { activeIdx.value = 0 })
function openSearch() { searchOpen.value = true; nextTick(() => searchEl.value?.focus()) }
function closeSearch() { searchOpen.value = false; query.value = '' }
function move(by) { if (results.value.length) activeIdx.value = (activeIdx.value + by + results.value.length) % results.value.length }
function pick(r) {
  if (!r) return
  emit('focus-step', r.id)
  closeSearch()
}
function onSearchBlur() { if (!query.value.trim()) searchOpen.value = false }

const menuOpen = ref(false)
defineExpose({ startRename, openSearch })
</script>

<style scoped>
.wfh { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; pointer-events: none; }
.wfh-card {
  display: flex; align-items: center; gap: 4px; min-width: 0; min-height: 48px; padding: 6px; pointer-events: auto;
  border: 1px solid var(--wf-line); border-radius: 12px; background: color-mix(in srgb, var(--wf-surface) 94%, transparent);
  box-shadow: 0 6px 20px var(--wf-shadow-tint); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
}
.wfh-card--left { flex: 0 1 auto; }
.wfh-card--right { flex: 0 0 auto; }
.wfh-search { position: relative; display: flex; align-items: center; }
.wfh-search.is-open { width: 220px; padding: 0 8px; border: 1px solid var(--wf-line-2); border-radius: 8px; background: var(--wf-surface); }
.wfh-search-ic { width: 14px; height: 14px; color: var(--wf-muted); }
.wfh-search-in { flex: 1; min-width: 0; min-height: 32px; border: 0; outline: none; background: none; color: var(--wf-ink); font: inherit; font-size: 13px; }
.wfh-search.is-open:focus-within { outline: 2px solid var(--wf-focus); outline-offset: 1px; }
.wfh-results {
  position: absolute; z-index: 40; top: calc(100% + 6px); left: 0; right: 0; max-height: 320px; overflow: auto; margin: 0; padding: 4px;
  list-style: none; border: 1px solid var(--wf-line); border-radius: 10px; background: var(--wf-surface); box-shadow: 0 14px 34px var(--wf-shadow-tint);
}
.wfh-result { display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 4px 8px; border-radius: 6px; color: var(--wf-ink); font-size: 13px; cursor: pointer; }
.wfh-result[aria-selected='true'], .wfh-result:hover { background: var(--wf-accent-soft); color: var(--wf-accent-ink); }
.wfh-result :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; }
.wfh-result-t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wfh-result-s { flex-shrink: 0; font-size: 11.5px; color: var(--wf-muted); }
.wfh-empty { padding: 8px; font-size: 12px; color: var(--wf-muted); }
.wfh-chip {
  display: inline-flex; align-items: center; gap: 6px; max-width: 240px; min-height: 32px; padding: 4px 10px; border: 1px solid var(--wf-line-2);
  border-radius: 999px; background: var(--wf-surface-soft); color: var(--wf-ink); font: inherit; font-size: 12.5px; font-weight: 500;
}
.wfh-chip:hover:not(:disabled) { border-color: var(--wf-cat-trigger); color: var(--wf-cat-trigger); }
.wfh-chip :deep(svg) { width: 14px; height: 14px; color: var(--wf-cat-trigger); }
.wfh-chip-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wfh-chip-more { flex-shrink: 0; font-size: 11px; color: var(--wf-muted); }
.wfh-active { position: relative; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 6px; font-size: 12.5px; color: var(--wf-ink-soft); cursor: pointer; }
.wfh-active.is-draft { opacity: .6; cursor: not-allowed; }
.wfh-active-in { position: absolute; left: 6px; top: 50%; width: 32px; height: 18px; margin: -9px 0 0; opacity: 0; cursor: inherit; }
.wfh-active-track { position: relative; width: 32px; height: 18px; border-radius: 999px; background: var(--wf-line-2); transition: background-color .15s ease; }
.wfh-active-dot { position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: var(--wf-surface); transition: transform .15s ease; }
.wfh-active-in:checked + .wfh-active-track { background: var(--wf-success-ink, var(--wf-accent)); }
.wfh-active-in:checked + .wfh-active-track .wfh-active-dot { transform: translateX(14px); }
.wfh-active-in:focus-visible + .wfh-active-track { outline: 2px solid var(--wf-focus); outline-offset: 2px; }
.wfh-active.is-on .wfh-active-t { color: var(--wf-ink); font-weight: 600; }
.wfh-sub-ic { margin-left: auto; }
.wfh-check { margin-left: auto; display: inline-flex; }
@media (prefers-reduced-motion: reduce) { .wfh-active-track, .wfh-active-dot { transition: none; } }
@media (max-width: 760px) {
  .wfh { flex-direction: column; align-items: stretch; }
  .wfh-card--right { flex-wrap: wrap; }
  .wfh-chip { max-width: 160px; }
}
@media (pointer: coarse) { .wfh-chip, .wfh-active, .wfh-result { min-height: 44px; } }
</style>
