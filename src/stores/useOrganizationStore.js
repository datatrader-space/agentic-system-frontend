// Pinia store — Organization dashboard (/dashboard/organization + sub-modules).
// Resolves the current org, then loads the aggregate overview bundle from
// /api/v2/orgs/<slug>/overview/. All numbers are REAL (server-aggregated) — the
// modules with no backend (cloud/sandboxes/procurement) render placeholders, and
// the overview cards with no source yet are flagged `placeholder: true`.
import { defineStore } from 'pinia'
import tenancyApi from '../services/tenancyApi'
import api from '../services/api'
import { getActiveWorkspaceId } from '../services/activeWorkspace'

// Roles that see the organization's spend and budgets (the server's billing can_read_org).
export const SPEND_ROLES = ['owner', 'admin', 'billing']

export const useOrganizationStore = defineStore('organization', {
  state: () => ({
    orgSlug: null,
    org: null,            // { id, name, slug, created_at, settings, role }
    metrics: {},          // { workspaces, members, agents, monthly_spend_usd }
    workspaces: [],       // [{ id, name, slug, owner, members, agents, budget_used_pct, status }]
    topBySpend: [],
    members: [],          // OrganizationMembership[]
    recentActivity: [],   // AuditEvent[]
    budget: null,         // budgets summary bundle (reused from /dashboard/budgets)
    loading: false,
    error: '',
    loaded: false,
  }),
  getters: {
    role: (s) => s.org?.role || null,
    isAdmin: (s) => ['owner', 'admin'].includes(s.org?.role),
    // The organization's spend and budgets: its owners, admins and billing role only (ADM-1418, Billing's
    // can_read_org; the server sends a member no org spend and refuses the budget APIs with 403).
    canSeeSpend: (s) => SPEND_ROLES.includes(s.org?.role),
    // Headline metric cards. Cards with no backend yet are flagged placeholder.
    metricCards: (s) => {
      const m = s.metrics || {}
      const spend = m.monthly_spend_usd
      return [
        { label: 'Workspaces', value: String(m.workspaces ?? 0), tone: 'blue', icon: 'lucide:layout-grid' },
        { label: 'Members', value: String(m.members ?? 0), tone: 'violet', icon: 'lucide:users' },
        { label: 'Agents', value: String(m.agents ?? 0), tone: 'indigo', icon: 'lucide:network' },
        { label: 'Organization Credentials', value: '—', tone: 'blue', icon: 'lucide:key-round', placeholder: true },
        { label: 'Pending Approvals', value: '—', tone: 'indigo', icon: 'lucide:clock-3', placeholder: true },
        ...(SPEND_ROLES.includes(s.org?.role) ? [{
          label: 'Monthly Spend',
          value: spend == null ? '$0.00' : `$${Number(spend).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          tone: 'money', icon: 'lucide:circle-dollar-sign',
        }] : []),
      ]
    },
  },
  actions: {
    // Resolve the org slug: explicit arg → the active workspace's org, nothing else. The org APIs answer the ACTIVE
    // organization only (403 organization_not_active, ADM-1418), and there is no fallback to another org.
    // null when it cannot be resolved (no org, or the request failed) — for the module pages.
    async resolveOrgSlug() {
      try { return await this.fetchOrgSlug() } catch { return null }
    },
    // Same, but a FAILED orgs request throws, so the overview shows "couldn't load" with Retry, not
    // "You don't belong to an organization yet". null only when the user truly has no organization.
    async fetchOrgSlug() {
      if (this.orgSlug) return this.orgSlug
      const { data } = await tenancyApi.getMyOrgs()
      const orgs = Array.isArray(data) ? data : (data?.results || [])
      if (!orgs.length) return null
      // The active workspace's org only. When no listed org holds the active workspace, fail closed: an error (the
      // overview shows "couldn't load" with Retry; resolveOrgSlug gives null), never another or the first org.
      const activeId = String(getActiveWorkspaceId() || '')
      const active = activeId && orgs.find((o) => (o.workspaces || []).some((w) => String(w.id) === activeId))
      if (!active) throw new Error('The active workspace is not in any of your organizations.')
      this.orgSlug = active.slug
      return this.orgSlug
    },
    async load(slug) {
      if (slug) this.orgSlug = slug
      this.loading = true
      this.error = ''
      // The budget summary does not depend on the org: fetch it alongside, not after, the overview.
      this.loadBudget()
      try {
        const orgSlug = await this.fetchOrgSlug()
        if (!orgSlug) {
          this.error = 'no_org'
          return
        }
        const { data } = await tenancyApi.getOrgOverview(orgSlug)
        this.org = data.organization || null
        this.metrics = data.metrics || {}
        this.workspaces = data.workspaces || []
        this.topBySpend = data.top_workspaces_by_spend || []
        this.recentActivity = data.recent_activity || []
        this.loaded = true
        // Members are a non-fatal side-load (the budget bundle started above).
        this.loadMembers()
      } catch (e) {
        this.error = e?.response?.data?.error || e?.message || 'Failed to load organization'
      } finally {
        this.loading = false
      }
    },
    async loadBudget() {
      try {
        const { data } = await api.getBudgetsSummary()
        this.budget = data || null
      } catch { /* non-fatal */ }
    },
    async loadMembers() {
      if (!this.orgSlug) return
      try {
        const { data } = await tenancyApi.getOrgMembers(this.orgSlug)
        this.members = Array.isArray(data) ? data : (data?.results || [])
      } catch { /* non-fatal */ }
    },
    async refresh() {
      this.loaded = false
      await this.load()
    },
  },
})
