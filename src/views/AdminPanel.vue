<template>
  <div class="admin-panel admin-page">
    <div class="admin-header admin-page-header">
      <h1 class="gradient-text admin-page-title">Platform &amp; Users</h1>
      <p class="subtitle admin-muted">Manage user accounts, review sign-ins, and see website activity.</p>
    </div>

    <div v-if="!isStaff" class="access-denied">
      <div class="denied-card admin-surface">
        <span class="denied-icon">🔒</span>
        <h2 class="admin-section-title">Access Restricted</h2>
        <p>This page is only available to administrators.</p>
      </div>
    </div>

    <div v-else class="admin-grid">
      <!-- Quick Stats -->
      <div class="stats-row admin-metrics">
        <div class="stat-card admin-metric" v-for="stat in stats" :key="stat.label">
          <div class="stat-icon">{{ stat.icon }}</div>
          <div class="stat-value admin-value">{{ stat.value }}</div>
          <div class="stat-label admin-muted">{{ stat.label }}</div>
        </div>
      </div>

      <!-- Cost Analytics -->
      <div class="panel admin-surface">
        <h2 class="admin-section-title">Cost Analytics <span class="badge-period">Last {{ costDays }} days</span></h2>
        <div v-if="costLoading" class="panel-loading">Loading...</div>
        <div v-else-if="costs" class="cost-grid admin-metrics">
          <div class="cost-item">
            <span class="cost-label">Total Cost</span>
            <span class="cost-value">${{ costs.totals?.cost_usd?.toFixed(2) || '0.00' }}</span>
          </div>
          <div class="cost-item">
            <span class="cost-label">Requests</span>
            <span class="cost-value">{{ costs.totals?.request_count?.toLocaleString() || 0 }}</span>
          </div>
          <div class="cost-item">
            <span class="cost-label">Avg Latency</span>
            <span class="cost-value">{{ costs.totals?.avg_latency_ms || 0 }}ms</span>
          </div>
          <div class="cost-breakdown" v-if="costs.by_source?.length">
            <h3 class="admin-section-title">By Source</h3>
            <div class="breakdown-row" v-for="s in costs.by_source" :key="s.source">
              <span class="breakdown-label">{{ s.source || 'unknown' }}</span>
              <span class="breakdown-value">${{ s.cost_usd?.toFixed(2) }} ({{ s.count }})</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Security Overview -->
      <div class="panel admin-surface">
        <h2 class="admin-section-title">Security <span class="badge-period">Last 7 days</span></h2>
        <div v-if="securityLoading" class="panel-loading">Loading...</div>
        <div v-else-if="security" class="security-grid admin-metrics">
          <div class="stat-mini admin-metric">
            <span class="stat-mini-value success admin-value">{{ security.login_stats?.successful || 0 }}</span>
            <span class="stat-mini-label admin-muted">Successful Logins</span>
          </div>
          <div class="stat-mini admin-metric">
            <span class="stat-mini-value danger admin-value">{{ security.login_stats?.failed || 0 }}</span>
            <span class="stat-mini-label admin-muted">Failed Logins</span>
          </div>
          <div v-if="security.suspicious_ips?.length" class="alert-box">
            <strong>⚠️ Suspicious IPs</strong>
            <div v-for="ip in security.suspicious_ips" :key="ip.ip_address" class="alert-item">
              {{ ip.ip_address }} — {{ ip.count }} failures
            </div>
          </div>
        </div>
      </div>

      <!-- Website Traffic & Visitor Analytics (Track D) -->
      <div class="panel full-width admin-surface">
        <AnalyticsPanel />
      </div>

      <!-- Recent Users -->
      <div class="panel full-width admin-surface">
        <h2 class="admin-section-title">Users <span v-if="!userLoading && !userError" class="badge-count">{{ userTotal }}</span></h2>
        <div class="admin-toolbar users-toolbar">
          <label><span>Search users</span><input v-model="userSearch" type="search" placeholder="Name or email…" @input="searchUsers" /></label>
          <label><span>Sort</span><select v-model="userSort" @change="resetUsers"><option value="-date">Newest first</option><option value="date">Oldest first</option><option value="name">Name A–Z</option><option value="-name">Name Z–A</option><option value="cost">Highest cost</option></select></label>
          <label><span>Rows per page</span><select v-model.number="userPageSize" @change="resetUsers"><option :value="20">20</option><option :value="50">50</option><option :value="100">100</option></select></label>
          <label><span>Status</span><select v-model="userStatus" name="user-status" @change="resetUsers"><option value="">All accounts</option><option value="active">Active</option><option value="disabled">Disabled</option><option value="unverified">Not verified</option><option value="staff">Staff</option></select></label>
          <div class="users-create"><button type="button" class="btn btn-primary" data-act="create-user" @click="createOpen = true">Create user</button></div>
        </div>
        <p v-if="userNotice" class="users-notice" role="status">{{ userNotice }}</p>
        <div v-if="userLoading" class="panel-loading">Loading...</div>
        <div v-else-if="userError" class="admin-data-error" role="alert"><span>{{ userError }}</span><button type="button" class="btn" @click="loadUsers">Retry users</button></div>
        <div v-else class="users-table-wrap admin-table-scroll">
          <table class="users-table admin-table">
            <thead>
              <tr>
                <th>Username</th>
                <th>Email</th>
                <th>Status</th>
                <th>Verified</th>
                <th>Agents</th>
                <th>Cost (USD)</th>
                <th>Joined</th>
                <th>Last Login</th>
                <th><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="!users.length"><td colspan="9" class="admin-muted">No user records match these filters.</td></tr>
              <tr v-for="u in users" :key="u.id">
                <td><strong>{{ u.username }}</strong><small v-if="u.name" class="user-name">{{ u.name }}</small><small v-if="u.is_superuser || u.is_staff" class="user-role">{{ u.is_superuser ? 'Superuser' : 'Staff' }}</small></td>
                <td>{{ u.email }}</td>
                <td><span class="pill" :class="u.is_active ? 'ok' : 'bad'">{{ u.is_active ? 'Active' : 'Disabled' }}</span></td>
                <td><span class="pill" :class="u.email_verified ? 'ok' : 'warn'">{{ u.email_verified ? 'Verified' : 'Not verified' }}</span></td>
                <td>{{ u.agent_count }}</td>
                <td>${{ u.total_cost_usd?.toFixed(2) }}</td>
                <td>{{ formatDate(u.date_joined) }}</td>
                <td>{{ u.last_login ? formatDate(u.last_login) : 'Never' }}</td>
                <td><button type="button" class="btn btn-sm" :aria-label="`Manage ${u.username}`" @click="openManage(u)">Manage</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="!userLoading && !userError && userTotal" class="admin-pagination">
          <span>{{ (userPage - 1) * userPageSize + 1 }}–{{ Math.min(userPage * userPageSize, userTotal) }} of {{ userTotal }} users</span>
          <div class="user-page-actions"><button type="button" class="btn" :disabled="userPage <= 1" aria-label="Previous user page" @click="userPage--; loadUsers()">Previous</button><span>Page {{ userPage }} of {{ userPages }}</span><button type="button" class="btn" :disabled="userPage >= userPages" aria-label="Next user page" @click="userPage++; loadUsers()">Next</button></div>
        </div>
      </div>

      <!-- Sign-in report: every attempt with its result and reason (ADM-1451) -->
      <div ref="reportPanel" class="panel full-width admin-surface">
        <AdminLoginReport ref="loginReport" />
      </div>
    </div>

    <AdminUserCreateDialog v-model:open="createOpen" @created="onCreated" />
    <AdminUserManageDialog v-model:open="manageOpen" :user="managed" @changed="onChanged" @deleted="onDeleted" @show-signins="showSignins" />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useMeta } from '../composables/useMeta'
