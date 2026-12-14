// @vitest-environment jsdom
// ADM-1550: an invitation shows the workspaces it adds the person to; after accepting, someone given no workspace is
// told to ask for one and is not sent away before they can read it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
const tenancy = vi.hoisted(() => ({ getInviteByToken: vi.fn(), acceptInvite: vi.fn(), declineInvite: vi.fn() }))
vi.mock('../services/tenancyApi', () => ({ default: tenancy }))
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { token: 'tok-1550' } }) }))
vi.mock('@/composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))
vi.mock('@/composables/useConfirm', () => ({ confirm: vi.fn() }))
import InviteAccept from './InviteAccept.vue'

const PENDING = { email: 'pat@example.test', status: 'pending', role: 'member', organization_name: 'Acme',
  invited_by_username: 'olivia', expires_at: '2026-12-18T10:00:00Z' }
let wrapper
let assign
async function render(invite) {
  tenancy.getInviteByToken.mockResolvedValue({ data: invite })
  wrapper = mount(InviteAccept, { global: { stubs: { 'router-link': { template: '<a><slot /></a>' } } } })
  await flushPromises()
  return wrapper
}
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ email: 'pat@example.test' }) })))
  assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
})
afterEach(() => { wrapper?.unmount(); vi.clearAllMocks(); vi.unstubAllGlobals() })

describe('InviteAccept and workspaces', () => {
  it('names the workspaces the invitation adds, and goes on to them after accepting', async () => {
    const w = await render({ ...PENDING, workspaces: [{ id: 'w1', name: 'Alpha' }, { id: 'w2', name: 'Beta' }], workspace_role: 'viewer' })
    expect(w.get('[data-test="invite-workspaces"]').text()).toContain('Alpha, Beta')
    expect(w.get('[data-test="invite-workspaces"]').text()).toContain('viewer')
    tenancy.acceptInvite.mockResolvedValue({ data: { organization: { name: 'Acme', role: 'member', workspaces: [{ id: 'w0', name: 'Default' }, { id: 'w2', name: 'Beta' }] }, next: '/dashboard' } })
    await w.get('.btn-accept').trigger('click'); await flushPromises()
    // Into the organization joined: the workspace the invitation chose, not the one the person was in before.
    expect(assign).toHaveBeenCalledWith('/dashboard?ws=w2')
  })

  it('says "an admin" and "a member"', async () => {
    const w = await render({ ...PENDING, role: 'admin', workspaces: [{ id: 'w1', name: 'Alpha' }] })
    expect(w.text()).toContain('as an')
    expect(w.get('[data-test="invite-workspaces"]').text()).toMatch(/as a\s+member/)
  })

  it('with no workspace, says to ask an owner or admin and stays on the page', async () => {
    const w = await render({ ...PENDING, workspaces: [] })
    expect(w.find('[data-test="invite-workspaces"]').exists()).toBe(false)
    tenancy.acceptInvite.mockResolvedValue({ data: { organization: { name: 'Acme', role: 'member', workspaces: [] }, next: '/dashboard' } })
    await w.get('.btn-accept').trigger('click'); await flushPromises()
    expect(w.get('[data-test="accepted-no-workspace"]').text()).toContain('Ask an owner or admin of Acme')
    expect(assign).not.toHaveBeenCalled()
  })

  it('an organization admin opens every workspace, so is not told to ask', async () => {
    const w = await render({ ...PENDING, role: 'admin', workspaces: [] })
    tenancy.acceptInvite.mockResolvedValue({ data: { organization: { name: 'Acme', role: 'admin', workspaces: [{ id: 'w0', name: 'Default' }] }, next: '/dashboard' } })
    await w.get('.btn-accept').trigger('click'); await flushPromises()
    expect(w.find('[data-test="accepted-no-workspace"]').exists()).toBe(false)
    expect(assign).toHaveBeenCalledWith('/dashboard?ws=w0')
  })
})
