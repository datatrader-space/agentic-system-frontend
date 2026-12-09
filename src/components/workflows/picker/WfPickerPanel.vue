<!--
  The apps picker's content (ADM-1413, plan §3): drawn inside the popover beside the + that opened it, or inside a
  bottom sheet on a narrow screen (WfNodePicker is the shell).

    Left nav     Starred, All, Apps, AI, Actions, Logic, Media, Vision, Data, Tools, MCP (a vertical tab list, Up/Down):
                 the builder's own tabs down the left (owner, 2026-12-02), in every mode
    Middle       "Search all apps or actions", then the tab's list; searching shows the best app as a card with its
                 first matching actions and Show more, the other matching apps, then the matching built-in steps
    Right strip  quick built-in steps, round buttons named by their tooltip and aria-label
    App page     an app's every action, grouped (WfPickerAppPage)
    Trigger mode the first step: All lists the triggers and each app's events first, then every app and step

  Keys: Down from a search box goes to the first row, Up/Down move between rows (Home/End to the ends), Enter adds
  the first row from the search box; Escape on an app page or the agent step goes back, else closes the picker.
  Choosing an MCP action asks for the agent whose credentials it runs with first, as before. Nothing is cut short:
  every matching app, action and step is listed.
  From an AI Agent's Tools + (ctx.mode 'attach'), "Give the agent" leads the list: a knowledge base, a database and an
  MCP server (wfApps.agentToolItems), each added as the agent's Tool node with nothing chosen yet.
