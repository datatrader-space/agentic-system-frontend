// @vitest-environment jsdom
// ADM-1534: the organization's members, roles and invitations on the organization page.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
const tenancy = vi.hoisted(() => ({
  getOrgMembers: vi.fn(), getOrgInvites: vi.fn(), inviteOrgMember: vi.fn(), updateOrgMemberRole: vi.fn(),
  removeOrgMember: vi.fn(), resendInvite: vi.fn(), cancelInvite: vi.fn(),
}))
const confirmFn = vi.hoisted(() => vi.fn())
vi.mock('../../services/tenancyApi', () => ({ default: tenancy }))
vi.mock('../../composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn() } }))
vi.mock('../../composables/useConfirm', () => ({ confirm: confirmFn }))
import OrgMembersPanel from './OrgMembersPanel.vue'

const OWNER = '00000000-0000-4000-8000-000000000001'
const MEMBER = '00000000-0000-4000-8000-000000000002'
const INVITE = '00000000-0000-4000-8000-000000000031'
const MEMBERS = [
  { id: '00000000-0000-4000-8000-000000000101', user: OWNER, username: 'olivia', email: 'olivia@example.test', role: 'owner' },
  { id: '00000000-0000-4000-8000-000000000102', user: MEMBER, username: 'max', email: 'max@example.test', role: 'member' },
]
const INVITES = [{ id: INVITE, email: 'new@example.test', name: 'New person', role: 'member', is_expired: false,
  created_at: '2026-12-01T10:00:00Z', expires_at: '2026-12-08T10:00:00Z' }]

let wrapper
const WS_A = '00000000-0000-4000-8000-000000000201'
const WS_B = '00000000-0000-4000-8000-000000000202'
async function render(role, props = {}) {
  tenancy.getOrgMembers.mockResolvedValue({ data: MEMBERS.map((m) => ({ ...m })) })
  tenancy.getOrgInvites.mockResolvedValue({ data: INVITES.map((i) => ({ ...i })) })
  wrapper = mount(OrgMembersPanel, { props: { orgSlug: 'test-team', role, ...props }, global: { stubs: { Icon: { template: '<span />' } } } })
  await flushPromises()
  return wrapper
}
afterEach(() => { wrapper?.unmount(); vi.clearAllMocks() })

describe('OrgMembersPanel', () => {
  it('an owner changes a role, removes a member, invites, resends and cancels, each with the right ids', async () => {
    const w = await render('owner')
    expect(tenancy.getOrgMembers).toHaveBeenCalledWith('test-team')
    expect(tenancy.getOrgInvites).toHaveBeenCalledWith('test-team')
    expect(w.findAll('[data-test="member-row"]')).toHaveLength(2)
    // The owner's own row has no role select and no Remove: ownership is never changed here.
    expect(w.findAll('[data-test="member-role"]')).toHaveLength(1)
    expect(w.findAll('[data-test="member-remove"]')).toHaveLength(1)

    tenancy.updateOrgMemberRole.mockResolvedValue({ data: { role: 'admin' } })
    await w.get('[data-test="member-role"]').setValue('admin')
    await flushPromises()
    expect(tenancy.updateOrgMemberRole).toHaveBeenCalledWith('test-team', MEMBER, { role: 'admin' })

    confirmFn.mockResolvedValue(true)
    tenancy.removeOrgMember.mockResolvedValue({})
    await w.get('[data-test="member-remove"]').trigger('click')
    await flushPromises()
    expect(tenancy.removeOrgMember).toHaveBeenCalledWith('test-team', MEMBER)
    expect(w.findAll('[data-test="member-row"]')).toHaveLength(1)

    await w.get('[data-test="invite-toggle"]').trigger('click')
    await w.get('#org-invite-name').setValue('Sam Lee')
    await w.get('#org-invite-email').setValue('sam@example.test')
    await w.get('#org-invite-role').setValue('viewer')
    tenancy.inviteOrgMember.mockResolvedValue({ data: {} })
    await w.get('[data-test="invite-form"]').trigger('submit')
    await flushPromises()
    expect(tenancy.inviteOrgMember).toHaveBeenCalledWith('test-team', { name: 'Sam Lee', email: 'sam@example.test', role: 'viewer', workspace_ids: [], workspace_role: 'member' })

    tenancy.resendInvite.mockResolvedValue({})
    await w.get('[data-test="invite-resend"]').trigger('click')
    await flushPromises()
    expect(tenancy.resendInvite).toHaveBeenCalledWith('test-team', INVITE)

    tenancy.cancelInvite.mockResolvedValue({})
    await w.get('[data-test="invite-cancel"]').trigger('click')
    await flushPromises()
    expect(tenancy.cancelInvite).toHaveBeenCalledWith('test-team', INVITE)
    expect(w.findAll('[data-test="invite-row"]')).toHaveLength(0)
  })

  it('a cancelled confirmation removes nobody', async () => {
    const w = await render('admin')
    confirmFn.mockResolvedValue(false)
    await w.get('[data-test="member-remove"]').trigger('click')
    await flushPromises()
    expect(tenancy.removeOrgMember).not.toHaveBeenCalled()
  })

  it.each(['member', 'viewer', 'billing'])('a %s sees the members but no admin control, and the invitations are not read', async (role) => {
    const w = await render(role)
    expect(w.findAll('[data-test="member-row"]')).toHaveLength(2)
    expect(w.find('[data-test="member-role"]').exists()).toBe(false)
    expect(w.find('[data-test="member-remove"]').exists()).toBe(false)
    expect(w.find('[data-test="invite-toggle"]').exists()).toBe(false)
    expect(w.find('[data-test="pending-invites"]').exists()).toBe(false)
    expect(w.get('[data-test="members-readonly"]').text()).toContain(`You are a ${role}`)
    expect(tenancy.getOrgInvites).not.toHaveBeenCalled()
  })

  it('before the role is known nothing that writes is offered and the invitations are not read (fail closed)', async () => {
    const w = await render('')
    expect(w.find('[data-test="member-role"]').exists()).toBe(false)
    expect(w.find('[data-test="member-remove"]').exists()).toBe(false)
    expect(w.find('[data-test="invite-toggle"]').exists()).toBe(false)
    expect(w.find('[data-test="pending-invites"]').exists()).toBe(false)
    expect(tenancy.getOrgInvites).not.toHaveBeenCalled()
  })

  it('an invitation can also add the person to chosen workspaces, with a role there (ADM-1550)', async () => {
    const w = await render('admin', { workspaces: [{ id: WS_A, name: 'Alpha' }, { id: WS_B, name: 'Beta' }] })
    await w.get('[data-test="invite-toggle"]').trigger('click')
    await w.get('#org-invite-name').setValue('New Person')
    await w.get('#org-invite-email').setValue('new2@example.test')
    expect(w.find('[data-test="invite-workspace-role"]').exists()).toBe(false)   // shown once a workspace is chosen
    await w.findAll('[data-test="invite-workspace"]')[1].setValue(true)
    await w.get('[data-test="invite-workspace-role"]').setValue('viewer')
    tenancy.inviteOrgMember.mockResolvedValue({ data: {} })
    await w.get('[data-test="invite-form"]').trigger('submit'); await flushPromises()
    expect(tenancy.inviteOrgMember).toHaveBeenCalledWith('test-team', {
      name: 'New Person', email: 'new2@example.test', role: 'member', workspace_ids: [WS_B], workspace_role: 'viewer' })
  })

  it('with no workspace chosen, the invitation names none', async () => {
    const w = await render('owner', { workspaces: [{ id: WS_A, name: 'Alpha' }] })
    await w.get('[data-test="invite-toggle"]').trigger('click')
    await w.get('#org-invite-name').setValue('Only Org')
    await w.get('#org-invite-email').setValue('onlyorg@example.test')
    tenancy.inviteOrgMember.mockResolvedValue({ data: {} })
    await w.get('[data-test="invite-form"]').trigger('submit'); await flushPromises()
    expect(tenancy.inviteOrgMember).toHaveBeenCalledWith('test-team', expect.objectContaining({ workspace_ids: [] }))
  })
})
