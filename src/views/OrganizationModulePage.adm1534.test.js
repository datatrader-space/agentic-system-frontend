// @vitest-environment jsdom
// ADM-1534: the organization page holds a workspace's detail, the members and the settings (moved from the old
// org settings and workspace pages). Only a workspace the overview lists opens; admin controls are for owners/admins.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
const tenancy = vi.hoisted(() => ({ getOrgOverview: vi.fn(), getOrgActivity: vi.fn(), getWorkspace: vi.fn(), deleteWorkspace: vi.fn(), getWSMembers: vi.fn(), getOrgMembers: vi.fn(), updateWSMember: vi.fn(), addWSMember: vi.fn(), removeWSMember: vi.fn() }))
const api = vi.hoisted(() => ({ getBudgetsSummary: vi.fn() }))
const confirmFn = vi.hoisted(() => vi.fn())
// The real lazyComponent's loading/error wrapper is tested in utils/lazyComponent.test.js; here the child loads as a plain async component.
vi.mock('../utils/lazyComponent', async () => { const { defineAsyncComponent } = await import('vue'); return { lazyComponent: (loader) => defineAsyncComponent(() => loader().then((m) => m.default)) } })
vi.mock('../services/tenancyApi', () => ({ default: tenancy }))
vi.mock('../services/api', () => ({ default: api }))
vi.mock('../services/activeWorkspace', () => ({ getActiveWorkspaceId: () => '00000000-0000-4000-8000-000000000022' }))
vi.mock('../composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn() } }))
vi.mock('../composables/useConfirm', () => ({ confirm: confirmFn }))
vi.mock('../components/org/OrgWorkspaceDetail.vue', () => ({ default: {
  props: ['workspace', 'orgSlug', 'canManage', 'activeWorkspaceId', 'activeWorkspaceSlug', 'tab'], emits: ['delete', 'manage-members', 'saved'],
  template: `<div data-test="detail-stub">{{ workspace && workspace.id }}|{{ orgSlug }}|{{ canManage }}|{{ activeWorkspaceSlug }}|{{ tab }}
    <button data-test="stub-delete" @click="$emit('delete')" /><button data-test="stub-members" @click="$emit('manage-members')" /></div>` } }))
vi.mock('../components/org/OrgMembersPanel.vue', () => ({ default: { props: ['orgSlug', 'role'], template: '<div data-test="members-stub">{{ orgSlug }}|{{ role }}</div>' } }))
vi.mock('../components/org/OrgSettingsPanel.vue', () => ({ default: { props: ['orgSlug'], template: '<div data-test="settings-stub">{{ orgSlug }}</div>' } }))
import OrganizationModulePage from './OrganizationModulePage.vue'
import { useOrganizationStore } from '../stores/useOrganizationStore'

const WS = '00000000-0000-4000-8000-000000000021'
const ACTIVE = '00000000-0000-4000-8000-000000000022'
const OTHER = '00000000-0000-4000-8000-000000000099'      // not in the person's list

let wrapper, router
async function render(path, role = 'owner') {
  const pinia = createPinia(); setActivePinia(pinia)
  const store = useOrganizationStore()
  store.$patch({ loaded: true, orgSlug: 'test-team', org: { slug: 'test-team', name: 'Test team', role } })
  vi.spyOn(store, 'resolveOrgSlug').mockResolvedValue('test-team')
  tenancy.getOrgOverview.mockResolvedValue({ data: { organization: { slug: 'test-team', role },
    workspaces: [{ id: WS, name: 'Research', slug: 'research', owner: 'olivia', members: 3, agents: 1 },
                 { id: ACTIVE, name: 'Default', slug: 'default', owner: 'olivia', members: 4, agents: 2 }],
    metrics: { workspaces: 2, members: 4, agents: 3, monthly_spend_usd: role === 'member' ? null : 12 } } })
  router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/dashboard/organization', component: { template: '<div />' } },
    { path: '/dashboard/organization/:module', name: 'dashboard-organization-module', component: OrganizationModulePage },
    { path: '/dashboard/organization/:module(workspaces)/:wsId/:wsTab?', name: 'dashboard-organization-workspace', component: OrganizationModulePage },
  ] })
  router.push(path); await router.isReady()
  wrapper = mount(OrganizationModulePage, { attachTo: document.body, global: { plugins: [pinia, router], stubs: { Icon: { template: '<span />' } } } })
  await flushPromises(); await flushPromises()
  return wrapper
}
afterEach(() => { wrapper?.unmount(); document.body.innerHTML = ''; vi.clearAllMocks() })