import api from '../services/api'
import AnalyticsPanel from '../components/admin/AnalyticsPanel.vue'
import AdminLoginReport from '../components/admin/AdminLoginReport.vue'
import AdminUserCreateDialog from '../components/admin/AdminUserCreateDialog.vue'
import AdminUserManageDialog from '../components/admin/AdminUserManageDialog.vue'

useMeta({ title: 'Platform & Users — AADML' })

const isStaff = ref(false)
const stats = ref([])
const costs = ref(null)
const costDays = ref(30)
const costLoading = ref(false)
const security = ref(null)
const securityLoading = ref(false)
const users = ref([])
const userTotal = ref(0)
const userLoading = ref(false)
const userError = ref('')
const userSearch = ref(''), userSort = ref('-date'), userPage = ref(1), userPageSize = ref(20), userStatus = ref('')
const createOpen = ref(false), manageOpen = ref(false), managed = ref(null), userNotice = ref('')
const loginReport = ref(null), reportPanel = ref(null)
function openManage(u) { managed.value = u; manageOpen.value = true }
function onCreated(data) { userNotice.value = `Created ${data.user.username}.${data.verification_sent ? ' A verification email was sent.' : ''}`; resetUsers() }
function onChanged(u) { managed.value = u; users.value = users.value.map(x => (x.id === u.id ? { ...x, ...u } : x)) }
function onDeleted(u) { userNotice.value = `Deleted ${u.username}.`; managed.value = null; loadUsers() }
function showSignins(username) { manageOpen.value = false; loginReport.value?.showFor(username); reportPanel.value?.scrollIntoView?.({ block: 'start' }) }
const userPages = computed(() => Math.max(1, Math.ceil(userTotal.value / userPageSize.value)))
let userSearchTimer, userRequest = 0, userDisposed = false
function resetUsers() { clearTimeout(userSearchTimer); userPage.value = 1; loadUsers() }
function searchUsers() { clearTimeout(userSearchTimer); userSearchTimer = setTimeout(resetUsers, 300) }
onBeforeUnmount(() => { userDisposed = true; clearTimeout(userSearchTimer); userRequest++ })

