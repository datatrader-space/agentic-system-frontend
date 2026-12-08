// @vitest-environment jsdom
// ADM-1399: the agent editor's Workflows step assigns published workflows the agent loads and runs like skills.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { reactive } from 'vue'

const api = vi.hoisted(() => ({ getWorkflowGraphs: vi.fn(), patch: vi.fn() }))
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }))
vi.mock('../../services/api', () => ({ default: api }))
vi.mock('@/composables/useNotify', () => ({ notify }))

import WorkflowsStep from './WorkflowsStep.vue'
const AGENT = '00000000-0000-4000-8000-000000000001'
const WORKFLOW_4 = '00000000-0000-4000-8000-000000000004'
const WORKFLOW_5 = '00000000-0000-4000-8000-000000000005'
const WORKFLOW_6 = '00000000-0000-4000-8000-000000000006'
const WORKFLOW_7 = '00000000-0000-4000-8000-000000000007'
const GONE_WORKFLOW = '00000000-0000-4000-8000-000000000099'

const stubs = { 'router-link': { template: '<a><slot/></a>' }, RouterLink: { template: '<a><slot/></a>' } }
const ROWS = [
  { id: WORKFLOW_4, name: 'Nightly report', description: 'Sends the report', status: 'published', published: true, is_active: true, my_role: 'owner' },
  { id: WORKFLOW_5, name: 'Half done', description: '', status: 'draft', published: false, is_active: true, my_role: 'owner' },
  { id: WORKFLOW_6, name: 'Only to look at', status: 'published', published: true, is_active: true, my_role: 'viewer' },
  { id: WORKFLOW_7, name: 'Shared to run', status: 'published', published: true, is_active: true, my_role: 'runner' },
]
const button = (w, name) => w.findAll('button').find(b => b.attributes('aria-label') === name)

beforeEach(() => {
  vi.clearAllMocks()
  api.getWorkflowGraphs.mockResolvedValue({ data: ROWS })
})

describe('Workflows step', () => {
  it('lists the workflows the person may run, and marks a draft and a shared one', async () => {
    const w = mount(WorkflowsStep, { props: { agent: reactive({ id: AGENT, workflows: [] }) }, global: { stubs } })
    await flushPromises()
    expect(w.text()).toContain('Nightly report')
    expect(w.text()).toContain('Shared to run')
    expect(w.text()).not.toContain('Only to look at')       // a viewer cannot run it
    expect(w.text()).toContain('draft')
    expect(w.text()).toContain('shared')
    expect(button(w, 'Assign Half done').attributes('disabled')).toBeDefined()   // publish it first
  })

  it('assigns with one PATCH and tells the editor what it saved', async () => {
    const saved = [{ id: WORKFLOW_4, name: 'Nightly report', published: true }]
    api.patch.mockResolvedValue({ data: { workflows: saved } })
    const agent = reactive({ id: AGENT, workflows: [], workflow_ids: [] })
    const w = mount(WorkflowsStep, { props: { agent }, global: { stubs } })
    await flushPromises()
    await button(w, 'Assign Nightly report').trigger('click')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledWith(`/agents/${AGENT}/`, { workflow_ids: [WORKFLOW_4] })
    expect(w.emitted('saved')).toEqual([[{ workflow_ids: [WORKFLOW_4], workflows: saved }]])
    expect(notify.success).toHaveBeenCalledWith('Assigned Nightly report')
  })

  it("says the server's reason when an assignment is refused", async () => {
    api.patch.mockRejectedValue({ response: { data: { workflow_ids: ['Publish "Nightly report" before assigning it.'] } } })
    const w = mount(WorkflowsStep, { props: { agent: reactive({ id: AGENT, workflows: [], workflow_ids: [] }) }, global: { stubs } })
    await flushPromises()
    await button(w, 'Assign Nightly report').trigger('click')
    await flushPromises()
    expect(notify.error).toHaveBeenCalledWith('Publish "Nightly report" before assigning it.')
  })

  it('keeps an assigned workflow that is no longer listed, so it can be removed', async () => {
    api.patch.mockResolvedValue({ data: { workflows: [] } })
    const agent = reactive({ id: AGENT, workflows: [{ id: GONE_WORKFLOW, name: 'Gone', published: true }] })
    const w = mount(WorkflowsStep, { props: { agent }, global: { stubs } })
    await flushPromises()
    await button(w, 'Remove Gone').trigger('click')
    await flushPromises()
    expect(api.patch).toHaveBeenCalledWith(`/agents/${AGENT}/`, { workflow_ids: [] })
  })

  it('shows a retry when the list cannot be loaded', async () => {
    api.getWorkflowGraphs.mockRejectedValue(new Error('offline'))
    const w = mount(WorkflowsStep, { props: { agent: reactive({ id: AGENT, workflows: [] }) }, global: { stubs } })
    await flushPromises()
    expect(w.text()).toContain('could not be loaded')
    expect(w.text()).toContain('Try again')
  })
})
