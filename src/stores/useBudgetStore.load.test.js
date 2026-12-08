// The Budgets page used to load in three rounds (summary → budgets → approvals + events).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'

const api = vi.hoisted(() => ({
  getBudgetsSummary: vi.fn(), getBudgets: vi.fn(), getBudgetApprovals: vi.fn(), getBudgetEvents: vi.fn(),
}))
vi.mock('../services/api', () => ({ default: api }))

import { useBudgetStore } from './useBudgetStore'

const ORG = '00000000-0000-4000-8000-000000000042'
const OTHER_ORG = '00000000-0000-4000-8000-000000000007'
const BUDGET = '00000000-0000-4000-8000-000000000001'
const APPROVAL = '00000000-0000-4000-8000-000000000002'
const EVENT = '00000000-0000-4000-8000-000000000003'
const AGENT = '00000000-0000-4000-8000-000000000011'
const UNKNOWN_AGENT = '00000000-0000-4000-8000-000000000012'

const deferred = () => { let resolve; const p = new Promise((r) => { resolve = r }); return { p, resolve } }

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  api.getBudgets.mockResolvedValue({ data: [{ id: BUDGET }] })
  api.getBudgetApprovals.mockResolvedValue({ data: [{ id: APPROVAL }] })
  api.getBudgetEvents.mockResolvedValue({ data: [{ id: EVENT }] })
})

describe('useBudgetStore.load', () => {
  it('first load: approvals start with the summary; org-scoped reads follow the resolved org', async () => {
    const summary = deferred()
    api.getBudgetsSummary.mockReturnValue(summary.p)
    const store = useBudgetStore()
    const done = store.load()
    await Promise.resolve()
    expect(api.getBudgetApprovals).toHaveBeenCalledTimes(1)   // not waiting on the summary
    expect(api.getBudgets).not.toHaveBeenCalled()              // needs the org first
    summary.resolve({ data: { organization: { id: ORG } } })
    await done
    expect(api.getBudgets).toHaveBeenCalledWith(ORG)
    expect(api.getBudgetEvents).toHaveBeenCalledWith(ORG)
    expect(store.budgets).toEqual([{ id: BUDGET }])
    expect(store.approvals).toEqual([{ id: APPROVAL }])
    expect(store.events).toEqual([{ id: EVENT }])
    expect(store.loaded).toBe(true)
  })

  it('reload with a known org: everything in one round', async () => {
    const summary = deferred()
    api.getBudgetsSummary.mockReturnValue(summary.p)
    const store = useBudgetStore()
    store.selectedOrgId = ORG
    const done = store.load()
    await Promise.resolve()
    expect(api.getBudgets).toHaveBeenCalledWith(ORG)
    expect(api.getBudgetEvents).toHaveBeenCalledWith(ORG)
    expect(api.getBudgetApprovals).toHaveBeenCalled()
    summary.resolve({ data: { organization: { id: ORG } } })
    await done
    expect(api.getBudgets).toHaveBeenCalledTimes(1)
  })

  it('re-reads org-scoped data when the server resolved another org', async () => {
    api.getBudgetsSummary.mockResolvedValue({ data: { organization: { id: OTHER_ORG } } })
    const store = useBudgetStore()
    store.selectedOrgId = ORG
    await store.load()
    expect(api.getBudgets).toHaveBeenLastCalledWith(OTHER_ORG)
    expect(api.getBudgetEvents).toHaveBeenLastCalledWith(OTHER_ORG)
  })
})

describe('useBudgetStore.donuts', () => {
  it('names an agent by its budget, and an agent with no budget "Unnamed agent", never by its id', () => {
    const store = useBudgetStore()
    store.budgets = [{ id: BUDGET, scope_type: 'agent', scope_id: AGENT, name: 'Support bot' }]
    store.byAgent = { [AGENT]: { cost: 3 }, [UNKNOWN_AGENT]: { cost: 1 } }
    const names = store.donuts[0].items.map((i) => i.name)
    expect(names).toEqual(['Support bot', 'Unnamed agent'])
    expect(names.join(' ')).not.toContain(UNKNOWN_AGENT)
  })
})