onMounted(async () => {
  // Check if user is staff
  try {
    const { data } = await api.get('/auth/check')
    isStaff.value = data.user?.is_staff || false
    if (!isStaff.value || userDisposed) return
  } catch { return }

  // Load all panels in parallel
  Promise.all([loadCosts(), loadSecurity(), loadUsers()])
})

async function loadCosts() {
  costLoading.value = true
  try {
    const { data } = await api.get('/admin/costs/', { params: { days: costDays.value } })
    costs.value = data
    stats.value = [
      { icon: '💰', value: `$${data.totals?.cost_usd?.toFixed(2) || '0'}`, label: 'Total Cost' },
      { icon: '📊', value: data.totals?.request_count?.toLocaleString() || '0', label: 'LLM Requests' },
      { icon: '⚡', value: `${data.totals?.avg_latency_ms || 0}ms`, label: 'Avg Latency' },
      { icon: '👥', value: data.top_users?.length || 0, label: 'Users in cost report' },
    ]
  } catch (e) { console.warn('Admin costs:', e.message) }
  costLoading.value = false
}

async function loadSecurity() {
  securityLoading.value = true
  try {
    const { data } = await api.get('/admin/security/', { params: { days: 7 } })
    security.value = data
  } catch (e) { console.warn('Admin security:', e.message) }
  securityLoading.value = false
}

async function loadUsers() {
  if (userDisposed) return
  const request = ++userRequest
  userLoading.value = true
  userError.value = ''
  try {
    const params = { sort: userSort.value, limit: userPageSize.value, offset: (userPage.value - 1) * userPageSize.value }
    if (userSearch.value.trim()) params.search = userSearch.value.trim()
    if (userStatus.value) params.status = userStatus.value
    const { data } = await api.get('/admin/users/', { params, noCache: true })
    if (request !== userRequest) return
    users.value = data.users || []
    userTotal.value = data.total || 0
  } catch { if (request === userRequest) userError.value = 'Could not load users. The user service is unavailable. Try again in a moment.' }
  finally { if (request === userRequest) userLoading.value = false }
}