-->
<template>
  <div ref="root" class="wfp" :class="{ 'is-compact': compact, 'is-trigger': triggerMode, 'is-app': !!openApp }" @keydown="onKeydown">
    <!-- the agent an MCP action runs with -->
    <div v-if="mcpPick" class="wfp-main wfp-mcp">
      <button type="button" class="wfb-link-btn" @click="closeMcp"><Icon icon="lucide:arrow-left" aria-hidden="true" />Back</button>
      <p class="wfb-picker__note">
        <strong translate="no">{{ mcpPick.serverName }}: {{ mcpPick.label || mcpPick.toolName }}</strong> runs with an agent's credentials and permissions.
        The agent needs the {{ mcpPick.serverName }} server attached, or the step fails with that reason.
      </p>
      <label class="wfb-field">
        <span class="wfb-field__label">Agent</span>
        <select ref="agentSelect" v-model="mcpAgentId" class="wfb-input" name="mcp-agent">
          <option :value="null" disabled>Choose an agent…</option>
          <option v-for="a in agents" :key="a.id" :value="a.id">{{ a.name }}</option>
        </select>
      </label>
      <p v-if="!agents.length" class="wfb-picker__note" role="status">You have no agents yet. Create one on the Agents page first.</p>
      <div class="wfb-picker__foot">
        <button type="button" class="wfb-btn" @click="closeMcp">Back</button>
        <button type="button" class="wfb-btn is-primary" :disabled="!mcpAgentId" @click="chooseMcp">Add MCP tool step</button>
      </div>
    </div>

    <template v-else>
      <!-- An app's page fills the window, as the reference picker opens an app: Back returns to the tabs. -->
      <div v-show="!openApp" class="wfp-nav" role="tablist" aria-orientation="vertical" aria-label="Sections">
        <button
          v-for="s in NAV_SECTIONS" :id="`${uid}-tab-${s.id}`" :key="s.id"
          type="button" role="tab" class="wfp-nav__item" :aria-selected="section === s.id ? 'true' : 'false'"
          :aria-controls="`${uid}-panel`" :tabindex="section === s.id ? 0 : -1" @click="setSection(s.id)"
        ><Icon :icon="s.icon" aria-hidden="true" /><span>{{ s.label }}</span></button>
      </div>

      <div :id="`${uid}-panel`" class="wfp-main" role="tabpanel" :aria-labelledby="`${uid}-tab-${section}`">
        <WfPickerAppPage
          v-if="openApp"
          :key="openApp.key"
          :app="openApp"
          :starred="catalog.starred.value"
          :frame="frame"
          :show-events="triggerMode"
          :initial-query="appQuery"
          :connecting="connecting"
          :connect-error="connectError"
          @back="closeApp"
          @choose="choose"
          @star="(tool) => toggleStar(openApp, tool)"
          @connect="connect(openApp)"
        />
        <template v-else>
          <h3 v-if="triggerMode" class="wfp-heading">Start with a trigger</h3>
          <div class="wfp-search">
            <Icon icon="lucide:search" class="wfp-search__ic" aria-hidden="true" />
            <input
              ref="searchEl"
              v-model="search"
              type="search"
              data-wf-own-escape
              class="wfp-search__input"
              name="picker-search"
              :aria-label="placeholder"
              :placeholder="`${placeholder}…`"
              :aria-describedby="`${uid}-count`"
              autocomplete="off"
              spellcheck="false"
              @keydown.enter.prevent="chooseFirst"
            />
          </div>
          <p :id="`${uid}-count`" class="wf-sr" role="status">{{ resultsText }}</p>
          <p v-if="frame" class="wfb-picker__note" role="note">
            This workflow starts on each camera frame, so only these steps can follow it: {{ frameSteps }}.
          </p>
          <p v-if="catalog.error.value" class="wfb-picker__error" role="alert">
            {{ catalog.error.value }}
            <button type="button" class="wfb-link-btn" :disabled="catalog.loading.value" @click="catalog.load()">Try again</button>
          </p>
          <p v-else-if="catalog.loading.value" class="wfb-picker__note" role="status">Loading apps and tools…</p>

          <div class="wfp-scroll">
            <!-- an AI Agent's Tools +: what it can be given besides an app's action -->
            <template v-if="giveItems.length">
              <h4 class="wfp-group">Give the agent</h4>
              <ul class="wfp-list">
                <WfPickerRow v-for="it in giveItems" :key="it.id" v-bind="stepProps(it)" @activate="choose(it)" />
              </ul>
            </template>
            <!-- searching -->
            <template v-if="searching">
              <section v-if="results.best" class="wfp-card" :aria-label="`${results.best.app.name}, best match`">
                <ul class="wfp-list">
                  <WfPickerRow
                    :label="results.best.app.name" :description="appLine(results.best.app)" :icon="results.best.app.icon"
                    :logo="results.best.app.logoUrl" :color="results.best.app.color" :badge="connectionState(results.best.app)" brand chevron
                    :star-label="`Star ${results.best.app.name}`" :starred="isAppStarred(results.best.app)"
                    @activate="showApp(results.best.app)" @star="toggleStar(results.best.app, '')"
                  />
                </ul>
                <ul class="wfp-list wfp-card__actions">
                  <WfPickerRow
                    v-for="it in bestItems" :key="it.id"
                    :label="it.label" :description="it.description" :icon="it.icon" :color="it.color || ''" :disabled="!!it.disabled" :reason="it.reason || ''"
                    :star-label="`Star ${it.label}`" :starred="starredActions.has(it.star)"
                    @activate="choose(it)" @star="toggleStar(results.best.app, it.star)"
                  />
                </ul>
                <button v-if="results.best.actions.length > CARD_ACTIONS" type="button" class="wfb-link-btn wfp-card__more" @click="showApp(results.best.app, bestQuery)">
                  Show more ({{ results.best.actions.length.toLocaleString() }})
                </button>
              </section>
              <template v-if="results.apps.length">
                <h4 class="wfp-group">More apps</h4>
                <ul class="wfp-list">
                  <WfPickerRow
                    v-for="app in results.apps" :key="app.key" :label="app.name" :description="appLine(app)" :icon="app.icon"
                    :logo="app.logoUrl" :color="app.color" :badge="connectionState(app)" brand chevron :star-label="`Star ${app.name}`" :starred="isAppStarred(app)"
                    @activate="showApp(app, search)" @star="toggleStar(app, '')"
                  />
                </ul>
              </template>
              <template v-if="results.steps.length">
                <h4 class="wfp-group">{{ triggerMode ? 'Triggers' : 'Built-in steps' }}</h4>
                <ul class="wfp-list">
                  <WfPickerRow v-for="it in results.steps" :key="it.id" v-bind="stepProps(it)" @activate="choose(it)" />
                </ul>
              </template>
              <p v-if="!results.best && !results.apps.length && !results.steps.length && !giveItems.length" class="wfp-empty" role="status">
                Nothing matches “{{ search.trim() }}”. Try another word, or open All apps.
              </p>
            </template>

            <!-- a category tab: that category's built-in steps -->
            <template v-else-if="categoryTab">
              <ul v-if="categoryItems.length" class="wfp-list">
                <WfPickerRow v-for="it in categoryItems" :key="it.id" v-bind="stepProps(it)" @activate="choose(it)" />
              </ul>
              <p v-else class="wfp-empty">No {{ categoryTab.label.toLowerCase() }} steps can be added here.</p>
            </template>
            <template v-else-if="section === 'ai'">
              <ul class="wfp-list">
                <WfPickerRow v-for="it in ai" :key="it.id" v-bind="stepProps(it)" @activate="choose(it)" />
              </ul>
            </template>
            <template v-else>
              <!-- the first step: All leads with the triggers and each app's events -->
              <template v-if="section === 'all' && triggerMode">
                <h4 class="wfp-group">Triggers</h4>
                <ul class="wfp-list">
                  <WfPickerRow v-for="it in triggers" :key="it.id" v-bind="stepProps(it)" @activate="choose(it)" />
                </ul>
                <template v-for="g in eventGroups" :key="g.app.key">
                  <h4 class="wfp-group" translate="no">{{ g.app.name }} events</h4>
                  <ul class="wfp-list">
                    <WfPickerRow v-for="it in g.items" :key="it.id" v-bind="stepProps(it)" @activate="choose(it)" />
                  </ul>
                </template>
              </template>
              <template v-if="section === 'all' && recent.length">
                <h4 class="wfp-group">Recent</h4>
                <ul class="wfp-list">
                  <WfPickerRow v-for="it in recent" :key="`recent:${it.id}`" v-bind="stepProps(it)" @activate="choose(it)" />
                </ul>
              </template>
              <template v-if="section === 'starred' && starredRows.length">
                <h4 class="wfp-group">Starred actions</h4>
                <ul class="wfp-list">
                  <WfPickerRow
                    v-for="r in starredRows" :key="r.item.id" :label="r.item.label" :description="`${r.app.name}: ${r.item.description || 'an action'}`"
                    :icon="r.app.icon" :logo="r.app.logoUrl" :color="r.app.color" :disabled="!!r.item.disabled" :reason="r.item.reason || ''"
                    :star-label="`Star ${r.item.label}`" starred @activate="choose(r.item)" @star="toggleStar(r.app, r.item.star)"
                  />
                </ul>
              </template>
              <h4 v-if="listedApps.length" class="wfp-group">{{ APP_HEADINGS[section] || 'Apps' }}</h4>
              <ul v-if="listedApps.length" class="wfp-list">
                <WfPickerRow
                  v-for="app in listedApps" :key="app.key" :label="app.name" :description="appLine(app)" :icon="app.icon"
                  :logo="app.logoUrl" :color="app.color" :badge="connectionState(app)" brand chevron :star-label="`Star ${app.name}`" :starred="isAppStarred(app)"
                  @activate="showApp(app)" @star="toggleStar(app, '')"
                />
              </ul>
              <!-- All: the built-in steps after the apps, by category -->
              <template v-if="section === 'all'">
                <template v-for="g in allSteps" :key="g.id">
                  <h4 class="wfp-group">{{ g.label }}</h4>
                  <ul class="wfp-list">
                    <WfPickerRow v-for="it in g.items" :key="it.id" v-bind="stepProps(it)" @activate="choose(it)" />
                  </ul>
                </template>
              </template>
              <p v-if="section === 'starred' && !listedApps.length && !starredRows.length" class="wfp-empty">
                Star an app or an action and it stays here for your next workflow.
              </p>
              <p v-else-if="section === 'mcp' && !listedApps.length && !catalog.loading.value && !catalog.error.value" class="wfp-empty">
                No MCP servers yet. Add one on the MCP servers page and its tools show here.
              </p>
              <p v-else-if="section === 'apps' && !listedApps.length && !catalog.loading.value && !catalog.error.value" class="wfp-empty">No apps yet. Add one on the Connectors page.</p>
              <p v-else-if="section === 'tools' && !listedApps.length && !catalog.loading.value && !catalog.error.value" class="wfp-empty">No tools to show yet.</p>
            </template>
          </div>
        </template>
      </div>

      <div v-if="quick.length && !openApp" class="wfp-quick" role="toolbar" aria-orientation="vertical" aria-label="Quick steps">
        <button
          v-for="it in quick" :key="it.id" type="button" class="wfp-quick__btn"
          :style="toneStyle(it)" :aria-label="it.disabled ? `${it.label}: ${it.reason}` : `Add ${it.label}`"
          :aria-disabled="it.disabled ? 'true' : undefined" :data-tip="it.label" @click="!it.disabled && choose(it)"
        ><Icon :icon="it.icon" aria-hidden="true" /></button>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import defaultApi from '@/services/api'
