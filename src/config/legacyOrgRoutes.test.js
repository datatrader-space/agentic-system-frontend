// @vitest-environment jsdom
// ADM-1534: saved links to the removed org settings and workspace pages land on the new organization pages, and an org
// link never shows another organization's settings as if they were the linked one's.
import { describe, expect, it } from 'vitest'
import { legacyOrgSettingsTarget, legacyWorkspaceTarget } from './legacyOrgRoutes'

const WS = '74601c27-3db6-4029-845f-8faf2f5e677c'

describe('legacyOrgSettingsTarget', () => {
  it('a link to the active organization opens the matching module', () => {
    expect(legacyOrgSettingsTarget('acme', undefined, 'acme')).toEqual({ path: '/dashboard/organization/settings' })
    expect(legacyOrgSettingsTarget('acme', 'members', 'acme')).toEqual({ path: '/dashboard/organization/members' })
    expect(legacyOrgSettingsTarget('acme', 'workspaces', 'acme')).toEqual({ path: '/dashboard/organization/workspaces' })
    expect(legacyOrgSettingsTarget('acme', 'sso', 'acme')).toEqual({ path: '/dashboard/organization/settings' })
    expect(legacyOrgSettingsTarget('acme', 'danger', 'acme')).toEqual({ path: '/dashboard/organization/settings' })
    expect(legacyOrgSettingsTarget('acme', 'no-such-tab', 'acme')).toEqual({ path: '/dashboard/organization/settings' })
  })

  it("a link to another organization opens the active one's overview and names the linked one, never its settings", () => {
    expect(legacyOrgSettingsTarget('bravo', 'members', 'acme')).toEqual({ path: '/dashboard/organization', query: { other_org: 'bravo' } })
    expect(legacyOrgSettingsTarget('bravo', undefined, '')).toEqual({ path: '/dashboard/organization', query: { other_org: 'bravo' } })
  })

  it('reads the active organization from the stored workspace when none is passed', () => {
    localStorage.setItem('activeOrg', JSON.stringify({ id: '00000000-0000-4000-8000-000000000009', slug: 'acme', name: 'Acme' }))
    expect(legacyOrgSettingsTarget('acme', 'members')).toEqual({ path: '/dashboard/organization/members' })
    expect(legacyOrgSettingsTarget('bravo', 'members').query).toEqual({ other_org: 'bravo' })
    localStorage.removeItem('activeOrg')
  })
})

describe('legacyWorkspaceTarget', () => {
  it('opens the same workspace and tab on the organization page', () => {
    expect(legacyWorkspaceTarget(WS)).toEqual({ path: `/dashboard/organization/workspaces/${WS}` })
    expect(legacyWorkspaceTarget(WS, 'overview')).toEqual({ path: `/dashboard/organization/workspaces/${WS}` })
    for (const tab of ['agents', 'services', 'mcp', 'credentials', 'settings']) {
      expect(legacyWorkspaceTarget(WS, tab)).toEqual({ path: `/dashboard/organization/workspaces/${WS}/${tab}` })
    }
    expect(legacyWorkspaceTarget(WS, 'unknown')).toEqual({ path: `/dashboard/organization/workspaces/${WS}` })
  })

  it("members go to the organization's Members page", () => {
    expect(legacyWorkspaceTarget(WS, 'members')).toEqual({ path: '/dashboard/organization/members' })
  })
})
