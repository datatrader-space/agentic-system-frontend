<template>
  <div class="wt-page p-6 lg:p-8">
    <div class="max-w-6xl mx-auto">
      <router-link :to="{ name: 'dashboard-workflow-builder' }" class="wt-back">
        <Icon icon="lucide:arrow-left" aria-hidden="true" /> Workflows
      </router-link>
      <div class="flex flex-wrap items-end justify-between gap-4 mt-3 mb-5">
        <div class="min-w-0">
          <h1 class="wt-title text-[25px] font-[850] leading-tight">Templates</h1>
          <p class="wt-soft mt-1.5 text-sm">Start a workflow from a ready-made one, then change it in the builder.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <label class="wt-search">
            <span class="wt-sr">{{ tab === 'examples' ? 'Search examples' : 'Search templates' }}</span>
            <Icon icon="lucide:search" aria-hidden="true" class="wt-search__icon" />
            <input v-model="query" type="search" name="template-search" autocomplete="off" spellcheck="false"
              :placeholder="tab === 'examples' ? 'Search by name or step…' : 'Search by apps or name…'" @input="syncQuery" />
          </label>
          <!-- A team template is saved from one of your workflows; the workspace's people can then start from it. -->
          <button type="button" class="wt-btn wt-btn--primary" @click="openNew">
            <Icon icon="lucide:plus" aria-hidden="true" /> New template
          </button>
        </div>
      </div>

      <!-- Examples come with AADML: the camera examples that replaced the built-in templates (ADM-1448 D3), the same
           gallery as the Workflows list's "Start from an example". Team templates are the workspace's own (ADM-1413). -->
      <div class="wt-tabs" role="tablist" aria-label="Templates" @keydown="onTabKey">
        <button v-for="s in SCOPES" :id="`wt-tab-${s.value}`" :key="s.value" type="button" role="tab" class="wt-tab"
          :aria-selected="tab === s.value ? 'true' : 'false'" :aria-controls="`wt-panel-${s.value}`" :tabindex="tab === s.value ? 0 : -1"
          @click="selectTab(s.value)">
          {{ s.label }}
        </button>
      </div>

      <section v-if="tab === 'examples'" id="wt-panel-examples" role="tabpanel" aria-labelledby="wt-tab-examples" class="mt-4">
        <h2 class="wt-h2">{{ examplePreview ? examplePreview.name : 'Examples' }}</h2>
        <WfExamplesGallery :query="query" :busy="t.creating.value" @update:preview="examplePreview = $event"
          @clear-query="clearQuery" @copied="onExampleCopied" />
      </section>

      <section v-else :id="`wt-panel-${tab}`" role="tabpanel" :aria-labelledby="`wt-tab-${tab}`" class="mt-4">
        <h2 class="wt-h2">{{ tabLabel }}<span v-if="!list.loading.value && !list.error.value && list.loaded.value" class="wt-count">{{ countText }}</span></h2>

        <p v-if="list.loading.value" class="wt-state" role="status">Loading templates…</p>
        <div v-else-if="list.error.value" class="wt-state" role="alert">
          <p>{{ list.error.value }}</p>
          <button type="button" class="wt-btn mt-3" @click="t.load()">Try again</button>
        </div>
        <div v-else-if="!list.items.value.length" class="wt-state">
          <p>Your team has no templates yet.</p>
          <button type="button" class="wt-btn mt-3" @click="openNew">Save a workflow as a template</button>
        </div>
        <div v-else-if="!shown.length" class="wt-state" role="status">
          <p>No template matches “{{ query.trim() }}”.</p>
          <button type="button" class="wt-btn mt-3" @click="clearQuery">Clear the search</button>
        </div>
        <template v-else>
          <p v-if="t.appsError.value" class="wt-note" role="status">{{ t.appsError.value }}</p>
          <ul class="wt-grid" role="list">
            <li v-for="tpl in shown" :key="cardId(tpl)" class="wt-cell">
              <button type="button" class="wt-card" :disabled="t.creating.value"
                :aria-busy="t.creatingKey.value === tpl.key ? 'true' : 'false'"
                :aria-label="`Create a workflow from ${tpl.name}`"
                :aria-describedby="`${cardId(tpl)}-a ${cardId(tpl)}-d ${cardId(tpl)}-u`"
                @click="t.useTemplate(tpl)">
                <span :id="`${cardId(tpl)}-a`" class="wt-apps" :aria-label="appsLabel(tpl)" role="img">
                  <span v-for="a in firstApps(tpl)" :key="a.key" class="wt-app" :title="a.name">
                    <img v-if="a.logoUrl && !badLogos.has(a.logoUrl)" :src="a.logoUrl" alt="" width="20" height="20" loading="lazy" @error="markBadLogo(a.logoUrl)" />
                    <Icon v-else :icon="drawable(a.icon)" aria-hidden="true" />
                  </span>
                  <span v-if="moreApps(tpl)" class="wt-app wt-app--more" :title="restNames(tpl)">+{{ moreApps(tpl) }}</span>
                  <span v-if="!firstApps(tpl).length" class="wt-app" title="Built-in steps"><Icon icon="lucide:workflow" aria-hidden="true" /></span>
                </span>
                <span class="wt-card__name">{{ tpl.name }}</span>
                <span :id="`${cardId(tpl)}-d`" class="wt-card__desc">
                  <template v-if="tpl.description">{{ tpl.description }}</template>
                  <span v-for="n in needs(tpl)" :key="n.label" class="wt-chip" :class="n.kind === 'connection' ? 'wt-chip--wait' : ''">{{ n.label }}</span>
                </span>
                <span :id="`${cardId(tpl)}-u`" class="wt-card__foot">
                  <span v-if="t.creatingKey.value === tpl.key">Creating…</span>
                  <span v-else>{{ usedText(tpl.used) }}</span>
                  <span v-if="byText(tpl)" class="wt-by">{{ byText(tpl) }}</span>
                </span>
              </button>
              <!-- Beside the card's button, never inside it. Shown when the server says this person may delete it
                   (`can_delete`: its creator or a workspace admin); the server still checks on DELETE. -->
              <button v-if="tpl.id != null && tpl.can_delete" type="button" class="wt-card__delete"
                :aria-label="`Delete template ${tpl.name}`" @click="removeTemplate(tpl)">
                <Icon icon="lucide:trash-2" aria-hidden="true" />
              </button>
            </li>
          </ul>
        </template>
      </section>
    </div>

    <AppDialog v-model:open="newOpen" title="New template" description="Your team can start a workflow from it." size="sm">
      <form id="wt-new-form" class="wt-form" @submit.prevent="saveNew">
        <label class="wt-form__label" for="wt-new-workflow">Workflow</label>
        <p v-if="workflowsLoading" class="wt-soft text-sm" role="status">Loading your workflows…</p>
        <p v-else-if="workflowsError" class="wt-form__error" role="alert">
          {{ workflowsError }} <button type="button" class="wt-link" @click="loadWorkflows">Try again</button>
        </p>
        <select v-else id="wt-new-workflow" v-model="draft.workflow" name="workflow" class="wt-form__input" required @change="onPickWorkflow">
          <option value="" disabled>Choose a workflow…</option>
          <option v-for="w in workflows" :key="w.id" :value="String(w.id)">{{ w.name }}</option>
        </select>
        <label class="wt-form__label" for="wt-new-name">Name</label>
        <input id="wt-new-name" v-model="draft.name" name="template-name" autocomplete="off" maxlength="200" class="wt-form__input" required />
        <label class="wt-form__label" for="wt-new-desc">Description</label>
        <textarea id="wt-new-desc" v-model="draft.description" name="template-description" rows="3" class="wt-form__input wt-form__area"></textarea>
      </form>
      <template #footer>
        <button type="button" class="wt-btn" @click="newOpen = false">Cancel</button>
        <button type="submit" form="wt-new-form" class="wt-btn wt-btn--primary" :disabled="saving || !draft.workflow || !draft.name.trim()">
          {{ saving ? 'Saving…' : 'Save template' }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Icon, iconLoaded, loadIcon } from '@iconify/vue'
