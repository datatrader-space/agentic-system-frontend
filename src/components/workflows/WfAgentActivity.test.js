// @vitest-environment jsdom
// ADM-1588: the Console's Agent tab lists the run's agent turns and draws the open one on the chat's Work rail.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import WfAgentActivity from './WfAgentActivity.vue'

const TURN = { id: 'c0ffee00-0000-4000-8000-000000000001', node_id: 'develop', pass: 1, agent: 'Development', started_at: '2026-12-17T13:17:39Z', running: false, failed: false }
const STEPS = [
  { stepId: 'text-1', isText: true, text: 'I will read the app first.' },
  { stepId: 'call-1', tool: 'CODE_READ_FILE', title: 'Read', status: 'done', input: { path: 'src/app.tsx' }, output: 'export default App' },
  { stepId: 'answer', isText: true, text: 'Done: PR #8 opened.' },
]

function apiWith(handler) {
  return { getWorkflowRunAgentActivity: vi.fn(handler) }
}

afterEach(() => { vi.useRealTimers() })

describe('WfAgentActivity', () => {
  it('lists the turns and opens the newest one on the Work rail', async () => {
    const api = apiWith((runId, params = {}) => Promise.resolve({ data: params.turn ? { steps: STEPS, running: false } : { turns: [TURN] } }))
    const w = mount(WfAgentActivity, { props: { runId: 'run-1', status: 'success', titleOf: () => 'Development (Coding)', api } })
    await flushPromises()
    expect(api.getWorkflowRunAgentActivity).toHaveBeenCalledWith('run-1')
    expect(api.getWorkflowRunAgentActivity).toHaveBeenCalledWith('run-1', { turn: TURN.id })
    expect(w.text()).toContain('Development (Coding)')
    expect(w.find('[data-test="work-timeline"]').exists()).toBe(true)
    expect(w.text()).toContain('I will read the app first.')
    expect(w.text()).toContain('src/app.tsx')
  })

  it('says so when no agent step ran', async () => {
    const api = apiWith(() => Promise.resolve({ data: { turns: [] } }))
    const w = mount(WfAgentActivity, { props: { runId: 'run-1', status: 'success', api } })
    await flushPromises()
    expect(w.text()).toContain('No agent step has run in this run.')
  })

  it("shows the server's sentence when the read is refused", async () => {
    const api = apiWith(() => Promise.reject({ response: { status: 404, data: { error: 'This run has no such agent step.' } } }))
    const w = mount(WfAgentActivity, { props: { runId: 'run-1', status: 'success', api } })
    await flushPromises()
    expect(w.find('[role="alert"]').text()).toContain('This run has no such agent step.')
  })

  it('reads the turns again while the run moves, and stops when it ends', async () => {
    vi.useFakeTimers()
    const api = apiWith((runId, params = {}) => Promise.resolve({ data: params.turn ? { steps: [], running: true } : { turns: [{ ...TURN, running: true }] } }))
    const w = mount(WfAgentActivity, { props: { runId: 'run-1', status: 'running', api } })
    await flushPromises()
    const first = api.getWorkflowRunAgentActivity.mock.calls.length
    await vi.advanceTimersByTimeAsync(3100)
    expect(api.getWorkflowRunAgentActivity.mock.calls.length).toBeGreaterThan(first)
    await w.setProps({ status: 'success' })
    await flushPromises()
    const after = api.getWorkflowRunAgentActivity.mock.calls.length
    await vi.advanceTimersByTimeAsync(9000)
    expect(api.getWorkflowRunAgentActivity.mock.calls.length).toBe(after)
  })
})
