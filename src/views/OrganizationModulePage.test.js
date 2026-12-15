// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
const tenancy = vi.hoisted(() => ({ getOrgOverview: vi.fn(), getOrgActivity: vi.fn() }))
const api = vi.hoisted(() => ({ getBudgetsSummary: vi.fn() }))
vi.mock('../services/tenancyApi', () => ({ default: tenancy }))
vi.mock('../services/api', () => ({ default: api }))
vi.mock('../composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn() } }))
import OrganizationModulePage from './OrganizationModulePage.vue'
import { useOrganizationStore } from '../stores/useOrganizationStore'

const WORKSPACE = '00000000-0000-4000-8000-000000000003'
const AGENT = '00000000-0000-4000-8000-000000000011'
const UNNAMED_AGENT = '00000000-0000-4000-8000-000000000012'

let wrapper
async function render(module) {
  const pinia = createPinia(); setActivePinia(pinia)
  const store = useOrganizationStore()
  store.$patch({ loaded: true, orgSlug: 'test-team', org: { slug: 'test-team', name: 'Test team', role: 'owner' } })
  vi.spyOn(store, 'resolveOrgSlug').mockResolvedValue('test-team')
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/dashboard/organization', component: { template: '<div />' } },
    { path: '/dashboard/organization/:module', name: 'dashboard-organization-module', component: OrganizationModulePage },
  ] })
  router.push(`/dashboard/organization/${module}`); await router.isReady()
  wrapper = mount(OrganizationModulePage, { global: { plugins: [pinia, router], stubs: { Icon: { template: '<span />' } } } })
  await flushPromises()
  return wrapper
}
afterEach(() => { wrapper?.unmount(); vi.clearAllMocks() })

describe('organization modules', () => {
  // ADM-1560: Cloud Resources and Procurement had no feature behind them and are gone; Sandboxes is live.
  it('offers no tab without a feature behind it', async () => {
    tenancy.getOrgOverview.mockResolvedValue({ data: { workspaces: [], metrics: {} } })
    const w = await render('workspaces')
    const tabs = w.findAll('.module-tabs a').map((a) => a.text())
    expect(tabs).not.toContain('Cloud Resources')
    expect(tabs).not.toContain('Procurement')
    expect(tabs).toContain('Sandboxes')
    expect(w.find('.placeholder-card').exists()).toBe(false)
  })

  it('the header action shows only where it leads somewhere (Budgets)', async () => {
    api.getBudgetsSummary.mockResolvedValue({ data: {} })
    const w = await render('budgets-finance')
    expect(w.find('.module-actions button.primary').exists()).toBe(true)
  })

  // ADM-1418 (owner 2026-12-08): the org's spend is for its owners, admins and billing role.
  it("a member refused the org's spend is told why and where their own spend is; an owner is not", async () => {
    api.getBudgetsSummary.mockRejectedValueOnce({ response: { status: 403, data: { error: 'budget_access_denied' } } })
    let w = await render('budgets-finance')
    expect(w.get('[data-test="module-spend-refused"]').text()).toContain('owners, admins and billing members')
    expect(w.get('[data-test="module-spend-refused"] a').attributes('href')).toBe('/dashboard/billing')
    w.unmount()
    api.getBudgetsSummary.mockResolvedValueOnce({ data: { metrics: { current_spend: 3 } } })
    w = await render('budgets-finance')
    expect(w.find('[data-test="module-spend-refused"]').exists()).toBe(false)
  })

  it('a live module still shows what the backend returned, not the empty state', async () => {
    tenancy.getOrgOverview.mockResolvedValue({ data: { workspaces: [{ id: WORKSPACE, name: 'Real workspace', owner: 'Owner', members: 2, agents: 1 }], metrics: { workspaces: 1 } } })
    const w = await render('workspaces')
    expect(w.find('.placeholder-card').exists()).toBe(false)
    expect(w.text()).toContain('Real workspace')
    expect(w.findAll('.metric-card')[0].text()).toContain('1')
  })

  it('names the top agents by their name, or "Unnamed agent", never by their id (ADM-1452)', async () => {
    api.getBudgetsSummary.mockResolvedValue({ data: { metrics: { current_spend: 7 }, by_agent: {
      [AGENT]: { cost: 5, name: 'Support bot' }, [UNNAMED_AGENT]: { cost: 2 } } } })
    const w = await render('usage-insights')
    const top = w.findAll('.opportunity-list li').map((li) => li.text())
    expect(top[0]).toContain('Support bot')
    expect(top[1]).toContain('Unnamed agent')
    expect(w.text()).not.toContain(UNNAMED_AGENT)
    expect(w.text()).not.toContain('Agent 0')
  })
})
