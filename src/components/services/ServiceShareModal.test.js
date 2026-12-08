// @vitest-environment jsdom
// ADM-1418: a service is shared with a WORKSPACE (or every workspace of the organization) through one ResourceShare;
// the person-to-person service share is retired. The modal lists this service's shares out of the active workspace
// and ends one with tenancyApi.revokeShare.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const tenancy = vi.hoisted(() => ({
  getAllWorkspaces: vi.fn(), listShares: vi.fn(), createShare: vi.fn(), revokeShare: vi.fn(),
}))
vi.mock('../../services/tenancyApi', () => ({ default: tenancy }))
vi.mock('../../services/activeWorkspace', () => ({ getActiveWorkspaceId: () => '00000000-0000-4000-8001-000000000001' }))
vi.mock('@/composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn() } }))
const confirm = vi.hoisted(() => vi.fn(async () => true))
vi.mock('@/composables/useConfirm', () => ({ confirm }))

import ServiceShareModal from './ServiceShareModal.vue'

// Every id is a UUID (ADM-1452).
const SERVICE = '00000000-0000-4000-8000-000000000042'
const OTHER_SERVICE = '00000000-0000-4000-8000-000000000007'
const WS_DEFAULT = '00000000-0000-4000-8001-000000000001'
const WS_SALES = '00000000-0000-4000-8001-000000000002'
const ORG = '00000000-0000-4000-8002-000000000005'
const ALICE = '00000000-0000-4000-8003-000000000009'

const service = { id: SERVICE, name: 'Jira' }
const share = {
  id: 'b1f0c3e2-0000-4000-8000-000000000001', kind: 'service', resource_id: SERVICE, role: 'user',
  target_workspace: { id: WS_SALES, name: 'Sales' }, target_organization: null,
  granted_by: { id: ALICE, username: 'alice' }, created_at: new Date().toISOString(), expires_at: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  tenancy.getAllWorkspaces.mockResolvedValue({ data: [
    { id: WS_DEFAULT, name: 'Default', org_id: ORG, org_name: 'Acme' },
    { id: WS_SALES, name: 'Sales', org_id: ORG, org_name: 'Acme' },
  ] })
  tenancy.listShares.mockResolvedValue({ data: { shares: [
    share, { ...share, id: 'other', resource_id: OTHER_SERVICE },                // another service's share is not listed
  ] } })
  tenancy.createShare.mockResolvedValue({ data: share })
  tenancy.revokeShare.mockResolvedValue({})
})

describe('ServiceShareModal — share with a workspace, never a person', () => {
  it("lists only this service's shares out of the active workspace", async () => {
    const w = mount(ServiceShareModal, { props: { service } })
    await flushPromises()
    expect(tenancy.listShares).toHaveBeenCalledWith({ direction: 'out' })
    expect(w.findAll('.share-item')).toHaveLength(1)
    expect(w.text()).toContain('Sales')
    // the active workspace is not offered as a target; its organization is
    const options = w.findAll('#share-target option').map(o => o.text())
    expect(options.some(t => t.startsWith('Default'))).toBe(false)
    expect(options).toContain('Every workspace of Acme')
    w.unmount()
  })

  it('shares with the chosen workspace and role, and ends a share by its id', async () => {
    const w = mount(ServiceShareModal, { props: { service } })
    await flushPromises()
    await w.find('#share-target').setValue(`ws:${WS_SALES}`)
    await w.find('#share-role').setValue('viewer')
    await w.find('.share-button').trigger('click')
    await flushPromises()
    expect(tenancy.createShare).toHaveBeenCalledWith(
      { kind: 'service', resource_id: SERVICE, role: 'viewer', target_workspace_id: WS_SALES })

    await w.find('.revoke-button').trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalled()
    expect(tenancy.revokeShare).toHaveBeenCalledWith(share.id)
    w.unmount()
  })

  it('shares with every workspace of the organization', async () => {
    const w = mount(ServiceShareModal, { props: { service } })
    await flushPromises()
    await w.find('#share-target').setValue(`org:${ORG}`)
    await w.find('.share-button').trigger('click')
    await flushPromises()
    expect(tenancy.createShare).toHaveBeenCalledWith(
      { kind: 'service', resource_id: SERVICE, role: 'user', target_organization_id: ORG })
    w.unmount()
  })
})
