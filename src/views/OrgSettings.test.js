// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const routeParams = vi.hoisted(() => ({ orgSlug: 'acme', tab: 'general' }))
vi.mock('vue-router', () => ({ useRoute: () => ({ params: routeParams }) }))
const tenancy = vi.hoisted(() => ({
  getOrg: vi.fn(), updateOrg: vi.fn(), getOrgMembers: vi.fn(), getOrgInvites: vi.fn(), getWorkspaces: vi.fn(),
}))
vi.mock('../services/tenancyApi', () => ({ default: tenancy }))
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), show: vi.fn() }))
vi.mock('@/composables/useNotify', () => ({ notify }))
vi.mock('@/composables/useConfirm', () => ({ confirm: vi.fn(async () => true) }))
const scope = vi.hoisted(() => ({ ensureActiveOrg: null }))
vi.mock('@/composables/useWorkspace', () => ({ useWorkspace: () => ({ ensureActiveOrg: (...a) => scope.ensureActiveOrg(...a) }) }))

import OrgSettings from './OrgSettings.vue'

beforeEach(() => {
  vi.clearAllMocks()
  routeParams.tab = 'general'
  scope.ensureActiveOrg = vi.fn(async () => 'active')
})
const saveBtn = (w) => w.findAll('button').find(b => b.text().includes('Save Changes'))

describe('OrgSettings — failures are visible', () => {
  it('a failed save says so (it used to look exactly like a successful one)', async () => {
    tenancy.getOrg.mockResolvedValue({ data: { name: 'Acme', slug: 'acme', my_role: 'owner' } })
    tenancy.updateOrg.mockRejectedValueOnce({ response: { data: { detail: 'Slug already taken' } } })
    const w = mount(OrgSettings, { global: { stubs: { 'router-link': true } } })
    await flushPromises()
    await saveBtn(w).trigger('click')
    await flushPromises()
    expect(notify.error).toHaveBeenCalledWith('Slug already taken')
    expect(notify.success).not.toHaveBeenCalled()

    tenancy.updateOrg.mockResolvedValueOnce({ data: {} })
    await saveBtn(w).trigger('click')
    await flushPromises()
    expect(notify.success).toHaveBeenCalled()
    w.unmount()
  })

  it('a failed load shows an error with Retry, not an empty form', async () => {
    tenancy.getOrg.mockRejectedValueOnce(new Error('offline'))
    const w = mount(OrgSettings, { global: { stubs: { 'router-link': true } } })
    await flushPromises()
    expect(w.text()).toContain("Couldn't load this organisation")
    expect(saveBtn(w)).toBeUndefined()
    tenancy.getOrg.mockResolvedValueOnce({ data: { name: 'Acme', slug: 'acme', my_role: 'owner' } })
    await w.find('.load-error__retry').trigger('click')
    await flushPromises()
    expect(saveBtn(w)).toBeTruthy()
    w.unmount()
  })
})

// ADM-1418: an org's settings are managed in the ACTIVE org only (the server answers 403 organization_not_active).
describe('OrgSettings — another organization than the active one', () => {
  it('opens the org named in the address before any of its APIs is called', async () => {
    tenancy.getOrg.mockResolvedValue({ data: { name: 'Acme', slug: 'acme', my_role: 'owner' } })
    const w = mount(OrgSettings, { global: { stubs: { 'router-link': true } } })
    await flushPromises()
    expect(scope.ensureActiveOrg).toHaveBeenCalledWith('acme')
    expect(scope.ensureActiveOrg.mock.invocationCallOrder[0]).toBeLessThan(tenancy.getOrg.mock.invocationCallOrder[0])
    expect(saveBtn(w)).toBeTruthy()
    w.unmount()
  })

  it('a workspace of that org: switching (the page loads again), and no org API is called', async () => {
    scope.ensureActiveOrg = vi.fn(async () => 'switching')
    const w = mount(OrgSettings, { global: { stubs: { 'router-link': true } } })
    await flushPromises()
    expect(w.text()).toContain('Opening this organisation')
    expect(w.find('[role="status"]').exists()).toBe(true)
    expect(tenancy.getOrg).not.toHaveBeenCalled()
    expect(tenancy.getOrgMembers).not.toHaveBeenCalled()
    expect(tenancy.getOrgInvites).not.toHaveBeenCalled()
    expect(saveBtn(w)).toBeUndefined()
    w.unmount()
  })

  it('no workspace in that org: the not-allowed state, without Retry, and no org API is called', async () => {
    scope.ensureActiveOrg = vi.fn(async () => 'none')
    const w = mount(OrgSettings, { global: { stubs: { 'router-link': true } } })
    await flushPromises()
    expect(w.text()).toContain("You can't manage this organisation here")
    expect(w.find('.load-error__retry').exists()).toBe(false)
    expect(w.find('.settings-sidebar').exists()).toBe(false)
    expect(tenancy.getOrg).not.toHaveBeenCalled()
    expect(tenancy.getOrgMembers).not.toHaveBeenCalled()
    expect(tenancy.getOrgInvites).not.toHaveBeenCalled()
    w.unmount()
  })

  it('shows nothing of the org while it is being checked', async () => {
    let settle
    scope.ensureActiveOrg = vi.fn(() => new Promise((r) => { settle = r }))
    const w = mount(OrgSettings, { global: { stubs: { 'router-link': true } } })
    await flushPromises()
    expect(w.text()).toContain('Loading')
    expect(tenancy.getOrg).not.toHaveBeenCalled()
    tenancy.getOrg.mockResolvedValue({ data: { name: 'Acme', slug: 'acme', my_role: 'owner' } })
    settle('active')
    await flushPromises()
    expect(tenancy.getOrg).toHaveBeenCalledWith('acme')
    w.unmount()
  })
})