import api from '@/services/api'
import AppDialog from '@/components/common/AppDialog.vue'
import { confirm } from '@/composables/useConfirm'
import { notify } from '@/composables/useNotify'
import { useWorkflowTemplates, templateNeeds } from '@/composables/useWorkflowTemplates'
import { personName } from '@/utils/workflowAccess'
import WfExamplesGallery from '@/components/workflow-list/WfExamplesGallery.vue'
import { openCopiedExample } from '@/components/workflow-list/workflowExamples'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const router = useRouter()
const route = useRoute()
const t = useWorkflowTemplates({ router })
const needs = templateNeeds

const SCOPES = [{ value: 'examples', label: 'Examples' }, { value: 'team', label: 'Team templates' }]
const queryText = (v) => String((Array.isArray(v) ? v[0] : v) || '')

// The tab and the search are in the address (?tab=team, ?q=), so a link or a reload keeps them. Any other tab (an old
// ?tab=public link among them) is the Examples tab.
const tab = ref(queryText(route?.query?.tab) === 'team' ? 'team' : 'examples')
const query = ref(queryText(route?.query?.q))
const list = computed(() => t.lists.team)
const tabLabel = computed(() => SCOPES.find((s) => s.value === tab.value).label)

function syncAddress() {
  const q = query.value.trim()
  router.replace({ query: { ...(route?.query || {}), q: q || undefined, tab: tab.value === 'team' ? 'team' : undefined } })
}
const syncQuery = syncAddress
function clearQuery() { query.value = ''; syncAddress() }

