// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises, DOMWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'
const confirmAsk = vi.hoisted(() => vi.fn())
const api = vi.hoisted(() => ({ getBudgetTargets: vi.fn() }))
vi.mock('../services/api', () => ({ default: api }))
vi.mock('../composables/useNotify', () => ({ useNotify: () => ({ success: vi.fn(), error: vi.fn() }) }))
vi.mock('../composables/useConfirm', () => ({ useConfirm: () => confirmAsk }))
import BudgetsPage from './BudgetsPage.vue'
import { useBudgetStore } from '../stores/useBudgetStore'
const ORG = '00000000-0000-4000-8000-000000000007'
const BUDGET = '00000000-0000-4000-8000-000000000001'
const OTHER_BUDGET = '00000000-0000-4000-8000-000000000002'
const APPROVAL = '00000000-0000-4000-8000-000000000004'
const WORKSPACE = '00000000-0000-4000-8000-000000000012'
let wrapper
const RouterLink = { props: ['to'], template: '<a :href="to"><slot /></a>' }
async function render(canManage, provide = {}) {
  const pinia = createPinia(); setActivePinia(pinia)
  const store = useBudgetStore()
  store.$patch({ loaded: true, canManage, hasBudget: true, organization: { id: ORG, name: 'Synthetic team' }, selectedOrgId: ORG,
    scopes: [{ budget_id: BUDGET, scope_type: 'org', name: 'Team budget', monthly_limit_usd: 100, daily_limit_usd: 20, percent: 10, remaining: 90 }],
    budgets: [{ id: BUDGET, scope_type: 'org', name: 'Team budget' }],
    approvals: [{ id: APPROVAL, scope_type: 'org', rule_type: 'monthly_cap', current_spend: 10, projected_spend: 12, limit_value: 100, requested_amount: 2 }],
  })
  for (const action of ['load', 'saveBudget', 'removeBudget', 'decideApproval']) vi.spyOn(store, action).mockResolvedValue(undefined)
  wrapper = mount(BudgetsPage, { props: { compact: true }, attachTo: document.body, global: { plugins: [pinia], provide, stubs: { Icon: { template: '<span />' }, RouterLink } } })
  await flushPromises()
  return { w: wrapper, store }
}
const tab = (w, label) => w.findAll('nav[aria-label="Budget sections"] button').find(button => button.text().includes(label))
afterEach(() => { wrapper?.unmount(); document.body.innerHTML = ''; vi.clearAllMocks() })
describe('compact budgets', () => {
  // ADM-1418 (owner 2026-12-08): a plain member is refused the org's budgets (403 budget_access_denied).
  it("a member refused by the server is told why, pointed to Billing, and shown none of the org's figures", async () => {
    const { w, store } = await render(false)
    store.$patch({ error: 'budget_access_denied' })
    await flushPromises()
    expect(w.get('[data-test="budget-denied"]').text()).toContain('owners, admins and billing members')
    expect(w.get('[data-test="budget-denied"] a').attributes('href')).toBe('/dashboard/billing')
    expect(w.find('.budget-table').exists()).toBe(false)
    expect(w.find('.metric-grid').exists()).toBe(false)
    store.$patch({ error: '' })
    await flushPromises()
    expect(w.find('[data-test="budget-denied"]').exists()).toBe(false)
    expect(w.find('.budget-table').exists()).toBe(true)
  })

  it('keeps limits, rules, approvals, activity, presets and export reachable without writes on open', async () => {
    const { w, store } = await render(false)
    expect(w.find('.budget-table').exists()).toBe(true)
    expect(w.find('.chart-grid').exists()).toBe(false)
    expect(w.get('button[aria-label="Edit budget for Team budget"]').attributes('disabled')).toBeDefined()
    await tab(w, 'Approvals').trigger('click')
    expect(w.find('.budget-table').exists()).toBe(false)
    expect(w.get('.approve-actions .approve').attributes('disabled')).toBeDefined()
    await tab(w, 'Activity').trigger('click')
    expect(w.find('.events-panel').exists()).toBe(true)
    await tab(w, 'Presets').trigger('click')
    expect(w.find('.presets').exists()).toBe(true)
    expect(w.findAll('.presets button').every(button => button.attributes('disabled') !== undefined)).toBe(true)
    expect(store.saveBudget).not.toHaveBeenCalled()
    expect(store.decideApproval).not.toHaveBeenCalled()
  })

  it('keeps destructive confirmation before removing limits', async () => {
    const { w, store } = await render(true)
    confirmAsk.mockResolvedValueOnce(false)
    await w.get('button[aria-label="Delete budget for Team budget"]').trigger('click')
    await flushPromises()
    expect(confirmAsk).toHaveBeenCalledWith(expect.objectContaining({ danger: true }))
    expect(store.removeBudget).not.toHaveBeenCalled()
    confirmAsk.mockResolvedValueOnce(true)
    await w.get('button[aria-label="Delete budget for Team budget"]').trigger('click')
    await flushPromises()
    expect(store.removeBudget).toHaveBeenCalledWith(BUDGET)
  })

  it('keeps the editor in the settings dialog host and uses the selected organization for scope targets', async () => {
    const host = document.createElement('div'); document.body.append(host)
    const active = vi.fn()
    api.getBudgetTargets.mockResolvedValue({ data: { targets: [{ id: WORKSPACE, label: 'Synthetic workspace' }] } })
    const { w, store } = await render(true, { settingsDialogHost: ref(host), settingsOverlayActive: active })
    await w.get('.head-actions .primary').trigger('click')
    await flushPromises()
    const editor = new DOMWrapper(host.querySelector('[data-settings-owned-dialog]'))
    expect(editor.exists()).toBe(true)
    expect(active).toHaveBeenCalledWith(true)
    await editor.get('select').setValue('workspace')
    await flushPromises()
    expect(api.getBudgetTargets).toHaveBeenCalledWith(ORG, 'workspace')
    expect(editor.text()).toContain('Organization caps')
    expect(store.saveBudget).not.toHaveBeenCalled()
    await editor.get('.bm-x').trigger('click')
    await flushPromises()
    expect(active).toHaveBeenLastCalledWith(false)
  })

  it('a new rule names the budget picked by its UUID string, never a number (ADM-1452)', async () => {
    const { w, store } = await render(true)
    vi.spyOn(store, 'saveRule').mockResolvedValue(undefined)
    store.budgets = [{ id: BUDGET, scope_type: 'org', name: 'Team budget' }, { id: OTHER_BUDGET, scope_type: 'org', name: 'Second budget' }]
    await flushPromises()
    await w.findAll('button').find(b => b.text().includes('Add rule')).trigger('click')
    await flushPromises()
    const modal = new DOMWrapper(document.querySelector('.bm-modal'))
    await modal.get('select').setValue(OTHER_BUDGET)
    await modal.findAll('button').find(b => b.text().includes('Create rule')).trigger('click')
    await flushPromises()
    expect(store.saveRule).toHaveBeenCalledWith(expect.objectContaining({ budget: OTHER_BUDGET }))
  })

  // A budget with only a daily limit: the summary's Remaining / percent are monthly and it carries no spend for today,
  // so the row says it is capped daily ("Daily cap"), never "No cap", and shows no made-up figure.
  it('a daily-only budget reads "Daily cap", not "No cap", and shows no guessed remaining', async () => {
    const { w, store } = await render(false)
    store.$patch({ scopes: [
      { budget_id: BUDGET, scope_type: 'org', name: 'Team budget', monthly_limit_usd: 100, daily_limit_usd: 20, percent: 10, remaining: 90 },
      { budget_id: OTHER_BUDGET, scope_type: 'workflow', name: 'Automius task lane - daily', monthly_limit_usd: null,
        daily_limit_usd: 20, spent: 7.6, remaining: null, percent: null, over_limit: false, tracked: true },
    ] })
    await flushPromises()
    const rows = w.findAll('.budget-table tbody tr')
    const daily = rows.find((r) => r.text().includes('Automius task lane - daily'))
    expect(daily.get('[data-label="Status"]').text()).toBe('Daily cap')
    expect(daily.get('[data-label="Daily Budget"]').text()).toBe('$20.00')
    expect(daily.get('[data-label="Remaining"]').text()).toBe('—')
    expect(daily.text()).not.toContain('No cap')
    const monthly = rows.find((r) => r.text().includes('Team budget'))
    expect(monthly.get('[data-label="Status"]').text()).toBe('On track')
    expect(monthly.get('[data-label="Remaining"]').text()).toContain('$90.00')
  })

  // With the server's today figures (ADM-1548) a daily-only budget shows what is left today and its status for today.
  it('a daily-only budget shows "$X left today" and is judged on today', async () => {
    const { w, store } = await render(false)
    store.$patch({ scopes: [
      { budget_id: OTHER_BUDGET, scope_type: 'workflow', name: 'Automius task lane - daily', monthly_limit_usd: null,
        daily_limit_usd: 20, spent: 30, remaining: null, percent: null, over_limit: false, tracked: true,
        spent_today: 17, remaining_today: 3, percent_today: 85, over_daily_limit: false },
      { budget_id: BUDGET, scope_type: 'org', name: 'Over today', monthly_limit_usd: null,
        daily_limit_usd: 10, spent: 12, remaining: null, percent: null, over_limit: false, tracked: true,
        spent_today: 12, remaining_today: -2, percent_today: 120, over_daily_limit: true },
    ] })
    await flushPromises()
    const rows = w.findAll('.budget-table tbody tr')
    const lane = rows.find((r) => r.text().includes('Automius task lane - daily'))
    expect(lane.get('[data-label="Remaining"]').text()).toContain('$3.00 left today')
    expect(lane.get('[data-label="Status"]').text()).toBe('At risk')
    const over = rows.find((r) => r.text().includes('Over today'))
    expect(over.get('[data-label="Remaining"]').text()).toContain('$0.00 left today')
    expect(over.get('[data-label="Status"]').text()).toBe('Over today')
  })
})
