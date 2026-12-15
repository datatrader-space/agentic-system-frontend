// @vitest-environment jsdom
// ADM-1560: the organization page's Sandboxes tab, the Activity search, and no control that does nothing.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const tenancy = vi.hoisted(() => ({
  getOrgOverview: vi.fn(), getOrgActivity: vi.fn(), getOrgSandboxes: vi.fn(), stopOrgSandbox: vi.fn(),
}))
const api = vi.hoisted(() => ({ getBudgetsSummary: vi.fn() }))
const confirmMock = vi.hoisted(() => vi.fn())
vi.mock('../services/tenancyApi', () => ({ default: tenancy }))
vi.mock('../services/api', () => ({ default: api }))
vi.mock('../composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn() } }))
vi.mock('../composables/useConfirm', () => ({ confirm: confirmMock }))
import OrganizationModulePage from './OrganizationModulePage.vue'
import { useOrganizationStore } from '../stores/useOrganizationStore'

const LEASES = [
  { lease_id: 'lease_a', owner: 'waqar', workspace: { id: 'w1', name: 'Labs' }, purpose: 'Code workspace',
    state_label: 'running', live: true, seconds_consumed: 5400, cost: 0.42, created_at: '2026-12-15T10:00:00Z' },
  { lease_id: 'lease_b', owner: 'sajid', workspace: { id: 'w2', name: 'Growth' }, purpose: 'Python',
    state_label: 'closed', live: false, seconds_consumed: 30, cost: 0.01, created_at: '2026-12-14T10:00:00Z' },
]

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
afterEach(() => { wrapper?.unmount(); vi.clearAllMocks(); vi.useRealTimers() })

describe('Sandboxes tab', () => {
  it("lists the organization's sandboxes with owner, workspace, uptime and cost, and a search that filters them", async () => {
    tenancy.getOrgSandboxes.mockResolvedValue({ data: { leases: LEASES, totals: { sandboxes: 2, live: 1, cost: 0.43 } } })
    const w = await render('sandboxes')
    expect(tenancy.getOrgSandboxes).toHaveBeenCalledWith('test-team', { days: 30 })
    const rows = w.findAll('[data-test="sandbox-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('waqar')
    expect(rows[0].text()).toContain('Labs')
    expect(rows[0].text()).toContain('1 h 30 min')
    expect(rows[0].text()).toContain('$0.42')
    expect(w.text()).toContain('Running now')
    // Only a running sandbox can be stopped.
    expect(rows[0].find('[data-test="sandbox-stop"]').exists()).toBe(true)
    expect(rows[1].find('[data-test="sandbox-stop"]').exists()).toBe(false)
    await w.get('[data-test="sandboxes-search"]').setValue('growth')
    expect(w.findAll('[data-test="sandbox-row"]').map((r) => r.text())).toEqual([expect.stringContaining('sajid')])
  })

  it('stops a sandbox only after the person confirms, then reloads the list', async () => {
    tenancy.getOrgSandboxes.mockResolvedValue({ data: { leases: LEASES, totals: {} } })
    tenancy.stopOrgSandbox.mockResolvedValue({ data: { state: 'TERMINATED' } })
    confirmMock.mockResolvedValueOnce(false)
    const w = await render('sandboxes')
    await w.get('[data-test="sandbox-stop"]').trigger('click'); await flushPromises()
    expect(tenancy.stopOrgSandbox).not.toHaveBeenCalled()
    confirmMock.mockResolvedValueOnce(true)
    await w.get('[data-test="sandbox-stop"]').trigger('click'); await flushPromises()
    expect(tenancy.stopOrgSandbox).toHaveBeenCalledWith('test-team', 'lease_a')
    expect(tenancy.getOrgSandboxes).toHaveBeenCalledTimes(2)
  })

  it('a member the server refuses is told the list is for owners and admins, with no table', async () => {
    tenancy.getOrgSandboxes.mockRejectedValue({ response: { status: 403, data: { error: 'permission_denied' } } })
    const w = await render('sandboxes')
    expect(w.get('[data-test="sandboxes-refused"]').text()).toContain('owners and admins')
    expect(w.findAll('[data-test="sandbox-row"]')).toHaveLength(0)
  })
})

describe('Activity search', () => {
  it('searches the server over every page and starts again at page 1', async () => {
    vi.useFakeTimers()
    tenancy.getOrgActivity.mockResolvedValue({ data: { events: [
      { id: 'e1', created_at: '2026-12-15T10:00:00Z', username: 'sajid', workspace: 'w-uuid-1', workspace_name: 'Labs',
        action: 'org_sandbox_terminate', outcome: 'allowed' }], total: 1, total_pages: 1 } })
    const w = await render('activity')
    // The workspace is named, never shown as its id.
    expect(w.text()).toContain('Labs')
    expect(w.text()).not.toContain('w-uuid-1')
    expect(tenancy.getOrgActivity).toHaveBeenLastCalledWith('test-team', { days: 30, page: 1, page_size: 50 })
    await w.get('[data-test="table-search"]').setValue('reveal')
    vi.advanceTimersByTime(400); await flushPromises()
    expect(tenancy.getOrgActivity).toHaveBeenLastCalledWith('test-team', { days: 30, page: 1, page_size: 50, q: 'reveal' })
    // Export is offered on Activity, the tab it exports.
    expect(w.find('[data-test="activity-export"]').exists()).toBe(true)
  })
})

describe('no control that does nothing', () => {
  it('the tables have no dummy dropdowns or row buttons, and Export is only on Activity', async () => {
    tenancy.getOrgOverview.mockResolvedValue({ data: { workspaces: [{ id: 'w1', name: 'Labs', owner: 'o' }], metrics: {} } })
    let w = await render('workspaces')
    expect(w.findAll('.table-tools select')).toHaveLength(0)
    expect(w.find('[data-test="activity-export"]').exists()).toBe(false)
    w.unmount()
    tenancy.getOrgActivity.mockResolvedValue({ data: { events: [{ created_at: '2026-12-15T10:00:00Z', username: 'a', action: 'x', outcome: 'allowed' }], total: 1, total_pages: 1 } })
    w = await render('activity')
    expect(w.findAll('.table-tools select')).toHaveLength(0)
    expect(w.findAll('.data-table button.more')).toHaveLength(0)
  })

  it('Budgets & Finance shows the real month: spent, projection and the real limit, no fixed axes or dead tabs', async () => {
    api.getBudgetsSummary.mockResolvedValue({ data: {
      metrics: { current_spend: 6, monthly_limit: null },
      by_day: [{ date: '2026-12-01', cost: 2 }, { date: '2026-12-02', cost: 4 }],
    } })
    const w = await render('budgets-finance')
    expect(w.find('.finance-tabs').exists()).toBe(false)
    expect(w.get('[data-test="finance-spent"]').text()).toContain('$6.00')
    expect(w.get('[data-test="finance-budget"]').text()).toContain('No cap')
    const svg = w.get('[data-test="finance-trend"] svg').text()
    expect(svg).not.toMatch(/\$40K|Apr 21|May 16/)
    expect(svg).toContain('$4.00')
  })
})

describe('the removed tabs and the overview', () => {
  it('their old addresses redirect to the organization page, and the overview names no empty module', () => {
    const main = readFileSync(resolve(__dirname, '../main.js'), 'utf8')
    expect(main).toContain("{ path: 'organization/:gone(cloud-resources|procurement)', redirect: '/dashboard/organization' }")
    const overview = readFileSync(resolve(__dirname, './OrganizationPage.vue'), 'utf8')
    expect(overview).not.toMatch(/coming soon|cloud-resources|procurement/i)
  })
})
