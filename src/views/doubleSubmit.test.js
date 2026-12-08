// @vitest-environment jsdom
// Page-speed plan F-M13: a second click while the first request is in flight must not send a second one.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  get: vi.fn(),
  // WorkflowsList
  getWorkflowGraphs: vi.fn(), getWorkflowGraph: vi.fn(), createWorkflowGraph: vi.fn(), importWorkflowGraph: vi.fn(),
  // SchedulesPage
  getAgentPicker: vi.fn(), getLlmModels: vi.fn(), listSchedules: vi.fn(), runSchedule: vi.fn(),
}))
const router = vi.hoisted(() => ({ push: vi.fn(() => Promise.resolve()) }))
vi.mock('../services/api', () => ({ default: api, isAbortError: () => false }))
vi.mock('vue-router', () => ({ useRouter: () => router, useRoute: () => ({ params: { id: '00000000-0000-4000-8000-000000000007' }, query: {} }) }))
vi.mock('@/composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))
vi.mock('@/composables/useConfirm', () => ({ confirm: vi.fn() }))
vi.mock('@/composables/useGithubConnect', () => ({ connectGithubService: vi.fn() }))

// Imported once, before the tests: the page's first import is slow and must not count against a test's time.
import WorkflowsList from './WorkflowsList.vue'

const stubs = { Icon: true, PageLoader: true, RouterLink: true, 'router-link': true }

// A workflow is named by its UUID (ADM-1452).
const FLOW = '00000000-0000-4000-8000-000000000001'
const COPY = '00000000-0000-4000-8000-000000000002'

function deferred() {
  let resolve
  const p = new Promise((r) => { resolve = r })
  return { p, resolve }
}

beforeEach(() => { vi.clearAllMocks() })

describe('WorkflowsList', () => {
  it('Duplicate clicked twice creates ONE copy', async () => {
    api.getWorkflowGraphs.mockResolvedValue({ data: [{ id: FLOW, name: 'Flow' }] })
    const d = deferred()
    api.getWorkflowGraph.mockReturnValue(d.p)
    api.createWorkflowGraph.mockResolvedValue({ data: { id: COPY } })
    const w = mount(WorkflowsList, { global: { stubs } })
    await flushPromises()
    const dup = w.find('button[aria-label="Duplicate Flow"]')
    await dup.trigger('click')
    await dup.trigger('click')
    d.resolve({ data: { graph: {} } })
    await flushPromises()
    expect(api.getWorkflowGraph).toHaveBeenCalledTimes(1)
    expect(api.createWorkflowGraph).toHaveBeenCalledTimes(1)
  })

  it('Import is disabled while a create is in flight', async () => {
    api.getWorkflowGraphs.mockResolvedValue({ data: [{ id: FLOW, name: 'Flow' }] })
    const d = deferred()
    api.getWorkflowGraph.mockReturnValue(d.p)
    const w = mount(WorkflowsList, { global: { stubs } })
    await flushPromises()
    await w.find('button[aria-label="Duplicate Flow"]').trigger('click')
    const importBtn = w.findAll('button').find((b) => b.text().includes('Import'))
    expect(importBtn.attributes('disabled')).toBeDefined()
    d.resolve({ data: { graph: {} } })
    await flushPromises()
  })
})

describe('SchedulesPage', () => {
  const row = { id: 'as_1', name: 'Nightly', source: 'agent_tool', is_active: true }

  it('"Run now" clicked twice dispatches ONE run', async () => {
    const SchedulesPage = (await import('./SchedulesPage.vue')).default
    api.getAgentPicker.mockResolvedValue({ data: [] })
    api.getLlmModels.mockResolvedValue({ data: [] })
    api.listSchedules.mockResolvedValue({ data: [row] })
    const d = deferred()
    api.runSchedule.mockReturnValue(d.p)
    const w = mount(SchedulesPage, { global: { stubs } })
    await flushPromises()
    const run = w.find('button[title="Run now"]')
    await run.trigger('click')
    await run.trigger('click')
    expect(api.runSchedule).toHaveBeenCalledTimes(1)
    expect(w.find('button[title="Run now"]').attributes('disabled')).toBeDefined()
    d.resolve({ data: {} })
    await flushPromises()
    expect(w.find('button[title="Run now"]').attributes('disabled')).toBeUndefined()
  })

  it('a failed load shows an error with Retry, not "No schedules yet"', async () => {
    const SchedulesPage = (await import('./SchedulesPage.vue')).default
    api.getAgentPicker.mockResolvedValue({ data: [] })
    api.getLlmModels.mockResolvedValue({ data: [] })
    api.listSchedules.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ data: [row] })
    const w = mount(SchedulesPage, { global: { stubs } })
    await flushPromises()
    expect(w.text()).toContain("Couldn't load schedules")
    expect(w.text()).not.toContain('No schedules yet')
    await w.find('.load-error__retry').trigger('click')
    await flushPromises()
    expect(w.text()).toContain('Nightly')
  })
})
