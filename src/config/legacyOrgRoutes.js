// ADM-1534: the old organization settings page (/dashboard/org/:orgSlug/settings/:tab?) and the old workspace page
// (/dashboard/workspace/:wsId/:tab?) were merged into /dashboard/organization. Saved links and bookmarks land on the
// matching new page. The new pages show the ACTIVE organization only (ADM-1418), so an org link is never quietly
// answered with another organization's settings: a link that names a different organization opens the overview of the
// active one and says so (OrganizationPage reads `other_org`). A workspace link opens that workspace's detail, which
// refuses a workspace outside the active organization ("Workspace not found").
import { readStoredWorkspace } from '../services/activeWorkspace'

// Old org-settings tab → new organization module. Billing, API keys and Security were "Coming soon" placeholders.
const ORG_TAB_MODULE = {
  general: 'settings', sso: 'settings', danger: 'settings', billing: 'settings', 'api-keys': 'settings', security: 'settings',
  members: 'members', workspaces: 'workspaces',
}
// Old workspace tab → new workspace tab. Members of a workspace are managed on the organization's Members page.
const WS_TABS = new Set(['overview', 'agents', 'services', 'mcp', 'credentials', 'settings'])

export function legacyOrgSettingsTarget(orgSlug, tab, activeOrgSlug = readStoredWorkspace().org?.slug || '') {
  if (!orgSlug || orgSlug !== activeOrgSlug) {
    return { path: '/dashboard/organization', query: orgSlug ? { other_org: orgSlug } : {} }
  }
  return { path: `/dashboard/organization/${ORG_TAB_MODULE[tab] || 'settings'}` }
}

export function legacyWorkspaceTarget(wsId, tab) {
  if (tab === 'members') return { path: '/dashboard/organization/members' }
  const base = `/dashboard/organization/workspaces/${encodeURIComponent(wsId)}`
  return { path: WS_TABS.has(tab) && tab !== 'overview' ? `${base}/${tab}` : base }
}