function selectTab(value) {
  tab.value = value
  syncAddress()
  if (value === 'team' && !t.lists.team.loaded.value && !t.lists.team.loading.value) t.load()
}
// The example being previewed names the panel (null: the gallery). A copied example opens in the builder, as it does
// from the Workflows list.
const examplePreview = ref(null)
const onExampleCopied = (copied) => openCopiedExample(copied, { router, notify })
// Arrow keys move between the tabs (the WAI-ARIA tabs pattern); Tab leaves the tab list.
function onTabKey(e) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
  e.preventDefault()
  const i = SCOPES.findIndex((s) => s.value === tab.value)
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? SCOPES.length - 1
    : (i + (e.key === 'ArrowRight' ? 1 : -1) + SCOPES.length) % SCOPES.length
  selectTab(SCOPES[next].value)
  document.getElementById(`wt-tab-${SCOPES[next].value}`)?.focus()
}

const cardId = (tpl) => `wt-team-${String(tpl.id ?? tpl.key).replace(/[^a-zA-Z0-9_-]/g, '_')}`
const MAX_ICONS = 3
const firstApps = (tpl) => t.appsOf(tpl).slice(0, MAX_ICONS)
// Never an empty circle (ADM-1413 live check): a logo that does not load, or an app icon this page cannot draw (one
// the server named but neither the bundle nor /api/iconify has), is drawn with the generic icon; the name stays the
// title and is read in the card's label.
const FALLBACK_ICON = 'lucide:box'
const badLogos = ref(new Set())
const badIcons = ref(new Set())
function markBadLogo(url) { badLogos.value = new Set([...badLogos.value, url]) }
const asked = new Set()
function drawable(icon) {
  if (!icon || badIcons.value.has(icon)) return FALLBACK_ICON
  if (!iconLoaded(icon) && !asked.has(icon)) {
    asked.add(icon)
    loadIcon(icon).catch(() => { badIcons.value = new Set([...badIcons.value, icon]) })
  }
  return icon
}
const moreApps = (tpl) => Math.max(0, t.appsOf(tpl).length - MAX_ICONS)
const restNames = (tpl) => t.appsOf(tpl).slice(MAX_ICONS).map((a) => a.name).join(', ')
function appsLabel(tpl) {
  const names = t.appsOf(tpl).map((a) => a.name)
  return names.length ? `Apps: ${names.join(', ')}` : 'Uses only built-in steps'
}
const byText = (tpl) => {
  const who = tpl.created_by && typeof tpl.created_by === 'object' ? personName(tpl.created_by) : ''
  return who ? `by ${who}` : ''
}

const numberFmt = new Intl.NumberFormat()
const usedText = (n) => {
  const used = Number(n) || 0
  return `Used ${numberFmt.format(used)} time${used === 1 ? '' : 's'}`
}

// By name, description or any of its apps (name or key), every word of the search.
const shown = computed(() => {
  const items = list.value.items.value
  const words = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return items
  return items.filter((tpl) => {
    const hay = [tpl.name, tpl.description, ...t.appsOf(tpl).flatMap((a) => [a.name, a.key])].join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  })
})
const countText = computed(() => {
  const all = list.value.items.value.length
  return shown.value.length === all ? String(all) : `${shown.value.length} of ${all}`
})

async function removeTemplate(tpl) {
  const ok = await confirm({
    title: 'Delete template?',
    message: `Delete the team template "${tpl.name}"? Workflows made from it stay as they are.`,
    confirmText: 'Delete template',
    danger: true,
  })
  if (ok) await t.deleteTemplate(tpl)
}

