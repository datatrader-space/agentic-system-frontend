<template>
  <main class="org-module-page" :class="`org-module-page--${active.key}`">
    <header class="module-head">
      <div>
        <h1>{{ detailWs ? detailWs.name : active.title }}</h1>
        <p>{{ detailWs ? 'Workspace of your organization: what it holds, who changed what, and its settings.' : active.copy }}</p>
      </div>
      <div class="module-actions">
        <RouterLink v-if="wsDetailId" class="ghost" to="/dashboard/organization/workspaces" data-test="ws-back">
          <Icon icon="lucide:arrow-left" />
          All workspaces
        </RouterLink>
        <RouterLink v-else class="ghost" to="/dashboard/organization">
          <Icon icon="lucide:arrow-left" />
          Overview
        </RouterLink>
        <button v-if="active.key === 'activity'" class="ghost" data-test="activity-export" @click="exportActivity"><Icon icon="lucide:download" /> Export</button>
        <button v-if="actionRoute" class="primary" @click="onAction"><Icon :icon="active.actionIcon" /> {{ active.action }}</button>
      </div>
    </header>

    <nav class="module-tabs" aria-label="Organization modules">
      <RouterLink
        v-for="module in modules"
        :key="module.key"
        :to="`/dashboard/organization/${module.key}`"
        :class="{ active: module.key === active.key }"
      >
        <Icon :icon="module.icon" />
        {{ module.short }}
      </RouterLink>
    </nav>

    <!-- ADM-1418: the org's spend and budgets are for its owners, admins and billing role (403 budget_access_denied). -->
    <p v-if="spendRefused" class="module-notice" role="status" data-test="module-spend-refused">
      The organization's spend and budgets are for its owners, admins and billing members. Your own spend and limits
      are on <RouterLink to="/dashboard/billing">Billing</RouterLink>.
    </p>

    <section v-if="active.metrics.length && !wsDetailId" class="metric-grid">
      <article v-for="metric in active.metrics" :key="metric.label" class="metric-card">
        <span>{{ metric.label }}</span>
        <strong>{{ metric.value }}</strong>
        <small :class="metric.tone">{{ metric.change }}</small>
      </article>
    </section>

    <!-- ADM-1534: one workspace's detail (moved here from the old /dashboard/workspace/:wsId page). Only a workspace
         the organization overview lists for this person opens; any other id is "not found" and calls nothing. -->
    <section v-if="active.key === 'workspaces' && wsDetailId" class="content-grid single">
      <p v-if="!wsLoaded" class="muted-note" role="status">{{ wsLoadError || 'Loading workspace…' }}</p>
      <OrgWorkspaceDetail
        v-else
        :workspace="detailWs"
        :org-slug="panelSlug"
        :can-manage="orgStore.isAdmin"
        :active-workspace-id="activeWorkspaceId"
        :active-workspace-slug="activeWorkspaceSlug"
        :tab="String(route.params.wsTab || '')"
        @manage-members="openMembers(detailWs)"
        @delete="deleteDetailWorkspace"
        @saved="loadModule"
      />
    </section>

    <!-- ADM-1534: the organization's members, roles and invitations, and its settings (moved here from the old
         /dashboard/org/:orgSlug/settings page). -->
    <section v-else-if="active.key === 'members'" class="content-grid single">
      <OrgMembersPanel v-if="panelSlug" :org-slug="panelSlug" :role="orgStore.role || ''" :workspaces="orgStore.workspaces" />
    </section>
    <section v-else-if="active.key === 'settings'" class="content-grid single">
      <OrgSettingsPanel v-if="panelSlug" :org-slug="panelSlug" @saved="onOrgSaved" />
    </section>
    <!-- ADM-1557: the active organization's guardrails (the server reads and checks the active organization). -->
    <section v-else-if="active.key === 'guardrails'" class="content-grid single" data-test="org-guardrails">
      <OrgGuardrailsPanel />
    </section>

    <section v-else-if="active.key === 'workspaces'" class="content-grid single">
      <article class="panel">
        <div class="table-tools">
          <div class="search"><Icon icon="lucide:search" /><input v-model="wsSearch" placeholder="Search workspaces..." /></div>
        </div>
        <div class="data-table">
          <table>
            <thead>
              <tr>
                <th>Workspace</th><th>Owner</th><th>Members</th><th>Agents</th><th>Budget Used</th><th>Status</th><th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="w in filteredWorkspaces" :key="w.id">
                <td><RouterLink class="ws-open" :to="`/dashboard/organization/workspaces/${encodeURIComponent(w.id)}`" data-test="ws-open">{{ w.name }}</RouterLink></td>
                <td>{{ w.owner }}</td>
                <td>{{ w.members }}</td>
                <td>{{ w.agents }}</td>
                <td>{{ w.budgetLabel }}</td>
                <td><span class="status active">Active</span></td>
                <td class="ws-actions-cell">
                  <button class="more" :aria-label="`Actions for ${w.name}`" aria-haspopup="menu" :aria-expanded="menuOpenId === w.id" @click.stop="toggleRowMenu(w, $event)">...</button>
                </td>
              </tr>
              <tr v-if="!filteredWorkspaces.length">
                <td colspan="7" class="empty-row">{{ loading ? 'Loading…' : 'No workspaces yet.' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </article>
    </section>

    <!-- ADM-1560: the organization's sandboxes, for its owners and admins (the server refuses everyone else). -->
    <section v-else-if="active.key === 'sandboxes'" class="content-grid single" data-test="org-sandboxes">
      <p v-if="sbRefused" class="module-notice" role="status" data-test="sandboxes-refused">
        The organization's sandboxes are for its owners and admins. Your own sandboxes are on
        <RouterLink to="/dashboard/billing">Billing</RouterLink>.
      </p>
      <article v-else class="panel">
        <div class="table-tools">
          <div class="search"><Icon icon="lucide:search" /><input v-model="sbSearch" placeholder="Search sandboxes..." data-test="sandboxes-search" /></div>
        </div>
        <p v-if="sbError" class="muted-note" role="status">{{ sbError }}</p>
        <div class="data-table sandboxes-table">
          <table>
            <thead>
              <tr><th>Owner</th><th>Workspace</th><th>Purpose</th><th>Status</th><th>Uptime</th><th>Cost (est.)</th><th>Started</th><th></th></tr>
            </thead>
            <tbody>
              <tr v-for="sb in filteredSandboxes" :key="sb.lease_id" data-test="sandbox-row">
                <td>{{ sb.owner || '—' }}</td>
                <td>{{ sb.workspace ? sb.workspace.name : '—' }}</td>
                <td>{{ sb.purpose }}</td>
                <td><span class="status" :class="sb.live ? 'running' : 'stopped'">{{ titleCase(sb.state_label || '') }}</span></td>
                <td>{{ uptime(sb.seconds_consumed) }}</td>
                <td>{{ sb.cost == null ? '—' : usd(sb.cost) }}</td>
                <td>{{ fmtTime(sb.created_at) }}</td>
                <td>
                  <button v-if="sb.live" class="ghost small" :disabled="sbStopping === sb.lease_id" data-test="sandbox-stop" @click="stopSandbox(sb)">
                    {{ sbStopping === sb.lease_id ? 'Stopping…' : 'Stop' }}
                  </button>
                </td>
              </tr>
              <tr v-if="!filteredSandboxes.length">
                <td colspan="8" class="empty-row">{{ loading ? 'Loading…' : (sbSearch ? 'No sandbox matches.' : 'No sandboxes in the last 30 days.') }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </article>
    </section>

    <section v-else-if="active.key === 'budgets-finance'" class="content-grid finance">
      <article class="panel wide trend-panel">
        <header class="panel-head"><h2>Spend Trend</h2><span class="muted-note">This month, per day</span></header>
        <div v-if="trend" class="finance-trend-body" data-test="finance-trend">
          <svg viewBox="0 0 620 230" aria-hidden="true">
            <path class="gridline" d="M58 36H560M58 76H560M58 116H560M58 156H560M58 196H560" />
            <path class="axis-line" d="M58 28V196H560" />
            <text v-for="t in trend.yTicks" :key="'y' + t.y" x="5" :y="t.y + 4">{{ t.label }}</text>
            <text v-for="t in trend.xTicks" :key="'x' + t.x" :x="t.x" y="222">{{ t.label }}</text>
            <path class="trend-area" :d="trend.financeArea" />
            <path class="trend-line finance-actual" :d="trend.financeLine" />
          </svg>
          <ul class="finance-trend-legend">
            <li data-test="finance-spent"><i class="actual" />Spent this month <b>{{ trend.actualLabel }}</b></li>
            <li data-test="finance-projected" title="Spent so far divided by the days gone, times the days in the month">
              <i class="none" />Projected month end <b>{{ trend.forecastLabel }}</b>
            </li>
            <li data-test="finance-budget"><i class="none" />Monthly budget <b>{{ trend.budgetLabel }}</b></li>
          </ul>
        </div>
        <p v-else class="muted-note">No spend recorded this month.</p>
      </article>
      <article class="panel">
        <h2>Top Budget Owners (MTD)</h2>
        <div v-for="row in budgetOwners" :key="row.name" class="bar-row">
          <span>{{ row.name }}</span><div><i :style="{ width: row.percent }" /></div><b>{{ row.value }}</b>
        </div>
        <RouterLink class="link" to="/dashboard/budgets">View all budgets <Icon icon="lucide:arrow-right" /></RouterLink>
      </article>
      <!-- By provider: a platform administrator's view only (people never see which provider AADML uses, owner
           2026-10-29; the budgets API sends no breakdown to them), so the panel is absent when there is none. -->
      <article v-if="serviceCosts.length" class="panel">
        <h2>Cost by Service (MTD)</h2>
        <div class="donut-row compact">
          <div class="donut"><strong>{{ donutTotal }}</strong></div>
          <ul>
            <li v-for="item in serviceCosts" :key="item.name"><i :class="item.tone" />{{ item.name }} <b>{{ item.value }}</b></li>
          </ul>
        </div>
      </article>
    </section>

    <section v-else-if="active.key === 'usage-insights'" class="content-grid finance">
      <article class="panel wide trend-panel">
        <header class="panel-head"><h2>Usage Over Time</h2><span class="muted-note">This month</span></header>
        <svg v-if="trend" viewBox="0 0 760 240" aria-hidden="true">
          <path class="gridline" d="M0 45H760M0 90H760M0 135H760M0 180H760" />
          <path class="trend-area" :d="trend.area" />
          <path class="trend-line purple" :d="trend.line" />
        </svg>
        <p v-else class="muted-note">No usage recorded this month.</p>
      </article>
      <article class="panel">
        <h2>Top Resource Consumers</h2>
        <div v-for="row in budgetOwners" :key="row.name" class="bar-row">
          <span>{{ row.name }}</span><div><i :style="{ width: row.percent }" /></div><b>{{ row.share }}</b>
        </div>
      </article>
      <article class="panel">
        <h2>Top agents by cost (this month)</h2>
        <ul class="opportunity-list">
          <li v-for="item in opportunities" :key="item.name"><Icon icon="lucide:circle-dollar-sign" />{{ item.name }} <b>{{ item.value }}</b></li>
        </ul>
      </article>
    </section>

    <section v-else class="content-grid single">
      <article class="panel">
        <div class="table-tools">
          <div class="search"><Icon icon="lucide:search" /><input v-model="tableSearch" :placeholder="`Search ${active.short.toLowerCase()}...`" data-test="table-search" @keyup.enter="searchActivity" /></div>
        </div>
        <DataTable :columns="active.columns" :rows="active.rows" />
        <div v-if="active.key === 'activity' && activityTotal > 0" class="pager">
          <span>Page {{ activityPage }} of {{ activityTotalPages }} · {{ activityTotal }} events</span>
          <div class="pager-btns">
            <button :disabled="activityPage <= 1 || loading" @click="changeActivityPage(-1)">
              <Icon icon="lucide:chevron-left" /> Prev
            </button>
            <button :disabled="activityPage >= activityTotalPages || loading" @click="changeActivityPage(1)">
              Next <Icon icon="lucide:chevron-right" />
            </button>
          </div>
        </div>
      </article>
      <article v-if="active.secondary" class="panel">
        <header class="panel-head"><h2>{{ active.secondary.title }}</h2></header>
        <DataTable :columns="active.secondary.columns" :rows="active.secondary.rows" />
      </article>
    </section>

    <!-- Row action menu (teleported so the table's overflow can't clip it) -->
    <Teleport to="body">
      <div v-if="menuOpenId !== null" class="menu-backdrop" @click="closeRowMenu" />
      <div v-if="menuOpenId !== null && menuWs" class="row-menu-fixed" :style="{ top: menuPos.top + 'px', left: menuPos.left + 'px' }">
        <button data-test="ws-menu-open" @click="openWorkspace(menuWs)"><Icon icon="lucide:arrow-up-right" /> Open</button>
        <!-- Owner/admin actions only (the server refuses them to anyone else: FlatWorkspaceDetailView). -->
        <template v-if="orgStore.isAdmin">
          <button data-test="ws-menu-settings" @click="openWorkspaceSettings(menuWs)"><Icon icon="lucide:settings" /> Settings &amp; guardrails</button>
          <button data-test="ws-menu-members" @click="openMembers(menuWs)"><Icon icon="lucide:users" /> Manage members</button>
          <button data-test="ws-menu-rename" @click="openRename(menuWs)"><Icon icon="lucide:pencil" /> Rename</button>
          <button class="danger" data-test="ws-menu-delete" @click="deleteWorkspace(menuWs)"><Icon icon="lucide:trash-2" /> Delete</button>
        </template>
      </div>
    </Teleport>

    <!-- Rename workspace modal -->
    <Teleport to="body">
      <transition name="orgmod-modal">
        <div v-if="renameModal.open" class="orgmod-backdrop" @click.self="renameModal.open = false">
          <div class="orgmod-modal" role="dialog" aria-modal="true">
            <h3>Rename Workspace</h3>
            <div class="form-row">
              <label>Name</label>
              <input v-model="renameModal.name" @keydown.enter="submitRename" />
            </div>
            <div class="modal-actions">
              <button class="btn-cancel" @click="renameModal.open = false">Cancel</button>
              <button class="btn-primary" :disabled="renameModal.busy || !renameModal.name.trim()" @click="submitRename">
                {{ renameModal.busy ? 'Saving…' : 'Save' }}
              </button>
            </div>
          </div>
        </div>
      </transition>
    </Teleport>

    <!-- Manage workspace members modal -->
    <Teleport to="body">
      <transition name="orgmod-modal">
        <div v-if="membersModal.open" class="orgmod-backdrop" @click.self="membersModal.open = false">
          <div class="orgmod-modal wide" role="dialog" aria-modal="true">
            <h3>Members — {{ membersModal.ws?.name }}</h3>

            <div class="add-member-row">
              <select v-model="membersModal.addUserId" aria-label="Organization member to add">
                <option value="" disabled>Add an org member…</option>
                <option v-for="c in membersModal.candidates" :key="c.user" :value="c.user">
                  {{ c.username || c.email }}
                </option>
              </select>
              <select v-model="membersModal.addRole" aria-label="Their role in this workspace">
                <option value="member">Member</option>
                <option value="admin">Admin</option>
                <option value="viewer">Viewer</option>
                <option value="billing">Billing: sees spend, cannot make or edit</option>
              </select>
              <button class="btn-primary" :disabled="membersModal.busy || !membersModal.addUserId" @click="addWsMember">Add</button>
            </div>
            <p v-if="!membersModal.candidates.length && !membersModal.loading" class="muted-note add-hint">
              Everyone in the org is already in this workspace. Invite new people to the org first (Overview → Invite Member).
            </p>

            <div class="members-list">
              <p v-if="membersModal.loading" class="muted-note">Loading…</p>
              <div v-for="m in membersModal.list" :key="m.id" class="member-row" data-test="ws-member-row">
                <span class="member-name">{{ m.username || m.email }}</span>
                <select class="member-role" :value="m.role" :aria-label="`Role of ${m.username || m.email} in this workspace`"
                        :disabled="membersModal.busy" data-test="ws-member-role" @change="changeWsMemberRole(m, $event.target.value)">
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                  <option value="viewer">Viewer</option>
                  <option value="billing">Billing</option>
                </select>
                <button class="link-danger" type="button" :aria-label="`Remove ${m.username || m.email} from this workspace`"
                        data-test="ws-member-remove" @click="removeWsMember(m)"><Icon icon="lucide:x" aria-hidden="true" /></button>
              </div>
              <p v-if="!membersModal.loading && !membersModal.list.length" class="muted-note">No members yet.</p>
            </div>

            <div class="modal-actions">
              <button class="btn-cancel" @click="membersModal.open = false">Close</button>
            </div>
          </div>
        </div>
      </transition>
    </Teleport>
  </main>
</template>

<script setup>
import { watchOwnRouteParam } from '@/composables/useOwnRouteParam'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { lazyComponent } from '../utils/lazyComponent'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Icon } from '@iconify/vue'
import tenancyApi from '../services/tenancyApi'
import api from '../services/api'
import { getActiveWorkspaceId } from '../services/activeWorkspace'
import { SPEND_ROLES, useOrganizationStore } from '../stores/useOrganizationStore'

// ADM-1534: loaded only when their section opens (the first-load bundle stays as it was).
const OrgWorkspaceDetail = lazyComponent(() => import('../components/org/OrgWorkspaceDetail.vue'))
const OrgMembersPanel = lazyComponent(() => import('../components/org/OrgMembersPanel.vue'))
const OrgSettingsPanel = lazyComponent(() => import('../components/org/OrgSettingsPanel.vue'))
const OrgGuardrailsPanel = lazyComponent(() => import('../components/org/OrgGuardrailsPanel.vue'))
import { setBreadcrumbLabel } from '@/composables/useBreadcrumbs'
import { notify } from '../composables/useNotify'
import { confirm } from '../composables/useConfirm'

const route = useRoute()
const router = useRouter()
const orgStore = useOrganizationStore()

// Every module is connected to a backend and fills its metrics and tables from it (loadModule).
const modules = [
  {
    key: 'workspaces',
    short: 'Workspaces',
    title: 'Workspaces',
    copy: 'Manage all workspaces in your organization.',
    icon: 'lucide:building-2',
    action: 'New Workspace',
    actionIcon: 'lucide:plus',
  },
  {
    key: 'sandboxes',
    short: 'Sandboxes',
    title: 'Sandboxes',
    copy: "Every sandbox started in your organization's workspaces: who started it, what it is for, and what it costs.",
    icon: 'lucide:box',
  },
  {
    key: 'budgets-finance',
    short: 'Budgets & Finance',
    title: 'Budgets & Finance',
    copy: 'Track budgets, spend, and financial health.',
    icon: 'lucide:wallet',
    action: 'Manage Budgets',
    actionIcon: 'lucide:settings',
  },
  {
    key: 'usage-insights',
    short: 'Usage & Insights',
    title: 'Usage & Insights',
    copy: 'Deep dive into resource usage and cost optimization.',
    icon: 'lucide:chart-line',
    action: 'Create Report',
    actionIcon: 'lucide:file-plus',
  },
  {
    // ADM-1557: the organization's guardrails and approvals, moved here from /dashboard/org-guardrails (which
    // redirects to this tab). It replaced the empty "Policies & Controls" placeholder, which held the same idea.
    key: 'guardrails',
    short: 'Guardrails',
    title: 'Guardrails & approvals',
    copy: 'The approval floor, tool limits, blocked tools and model limits for every agent in your organization.',
    icon: 'lucide:shield-check',
  },
  {
    key: 'activity',
    short: 'Activity',
    title: 'Activity',
    copy: 'Organization-wide activity and events.',
    icon: 'lucide:activity',
    action: 'Export',
    actionIcon: 'lucide:download',
  },
  {
    key: 'members',
    short: 'Members',
    title: 'Members & invitations',
    copy: "Who is in your organization, their roles, and the invitations that haven't been accepted yet.",
    icon: 'lucide:users',
  },
  {
    key: 'settings',
    short: 'Settings',
    title: 'Organization settings',
    copy: "Your organization's name, single sign-on, and deleting it.",
    icon: 'lucide:settings',
  },
]

const activeStatic = computed(() => modules.find((module) => module.key === route.params.module) || modules[0])

// ── Live data ───────────────────────────────────────────────────────────────
const DOT = ['blue-dot', 'green-dot', 'orange-dot', 'violet-dot', 'red-dot', 'slate-dot']
const usd = (v) => (v == null ? '—' : `$${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const titleCase = (s = '') => s.charAt(0).toUpperCase() + s.slice(1)

const loading = ref(false)
// The server refused this person the org's spend (403 budget_access_denied), so a budget module stays empty.
const spendRefused = ref(false)
const liveMetrics = ref(null)
const liveColumns = ref(null)
const liveRows = ref(null)
const liveSecondary = ref(null)
const budgetOwners = ref([])
const serviceCosts = ref([])
const opportunities = ref([])
const byDay = ref([])
const donutTotal = ref('—')

// Activity pagination (50/page).
const activityPage = ref(1)
const activityTotalPages = ref(1)
const activityTotal = ref(0)

// ── Workspace management (workspaces module) ────────────────────────────────
const wsRows = ref([])          // raw workspace objects (id, name, slug, owner, members, agents, budgetLabel)
const wsSearch = ref('')
const filteredWorkspaces = computed(() => {
  const q = wsSearch.value.trim().toLowerCase()
  if (!q) return wsRows.value
  return wsRows.value.filter((w) => w.name.toLowerCase().includes(q) || String(w.owner).toLowerCase().includes(q))
})
const menuOpenId = ref(null)    // which row's 3-dots menu is open
const menuWs = ref(null)        // the workspace object for the open menu
const menuPos = ref({ top: 0, left: 0 })
const renameModal = reactive({ open: false, ws: null, name: '', busy: false })
const membersModal = reactive({ open: false, ws: null, list: [], candidates: [], addUserId: '', addRole: 'member', busy: false, loading: false })

function toggleRowMenu(w, ev) {
  if (menuOpenId.value === w.id) { closeRowMenu(); return }
  menuOpenId.value = w.id
  menuWs.value = w
  // Position the fixed menu just under the button, right-aligned to it.
  const r = ev.currentTarget.getBoundingClientRect()
  const width = 184
  menuPos.value = {
    top: r.bottom + 6,
    left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)),
  }
}
function closeRowMenu() { menuOpenId.value = null; menuWs.value = null }

// ADM-1534: a workspace opens in this page (/dashboard/organization/workspaces/:wsId[/:wsTab]).
const wsDetailId = computed(() => (route.params.wsId ? String(route.params.wsId) : ''))
const wsLoaded = ref(false)       // the overview's workspace list has arrived (until then: no "not found")
const wsLoadError = ref('')
// Only a workspace the overview lists for this person (fail closed): any other id is "not found".
const detailWs = computed(() => (wsDetailId.value ? wsRows.value.find((w) => String(w.id) === wsDetailId.value) || null : null))
const panelSlug = ref('')        // the active organization's slug, for the panels
const activeWorkspaceId = ref(String(getActiveWorkspaceId() || ''))
const activeWorkspaceSlug = computed(() => wsRows.value.find((w) => String(w.id) === activeWorkspaceId.value)?.slug || '')

function workspaceUrl(ws, tab = '') {
  return `/dashboard/organization/workspaces/${encodeURIComponent(ws.id)}${tab ? `/${tab}` : ''}`
}
function openWorkspace(ws) {
  closeRowMenu()
  router.push(workspaceUrl(ws))
}
// Its Settings tab (name + LLM guardrails editor).
function openWorkspaceSettings(ws) {
  closeRowMenu()
  router.push(workspaceUrl(ws, 'settings'))
}
async function deleteDetailWorkspace() {
  if (detailWs.value && await deleteWorkspace(detailWs.value)) router.push('/dashboard/organization/workspaces')
}
// The organization's address name may have changed: every later call uses the new one.
function onOrgSaved({ slug } = {}) {
  if (slug && slug !== orgStore.orgSlug) {
    orgStore.orgSlug = slug
    panelSlug.value = slug
  }
  orgStore.refresh()
}

// Rename
function openRename(ws) {
  closeRowMenu()
  renameModal.ws = ws
  renameModal.name = ws.name
  renameModal.open = true
}
async function submitRename() {
  const name = renameModal.name.trim()
  if (!name || renameModal.busy) return
  renameModal.busy = true
  try {
    await tenancyApi.updateWorkspace(renameModal.ws.id, { name })
    notify.success('Workspace renamed')
    renameModal.open = false
    await loadModule()
  } catch (e) {
    notify.error(e?.response?.data?.detail || e?.response?.data?.error || 'Rename failed')
  } finally {
    renameModal.busy = false
  }
}

// Delete
async function deleteWorkspace(ws) {
  closeRowMenu()
  const ok = await confirm({
    title: 'Delete workspace?',
    message: `"${ws.name}" is deleted with everything in it: its agents, chats, runs, files, workflows, schedules and knowledge base. Its members stay in the organization. This cannot be undone.`,
    confirmText: 'Delete', danger: true,
  })
  if (!ok) return false
  try {
    await tenancyApi.deleteWorkspace(ws.id)
    notify.success('Workspace deleted')
    await loadModule()
    return true
  } catch (e) {
    notify.error(e?.response?.data?.detail || e?.response?.data?.error || 'Delete failed')
    return false
  }
}

// Manage members
async function openMembers(ws) {
  closeRowMenu()
  membersModal.ws = ws
  membersModal.open = true
  membersModal.addUserId = ''
  membersModal.addRole = 'member'
  await refreshMembers()
}
async function refreshMembers() {
  if (!membersModal.ws) return
  membersModal.loading = true
  try {
    const [wsRes, orgRes] = await Promise.all([
      tenancyApi.getWSMembers(membersModal.ws.id),
      orgStore.orgSlug ? tenancyApi.getOrgMembers(orgStore.orgSlug) : Promise.resolve({ data: [] }),
    ])
    membersModal.list = Array.isArray(wsRes.data) ? wsRes.data : (wsRes.data?.results || [])
    const orgMembers = Array.isArray(orgRes.data) ? orgRes.data : (orgRes.data?.results || [])
    const inWs = new Set(membersModal.list.map((m) => m.user))
    // Org members not already in this workspace = candidates to add.
    membersModal.candidates = orgMembers.filter((m) => !inWs.has(m.user))
  } catch (e) {
    notify.error('Failed to load members')
  } finally {
    membersModal.loading = false
  }
}
async function addWsMember() {
  if (!membersModal.addUserId || membersModal.busy) return
  membersModal.busy = true
  try {
    await tenancyApi.addWSMember(membersModal.ws.id, { user_id: membersModal.addUserId, role: membersModal.addRole })
    notify.success('Member added to workspace')
    membersModal.addUserId = ''
    await refreshMembers()
  } catch (e) {
    notify.error(e?.response?.data?.detail || e?.response?.data?.error || 'Failed to add member')
  } finally {
    membersModal.busy = false
  }
}
async function changeWsMemberRole(m, role) {
  if (!role || role === m.role || membersModal.busy) return
  membersModal.busy = true
  try {
    await tenancyApi.updateWSMember(membersModal.ws.id, m.user, { role })
    notify.success(`${m.username || m.email} is now ${role === 'admin' ? 'an' : 'a'} ${role} here`)
  } catch (e) {
    notify.error(e?.response?.data?.detail || e?.response?.data?.error || 'The role was not changed')
  } finally {
    membersModal.busy = false
  }
  await refreshMembers()                                // what the server kept, either way
}
async function removeWsMember(m) {
  const ok = await confirm({ title: 'Remove member?', message: `Remove ${m.username || m.email} from "${membersModal.ws.name}"?`, confirmText: 'Remove', danger: true })
  if (!ok) return
  try {
    await tenancyApi.removeWSMember(membersModal.ws.id, m.user)
    notify.success('Member removed')
    await refreshMembers()
  } catch (e) {
    notify.error(e?.response?.data?.detail || 'Failed to remove member')
  }
}

// The organization's monthly limit (null = no cap), from the budgets summary.
const monthlyLimit = ref(null)
const usdShort = (v) => (v >= 1000 ? '$' + (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'K' : '$' + (v < 10 ? v.toFixed(2) : Math.round(v)))
const dayLabel = (iso) => {
  const d = new Date(iso + 'T00:00:00')
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

// The spend charts, drawn from the live by_day series only: their axes, totals and projection are the data's.
const trend = computed(() => {
  const pts = byDay.value
  if (!pts.length) return null
  const costs = pts.map((p) => Number(p.cost || 0))
  const max = Math.max(...costs, 0) || 1
  // Usage & Insights (viewBox 0..760 x 0..220).
  const stepX = pts.length > 1 ? 760 / (pts.length - 1) : 760
  const coords = costs.map((c, i) => [Math.round(i * stepX), Math.round(210 - (c / max) * 190)])
  const line = coords.map(([x, y], i) => (i ? 'L' : 'M') + x + ' ' + y).join(' ')
  const area = line + ' L760 220 L0 220Z'
  // Budgets & Finance (plot 58..560 x 36..196).
  const financeStepX = pts.length > 1 ? 502 / (pts.length - 1) : 502
  const financeCoords = costs.map((c, i) => [Math.round(58 + i * financeStepX), Math.round(196 - (c / max) * 160)])
  const financeLine = financeCoords.map(([x, y], i) => (i ? 'L' : 'M') + x + ' ' + y).join(' ')
  const last = financeCoords[financeCoords.length - 1]
  const financeArea = financeLine + ' L' + last[0] + ' 196 L58 196Z'
  const yTicks = [1, 0.75, 0.5, 0.25, 0].map((f) => ({ y: Math.round(196 - f * 160), label: usdShort(max * f) }))
  const every = Math.max(1, Math.ceil(pts.length / 6))
  const xTicks = pts.map((p, i) => ({ i, p })).filter(({ i }) => i % every === 0)
    .map(({ i, p }) => ({ x: financeCoords[i][0], label: dayLabel(p.date) }))
  // Spent so far this month, and where the current daily rate takes it by the month's end.
  const spent = costs.reduce((t, c) => t + c, 0)
  const now = new Date()
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const projected = (spent / Math.max(1, now.getDate())) * daysInMonth
  return {
    line,
    area,
    financeLine,
    financeArea,
    yTicks,
    xTicks,
    actualLabel: usd(spent),
    forecastLabel: usd(projected),
    budgetLabel: monthlyLimit.value == null ? 'No cap' : usd(monthlyLimit.value),
  }
})

// ADM-1560: the Activity table's search, done by the server over every page (the feed is paged there).
const tableSearch = ref('')
let tableSearchTimer = null
function searchActivity() {
  clearTimeout(tableSearchTimer)
  activityPage.value = 1
  loadModule()
}
watch(tableSearch, () => {
  if (activeStatic.value.key !== 'activity') return
  clearTimeout(tableSearchTimer)
  tableSearchTimer = setTimeout(searchActivity, 350)
})

// ADM-1560: the organization's sandboxes.
const sandboxes = ref([])
const sbSearch = ref('')
const sbRefused = ref(false)
const sbError = ref('')
const sbStopping = ref('')
const filteredSandboxes = computed(() => {
  const q = sbSearch.value.trim().toLowerCase()
  if (!q) return sandboxes.value
  return sandboxes.value.filter((sb) => [sb.owner, sb.workspace?.name, sb.purpose, sb.state_label]
    .some((v) => String(v || '').toLowerCase().includes(q)))
})
function uptime(seconds) {
  const s = Number(seconds || 0)
  if (s < 60) return `${Math.round(s)}s`
  if (s < 3600) return `${Math.round(s / 60)} min`
  const h = Math.floor(s / 3600)
  return h < 48 ? `${h} h ${Math.round((s % 3600) / 60)} min` : `${Math.floor(h / 24)} d ${h % 24} h`
}
async function stopSandbox(sb) {
  const ok = await confirm({
    title: 'Stop sandbox?',
    message: `Stop the sandbox ${sb.owner ? `${sb.owner} started` : 'started'} for "${sb.purpose}"? Work in it that was not saved is lost.`,
    confirmText: 'Stop',
    danger: true,
  })
  if (!ok) return
  sbStopping.value = sb.lease_id
  try {
    await tenancyApi.stopOrgSandbox(panelSlug.value, sb.lease_id)
    notify.success('Sandbox stopped')
    await loadModule()
  } catch (e) {
    notify.error(e?.response?.data?.detail || "The sandbox couldn't be stopped.")
  } finally {
    sbStopping.value = ''
  }
}

// Modules connected to a backend.
const LIVE_KEYS = ['workspaces', 'sandboxes', 'activity', 'budgets-finance', 'usage-insights']

// The view the template renders: what the backend returned, empty until it has.
const active = computed(() => ({
  ...activeStatic.value,
  metrics: liveMetrics.value || [],
  columns: liveColumns.value || [],
  rows: liveRows.value || [],
  secondary: liveSecondary.value,
}))

setBreadcrumbLabel(() => detailWs.value?.name || active.value?.title || active.value?.name)

function resetLive() {
  spendRefused.value = false
  sbRefused.value = false
  sbError.value = ''
  liveMetrics.value = null
  liveColumns.value = null
  liveRows.value = null
  liveSecondary.value = null
  budgetOwners.value = []
  serviceCosts.value = []
  opportunities.value = []
  byDay.value = []
  monthlyLimit.value = null
  donutTotal.value = '—'
}

function fmtTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

// Sections that load their own data (ADM-1534); they need only the active organization's slug.
const PANEL_KEYS = ['members', 'settings', 'guardrails']

async function loadModule() {
  resetLive()
  const key = activeStatic.value.key
  if (PANEL_KEYS.includes(key)) {
    panelSlug.value = (await orgStore.resolveOrgSlug()) || ''
    return
  }
  if (!LIVE_KEYS.includes(key)) return   // no backend yet: nothing to fetch
  const slug = await orgStore.resolveOrgSlug()
  if (!slug) {
    if (key === 'workspaces') { wsLoadError.value = "Your organization couldn't be found."; wsLoaded.value = false }
    return
  }
  panelSlug.value = slug
  loading.value = true
  try {
    if (key === 'workspaces') {
      wsLoadError.value = ''
      const { data } = await tenancyApi.getOrgOverview(slug).catch((e) => {
        wsLoadError.value = "The workspaces couldn't be loaded. Reload the page to try again."
        throw e
      })
      const ws = data.workspaces || []
      // Raw objects (with ids) power the interactive table + row actions.
      wsRows.value = ws.map((w) => ({
        id: w.id, name: w.name, slug: w.slug, owner: w.owner || '—',
        members: w.members ?? 0, agents: w.agents ?? 0,
        budgetLabel: w.budget_used_pct == null ? '—' : `${Math.round(w.budget_used_pct)}%`,
      }))
      liveColumns.value = ['Workspace', 'Owner', 'Members', 'Agents', 'Budget Used', 'Status']
      liveRows.value = ws.map((w) => [
        w.name, w.owner || '—', String(w.members ?? 0), String(w.agents ?? 0),
        w.budget_used_pct == null ? '—' : `${Math.round(w.budget_used_pct)}%`, 'Active',
      ])
      wsLoaded.value = true
      if (!orgStore.org && data.organization) orgStore.org = data.organization   // its role decides the admin controls
      const m = data.metrics || {}
      liveMetrics.value = [
        { label: 'Total Workspaces', value: String(m.workspaces ?? 0), change: '', tone: '' },
        { label: 'Members', value: String(m.members ?? 0), change: '', tone: 'good' },
        { label: 'Agents', value: String(m.agents ?? 0), change: '', tone: 'good' },
        // The org's spend: its owners, admins and billing role only (ADM-1418, Billing's can_read_org).
        ...(SPEND_ROLES.includes(data.organization?.role)
          ? [{ label: 'Monthly Spend', value: usd(m.monthly_spend_usd), change: '', tone: '' }] : []),
      ]
    } else if (key === 'sandboxes') {
      try {
        const { data } = await tenancyApi.getOrgSandboxes(slug, { days: 30 })
        sandboxes.value = data.leases || []
        const t = data.totals || {}
        liveMetrics.value = [
          { label: 'Sandboxes (30 days)', value: String(t.sandboxes ?? sandboxes.value.length), change: '', tone: '' },
          { label: 'Running now', value: String(t.live ?? 0), change: '', tone: 'good' },
          { label: 'Cost (est.)', value: t.cost == null ? '—' : usd(t.cost), change: '', tone: '' },
        ]
      } catch (e) {
        sandboxes.value = []
        if (e?.response?.status === 403) sbRefused.value = true
        else sbError.value = "The sandboxes couldn't be loaded. Reload the page to try again."
      }
    } else if (key === 'activity') {
      const q = tableSearch.value.trim()
      const { data } = await tenancyApi.getOrgActivity(slug, { days: 30, page: activityPage.value, page_size: 50, ...(q ? { q } : {}) })
      const events = data.events || []
      activityTotalPages.value = data.total_pages || 1
      activityTotal.value = data.total ?? events.length
      liveColumns.value = ['Time', 'User', 'Event', 'Workspace', 'Outcome']
      liveRows.value = events.map((e) => [
        fmtTime(e.created_at), e.username || 'System',
        (e.action || '').replace(/_/g, ' '), e.workspace_name || '—', titleCase(e.outcome || ''),
      ])
      liveSecondary.value = {
        title: 'Top Users (30 days)',
        columns: ['User', 'Events'],
        rows: (data.top_users || []).map((u) => [u.user, String(u.events)]),
      }
      liveMetrics.value = [
        { label: 'Events (30d)', value: String(activityTotal.value), change: '', tone: '' },
        { label: 'Active Users', value: String((data.top_users || []).length), change: '', tone: 'good' },
        { label: 'Denied (page)', value: String(events.filter((e) => e.outcome === 'denied').length), change: '', tone: 'bad' },
      ]
    } else if (key === 'budgets-finance' || key === 'usage-insights') {
      const { data } = await api.getBudgetsSummary()
      const m = data.metrics || {}
      const byProvider = data.by_provider || {}
      const byAgent = data.by_agent || {}
      const scopes = data.scopes || []
      byDay.value = data.by_day || []
      monthlyLimit.value = m.monthly_limit ?? null
      donutTotal.value = usd(m.current_spend)
      // Spend by scope → the "owners" bar list.
      const scopeMax = Math.max(1, ...scopes.map((s) => Number(s.spent || 0)))
      budgetOwners.value = scopes.slice(0, 6).map((s) => ({
        name: s.name || titleCase(s.scope_type),
        value: usd(s.spent),
        share: s.percent == null ? '—' : `${Math.round(s.percent)}%`,
        percent: `${Math.round((Number(s.spent || 0) / scopeMax) * 100)}%`,
      }))
      const provEntries = Object.entries(byProvider).map(([k, v]) => ({ name: titleCase(k), cost: Number(v.cost || 0) }))
        .sort((a, b) => b.cost - a.cost)
      const provTotal = provEntries.reduce((t, e) => t + e.cost, 0) || 1
      serviceCosts.value = provEntries.slice(0, 6).map((e, i) => ({
        name: e.name, value: `${Math.round((e.cost / provTotal) * 100)}%`, tone: DOT[i % DOT.length],
      }))
      // The five agents that cost the most, most first.
      opportunities.value = Object.entries(byAgent).sort(([, a], [, b]) => Number(b.cost || 0) - Number(a.cost || 0))
        .slice(0, 5).map(([, v]) => ({ name: v.name || v.agent_name || 'Unnamed agent', value: usd(v.cost) }))

      if (key === 'budgets-finance') {
        liveMetrics.value = [
          { label: 'Current Spend', value: usd(m.current_spend), change: '', tone: '' },
          { label: 'Monthly Budget', value: m.monthly_limit == null ? 'No cap' : usd(m.monthly_limit), change: '', tone: 'good' },
          { label: 'Remaining', value: m.remaining == null ? '—' : usd(m.remaining), change: '', tone: 'good' },
          { label: 'Used', value: m.percent == null ? '—' : `${Math.round(m.percent)}%`, change: '', tone: '' },
        ]
      } else {
        liveMetrics.value = [
          { label: 'Spend (this month)', value: usd(m.current_spend), change: '', tone: '' },
          ...(provEntries.length ? [{ label: 'Providers', value: String(provEntries.length), change: '', tone: 'good' }] : []),
          { label: 'Agents tracked', value: String(Object.keys(byAgent).length), change: '', tone: 'good' },
        ]
      }
    }
  } catch (e) {
    // The module stays empty on error; a refused org spend says so (a member: their own spend is on Billing).
    spendRefused.value = e?.response?.status === 403 && e?.response?.data?.error === 'budget_access_denied'
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  if (!orgStore.loaded) orgStore.load()   // populates org name for the breadcrumb
  loadModule()
})
watchOwnRouteParam('module', () => { activityPage.value = 1; tableSearch.value = ''; sbSearch.value = ''; loadModule() })   // never on the way out (F-M1)

async function changeActivityPage(delta) {
  const next = activityPage.value + delta
  if (next < 1 || next > activityTotalPages.value || loading.value) return
  activityPage.value = next
  await loadModule()
}

function exportActivity() {
  orgStore.resolveOrgSlug().then((slug) => {
    if (slug) window.open(`/api/v2/orgs/${slug}/activity/?export=csv`, '_blank')
  })
}

// Primary header action: shown only where it leads somewhere (a button that does nothing reads as broken).
const ACTION_ROUTES = { 'budgets-finance': '/dashboard/budgets' }
const actionRoute = computed(() => ACTION_ROUTES[activeStatic.value.key] || '')
function onAction() {
  if (actionRoute.value) router.push(actionRoute.value)
}
</script>

<script>
import { h } from 'vue'

// Status words we badge-style. NOTE: this component uses a render function (not a
// `template:` string) on purpose — Vite ships the runtime-only Vue build with no
// template compiler, so string templates silently render nothing.
const STATUS_RE = /^(Active|Running|Approved|Pending|Paused|Stopped|Archived|Open|Acknowledged|Denied|Allowed)$/i

export default {
  components: {
    DataTable: {
      props: { columns: Array, rows: Array },
      render() {
        const cols = this.columns || []
        const rows = this.rows || []
        const head = h('thead', [
          h('tr', cols.map((c) => h('th', String(c)))),
        ])
        const body = h('tbody',
          rows.length
            ? rows.map((row) =>
                h('tr', [
                  ...(row || []).map((cell) => {
                    const s = cell == null ? '' : String(cell)
                    const isStatus = STATUS_RE.test(s)
                    return h('td', [
                      isStatus
                        ? h('span', { class: ['status', s.toLowerCase().replace(/\s+/g, '-')] }, s)
                        : s,
                    ])
                  }),
                ])
              )
            : [h('tr', [h('td', { class: 'empty-row', colspan: cols.length || 1 }, 'No data yet.')])]
        )
        return h('div', { class: 'data-table' }, [h('table', [head, body])])
      },
    },
  },
}
</script>

<style scoped>
.org-module-page {
  min-height: 100%;
  padding: 24px 28px 42px;
  background: var(--vm-surface-soft);
  color: var(--vm-ink);
}

.module-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
  margin-bottom: 16px;
}

h1,
h2,
p {
  margin: 0;
}

h1 {
  font-size: 24px;
  line-height: 1.15;
  font-weight: 850;
  letter-spacing: 0;
}

.module-head p {
  margin-top: 6px;
  color: var(--vm-ink-soft);
  font-size: 13px;
  font-weight: 500;
}

.module-actions,
.module-tabs,
.table-tools {
  display: flex;
  align-items: center;
  gap: 10px;
}

.ghost,
.primary,
.icon-btn {
  height: 38px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 0 14px;
  font-size: 12px;
  font-weight: 800;
  text-decoration: none;
  cursor: pointer;
}

.ghost,
.icon-btn {
  border: 1px solid var(--vm-line-2);
  background: var(--vm-surface);
  color: var(--vm-ink);
}

.primary {
  border: 0;
  background: #3156e9;
  color: #fff;
  box-shadow: 0 12px 22px rgba(49, 86, 233, .18);
}

.module-notice { margin: 0 0 14px; padding: 12px 16px; border: 1px solid var(--vm-line-2); border-radius: 10px;
  background: var(--vm-surface-2, #f7f7f9); color: var(--vm-ink-soft); font-size: 13px; font-weight: 700; }
.module-tabs {
  flex-wrap: wrap;
  margin-bottom: 14px;
  border-bottom: 1px solid var(--vm-line-2);
}

.module-tabs a {
  height: 42px;
  padding: 0 12px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--vm-ink-soft);
  border-bottom: 2px solid transparent;
  text-decoration: none;
  font-size: 12px;
  font-weight: 800;
}

.module-tabs a.active {
  color: var(--vm-link);
  border-bottom-color: #3156e9;
}

.metric-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 16px;
}

.metric-card,
.panel {
  border: 1px solid var(--vm-line-2);
  border-radius: 10px;
  background: var(--vm-surface);
  box-shadow: 0 8px 22px rgba(15, 23, 42, .03);
}

.metric-card {
  min-height: 100px;
  padding: 18px;
}

.metric-card span {
  color: var(--vm-ink-faint);
  font-size: 11px;
  font-weight: 850;
}

.metric-card strong {
  display: block;
  margin-top: 14px;
  color: var(--vm-ink);
  font-size: 22px;
  line-height: 1;
  font-weight: 850;
}

.metric-card small {
  display: block;
  margin-top: 10px;
  color: var(--vm-ink-faint);
  font-size: 11px;
  font-weight: 750;
}

.metric-card small.good { color: var(--vm-green-ink); }
.metric-card small.bad { color: var(--vm-red-ink); }
.metric-card small.warn { color: var(--vm-amber-ink); }

.content-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(280px, .55fr);
  gap: 16px;
}

.content-grid.single {
  grid-template-columns: 1fr;
}

.content-grid.finance {
  grid-template-columns: minmax(0, 1.6fr) minmax(280px, .7fr) minmax(280px, .7fr);
}

.panel {
  padding: 16px;
  min-width: 0;
}

.panel.wide,
.trend-panel {
  grid-column: span 2;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

h2 {
  font-size: 14px;
  line-height: 1.2;
  font-weight: 850;
}

.panel-head button,
.link {
  border: 0;
  background: transparent;
  color: var(--vm-link);
  display: inline-flex;
  align-items: center;
  gap: 7px;
  text-decoration: none;
  font-size: 12px;
  font-weight: 850;
}

.table-tools {
  margin-bottom: 14px;
}

.search {
  width: min(340px, 38vw);
  height: 36px;
  border: 1px solid var(--vm-line-2);
  border-radius: 8px;
  background: var(--vm-surface);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  color: var(--vm-ink-faint);
}

.search input {
  width: 100%;
  min-width: 0;
  border: 0;
  outline: 0;
  color: var(--vm-ink);
  font-size: 12px;
  font-weight: 650;
}

select {
  height: 36px;
  border: 1px solid var(--vm-line-2);
  border-radius: 8px;
  background: var(--vm-surface);
  color: var(--vm-ink);
  padding: 0 12px;
  font-size: 12px;
  font-weight: 750;
}

.icon-btn {
  width: 36px;
  padding: 0;
}

:deep(.data-table) {
  overflow-x: auto;
}

:deep(table) {
  width: 100%;
  min-width: 760px;
  border-collapse: collapse;
}

:deep(th),
:deep(td) {
  height: 42px;
  padding: 0 12px;
  border-bottom: 1px solid var(--vm-line-2);
  text-align: left;
  white-space: nowrap;
}

:deep(th) {
  color: var(--vm-ink-faint);
  font-size: 10px;
  font-weight: 850;
  text-transform: uppercase;
  letter-spacing: .04em;
}

:deep(td) {
  color: var(--vm-ink-soft);
  font-size: 11px;
  font-weight: 700;
}

:deep(.status) {
  min-width: 56px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--vm-green-ink);
  background: var(--vm-green-soft);
  font-size: 10px;
  font-weight: 850;
}

:deep(.status.pending),
:deep(.status.paused),
:deep(.status.idle),
:deep(.status.in-progress) {
  color: var(--vm-amber-ink);
  background: var(--vm-amber-soft);
}

:deep(.status.rejected),
:deep(.status.open),
:deep(.status.stopped),
:deep(.status.archived) {
  color: var(--vm-red-ink);
  background: var(--vm-red-soft);
}

:deep(.more) {
  border: 0;
  background: transparent;
  color: var(--vm-ink-faint);
  font-weight: 900;
}

.donut-row {
  display: grid;
  grid-template-columns: 160px 1fr;
  align-items: center;
  gap: 18px;
  margin-top: 18px;
}

.donut-row.compact {
  grid-template-columns: 132px 1fr;
}

.donut {
  width: 142px;
  height: 142px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  text-align: center;
  background: conic-gradient(#3156e9 0 45%, #16b981 45% 68%, #f59e0b 68% 82%, #8b5cf6 82% 94%, #cbd5e1 94%);
  position: relative;
}

.donut::before {
  content: "";
  position: absolute;
  inset: 28px;
  border-radius: inherit;
  background: var(--vm-surface);
}

.donut strong {
  position: relative;
  font-size: 13px;
  line-height: 1.25;
  font-weight: 850;
}

.donut-row ul,
.opportunity-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 10px;
}

.donut-row li {
  display: grid;
  grid-template-columns: 10px 1fr auto;
  align-items: center;
  gap: 8px;
  color: var(--vm-ink-soft);
  font-size: 11px;
  font-weight: 750;
}

.donut-row i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.blue-dot { background: #3156e9; }
.green-dot { background: #16b981; }
.orange-dot { background: #f59e0b; }
.red-dot { background: #ef4444; }
.violet-dot { background: #8b5cf6; }
.slate-dot { background: #94a3b8; }

.bar-row {
  display: grid;
  grid-template-columns: 120px 1fr 86px;
  gap: 10px;
  align-items: center;
  margin-top: 16px;
  color: var(--vm-ink-soft);
  font-size: 11px;
  font-weight: 750;
}

.bar-row div {
  height: 5px;
  border-radius: 999px;
  background: var(--vm-surface-soft);
  overflow: hidden;
}

.bar-row i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: #3156e9;
}

.trend-panel svg {
  width: 100%;
  height: 250px;
  margin-top: 10px;
}

.gridline {
  fill: none;
  stroke: #e8eef7;
  stroke-width: 1;
}

.trend-area {
  fill: rgba(49, 86, 233, .08);
}

.trend-line {
  fill: none;
  stroke: #3156e9;
  stroke-width: 3;
}

.trend-line.purple { stroke: #6d5dfc; }
.trend-line.green { stroke: #16b981; }
.trend-line.amber { stroke: #f59e0b; }

.opportunity-list li {
  display: grid;
  grid-template-columns: 18px 1fr auto;
  gap: 8px;
  color: var(--vm-ink-soft);
  font-size: 12px;
  font-weight: 750;
}

.opportunity-list svg {
  color: var(--vm-ink-faint);
}

@media (max-width: 1200px) {
  .metric-grid {
    grid-template-columns: repeat(3, 1fr);
  }

  .content-grid,
  .content-grid.finance {
    grid-template-columns: 1fr;
  }

  .panel.wide,
  .trend-panel {
    grid-column: auto;
  }
}

@media (max-width: 760px) {
  .org-module-page {
    padding: 18px 14px 36px;
  }

  .module-head,
  .module-actions,
  .table-tools {
    align-items: stretch;
    flex-direction: column;
  }

  .metric-grid {
    grid-template-columns: 1fr;
  }

  .search {
    width: 100%;
  }
}

/* ── Live-data helpers ────────────────────────────────────────────────────── */
.muted-note {
  color: var(--vm-ink-faint);
  font-size: 11px;
  font-weight: 550;
}
.data-table .empty-row {
  text-align: center;
  color: var(--vm-ink-faint);
  font-weight: 550;
  padding: 22px 0;
}
.pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--vm-line-2);
}
.pager > span {
  color: var(--vm-ink-faint);
  font-size: 11.5px;
  font-weight: 600;
}
.pager-btns {
  display: flex;
  gap: 8px;
}
.pager-btns button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--vm-line-2);
  border-radius: 8px;
  background: var(--vm-surface);
  color: var(--vm-ink-soft);
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
}
.pager-btns button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.pager-btns button svg {
  width: 14px;
  height: 14px;
}

/* Screen 39 admin-module polish: shared proportions for every organization module. */
.org-module-page {
  padding: 22px 28px 36px !important;
  background: var(--vm-surface-soft) !important;
}

.module-head {
  display: grid !important;
  grid-template-columns: minmax(0, 1fr) max-content;
  align-items: start !important;
  gap: 18px !important;
  margin-bottom: 14px !important;
}

.module-head > div:first-child {
  min-width: 0;
}

.module-head h1 {
  font-size: 24px !important;
  line-height: 1.12 !important;
  font-weight: 850 !important;
  letter-spacing: 0 !important;
}

.module-head p {
  max-width: 620px;
  margin-top: 6px !important;
  font-size: 12px !important;
  line-height: 1.45 !important;
  color: var(--vm-ink-soft) !important;
}

.module-actions {
  justify-content: flex-end;
  flex-wrap: nowrap;
  gap: 10px !important;
}

.module-actions .ghost,
.module-actions .primary {
  height: 36px !important;
  min-width: 112px;
  padding: 0 14px !important;
  border-radius: 8px !important;
  font-size: 11.5px !important;
  line-height: 1 !important;
  font-weight: 800 !important;
  white-space: nowrap;
}

.module-actions svg {
  width: 14px;
  height: 14px;
}

.module-tabs {
  height: 42px;
  flex-wrap: nowrap !important;
  gap: 20px !important;
  overflow-x: auto;
  margin-bottom: 14px !important;
  scrollbar-width: none;
}

.module-tabs::-webkit-scrollbar {
  display: none;
}

.module-tabs a {
  flex: 0 0 auto;
  height: 42px !important;
  padding: 0 2px !important;
  font-size: 11.5px !important;
  line-height: 1 !important;
  font-weight: 850 !important;
}

.module-tabs svg {
  width: 14px;
  height: 14px;
}

.metric-grid {
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)) !important;
  gap: 14px !important;
  margin-bottom: 14px !important;
}

.metric-card {
  min-height: 92px !important;
  padding: 18px 18px 16px !important;
  border-radius: 10px !important;
}

.metric-card span {
  display: block;
  color: #60718f !important;
  font-size: 10.5px !important;
  line-height: 1.2 !important;
  font-weight: 850 !important;
  text-transform: uppercase;
}

.metric-card strong {
  margin-top: 13px !important;
  font-size: 22px !important;
  line-height: 1 !important;
  font-weight: 850 !important;
}

.metric-card small {
  min-height: 13px;
  margin-top: 9px !important;
  font-size: 10.5px !important;
  line-height: 1.2 !important;
  font-weight: 750 !important;
}

.content-grid {
  gap: 14px !important;
}

.content-grid.finance {
  grid-template-columns: minmax(0, 1.44fr) minmax(280px, .78fr) minmax(280px, .78fr) !important;
}

.content-grid.single {
  grid-template-columns: minmax(0, 1fr) !important;
}

.panel {
  padding: 16px !important;
  border-radius: 10px !important;
  overflow: hidden;
}

.panel-head {
  margin-bottom: 12px !important;
}

.panel h2,
.panel-head h2 {
  font-size: 13.5px !important;
  line-height: 1.2 !important;
  font-weight: 850 !important;
}

.table-tools {
  display: grid !important;
  grid-template-columns: minmax(220px, 1fr) repeat(3, max-content);
  gap: 10px !important;
  align-items: center !important;
  margin-bottom: 14px !important;
}

.search {
  width: 100% !important;
  max-width: 420px;
  height: 36px !important;
}

.table-tools select,
.table-tools .icon-btn {
  height: 36px !important;
  border-radius: 8px !important;
  font-size: 11.5px !important;
}

:deep(.data-table) {
  border: 1px solid var(--vm-line-2);
  border-radius: 9px;
  overflow-x: auto;
  background: var(--vm-surface);
}

:deep(.data-table table) {
  min-width: 0 !important;
  width: 100%;
  table-layout: fixed;
}

:deep(.data-table th),
:deep(.data-table td) {
  height: 42px !important;
  padding: 0 12px !important;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: middle;
}

:deep(.data-table th) {
  background: var(--vm-surface-soft);
  color: var(--vm-ink-faint) !important;
  font-size: 9.75px !important;
  line-height: 1.15 !important;
  font-weight: 850 !important;
  letter-spacing: .035em !important;
}

:deep(.data-table td) {
  color: var(--vm-ink-soft) !important;
  font-size: 10.75px !important;
  line-height: 1.2 !important;
  font-weight: 700 !important;
}

:deep(.data-table td:first-child) {
  color: var(--vm-ink) !important;
  font-weight: 850 !important;
}

/* Only the Workspaces table ends in a 3-dots menu column; every other table's last column is data. */
.org-module-page--workspaces :deep(.data-table th:last-child),
.org-module-page--workspaces :deep(.data-table td:last-child) {
  width: 38px;
  padding-right: 8px !important;
  text-align: center;
}

.sandboxes-table th:last-child,
.sandboxes-table td:last-child {
  width: 84px;
  text-align: right;
}

.org-module-page--workspaces :deep(.data-table th:nth-child(1)),
.org-module-page--workspaces :deep(.data-table td:nth-child(1)) {
  width: 23%;
}

.org-module-page--workspaces :deep(.data-table th:nth-child(2)),
.org-module-page--workspaces :deep(.data-table td:nth-child(2)) {
  width: 20%;
}

.org-module-page--workspaces :deep(.data-table th:nth-child(3)),
.org-module-page--workspaces :deep(.data-table td:nth-child(3)),
.org-module-page--workspaces :deep(.data-table th:nth-child(4)),
.org-module-page--workspaces :deep(.data-table td:nth-child(4)) {
  width: 8%;
}

.org-module-page--workspaces :deep(.data-table th:nth-child(5)),
.org-module-page--workspaces :deep(.data-table td:nth-child(5)) {
  width: 15%;
}

.org-module-page--workspaces :deep(.data-table th:nth-child(6)),
.org-module-page--workspaces :deep(.data-table td:nth-child(6)) {
  width: 14%;
}

:deep(.status) {
  min-width: 58px !important;
  height: 22px !important;
  font-size: 9.75px !important;
  font-weight: 850 !important;
}

:deep(.more) {
  width: 26px;
  height: 26px;
  border-radius: 7px;
}

.donut-row {
  grid-template-columns: 132px minmax(0, 1fr) !important;
  gap: 16px !important;
}

.donut {
  width: 124px !important;
  height: 124px !important;
}

.donut::before {
  inset: 24px !important;
}

.donut-row li,
.bar-row {
  font-size: 10.75px !important;
  line-height: 1.2 !important;
}

.bar-row {
  grid-template-columns: minmax(96px, 128px) minmax(0, 1fr) minmax(62px, auto) !important;
  gap: 9px !important;
  margin-top: 14px !important;
}

.trend-panel svg {
  height: 238px !important;
}

.opportunity-list li {
  grid-template-columns: 18px minmax(0, 1fr) auto !important;
  font-size: 11px !important;
}

.pager {
  margin-top: 12px !important;
  padding-top: 12px !important;
}

@media (max-width: 1320px) {
  .module-head {
    grid-template-columns: 1fr !important;
  }

  .module-actions {
    justify-content: flex-start;
    flex-wrap: wrap;
  }

  .content-grid,
  .content-grid.finance {
    grid-template-columns: 1fr !important;
  }

  .panel.wide,
  .trend-panel {
    grid-column: auto !important;
  }

  :deep(.data-table table) {
    min-width: 760px !important;
  }
}

@media (max-width: 760px) {
  .module-actions,
  .table-tools {
    display: flex !important;
    align-items: stretch !important;
    flex-direction: column !important;
  }

  .module-actions .ghost,
  .module-actions .primary {
    width: 100%;
  }

  .metric-grid {
    grid-template-columns: 1fr !important;
  }
}

/* Budgets & Finance screen-39 variant */
.org-module-page--budgets-finance .metric-grid {
  grid-template-columns: repeat(4, minmax(0, 1fr)) !important;
  gap: 14px !important;
}

.org-module-page--budgets-finance .metric-card {
  min-height: 100px !important;
  padding: 18px !important;
}

.org-module-page--budgets-finance .metric-card strong {
  margin-top: 16px !important;
  font-size: 23px !important;
}

.org-module-page--budgets-finance .content-grid.finance {
  grid-template-columns: minmax(0, 1fr) minmax(300px, .58fr) !important;
  gap: 14px !important;
}

.org-module-page--budgets-finance .trend-panel {
  grid-column: 1 / -1 !important;
  min-height: 330px;
}

.org-module-page--budgets-finance .trend-panel .panel-head {
  margin-bottom: 6px !important;
}

.org-module-page--budgets-finance .trend-panel svg {
  height: 258px !important;
  margin-top: 0 !important;
}

.org-module-page--budgets-finance .trend-panel .muted-note {
  min-width: 92px;
  height: 30px;
  border: 1px solid var(--vm-line-2);
  border-radius: 8px;
  color: var(--vm-ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 850;
}

.org-module-page--budgets-finance .finance-trend-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 178px;
  gap: 18px;
  align-items: center;
  margin-top: 8px;
}

.org-module-page--budgets-finance .finance-trend-body svg {
  min-width: 0;
}

.org-module-page--budgets-finance .finance-trend-body text {
  fill: var(--vm-ink-faint);
  font-size: 11px;
  font-weight: 750;
}

.org-module-page--budgets-finance .axis-line {
  fill: none;
  stroke: #dfe7f2;
  stroke-width: 1;
}

.org-module-page--budgets-finance .trend-area {
  fill: rgba(49, 86, 233, .075);
}

.org-module-page--budgets-finance .trend-line.finance-actual {
  stroke: #3156e9;
  stroke-width: 3.4;
}

.org-module-page--budgets-finance .finance-trend-legend {
  display: grid;
  gap: 18px;
  margin: 0;
  padding: 0 6px 0 0;
  list-style: none;
}

.org-module-page--budgets-finance .finance-trend-legend li {
  display: grid;
  grid-template-columns: 10px minmax(58px, 1fr) auto;
  align-items: center;
  gap: 8px;
  color: var(--vm-ink-soft);
  font-size: 11px;
  font-weight: 800;
  white-space: nowrap;
}

.org-module-page--budgets-finance .finance-trend-legend i {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #3156e9;
}

/* A legend row with no line of its own (the projection, the limit) keeps the column but shows no swatch. */
.org-module-page--budgets-finance .finance-trend-legend i.none {
  background: transparent;
}

.org-module-page--budgets-finance .finance-trend-legend b {
  color: var(--vm-ink);
  font-weight: 900;
}

.org-module-page--budgets-finance .content-grid.finance > .panel:nth-of-type(2),
.org-module-page--budgets-finance .content-grid.finance > .panel:nth-of-type(3) {
  min-height: 280px;
}

.org-module-page--budgets-finance .bar-row {
  grid-template-columns: minmax(104px, 1fr) minmax(100px, 1.1fr) minmax(92px, auto) !important;
  margin-top: 18px !important;
  font-size: 11px !important;
}

.org-module-page--budgets-finance .bar-row div {
  height: 6px !important;
}

.org-module-page--budgets-finance .link {
  margin-top: 18px;
}

.org-module-page--budgets-finance .donut-row.compact {
  grid-template-columns: 160px minmax(0, 1fr) !important;
  gap: 20px !important;
  margin-top: 24px !important;
}

.org-module-page--budgets-finance .donut {
  width: 150px !important;
  height: 150px !important;
}

.org-module-page--budgets-finance .donut::before {
  inset: 30px !important;
}

.org-module-page--budgets-finance .donut strong {
  font-size: 14px !important;
}

.org-module-page--budgets-finance .donut-row ul {
  gap: 14px !important;
}

.org-module-page--budgets-finance .donut-row li {
  grid-template-columns: 10px minmax(82px, 1fr) auto !important;
  font-size: 10.75px !important;
}

@media (max-width: 1200px) {
  .org-module-page--budgets-finance .content-grid.finance {
    grid-template-columns: 1fr !important;
  }
}

/* ── Workspace row actions (3-dots menu) ─────────────────────────────────── */
.ws-actions-cell {
  position: relative;
  text-align: right;
  width: 40px;
}
.ws-actions-cell .more {
  border: 0;
  background: transparent;
  cursor: pointer;
  font-weight: 800;
  color: var(--vm-ink-faint);
  padding: 2px 8px;
  border-radius: 6px;
  letter-spacing: 1px;
}
.ws-actions-cell .more:hover { background: var(--vm-surface-soft); }

.menu-backdrop {
  position: fixed;
  inset: 0;
  z-index: 900;
}
.row-menu-fixed {
  position: fixed;
  z-index: 901;
  width: 184px;
  background: var(--vm-surface);
  border: 1px solid var(--vm-line-2);
  border-radius: 10px;
  box-shadow: 0 16px 40px rgba(15, 23, 42, 0.16);
  padding: 6px;
  display: grid;
  gap: 2px;
}
.row-menu-fixed button {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  border: 0;
  background: transparent;
  padding: 8px 10px;
  border-radius: 7px;
  font-size: 12.5px;
  font-weight: 650;
  color: var(--vm-ink-soft);
  cursor: pointer;
  text-align: left;
}
.row-menu-fixed button:hover { background: var(--vm-surface-soft); }
.row-menu-fixed button svg { width: 15px; height: 15px; }
.row-menu-fixed button.danger { color: var(--vm-red-ink); }
.row-menu-fixed button.danger:hover { background: var(--vm-red-soft); }

/* ── Modals (rename + members) ───────────────────────────────────────────── */
.orgmod-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  background: rgba(15, 23, 42, 0.42);
  backdrop-filter: blur(2px);
  padding: 20px;
}
.orgmod-modal {
  width: 100%;
  max-width: 420px;
  background: var(--vm-surface);
  border: 1px solid var(--vm-line-2);
  border-radius: 14px;
  padding: 22px;
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.22);
}
.orgmod-modal.wide { max-width: 520px; }
.orgmod-modal h3 { margin: 0 0 16px; font-size: 17px; font-weight: 800; color: var(--vm-ink); }
.orgmod-modal .form-row { display: grid; gap: 6px; margin-bottom: 14px; }
.orgmod-modal label { font-size: 12px; font-weight: 700; color: var(--vm-ink-soft); }
.orgmod-modal input,
.orgmod-modal select {
  height: 40px; border: 1px solid var(--vm-line-2); border-radius: 9px; padding: 0 12px;
  font: inherit; font-size: 13px; color: var(--vm-ink); background: var(--vm-surface); outline: none;
}
.orgmod-modal input:focus,
.orgmod-modal select:focus { border-color: #3156e9; box-shadow: 0 0 0 3px rgba(49, 86, 233, 0.12); }
.orgmod-modal .modal-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; }
.orgmod-modal .btn-cancel,
.orgmod-modal .btn-primary {
  height: 38px; padding: 0 18px; border-radius: 8px; font-size: 12px; font-weight: 800; cursor: pointer;
}
.orgmod-modal .btn-cancel { border: 1px solid var(--vm-line-2); background: var(--vm-surface); color: var(--vm-ink-soft); }
.orgmod-modal .btn-primary { border: 0; background: #3156e9; color: #fff; }
.orgmod-modal .btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
.add-member-row { display: grid; grid-template-columns: 1fr 120px auto; gap: 8px; margin-bottom: 8px; }
.add-hint { margin: 2px 0 10px; }
.members-list { display: grid; gap: 4px; max-height: 300px; overflow: auto; margin-top: 6px; }
.member-row {
  display: grid; grid-template-columns: 1fr auto 28px; align-items: center; gap: 10px;
  padding: 9px 10px; border: 1px solid var(--vm-line-2); border-radius: 9px;
}
.member-name { font-size: 12.5px; font-weight: 650; color: var(--vm-ink); }
.member-role { font-size: 11px; font-weight: 700; color: var(--vm-ink-soft); text-transform: capitalize; background: var(--vm-surface-soft); padding: 3px 8px; border-radius: 999px; }
.link-danger { border: 0; background: transparent; color: var(--vm-red-ink); cursor: pointer; display: grid; place-items: center; }
.link-danger svg { width: 15px; height: 15px; }
.orgmod-modal-enter-active,
.orgmod-modal-leave-active { transition: opacity 0.16s ease; }
.orgmod-modal-enter-from,
.orgmod-modal-leave-to { opacity: 0; }

/* ADM-1534: a workspace's name opens its detail. */
.ws-open { color: var(--vm-ink); text-decoration: none; font-weight: 850; }
.ws-open:hover { color: var(--vm-link); text-decoration: underline; }
.ws-open:focus-visible,
.row-menu-fixed button:focus-visible,
.ws-actions-cell .more:focus-visible { outline: 2px solid #3156e9; outline-offset: 2px; }
</style>
