<!--
  An app's page inside the step picker (ADM-1413, plan §3.3): Back, the app's header (icon, name, connection state with
  Connect for a sign-in app or "Add a key" for a key app, its star), a search over its actions, and EVERY action grouped by its section, each with its own star. An
  MCP server's page also offers the server as
  a whole (an agent step that decides which of its tools to call).
  When the + is the workflow's first step (`showEvents`), the app's EVERY event comes first, as triggers (ADM-1520): Jira's
  grouped by what they are about (issues, comments, worklogs, ... automius.js), any other app's in one Triggers group.
-->
<template>
  <div class="wfp-app">
    <div class="wfp-app__top">
      <button type="button" class="wfb-link-btn" @click="emit('back')"><Icon icon="lucide:arrow-left" aria-hidden="true" />Back</button>
    </div>
    <header class="wfp-app__head">
      <span class="wfp-app__icon" :class="{ 'is-brand': !!app.color }" :style="app.color ? { '--wfp-brand': app.color } : null" aria-hidden="true">
        <Icon v-if="app.color" :icon="app.icon" />
        <img v-else-if="app.logoUrl && !logoFailed" :src="app.logoUrl" alt="" width="28" height="28" @error="logoFailed = true" />
        <Icon v-else :icon="app.icon" />
      </span>
      <div class="wfp-app__titles">
        <h3 :id="titleId" class="wfp-app__name" translate="no">{{ app.name }}</h3>
        <p class="wfp-app__meta">
          <span v-if="app.connected === true" class="wfp-badge is-on">Connected</span>
          <span v-else-if="app.connected === false" class="wfp-badge is-off">Not connected</span>
          <span>{{ countText }}</span>
        </p>
      </div>
      <button
        v-if="mode === 'oauth'"
        type="button" class="wfb-btn is-small is-primary" :disabled="connecting" @click="emit('connect')"
      ><Icon :icon="connecting ? 'lucide:loader-circle' : 'lucide:plug'" :class="{ 'wf-spin': connecting }" aria-hidden="true" />{{ connecting ? 'Connecting…' : 'Connect' }}</button>
      <RouterLink
        v-else-if="mode === 'key'" class="wfb-btn is-small" :to="CONNECTORS_PATH"
        :title="`${app.name} connects with a key. Add it on the Connectors page.`"
      ><Icon icon="lucide:key-round" aria-hidden="true" />Add a key</RouterLink>
      <button
        type="button" class="wfp-star" :class="{ 'is-on': appStarred }" :aria-pressed="appStarred ? 'true' : 'false'"
        :aria-label="`Star ${app.name}`" :title="appStarred ? 'Starred' : 'Star'" @click="emit('star', '')"
      ><Icon icon="lucide:star" aria-hidden="true" /></button>
    </header>
    <p v-if="connectError" class="wfb-picker__error" role="alert">
      {{ connectError }}
      <RouterLink class="wfb-link-btn" :to="CONNECTORS_PATH">Open Connectors</RouterLink>
    </p>

    <div class="wfp-search">
      <Icon icon="lucide:search" class="wfp-search__ic" aria-hidden="true" />
      <input
        ref="searchEl"
        v-model="query"
        type="search"
        data-wf-own-escape
        class="wfp-search__input"
        name="app-action-search"
        :aria-label="`Search ${app.name} actions`"
        placeholder="Search actions…"
        autocomplete="off"
        spellcheck="false"
        @keydown="onSearchKey"
      />
    </div>

    <div class="wfp-scroll" :aria-labelledby="titleId" role="group">
      <ul v-if="serverItem && !query.trim()" class="wfp-list">
        <WfPickerRow
          :label="serverItem.label" :description="serverItem.description" :icon="serverItem.icon"
          :disabled="!!serverItem.disabled" :reason="serverItem.reason || ''" @activate="emit('choose', serverItem)"
        />
      </ul>
      <template v-for="g in eventGroups" :key="`ev:${g.id}`">
        <h4 class="wfp-group">{{ g.label }}</h4>
        <ul class="wfp-list">
          <WfPickerRow
            v-for="it in g.items" :key="it.id"
            :label="it.label" :description="it.description" :icon="it.icon"
            @activate="emit('choose', it)"
          />
        </ul>
      </template>
      <template v-for="g in groups" :key="g.title">
        <h4 class="wfp-group">{{ g.title || 'Actions' }}</h4>
        <ul class="wfp-list">
          <WfPickerRow
            v-for="it in g.items" :key="it.id"
            :label="it.label" :description="it.description" :icon="it.icon" :color="it.color || ''"
            :disabled="!!it.disabled" :reason="it.reason || ''"
            :star-label="`Star ${it.label}`" :starred="starredActions.has(it.star)"
            @activate="emit('choose', it)" @star="emit('star', it.star)"
          />
        </ul>
      </template>
      <p v-if="!groups.length && !eventGroups.length" class="wfp-empty" role="status">
        {{ query.trim() ? `No ${app.name} action matches “${query.trim()}”.` : `${app.name} has no actions you can add.` }}
      </p>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, useId } from 'vue'
