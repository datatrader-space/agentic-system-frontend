<template>
  <section class="oa-stack" data-test="ws-detail">
    <article v-if="!workspace" class="oa-panel" role="alert" data-test="ws-not-found">
      <header class="oa-head"><h2>Workspace not found</h2></header>
      <p class="oa-note">This workspace is not in your organization, or you cannot open it.</p>
      <RouterLink class="oa-btn" to="/dashboard/organization/workspaces"><Icon icon="lucide:arrow-left" aria-hidden="true" /> All workspaces</RouterLink>
    </article>

    <template v-else>
      <nav class="oa-tabs" :aria-label="`${workspace.name} sections`">
        <RouterLink v-for="t in tabs" :key="t.key" :to="tabTo(t.key)" :class="{ active: t.key === currentTab }"
                    :aria-current="t.key === currentTab ? 'page' : undefined" :data-test="`ws-tab-${t.key}`">
          <Icon :icon="t.icon" aria-hidden="true" /> {{ t.label }}<span v-if="t.count != null" class="oa-count">{{ t.count }}</span>
        </RouterLink>
      </nav>

      <!-- Overview: the workspace's info and its own recent activity -->
      <template v-if="currentTab === 'overview'">
        <article class="oa-panel" aria-labelledby="ws-info-title">
          <header class="oa-head">
            <h2 id="ws-info-title">Workspace info</h2>
            <button v-if="canManageMembers" type="button" class="oa-btn" data-test="ws-manage-members" @click="emit('manage-members')">
              <Icon icon="lucide:users" aria-hidden="true" /> Manage members
            </button>
          </header>
          <dl class="oa-dl">
            <dt>Name</dt><dd>{{ workspace.name }}</dd>
            <dt>Address name</dt><dd>{{ workspace.slug || '—' }}</dd>
            <dt>Members</dt><dd>{{ detail?.member_count ?? workspace.members ?? '—' }}</dd>
            <dt>Created</dt><dd>{{ date(detail?.created_at) }}</dd>
            <dt>You are working in it</dt><dd>{{ isActive ? 'Yes' : 'No' }}</dd>
          </dl>
        </article>
        <article class="oa-panel" aria-labelledby="ws-activity-title" data-test="ws-activity">
          <header class="oa-head"><h2 id="ws-activity-title">Recent activity</h2></header>
          <p v-if="activityError" class="oa-error" role="alert">{{ activityError }}</p>
          <div v-else class="oa-table-wrap">
            <table class="oa-table" aria-labelledby="ws-activity-title">
              <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">Outcome</th></tr></thead>
              <tbody>
                <tr v-for="ev in activity" :key="ev.id">
                  <td>{{ dateTime(ev.created_at) }}</td>
                  <td>{{ ev.username || 'System' }}</td>
                  <td class="oa-strong">{{ (ev.action || '').replace(/_/g, ' ') }}</td>
                  <td><span class="oa-chip" :class="ev.outcome === 'denied' ? 'bad' : 'good'">{{ ev.outcome || '—' }}</span></td>
                </tr>
                <tr v-if="!activity.length"><td colspan="4" class="oa-empty">{{ activityLoading ? 'Loading…' : 'No recent activity.' }}</td></tr>
              </tbody>
            </table>
          </div>
        </article>
      </template>

      <!-- Agents / services / MCP servers: its own, and the ones shared into it -->
      <article v-else-if="RESOURCE_TABS.includes(currentTab)" class="oa-panel" :aria-labelledby="`ws-${currentTab}-title`" :data-test="`ws-resources-${currentTab}`">
        <header class="oa-head">
          <h2 :id="`ws-${currentTab}-title`">{{ kind.title }} <span class="oa-count">{{ resources[currentTab].length }}</span></h2>
          <button v-if="canShare" type="button" class="oa-btn primary" data-test="ws-share-open" @click="openPicker">
            <Icon icon="lucide:share-2" aria-hidden="true" /> Share {{ kind.one }} into this workspace
          </button>
        </header>
        <p v-if="canManage && isActive" class="oa-note">
          These belong to the workspace you are working in. To make one reachable from another workspace, open that
          workspace here and share it from there.
        </p>
        <p v-if="resourceErrors[currentTab]" class="oa-error" role="alert">{{ resourceErrors[currentTab] }}</p>
        <div v-else class="oa-table-wrap">
          <table class="oa-table" :aria-labelledby="`ws-${currentTab}-title`">
            <thead><tr><th scope="col">Name</th><th scope="col">Details</th><th scope="col">From</th><th v-if="canManage" scope="col" class="oa-right">Actions</th></tr></thead>
            <tbody>
              <tr v-for="r in resources[currentTab]" :key="r.share_id || r.id" data-test="ws-resource-row">
                <td class="oa-strong">{{ r.name }}</td>
                <td>{{ kind.meta(r) }}</td>
                <td>
                  <span v-if="r.shared_from" class="oa-chip info">Shared from {{ r.shared_from.workspace_name }}</span>
                  <span v-else class="oa-chip">This workspace</span>
                </td>
                <td v-if="canManage" class="oa-right">
                  <button v-if="r.share_id" type="button" class="oa-btn small danger" data-test="ws-unshare"
                          :aria-label="`Stop sharing ${r.name} into this workspace`" @click="unshare(r)">Stop sharing</button>
                </td>
              </tr>
              <tr v-if="!resources[currentTab].length"><td :colspan="canManage ? 4 : 3" class="oa-empty">{{ resourcesLoading ? 'Loading…' : kind.empty }}</td></tr>
            </tbody>
          </table>
        </div>
      </article>

      <!-- Credentials shared with the workspace (AgentCredential kind=workspace), the active workspace only -->
      <article v-else-if="currentTab === 'credentials'" class="oa-panel" aria-labelledby="ws-creds-title" data-test="ws-credentials">
        <header class="oa-head">
          <h2 id="ws-creds-title">Shared credentials <span v-if="isActive" class="oa-count">{{ credentials.length }}</span></h2>
          <RouterLink v-if="isActive" class="oa-btn" to="/dashboard/connectors?panel=credentials">
            <Icon icon="lucide:key-round" aria-hidden="true" /> Add a shared credential
          </RouterLink>
        </header>
        <template v-if="isActive">
          <p class="oa-note">Every member's agents use these when the member has no sign-in of their own for the service.</p>
          <p v-if="credentialsError" class="oa-error" role="alert">{{ credentialsError }}</p>
          <div v-else class="oa-table-wrap">
            <table class="oa-table" aria-labelledby="ws-creds-title">
              <thead><tr><th scope="col">Name</th><th scope="col">For</th><th scope="col">Status</th><th scope="col" class="oa-right">Actions</th></tr></thead>
              <tbody>
                <tr v-for="c in credentials" :key="c.id" data-test="ws-credential-row">
                  <td class="oa-strong">{{ c.credential_name }}<small v-if="c.is_default">Default</small></td>
                  <td>{{ c.service_name }}</td>
                  <td><span class="oa-chip" :class="c.is_valid === false ? 'bad' : 'good'">{{ c.is_valid === false ? 'Not working' : 'Ready' }}</span></td>
                  <td class="oa-right">
                    <button v-if="c.can_manage" type="button" class="oa-btn small danger" data-test="ws-credential-delete"
                            :aria-label="`Delete the shared credential ${c.credential_name}`" @click="deleteCredential(c)">Delete</button>
                  </td>
                </tr>
                <tr v-if="!credentials.length"><td colspan="4" class="oa-empty">{{ credentialsLoading ? 'Loading…' : 'No shared credentials yet.' }}</td></tr>
              </tbody>
            </table>
          </div>
        </template>
        <p v-else class="oa-note" data-test="ws-credentials-other">
          Shared credentials are managed in the workspace you are working in. Switch to {{ workspace.name }} in the
          workspace switcher to see and manage its shared credentials.
        </p>
      </article>

      <!-- Settings: name and LLM guardrails (org owners and admins, and this workspace's admins); delete (org owners and
           admins only) -->
      <template v-else-if="currentTab === 'settings' && canManageSettings">
        <article class="oa-panel" aria-labelledby="ws-general-title">
          <header class="oa-head"><h2 id="ws-general-title">General</h2></header>
          <form class="oa-form" @submit.prevent="saveName">
            <div class="oa-row">
              <label for="ws-name">Workspace name</label>
              <input id="ws-name" v-model="nameForm" name="name" autocomplete="off" class="oa-input" maxlength="200" data-test="ws-name" />
            </div>
            <div class="oa-row">
              <label for="ws-slug">Address name</label>
              <input id="ws-slug" :value="workspace.slug" name="slug" translate="no" class="oa-input" readonly aria-describedby="ws-slug-hint" />
              <p id="ws-slug-hint" class="oa-muted">Set when the workspace is made; it does not change.</p>
            </div>
            <div class="oa-actions">
              <button type="submit" class="oa-btn primary" data-test="ws-save-name" :disabled="savingName || !nameForm.trim() || nameForm.trim() === workspace.name">
                {{ savingName ? 'Saving…' : 'Save changes' }}
              </button>
            </div>
          </form>
        </article>

        <article class="oa-panel" aria-labelledby="ws-llm-title" data-test="ws-guardrails">
          <header class="oa-head"><h2 id="ws-llm-title">LLM guardrails</h2></header>
          <p class="oa-note">
            Limits for the agents in this workspace. They can only be lower than the platform's and the organization's
            limits; a higher value is refused. Leave a field empty to use the limit above it.
          </p>
          <p v-if="!detail" class="oa-muted" role="status">{{ detailError || 'Loading…' }}</p>
          <template v-else>
            <LlmLimitsEditor v-model="llmPolicy" :absolute="llmAbsolute" :layers="llmLayers" :errors="llmErrors"
                             :disabled="!canManageSettings" />
            <div v-if="canManageSettings" class="oa-actions">
              <button type="button" class="oa-btn primary" data-test="ws-save-llm" :disabled="savingLlm" @click="saveLlm">
                {{ savingLlm ? 'Saving…' : 'Save guardrails' }}
              </button>
            </div>
          </template>
        </article>

        <article class="oa-panel" aria-labelledby="ws-extwrite-title" data-test="ws-external-writes">
          <header class="oa-head"><h2 id="ws-extwrite-title">External writes</h2></header>
          <p class="oa-note" id="ws-extwrite-hint">
            When this is off, no agent working in this workspace can send or change anything outside AADML: no emails,
            posts, or changes in connected apps. Scripts still run, in a sandbox with no internet. It is on by default.
            The agent's own Guardrails page, Organization Guardrails and the platform can also turn it off; any one
            of them being off is enough.
          </p>
          <p v-if="!detail" class="oa-muted" role="status">{{ detailError || 'Loading…' }}</p>
          <div v-else class="ws-switch-row">
            <span id="ws-extwrite-label">Allow external writes</span>
            <button type="button" role="switch" :aria-checked="allowExternalWrite ? 'true' : 'false'"
                    aria-labelledby="ws-extwrite-label" aria-describedby="ws-extwrite-hint"
                    :class="['ws-switch', { on: allowExternalWrite }]" data-test="ws-external-writes-switch"
                    :disabled="!canManageSettings || savingExternal" @click="toggleExternalWrite"><i /></button>
            <span class="oa-muted" aria-live="polite">{{ savingExternal ? 'Saving…' : (allowExternalWrite ? 'On' : 'Off') }}</span>
          </div>
        </article>

        <article v-if="canManage" class="oa-panel danger" aria-labelledby="ws-danger-title">
          <header class="oa-head"><h2 id="ws-danger-title">Danger zone</h2></header>
          <div class="oa-danger-row">
            <div>
              <strong>Delete this workspace</strong>
              <p>Deletes the workspace and everything in it: its agents, chats, runs, files, workflows, schedules and
                knowledge base. Its members stay in the organization. This cannot be undone.</p>
            </div>
            <button type="button" class="oa-btn danger" data-test="ws-delete" @click="emit('delete')">Delete workspace</button>
          </div>
        </article>
      </template>
    </template>

    <!-- Share picker: the ACTIVE workspace's own resources not yet in this one -->
    <Teleport to="body">
      <div v-if="picker.open" class="oa-backdrop" @click.self="closePicker">
        <div ref="pickerEl" class="oa-modal" role="dialog" aria-modal="true" aria-labelledby="ws-picker-title" data-test="ws-picker" @keydown.esc="closePicker">
          <h3 id="ws-picker-title">Share {{ kind.many }} into {{ workspace?.name }}</h3>
          <div class="oa-scroll">
            <p v-if="picker.loading" class="oa-muted" role="status">Loading…</p>
            <p v-else-if="picker.error" class="oa-error" role="alert">{{ picker.error }}</p>
            <p v-else-if="!picker.items.length" class="oa-note">
              Every {{ kind.one }} of the workspace you are working in is already here.
            </p>
            <ul v-else class="oa-pick-list">
              <li v-for="item in picker.items" :key="item.id">
                <label class="oa-check">
                  <input v-model="picker.selected" type="checkbox" :value="item.id" data-test="ws-picker-item" />
                  <span>{{ item.name }}<small>{{ kind.meta(item) }}</small></span>
                </label>
              </li>
            </ul>
          </div>
          <div class="oa-actions end">
            <button type="button" class="oa-btn" @click="closePicker">Cancel</button>
            <button type="button" class="oa-btn primary" data-test="ws-picker-share" :disabled="!picker.selected.length || picker.busy" @click="shareSelected">
              {{ picker.busy ? 'Sharing…' : `Share ${picker.selected.length || ''}`.trim() }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </section>
</template>

<script setup>
// ADM-1534: one workspace of the active organization, on /dashboard/organization/workspaces/:wsId/:wsTab (moved here
// from the old workspace page). `workspace` is the row from the organization overview, which lists only the
// workspaces the person can open; with no row this shows "not found" and calls nothing (fail closed, ADM-1418).
// Every write is checked again by the server: name, guardrails and delete need an org owner or admin
// (tenancy/views.py FlatWorkspaceDetailView); sharing follows tenancy.sharing.share/revoke.
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { lazyComponent } from '../../utils/lazyComponent'
import { RouterLink } from 'vue-router'
import { Icon } from '@iconify/vue'
import tenancyApi from '../../services/tenancyApi'
import api from '../../services/api'
import { credentialsApi } from '../../services/toolsApi'
import { notify } from '../../composables/useNotify'
import { confirm } from '../../composables/useConfirm'
import { scopedLlmPolicy } from '../policy/llmLimitKeys'
import './orgAdmin.css'

const LlmLimitsEditor = lazyComponent(() => import('../policy/LlmLimitsEditor.vue'), { loadingLabel: 'Loading the model limits…' })

const props = defineProps({
  workspace: { type: Object, default: null },          // { id, name, slug, members } from the org overview
  orgSlug: { type: String, default: '' },
  canManage: { type: Boolean, default: false },        // an organization owner or admin
  activeWorkspaceId: { type: String, default: '' },
  activeWorkspaceSlug: { type: String, default: '' },
  tab: { type: String, default: '' },
})
const emit = defineEmits(['manage-members', 'delete', 'saved'])

const RESOURCE_TABS = ['agents', 'services', 'mcp']
const KINDS = {
  agents: { title: 'Agents', one: 'agent', many: 'agents', empty: 'No agents in this workspace yet.',
    list: tenancyApi.listWSAgents, link: tenancyApi.linkWSAgent, unlink: tenancyApi.unlinkWSAgent,
    meta: (r) => r.description || 'Agent' },
  services: { title: 'Services', one: 'service', many: 'services', empty: 'No services in this workspace yet.',
    list: tenancyApi.listWSServices, link: tenancyApi.linkWSService, unlink: tenancyApi.unlinkWSService,
    meta: (r) => [r.category, r.enabled === false ? 'Off' : null].filter(Boolean).join(', ') || 'Service' },
  mcp: { title: 'MCP servers', one: 'MCP server', many: 'MCP servers', empty: 'No MCP servers in this workspace yet.',
    list: tenancyApi.listWSMCP, link: tenancyApi.linkWSMCP, unlink: tenancyApi.unlinkWSMCP,
    meta: (r) => `${r.total_tools ?? 0} tools${r.enabled === false ? ', off' : ''}` },
}

const isActive = computed(() => !!props.workspace && String(props.workspace.id) === String(props.activeWorkspaceId || ''))
// Sharing INTO this workspace takes one of the active workspace's own resources: not into the active one itself.
const canShare = computed(() => props.canManage && !isActive.value && !!props.activeWorkspaceSlug)

const resources = reactive({ agents: [], services: [], mcp: [] })
const resourceErrors = reactive({ agents: '', services: '', mcp: '' })
const resourcesLoading = ref(false)

const tabs = computed(() => [
  { key: 'overview', label: 'Overview', icon: 'lucide:layout-dashboard' },
  { key: 'agents', label: 'Agents', icon: 'lucide:bot', count: resources.agents.length },
  { key: 'services', label: 'Services', icon: 'lucide:plug', count: resources.services.length },
  { key: 'mcp', label: 'MCP servers', icon: 'lucide:server', count: resources.mcp.length },
  { key: 'credentials', label: 'Credentials', icon: 'lucide:key-round' },
  ...(canManageSettings.value ? [{ key: 'settings', label: 'Settings', icon: 'lucide:settings' }] : []),
])
// A tab this person may not open (or an unknown one) shows the overview.
const currentTab = computed(() => (tabs.value.some((t) => t.key === props.tab) ? props.tab : 'overview'))
const kind = computed(() => KINDS[currentTab.value] || KINDS[picker.kind] || KINDS.agents)
const tabTo = (key) => `/dashboard/organization/workspaces/${encodeURIComponent(props.workspace.id)}${key === 'overview' ? '' : `/${key}`}`

const detail = ref(null)
const detailError = ref('')
const activity = ref([])
const activityLoading = ref(false)
const activityError = ref('')
const credentials = ref([])
const credentialsLoading = ref(false)
const credentialsError = ref('')
const nameForm = ref('')
const savingName = ref(false)
const llmPolicy = ref({})
const llmAbsolute = ref({})
// The limits above this workspace: the platform's, then its organization's (ADM-1557). A workspace may only go lower.
const llmLayers = ref([])
const llmErrors = ref({})
const savingLlm = ref(false)
// "Allow external writes" for this workspace (ADM-1591): on unless the server says the workspace turned it off.
const allowExternalWrite = computed(() => detail.value?.allow_external_write !== false)
const savingExternal = ref(false)
// Members and settings (name, guardrails) are managed by an organization owner or admin, or by an admin OF THIS
// workspace (ADM-1550); the server says which (`can_manage_members`, `can_manage_settings`) and checks every change
// again. Deleting the workspace stays with the organization's owner and admins (`canManage`).
const canManageMembers = computed(() => props.canManage || !!detail.value?.can_manage_members)
const canManageSettings = computed(() => props.canManage || !!detail.value?.can_manage_settings)

const list = (data, key) => (Array.isArray(data) ? data : (data?.[key] || data?.results || []))
function errText(e, fallback) {
  const d = e?.response?.data
  return d?.detail || d?.error || fallback
}
function date(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}
function dateTime(iso) {
  const d = new Date(iso || '')
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

async function loadDetail() {
  try {
    const { data } = await tenancyApi.getWorkspace(props.workspace.id)
    detail.value = data
    llmPolicy.value = scopedLlmPolicy(data?.llm_policy)   // only what a workspace may set (ADM-1557)
    detailError.value = ''
  } catch (e) {
    detailError.value = errText(e, "This workspace's settings couldn't be loaded.")
  }
}
async function loadActivity() {
  activityLoading.value = true
  try {
    activity.value = list((await tenancyApi.getWSActivity(props.workspace.id, { limit: 20 })).data, 'events')
    activityError.value = ''
  } catch (e) {
    activityError.value = errText(e, "The activity couldn't be loaded.")
  } finally {
    activityLoading.value = false
  }
}
async function loadResources(only = null) {
  if (!props.orgSlug || !props.workspace.slug) return
  resourcesLoading.value = true
  await Promise.all((only ? [only] : RESOURCE_TABS).map(async (key) => {
    try {
      resources[key] = list((await KINDS[key].list(props.orgSlug, props.workspace.slug)).data, key === 'mcp' ? 'servers' : key)
      resourceErrors[key] = ''
    } catch (e) {
      resourceErrors[key] = errText(e, `The ${KINDS[key].many} couldn't be loaded.`)
    }
  }))
  resourcesLoading.value = false
}
async function loadCredentials() {
  if (!isActive.value) return                          // installs are read in the active workspace only
  credentialsLoading.value = true
  try {
    const all = (await credentialsApi.listGlobal()).data?.credentials || []
    credentials.value = all.filter((c) => c.kind === 'workspace')
    credentialsError.value = ''
  } catch (e) {
    credentialsError.value = errText(e, "The shared credentials couldn't be loaded.")
  } finally {
    credentialsLoading.value = false
  }
}
// The organization's policy carries the platform limits, the organization's and the absolute guards; any member of
// the organization reads it (the platform-admin policy refuses a workspace admin). Hints only: the server checks again.
async function loadAbsolute() {
  try {
    const d = (await api.getOrgAgentPolicy()).data || {}
    llmAbsolute.value = d.llm_policy_absolute || {}
    llmLayers.value = [
      { label: 'platform', values: d.platform_llm_policy || {} },
      { label: 'organization', values: d.llm_policy || {} },
    ]
  } catch { llmLayers.value = [] /* hints only: the absolute guards still cap the fields */ }
}

const loadedTabs = new Set()
function loadForTab(tab) {
  if (!props.workspace || loadedTabs.has(tab)) return
  loadedTabs.add(tab)
  if (tab === 'credentials') loadCredentials()
  if (tab === 'settings') loadAbsolute()
}

function reset() {
  loadedTabs.clear()
  detail.value = null; activity.value = []; credentials.value = []
  RESOURCE_TABS.forEach((k) => { resources[k] = []; resourceErrors[k] = '' })
  llmErrors.value = {}
  nameForm.value = props.workspace?.name || ''
  if (!props.workspace) return                         // not one of the person's workspaces: call nothing
  loadDetail(); loadActivity(); loadResources()
  loadForTab(currentTab.value)
}
watch(() => props.workspace?.id, reset, { immediate: true })
watch(currentTab, loadForTab)
watch(() => props.workspace?.name, (n) => { if (n) nameForm.value = n })

// ── Settings ────────────────────────────────────────────────────────────────
async function saveName() {
  const name = nameForm.value.trim()
  if (!canManageSettings.value || !name || savingName.value) return
  savingName.value = true
  try {
    await tenancyApi.updateWorkspace(props.workspace.id, { name })
    notify.success('Workspace saved')
    emit('saved')
  } catch (e) {
    notify.error(errText(e, 'The workspace was not saved.'))
  } finally {
    savingName.value = false
  }
}
async function saveLlm() {
  if (!canManageSettings.value || savingLlm.value) return
  savingLlm.value = true
  llmErrors.value = {}
  try {
    const { data } = await tenancyApi.updateWorkspace(props.workspace.id, { llm_policy: llmPolicy.value })
    llmPolicy.value = scopedLlmPolicy(data?.llm_policy)   // what the server kept
    notify.success('Guardrails saved')
  } catch (e) {
    const d = e?.response?.data
    const msgs = d?.llm_policy || d?.detail
    if (Array.isArray(msgs)) {
      // "'max_input_tokens' (300000) exceeds the limit above it (200000)" -> shown on that field.
      llmErrors.value = Object.fromEntries(msgs.map((m) => [String(m).match(/'([a-z_]+)'/)?.[1], String(m)]).filter(([k]) => k))
      notify.error(msgs[0] || 'Some values are above the allowed limit.')
    } else {
      notify.error(errText(e, 'The guardrails were not saved.'))
    }
  } finally {
    savingLlm.value = false
  }
}

async function toggleExternalWrite() {
  if (!canManageSettings.value || savingExternal.value || !detail.value) return
  const next = !allowExternalWrite.value
  savingExternal.value = true
  try {
    const { data } = await tenancyApi.updateWorkspace(props.workspace.id, { allow_external_write: next })
    detail.value = { ...detail.value, allow_external_write: data?.allow_external_write !== false }
    notify.success(next ? 'External writes are on for this workspace' : 'External writes are off for this workspace')
  } catch (e) {
    notify.error(errText(e, 'The setting was not saved.'))
  } finally {
    savingExternal.value = false
  }
}

// ── Sharing in and out ──────────────────────────────────────────────────────
const pickerEl = ref(null)
const picker = reactive({ open: false, kind: 'agents', items: [], selected: [], loading: false, busy: false, error: '' })
let pickerReturnFocus = null
async function openPicker() {
  if (!canShare.value) return
  pickerReturnFocus = document.activeElement
  Object.assign(picker, { open: true, kind: currentTab.value, items: [], selected: [], loading: true, error: '' })
  nextTick(() => pickerEl.value?.querySelector('button, input')?.focus())
  try {
    // The active workspace's OWN rows (no share_id): only those can be shared (tenancy.sharing_views.share_resource).
    const { data } = await KINDS[picker.kind].list(props.orgSlug, props.activeWorkspaceSlug)
    const here = new Set(resources[picker.kind].map((r) => String(r.id)))
    picker.items = list(data).filter((r) => !r.share_id && !here.has(String(r.id)))
  } catch (e) {
    picker.error = errText(e, 'The list to share from could not be loaded.')
  } finally {
    picker.loading = false
    nextTick(() => pickerEl.value?.querySelector('input, button')?.focus())
  }
}
function closePicker() {
  if (picker.busy) return
  picker.open = false
  pickerReturnFocus?.focus?.()
}
async function shareSelected() {
  if (!canShare.value || !picker.selected.length || picker.busy) return
  picker.busy = true
  const k = KINDS[picker.kind]
  try {
    for (const id of picker.selected) {
      await k.link(props.orgSlug, props.workspace.slug, { resource_id: id })
    }
    notify.success(`Shared into ${props.workspace.name}`)
    picker.busy = false
    closePicker()
  } catch (e) {
    notify.error(errText(e, `The ${k.one} was not shared.`))
    picker.busy = false
  }
  await loadResources(picker.kind)
}
async function unshare(r) {
  if (!props.canManage || !r.share_id) return
  const key = currentTab.value
  const ok = await confirm({ title: 'Stop sharing?', message: `"${r.name}" will no longer be reachable from ${props.workspace.name}.`, confirmText: 'Stop sharing', danger: true })
  if (!ok) return
  try {
    await KINDS[key].unlink(props.orgSlug, props.workspace.slug, r.share_id)
    notify.success(`${r.name} is no longer shared here`)
    await loadResources(key)
  } catch (e) {
    notify.error(errText(e, 'The share was not ended.'))
  }
}

// ── Credentials ─────────────────────────────────────────────────────────────
async function deleteCredential(c) {
  if (!c.can_manage) return
  const ok = await confirm({ title: 'Delete shared credential?', message: `Agents in this workspace stop using "${c.credential_name}".`, confirmText: 'Delete', danger: true })
  if (!ok) return
  try {
    await credentialsApi.deleteWorkspaceCredential(c.id)
    credentials.value = credentials.value.filter((x) => x.id !== c.id)
    notify.success('Shared credential deleted')
  } catch (e) {
    notify.error(errText(e, 'The credential was not deleted.'))
  }
}
</script>

<style scoped>
.ws-switch-row { display: flex; align-items: center; gap: 12px; }
.ws-switch { width: 40px; height: 22px; border-radius: 999px; border: 0; background: #e5e7eb; position: relative; cursor: pointer; transition: background .15s; flex: none; }
.ws-switch.on { background: #4f46e5; }
.ws-switch i { position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: var(--vm-surface, #fff); transition: transform .15s; }
.ws-switch.on i { transform: translateX(18px); }
.ws-switch:disabled { opacity: .6; cursor: default; }
.ws-switch:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .ws-switch, .ws-switch i { transition: none; } }
</style>