function formatDate(d) {
  if (!d) return ''
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
</script>

<style scoped>
.admin-panel {
  min-height: 100vh;
  background: var(--bg-body);
  color: var(--text-primary);
  padding: 2rem;
}

.admin-header {
  text-align: center;
  padding: 4rem 1rem 3rem;
}

.gradient-text {
  font-family: var(--vm-font-display, 'Bricolage Grotesque', sans-serif);
  background: var(--vm-g-brand, linear-gradient(120deg, #2563EB, #1E40AF));
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  color: transparent;
  font-size: 2.5rem;
  font-weight: 800;
  letter-spacing: -.02em;
}

.subtitle { color: var(--text-muted); margin-top: 0.5rem; }

.access-denied {
  display: flex;
  justify-content: center;
  padding: 4rem;
}

.denied-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 3rem;
  text-align: center;
  max-width: 400px;
}

.denied-icon { font-size: 3rem; display: block; margin-bottom: 1rem; }
.denied-card h2 { margin-bottom: 0.5rem; }
.denied-card p { color: var(--text-muted); }

.admin-grid {
  max-width: 1200px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1.5rem;
}

.full-width { grid-column: 1 / -1; }

.stats-row {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 1rem;
}

.stat-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 1.5rem;
  text-align: center;
}

.stat-icon { font-size: 1.8rem; margin-bottom: 0.5rem; }
.stat-value { font-size: 1.8rem; font-weight: 800; }
.stat-label { color: var(--text-muted); font-size: 0.85rem; margin-top: 0.25rem; }

.panel {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 1.5rem;
}

.panel h2 {
  font-size: 1.2rem;
  font-weight: 700;
  margin-bottom: 1rem;
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.badge-period, .badge-count {
  background: rgba(139, 92, 246, 0.1);
  color: var(--vm-link);
  padding: 0.2rem 0.6rem;
  border-radius: 6px;
  font-size: 0.75rem;
  font-weight: 600;
}

.panel-loading { color: var(--text-muted); padding: 1rem; }

.cost-grid { display: flex; flex-wrap: wrap; gap: 1rem; }
.cost-item {
  flex: 1;
  min-width: 120px;
  background: rgba(139, 92, 246, 0.05);
  border-radius: 10px;
  padding: 1rem;
}
.cost-label { color: var(--text-muted); font-size: 0.8rem; display: block; }
.cost-value { font-size: 1.4rem; font-weight: 700; }

.cost-breakdown { width: 100%; margin-top: 0.5rem; }
.cost-breakdown h3 { font-size: 0.9rem; margin-bottom: 0.5rem; color: var(--text-muted); }
.breakdown-row { display: flex; justify-content: space-between; padding: 0.3rem 0; border-bottom: 1px solid var(--border); font-size: 0.85rem; }
.breakdown-label { color: var(--text-muted); }

.security-grid { display: flex; flex-wrap: wrap; gap: 1rem; }
.stat-mini { flex: 1; min-width: 120px; text-align: center; }
.stat-mini-value { font-size: 2rem; font-weight: 800; display: block; }
.stat-mini-value.success { color: var(--vm-green-ink); }
.stat-mini-value.danger { color: var(--vm-red-ink); }
.stat-mini-label { color: var(--text-muted); font-size: 0.8rem; }

.alert-box {
  width: 100%;
  background: rgba(239, 68, 68, 0.05);
  border: 1px solid rgba(239, 68, 68, 0.2);
  border-radius: 10px;
  padding: 1rem;
}
.alert-item { font-size: 0.85rem; padding: 0.25rem 0; color: var(--text-muted); }

.users-table-wrap { overflow-x: auto; }
.users-create { display: flex; align-items: flex-end; flex: 0 0 auto; }
.users-notice { margin: 0 0 12px; font-size: 12px; color: var(--vm-green-ink); }
.user-name, .user-role { display: block; color: var(--text-muted); font-size: 11px; }
.pill { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap; }
.pill.ok { color: var(--vm-green-ink); background: color-mix(in srgb, var(--vm-green-ink) 12%, transparent); }
.pill.bad { color: var(--vm-red-ink); background: color-mix(in srgb, var(--vm-red-ink) 12%, transparent); }
.pill.warn { color: var(--vm-amber-ink, #b45309); background: color-mix(in srgb, var(--vm-amber-ink, #b45309) 12%, transparent); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.users-table {
  width: 100%;
  border-collapse: collapse;
}
.users-table th, .users-table td {
  padding: 0.6rem 1rem;
  text-align: left;
  border-bottom: 1px solid var(--border);
  font-size: 0.85rem;
}
.users-table th {
  color: var(--text-muted);
  font-weight: 600;
  font-size: 0.8rem;
  text-transform: uppercase;
}

@media (max-width: 768px) {
  .admin-grid { grid-template-columns: 1fr; }
  .stats-row { grid-template-columns: repeat(2, 1fr); }
}
</style>