import { Icon } from '@iconify/vue'
import WfPickerRow from './WfPickerRow.vue'
import { actionItem, eventItem, matchingActions, mcpServerItem } from './wfApps'
import { groupJiraEvents, isJira } from '../automius'
import { CONNECTORS_PATH, connectMode } from './wfAppConnect'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  app: { type: Object, required: true },
  starred: { type: Object, default: () => ({ apps: [], actions: [] }) },
  frame: { type: Boolean, default: false },
  // The + is the first step: the app's events are offered as triggers (ADM-1520).
  showEvents: { type: Boolean, default: false },
  initialQuery: { type: String, default: '' },
  connecting: { type: Boolean, default: false },
  connectError: { type: String, default: '' },
})
const emit = defineEmits(['back', 'choose', 'star', 'connect'])

const titleId = `wfp-app-${useId()}`
const query = ref(props.initialQuery)
const searchEl = ref(null)
const logoFailed = ref(false)

// Connect (an OAuth app), a link to add a key on the Connectors page, or nothing (plan §9.2 `connect.auth`).
const mode = computed(() => connectMode(props.app))
const appStarred = computed(() => (props.starred.apps || []).includes(props.app.key))
const starredActions = computed(() => new Set(props.starred.actions || []))
const serverItem = computed(() => mcpServerItem(props.app, { frame: props.frame }))
const groups = computed(() => {
  const keep = new Set(matchingActions(props.app, query.value))
  return props.app.sections
    .map((s) => ({ title: s.title, items: s.actions.filter((a) => keep.has(a)).map((a) => actionItem(props.app, a, { frame: props.frame })) }))
    .filter((g) => g.items.length)
})
// The app's events as trigger items, matching the search: Jira's in its groups, another app's as "Triggers".
const eventGroups = computed(() => {
  if (!props.showEvents || !props.app.events?.length) return []
  const words = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hit = (e) => !words.length || words.every((w) => `${e.label || ''} ${e.event_type} ${e.description || ''}`.toLowerCase().includes(w))
  const events = props.app.events.filter(hit)
  const groups = isJira(props.app.provider) || isJira(events[0]?.provider)
    ? groupJiraEvents(events).map((g) => ({ id: g.id, label: `Triggers: ${g.label}`, events: g.events }))
    : [{ id: 'all', label: 'Triggers', events }]
  return groups.map((g) => ({ ...g, items: g.events.map((e) => eventItem(props.app, e)).filter(Boolean) })).filter((g) => g.items.length)
})
const countText = computed(() => (props.app.actionCount === 1 ? '1 action' : `${props.app.actionCount.toLocaleString()} actions`))

function onSearchKey(e) {
  if (e.key === 'Enter') {
    e.preventDefault()
    const first = [...eventGroups.value, ...groups.value].flatMap((g) => g.items).find((i) => !i.disabled)
    if (first) emit('choose', first)
  }
}

onMounted(() => nextTick(() => searchEl.value?.focus()))
defineExpose({ focusSearch: () => searchEl.value?.focus() })
</script>