import { notify } from '@/composables/useNotify'
import { WF_CATEGORIES } from '@/config/wfNodeDefinitions'
import WfPickerRow from './WfPickerRow.vue'
import WfPickerAppPage from './WfPickerAppPage.vue'
import {
  CARD_ACTIONS, NAV_SECTIONS, actionItem, agentToolItems, aiSteps, appEventGroups, builtinGroups, categorySteps, connectionState,
  isTriggerMode,
  matchingActions, quickSteps, readApps, recentItems, searchPicker, sectionApps, starredActions as starredActionRows,
  triggerSteps,
} from './wfApps'
import { connectApp } from './wfAppConnect'
import { NOT_A_TOOL, isToolItem } from '../aiAttach'
import { frameStepLabels } from '../wfFrame'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  ctx: { type: Object, default: null },
  catalog: { type: Object, required: true },
  agents: { type: Array, default: () => [] },
  // The workflow starts with "Each camera frame" (wfFrame.js).
  frame: { type: Boolean, default: false },
  // Recently added item ids (wfPickerItems.loadRecent), newest first.
  recentIds: { type: Array, default: () => [] },
  compact: { type: Boolean, default: false },
  api: { type: Object, default: () => defaultApi },
})
const emit = defineEmits(['choose'])

const uid = `wfp-${useId()}`
const root = ref(null)
const searchEl = ref(null)
const agentSelect = ref(null)
const search = ref('')
// Opened from an AI Agent's Tools + (ADM-1471, ctx.mode 'attach'): it opens on the apps, and adds the chosen action as
// the agent's tool (an MCP tool needs no agent chosen: the AI Agent is its agent).
const attachMode = computed(() => props.ctx?.mode === 'attach')
const section = ref(attachMode.value ? 'apps' : 'all')
// The heading over a tab's apps.
const APP_HEADINGS = { starred: 'Starred apps', all: 'Apps and tools', apps: 'Apps', tools: 'Built-in tools', mcp: 'MCP servers' }
const appKey = ref(null)
const appQuery = ref('')
const mcpPick = ref(null)
const mcpAgentId = ref(null)
const connecting = ref(false)
const connectError = ref('')
const triggerOnly = ref(isTriggerMode(props.ctx))