// ADM-1418 local browser check: the page offers a person only what their role in the organisation may do (the server
// still refuses the rest). Member: read-only. Admin: everything except delete and ownership transfer. Owner: all.
describe('OrgSettings — controls follow the role in the organisation', () => {
  const MEMBERS = [
    { id: 1, user: 1, username: 'olivia', email: 'o@acme.test', role: 'owner' },
    { id: 2, user: 2, username: 'max', email: 'm@acme.test', role: 'member' },
  ]
  const tabLabels = (w) => w.findAll('.settings-tab').map(b => b.text())
  async function open(role, tab = 'general') {
    routeParams.tab = tab
    tenancy.getOrg.mockResolvedValue({ data: { name: 'Acme', slug: 'acme', my_role: role } })
    tenancy.getOrgMembers.mockResolvedValue({ data: MEMBERS })
    tenancy.getOrgInvites.mockResolvedValue({ data: [] })
    tenancy.getWorkspaces.mockResolvedValue({ data: [] })
    const w = mount(OrgSettings, { global: { stubs: { 'router-link': true } } })
    await flushPromises()
    return w
  }

  it('a member gets a read-only view: no Save, Invite, role select, Remove, platform or danger tabs', async () => {
    const w = await open('member')
    expect(saveBtn(w)).toBeUndefined()
    expect(w.find('.readonly-note').text()).toContain('Only its owner or an admin can change these settings')
    expect(w.find('#org-settings-name').attributes('readonly')).toBeDefined()
    expect(tabLabels(w).join(' ')).not.toMatch(/API Keys|Security|Billing|Danger Zone/)
    w.unmount()

    const m = await open('member', 'members')
    expect(m.text()).toContain('max')                                   // the list is still readable
    expect(m.findAll('button').some(b => b.text().includes('Invite'))).toBe(false)
    expect(m.find('.member-actions').exists()).toBe(false)
    expect(m.find('select').exists()).toBe(false)
    expect(tenancy.getOrgInvites).not.toHaveBeenCalled()                // an owner's and admins' list
    m.unmount()
  })

  it('an address to a tab the role may not open falls back to General', async () => {
    for (const tab of ['danger', 'api-keys', 'security']) {
      const w = await open('member', tab)
      expect(w.text()).not.toContain('Delete Organisation')
      expect(w.text()).not.toContain('API Key Management')
      expect(w.find('#org-settings-name').exists()).toBe(true)
      w.unmount()
    }
    const a = await open('admin', 'danger')
    expect(a.text()).not.toContain('Delete Organisation')
    a.unmount()
  })

  it('an admin manages everything except deleting the organisation and transferring ownership', async () => {
    const w = await open('admin')
    expect(saveBtn(w)).toBeTruthy()
    expect(w.find('.readonly-note').exists()).toBe(false)
    expect(tabLabels(w).join(' ')).toMatch(/API Keys/)
    expect(tabLabels(w).join(' ')).toMatch(/Security/)
    expect(tabLabels(w).join(' ')).not.toMatch(/Danger Zone/)
    w.unmount()

    const m = await open('admin', 'members')
    expect(m.findAll('button').some(b => b.text().includes('Invite'))).toBe(true)
    expect(m.findAll('button').some(b => b.text() === 'Remove')).toBe(true)      // not on the owner's row
    expect(m.findAll('select').length).toBe(1)
    expect(tenancy.getOrgInvites).toHaveBeenCalledWith('acme')
    m.unmount()
  })

  it('the owner gets everything, the Danger Zone included', async () => {
    const w = await open('owner', 'danger')
    expect(tabLabels(w).join(' ')).toMatch(/Danger Zone/)
    expect(w.text()).toContain('Delete Organisation')
    expect(w.text()).toContain('Transfer Ownership')
    w.unmount()
  })

  it('before the role is known nothing that writes is offered (fail closed)', async () => {
    tenancy.getOrg.mockReturnValue(new Promise(() => {}))
    const w = mount(OrgSettings, { global: { stubs: { 'router-link': true } } })
    await flushPromises()
    expect(saveBtn(w)).toBeUndefined()
    expect(tabLabels(w).join(' ')).not.toMatch(/Danger Zone|API Keys/)
    w.unmount()
  })
})