describe('workspace detail inside the organization page', () => {
  it("opens a listed workspace with the org's slug, the person's role and the active workspace", async () => {
    const w = await render(`/dashboard/organization/workspaces/${WS}/settings`)
    expect(w.get('h1').text()).toBe('Research')
    expect(w.get('[data-test="detail-stub"]').text()).toContain(`${WS}|test-team|true|default|settings`)
    expect(w.get('[data-test="ws-back"]').attributes('href')).toBe('/dashboard/organization/workspaces')
    expect(w.find('.metric-grid').exists()).toBe(false)
  })

  it('an id that is not in the list gets "not found" and no workspace call', async () => {
    const w = await render(`/dashboard/organization/workspaces/${OTHER}`)
    expect(w.get('[data-test="detail-stub"]').text().startsWith('|test-team')).toBe(true)   // workspace: null
    expect(tenancy.getWorkspace).not.toHaveBeenCalled()
    expect(tenancy.deleteWorkspace).not.toHaveBeenCalled()
  })

  it('deleting from the detail confirms, deletes that workspace by its id and goes back to the list', async () => {
    const w = await render(`/dashboard/organization/workspaces/${WS}`)
    confirmFn.mockResolvedValue(true)
    tenancy.deleteWorkspace.mockResolvedValue({})
    await w.get('[data-test="stub-delete"]').trigger('click')
    await flushPromises()
    expect(tenancy.deleteWorkspace).toHaveBeenCalledWith(WS)
    expect(router.currentRoute.value.path).toBe('/dashboard/organization/workspaces')
  })

  it("each workspace row opens its detail; an owner's menu has the admin actions", async () => {
    const w = await render('/dashboard/organization/workspaces')
    expect(w.findAll('[data-test="ws-open"]').map((a) => a.attributes('href')))
      .toEqual([`/dashboard/organization/workspaces/${WS}`, `/dashboard/organization/workspaces/${ACTIVE}`])
    await w.findAll('.ws-actions-cell .more')[0].trigger('click')
    expect(document.querySelector('[data-test="ws-menu-delete"]')).toBeTruthy()
    document.querySelector('[data-test="ws-menu-settings"]').click(); await flushPromises()
    expect(router.currentRoute.value.path).toBe(`/dashboard/organization/workspaces/${WS}/settings`)
  })

  it("a plain member's menu only opens the workspace, and no org spend is shown", async () => {
    const w = await render('/dashboard/organization/workspaces', 'member')
    await w.findAll('.ws-actions-cell .more')[0].trigger('click')
    expect(document.querySelector('[data-test="ws-menu-open"]')).toBeTruthy()
    for (const t of ['settings', 'members', 'rename', 'delete']) expect(document.querySelector(`[data-test="ws-menu-${t}"]`)).toBeNull()
    expect(w.text()).not.toContain('Monthly Spend')
  })
})

describe('members and settings modules', () => {
  it('the members module gives the panel the active org and the role', async () => {
    const w = await render('/dashboard/organization/members', 'admin')
    expect(w.get('[data-test="members-stub"]').text()).toBe('test-team|admin')
    expect(w.get('h1').text()).toBe('Members & invitations')
    expect(tenancy.getOrgOverview).not.toHaveBeenCalled()
  })

  it('the settings module gives the panel the active org', async () => {
    const w = await render('/dashboard/organization/settings', 'member')
    expect(w.get('[data-test="settings-stub"]').text()).toBe('test-team')
    expect(w.findAll('nav[aria-label="Organization modules"] a').map((a) => a.text())).toEqual(expect.arrayContaining(['Members', 'Settings']))
  })

  it("a workspace's members window changes a member's role by their id, and every control has a name (ADM-1550)", async () => {
    const MEMBER = '00000000-0000-4000-8000-000000000301'
    tenancy.getWSMembers.mockResolvedValue({ data: [{ id: '00000000-0000-4000-8000-000000000302', user: MEMBER, username: 'max', role: 'member' }] })
    tenancy.getOrgMembers.mockResolvedValue({ data: [] })
    tenancy.updateWSMember.mockResolvedValue({ data: {} })
    const w = await render(`/dashboard/organization/workspaces/${WS}`)
    await w.get('[data-test="stub-members"]').trigger('click'); await flushPromises()
    const role = document.querySelector('[data-test="ws-member-role"]')
    expect(role.getAttribute('aria-label')).toBe('Role of max in this workspace')
    expect(document.querySelector('[data-test="ws-member-remove"]').getAttribute('aria-label')).toBe('Remove max from this workspace')
    role.value = 'viewer'; role.dispatchEvent(new Event('change')); await flushPromises()
    expect(tenancy.updateWSMember).toHaveBeenCalledExactlyOnceWith(WS, MEMBER, { role: 'viewer' })
    expect(tenancy.getWSMembers).toHaveBeenCalledTimes(2)              // reloaded: what the server kept
  })

  it('the delete question says everything in the workspace is deleted (ADM-1550)', async () => {
    confirmFn.mockResolvedValue(false)
    const w = await render(`/dashboard/organization/workspaces/${WS}`)
    await w.get('[data-test="stub-delete"]').trigger('click'); await flushPromises()
    const message = confirmFn.mock.calls[0][0].message
    expect(message).toContain('agents, chats, runs, files, workflows, schedules and knowledge base')
    expect(message).not.toContain('its memberships will be permanently removed')
  })
})