const apps = computed(() => readApps(props.catalog.apps.value))
const starred = computed(() => props.catalog.starred.value || { apps: [], actions: [] })
const starredActions = computed(() => new Set(starred.value.actions || []))
const triggerMode = computed(() => triggerOnly.value && isTriggerMode(props.ctx))
const pickOpts = computed(() => ({ ctx: props.ctx, frame: props.frame }))
const openApp = computed(() => (appKey.value ? apps.value.find((a) => a.key === appKey.value) || null : null))
const searching = computed(() => !!search.value.trim())
const placeholder = computed(() => (triggerMode.value ? 'Search triggers, apps or actions' : 'Search all apps or actions'))

const results = computed(() => searchPicker(apps.value, search.value, pickOpts.value))
const bestItems = computed(() => (results.value.best ? results.value.best.actions.slice(0, CARD_ACTIONS).map((a) => actionItem(results.value.best.app, a, { frame: props.frame })) : []))
// Show more opens the app filtered by the search when the search matched its actions, else every action.
const bestQuery = computed(() => (results.value.best && matchingActions(results.value.best.app, search.value).length ? search.value : ''))
const triggers = computed(() => triggerSteps({ frame: props.frame }))
const eventGroups = computed(() => appEventGroups(apps.value))
const builtin = computed(() => builtinGroups(pickOpts.value))
// All lists the built-in steps after the apps; in trigger mode its triggers are already listed first.
const allSteps = computed(() => builtin.value.filter((g) => !(triggerMode.value && g.id === 'trigger')))
const categoryTab = computed(() => NAV_SECTIONS.find((s) => s.id === section.value && s.category) || null)
const categoryItems = computed(() => (categoryTab.value ? categorySteps(categoryTab.value.category, pickOpts.value) : []))
const ai = computed(() => aiSteps({ frame: props.frame }))
const quick = computed(() => quickSteps({ frame: props.frame }))
const recent = computed(() => recentItems(props.recentIds, apps.value, pickOpts.value))
const listedApps = computed(() => sectionApps(apps.value, section.value, starred.value))
const starredRows = computed(() => starredActionRows(apps.value, starred.value).map(({ app, action }) => ({ app, item: actionItem(app, action, { frame: props.frame }) })))
const frameSteps = computed(() => frameStepLabels().join(', '))
// "Give the agent" (attach mode): on the tabs that list apps, and in a search.
const giveItems = computed(() => (attachMode.value && (searching.value || (!categoryTab.value && section.value !== 'ai'))
  ? agentToolItems(search.value) : []))

