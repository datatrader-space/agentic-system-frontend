// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'

const tenancy = vi.hoisted(() => ({ getMyOrgs: vi.fn(), getOrgOverview: vi.fn(), getOrgMembers: vi.fn() }))
vi.mock('../services/tenancyApi', () => ({ default: tenancy }))
const api = vi.hoisted(() => ({ getBudgetsSummary: vi.fn() }))
vi.mock('../services/api', () => ({ default: api }))

import { useOrganizationStore } from './useOrganizationStore'
import { WORKSPACE_ID_KEY } from '../services/activeWorkspace'

const WS_3 = '00000000-0000-4000-8001-000000000003'
const WS_7 = '00000000-0000-4000-8001-000000000007'
const WS_99 = '00000000-0000-4000-8001-000000000099'
const WS_5 = '00000000-0000-4000-8001-000000000005'

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  api.getBudgetsSummary.mockResolvedValue({ data: { ok: 1 } })
  tenancy.getOrgMembers.mockResolvedValue({ data: [] })
})

describe('useOrganizationStore.load', () => {
  it('a failed orgs request is an error, not "you have no organization"', async () => {
    tenancy.getMyOrgs.mockRejectedValueOnce(Object.assign(new Error('offline'), { message: 'offline' }))
    const store = useOrganizationStore()
    await store.load()
    expect(store.error).toBe('offline')
    expect(store.error).not.toBe('no_org')
  })

  it('a user with no organization still gets no_org', async () => {
    tenancy.getMyOrgs.mockResolvedValueOnce({ data: [] })
    const store = useOrganizationStore()
    await store.load()
    expect(store.error).toBe('no_org')
  })

  it('starts the budget summary alongside the org lookup, not after the overview', async () => {
    let resolveOrgs
    localStorage.setItem(WORKSPACE_ID_KEY, WS_5)
    tenancy.getMyOrgs.mockReturnValue(new Promise((r) => { resolveOrgs = r }))
    tenancy.getOrgOverview.mockResolvedValue({ data: { organization: { slug: 'acme' } } })
    const store = useOrganizationStore()
    const done = store.load()
    expect(api.getBudgetsSummary).toHaveBeenCalledTimes(1)
    resolveOrgs({ data: [{ slug: 'acme', workspaces: [{ id: WS_5 }] }] })
    await done
    expect(store.loaded).toBe(true)
  })

  it('resolveOrgSlug keeps its null-on-failure contract for the module pages', async () => {
    tenancy.getMyOrgs.mockRejectedValueOnce(new Error('offline'))
    const store = useOrganizationStore()
    await expect(store.resolveOrgSlug()).resolves.toBeNull()
  })

  // ADM-1418: the org APIs answer the ACTIVE organization only (403 organization_not_active), so the dashboard asks
  // for the active workspace's org, never "the first non-personal org" while another one is active.
  it("resolves the active workspace's organization first", async () => {
    localStorage.setItem(WORKSPACE_ID_KEY, WS_7)
    tenancy.getMyOrgs.mockResolvedValueOnce({ data: [
      { slug: 'team-org', is_personal: false, workspaces: [{ id: WS_3 }] },
      { slug: 'my-own', is_personal: true, workspaces: [{ id: WS_7 }] },
    ] })
    const store = useOrganizationStore()
    await expect(store.resolveOrgSlug()).resolves.toBe('my-own')
  })

  // Negative: no fallback to "a non-personal org" or "the first org" when no listed org holds the active workspace.
  it('fails closed when no listed org holds the active workspace', async () => {
    localStorage.setItem(WORKSPACE_ID_KEY, WS_99)
    const orgs = { data: [
      { slug: 'my-own', is_personal: true, workspaces: [{ id: WS_7 }] },
      { slug: 'team-org', is_personal: false, workspaces: [{ id: WS_3 }] },
    ] }
    tenancy.getMyOrgs.mockResolvedValueOnce(orgs)
    await expect(useOrganizationStore().resolveOrgSlug()).resolves.toBeNull()
    setActivePinia(createPinia())
    tenancy.getMyOrgs.mockResolvedValueOnce(orgs)
    const store = useOrganizationStore()
    await store.load()
    expect(store.error).toBeTruthy()
    expect(store.error).not.toBe('no_org')
    expect(tenancy.getOrgOverview).not.toHaveBeenCalled()
  })

  // ADM-1418 (owner 2026-12-08): the org's spend is for its owners, admins and billing role (Billing's can_read_org).
  it("shows the org's Monthly Spend to owners, admins and billing, and not to a member", () => {
    const store = useOrganizationStore()
    const spendTile = () => store.metricCards.find((c) => c.label === 'Monthly Spend')
    for (const role of ['owner', 'admin', 'billing']) {
      store.$patch({ org: { role }, metrics: { monthly_spend_usd: 21.21 } })
      expect(store.canSeeSpend).toBe(true)
      expect(spendTile().value).toBe('$21.21')
    }
    store.$patch({ org: { role: 'member' }, metrics: { monthly_spend_usd: null } })
    expect(store.canSeeSpend).toBe(false)
    expect(spendTile()).toBeUndefined()
  })
})