// ── New template: one of the person's workflows, saved as a team template ──
const newOpen = ref(false)
const saving = ref(false)
const draft = reactive({ workflow: '', name: '', description: '' })
const workflows = ref([])
const workflowsLoading = ref(false)
const workflowsError = ref('')

async function loadWorkflows() {
  workflowsLoading.value = true
  workflowsError.value = ''
  try {
    // Without paging params the list answers every workflow (the same call the builder's sub-workflow picker makes).
    const { data } = await api.getWorkflowGraphs()
    workflows.value = Array.isArray(data) ? data : (data?.results || [])
  } catch (e) {
    workflowsError.value = e?.response?.data?.error || 'Could not load your workflows.'
  } finally {
    workflowsLoading.value = false
  }
}

function openNew() {
  Object.assign(draft, { workflow: '', name: '', description: '' })
  newOpen.value = true
  if (!workflows.value.length && !workflowsLoading.value) loadWorkflows()
}
function onPickWorkflow() {
  const w = workflows.value.find((x) => String(x.id) === draft.workflow)
  if (w && !draft.name.trim()) draft.name = w.name || ''
  if (w && !draft.description.trim()) draft.description = w.description || ''
}

async function saveNew() {
  const name = draft.name.trim()
  if (saving.value || !draft.workflow || !name) return
  saving.value = true
  try {
    const made = await t.createTemplate({ workflow: draft.workflow, name, description: draft.description.trim() })
    if (made) {
      newOpen.value = false
      if (tab.value !== 'team') selectTab('team')
    }
  } finally {
    saving.value = false
  }
}

onMounted(() => { if (tab.value === 'team') t.load() })
</script>

<style scoped>
/* Every colour is a --vm-* token, so [data-theme="dark"] in style.css re-skins the page. */
.wt-page { color: var(--vm-ink); }
.wt-title { color: var(--vm-ink); text-wrap: balance; }
.wt-soft { color: var(--vm-ink-soft); }
.wt-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
.wt-back {
  display: inline-flex; align-items: center; gap: 6px; min-height: 32px; border-radius: 6px;
  font-size: 12px; font-weight: 700; color: var(--vm-ink-soft); text-decoration: none;
}
.wt-back:hover { color: var(--vm-ink); }
.wt-back:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }

.wt-search { position: relative; display: flex; align-items: center; width: min(100%, 320px); }
.wt-search__icon { position: absolute; left: 11px; width: 15px; height: 15px; color: var(--vm-ink-faint); pointer-events: none; }
.wt-search input {
  width: 100%; height: 38px; padding: 0 12px 0 34px; border: 1px solid var(--vm-line-2); border-radius: 8px;
  background: var(--vm-surface); color: var(--vm-ink); font-size: 13px;
}
.wt-search input::placeholder { color: var(--vm-ink-faint); }
.wt-search input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; border-color: transparent; }

.wt-h2 { display: flex; align-items: baseline; gap: 8px; margin-bottom: 12px; font-size: 15px; font-weight: 800; color: var(--vm-ink); }
.wt-count { font-size: 12px; font-weight: 600; color: var(--vm-ink-faint); font-variant-numeric: tabular-nums; }
.wt-state {
  padding: 48px 16px; text-align: center; font-size: 13px; color: var(--vm-ink-soft);
  border: 1px dashed var(--vm-line-2); border-radius: 10px; background: var(--vm-surface);
}
.wt-note { margin-bottom: 10px; font-size: 12px; color: var(--vm-amber-ink); }
.wt-btn {
  display: inline-flex; align-items: center; gap: 6px; height: 36px; padding: 0 12px;
  border: 1px solid var(--vm-line-2); border-radius: 8px; background: var(--vm-surface);
  color: var(--vm-ink-soft); font-size: 12px; font-weight: 850; cursor: pointer;
  transition: background-color .15s var(--vm-ease2), color .15s var(--vm-ease2);
}
.wt-btn:hover { background: var(--vm-surface-soft); color: var(--vm-ink); }
.wt-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }

.wt-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px; margin: 0; padding: 0; list-style: none; }
.wt-grid > li { display: flex; }
.wt-card {
  display: flex; flex-direction: column; width: 100%; min-height: 176px; padding: 16px; text-align: left;
  border: 1px solid var(--vm-border); border-radius: 10px; background: var(--vm-surface);
  color: inherit; font: inherit; cursor: pointer; box-shadow: var(--vm-shadow-m);
  touch-action: manipulation; transition: border-color .15s var(--vm-ease2), background-color .15s var(--vm-ease2);
}
.wt-card:hover:not(:disabled) { border-color: var(--vm-primary-line); }
.wt-card:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.wt-card:disabled { cursor: progress; }
.wt-card:disabled:not([aria-busy="true"]) { opacity: .6; }

/* The template's apps: round icons, each overlapping the one before, then "+N" for the rest. */
.wt-apps { display: flex; align-items: center; min-height: 34px; }
.wt-app {
  display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
  width: 34px; height: 34px; border-radius: 999px; border: 2px solid var(--vm-surface);
  background: var(--vm-surface-soft); color: var(--vm-ink); font-size: 16px;
}
.wt-app + .wt-app { margin-left: -9px; }
.wt-app img { width: 20px; height: 20px; object-fit: contain; }
.wt-app--more { font-size: 11px; font-weight: 800; color: var(--vm-ink-soft); font-variant-numeric: tabular-nums; }
.wt-card__name { margin-top: 12px; font-size: 14px; font-weight: 800; color: var(--vm-ink); overflow-wrap: anywhere; }
.wt-card__desc {
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
  margin: 4px 0 12px; font-size: 12px; line-height: 1.5; color: var(--vm-ink-soft);
}
.wt-chip { display: inline-block; margin: 4px 4px 0 0; padding: 2px 7px; border-radius: 6px; font-size: 10px; font-weight: 600; background: var(--vm-surface-soft); color: var(--vm-ink-soft); }
.wt-chip--wait { background: var(--vm-amber-soft); color: var(--vm-amber-ink); }
.wt-card__foot {
  margin-top: auto; padding-top: 10px; border-top: 1px solid var(--vm-border);
  display: flex; justify-content: space-between; gap: 8px; min-width: 0;
  font-size: 12px; color: var(--vm-ink-faint); font-variant-numeric: tabular-nums;
}


/* Public / Team tabs (ADM-1413). */
.wt-tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--vm-border); }
.wt-tab {
  min-height: 38px; padding: 0 12px; margin-bottom: -1px; border: none; border-bottom: 2px solid transparent; background: none;
  color: var(--vm-ink-soft); font-size: 13px; font-weight: 700; cursor: pointer;
  transition: color .15s var(--vm-ease2), border-color .15s var(--vm-ease2);
}
.wt-tab:hover { color: var(--vm-ink); }
.wt-tab[aria-selected="true"] { color: var(--vm-link); border-bottom-color: var(--vm-primary); }
.wt-tab:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: -2px; border-radius: 6px 6px 0 0; }
.wt-btn--primary { border-color: transparent; background: var(--vm-primary); color: #fff; }
.wt-btn--primary:hover:not(:disabled) { background: var(--vm-primary-d); color: #fff; }
.wt-btn:disabled { opacity: .6; cursor: not-allowed; }
.wt-cell { position: relative; }
.wt-card__delete {
  position: absolute; top: 10px; right: 10px; display: inline-flex; align-items: center; justify-content: center;
  width: 32px; height: 32px; border: none; border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink-faint); cursor: pointer;
}
.wt-card__delete:hover { background: var(--vm-red-soft); color: var(--vm-red-ink); }
.wt-card__delete:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wt-by { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wt-form { display: flex; flex-direction: column; gap: 6px; }
.wt-form__label { margin-top: 6px; font-size: 12px; font-weight: 700; color: var(--vm-ink-soft); }
.wt-form__input {
  min-height: 36px; padding: 6px 10px; border: 1px solid var(--vm-line-2); border-radius: 8px;
  background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px;
}
.wt-form__area { resize: vertical; }
.wt-form__input:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 0; }
.wt-form__error { font-size: 12px; color: var(--vm-red-ink); }
.wt-link { border: none; background: none; padding: 0; color: var(--vm-link); font-weight: 700; cursor: pointer; }
@media (hover: none), (pointer: coarse) {
  .wt-btn, .wt-search input, .wt-back, .wt-tab { min-height: 44px; }
  .wt-card__delete { width: 44px; height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  .wt-card, .wt-btn, .wt-tab { transition: none; }
}
</style>