const resultsText = computed(() => {
  if (!searching.value) return ''
  const r = results.value
  const n = (r.best ? 1 : 0) + r.apps.length
  const parts = []
  if (giveItems.value.length) parts.push(giveItems.value.length === 1 ? '1 thing to give the agent' : `${giveItems.value.length} things to give the agent`)
  if (n) parts.push(n === 1 ? '1 app' : `${n} apps`)
  if (r.steps.length) parts.push(r.steps.length === 1 ? '1 step' : `${r.steps.length} steps`)
  return parts.length ? `${parts.join(' and ')} match.` : 'Nothing matches.'
})

const isAppStarred = (app) => (starred.value.apps || []).includes(app.key)
function appLine(app) {
  const n = app.actionCount === 1 ? '1 action' : `${app.actionCount.toLocaleString()} actions`
  return app.category ? `${app.category}, ${n}` : n
}
const toneStyle = (it) => {
  const token = WF_CATEGORIES[it.category]?.token
  return token ? { '--wfp-tone': `var(${token})`, '--wfp-tone-soft': `var(${token}-soft)` } : null
}
function stepProps(it) {
  return {
    label: it.label, description: it.description, icon: it.icon, disabled: !!it.disabled, reason: it.reason || '',
    tone: it.kind === 'node' ? (WF_CATEGORIES[it.category]?.token || '') : '',
  }
}

// ── navigation ──
function focusSearch() { nextTick(() => searchEl.value?.focus()) }
function setSection(id) {
  section.value = id
  appKey.value = null
  nextTick(() => document.getElementById(`${uid}-tab-${id}`)?.focus())
}
function showApp(app, q = '') {
  appQuery.value = q.trim()
  connectError.value = ''
  appKey.value = app.key
}
function closeApp() {
  appKey.value = null
  connectError.value = ''
  focusSearch()
}

// ── choosing ──
function choose(item) {
  if (!item || item.disabled) return
  if (attachMode.value && !isToolItem(item)) { notify.error(NOT_A_TOOL); return }
  if (item.kind === 'mcp-tool' && !attachMode.value) {
    mcpPick.value = item
    mcpAgentId.value = null
    nextTick(() => agentSelect.value?.focus())
    return
  }
  emit('choose', { item })
}
function chooseFirst() {
  const r = results.value
  const first = searching.value
    ? [...giveItems.value, ...bestItems.value, ...r.steps].find((i) => !i.disabled)
    : null
  if (first) choose(first)
  else if (searching.value && r.best) showApp(r.best.app, bestQuery.value)
}
function closeMcp() {
  mcpPick.value = null
  focusSearch()
}
function chooseMcp() {
  const agent = props.agents.find((a) => a.id === mcpAgentId.value)
  if (!agent || !mcpPick.value) return
  emit('choose', { item: mcpPick.value, agent })
}

// ── stars and connecting ──
async function toggleStar(app, tool) {
  const on = tool ? !starredActions.value.has(tool) : !isAppStarred(app)
  try {
    await props.catalog.setStar(app.key, tool || '', on)
  } catch (e) {
    notify.error(e.message)
  }
}
async function connect(app) {
  if (connecting.value) return
  connecting.value = true
  connectError.value = ''
  try {
    const r = await connectApp(props.api, app)
    if (r.ok) {
      notify.success(`${app.name} is connected.`)
      await props.catalog.reload()
    } else if (!r.cancelled) {
      connectError.value = r.error
    }
  } finally {
    connecting.value = false
  }
}

// ── keys ──
const rows = () => [...(root.value?.querySelectorAll('[data-pick-row]') || [])]
function onKeydown(e) {
  const t = e.target
  if (e.key === 'Escape' && (mcpPick.value || openApp.value)) {
    e.preventDefault()
    e.stopPropagation()
    if (mcpPick.value) closeMcp()
    else closeApp()
    return
  }
  if (t instanceof Element && t.getAttribute('role') === 'tab' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault()
    const i = NAV_SECTIONS.findIndex((s) => s.id === section.value)
    setSection(NAV_SECTIONS[(i + (e.key === 'ArrowDown' ? 1 : NAV_SECTIONS.length - 1)) % NAV_SECTIONS.length].id)
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
  const list = rows()
  if (!list.length) return
  const isSearch = t instanceof HTMLInputElement && t.type === 'search'
  if (isSearch) {
    if (e.key !== 'ArrowDown') return
    e.preventDefault()
    list[0].focus()
    return
  }
  const i = list.indexOf(t)
  if (i < 0) return
  e.preventDefault()
  if (e.key === 'Home') list[0].focus()
  else if (e.key === 'End') list[list.length - 1].focus()
  else if (e.key === 'ArrowDown') list[Math.min(list.length - 1, i + 1)].focus()
  else if (i === 0) root.value?.querySelector('input[type="search"]')?.focus()
  else list[i - 1].focus()
}

watch(() => props.ctx, (c) => { triggerOnly.value = isTriggerMode(c) })
onMounted(focusSearch)
defineExpose({ focusSearch })
</script>
