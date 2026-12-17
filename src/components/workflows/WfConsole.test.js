// @vitest-environment jsdom
// The console strip: an approval prompt only for a real decision; a run waiting on a sub-workflow links to it
// (ADM-1333, run_waiting). Runs are read as C5 cursor pages.
import { describe, it, expect, vi } from 'vitest'
import { ref, shallowRef, reactive } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'

vi.mock('@/services/api', () => ({ default: {} }))
vi.mock('@/components/studio/StudioJobList.vue', () => ({ default: { template: '<div />' } }))
const { default: WfConsole } = await import('./WfConsole.vue')
// Workflows, runs and people are named by their UUIDs (ADM-1452).
const GRAPH = '00000000-0000-4000-8000-000000000005'
const CHILD_GRAPH = '00000000-0000-4000-8000-000000000012'
const RUN = '00000000-0000-4000-8000-000000000041'
const OTHER_RUN = '00000000-0000-4000-8000-000000000002'
const LISTED_RUN = '00000000-0000-4000-8001-000000000001'
const SUB_RUN = '00000000-0000-4000-8000-000000000077'
const ANN = '00000000-0000-4000-8000-000000000007'
const BO = '00000000-0000-4000-8000-000000000009'
const OWNER = '00000000-0000-4000-8000-000000000001'

function makeRun({ status = 'waiting', states = {}, waitingOn = null } = {}) {
  return {
    live: shallowRef({ id: RUN, status }), viewed: shallowRef(null), viewingPast: ref(false), running: ref(true),
    nodeStates: ref(states), waitingOn: ref(waitingOn), log: ref([]), deciding: ref(false), shownRun: ref(null),
    decide: vi.fn(), openRun: vi.fn(), closeRun: vi.fn(),
  }
}
const doc = {
  nodes: ref([
    { id: 'ok', type: 'logic.approval', position: { x: 0, y: 0 }, data: { label: 'Manager OK', message: 'm' } },
    { id: 'child', type: 'action.subworkflow', position: { x: 0, y: 0 }, data: { graph_id: CHILD_GRAPH } },
    { id: 'img', type: 'media.generate', position: { x: 0, y: 0 }, data: { label: 'Poster', operation: 'image' } },
  ]),
  meta: reactive({ lastRun: null, owner: null }),
}
function mountConsole(run, api = {}, extra = {}) {
  return mount(WfConsole, {
    props: { run, doc, graphId: GRAPH, open: false, api, ...extra },
    global: { stubs: { Icon: true, AppSheet: true, RouterLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' } } },
  })
}

describe('WfConsole strip', () => {
  it('a run waiting on a sub-workflow shows the child run and a link, and no approval prompt', () => {
    const run = makeRun({ states: { child: { status: 'waiting' } }, waitingOn: { approval: false, subworkflow: true, subRunIds: [SUB_RUN], resumeAt: null } })
    const w = mountConsole(run)
    expect(w.text()).toContain(`Waiting for sub-workflow run #${SUB_RUN}`)
    expect(JSON.parse(w.find('a').attributes('data-to'))).toEqual({ name: 'dashboard-workflow-runs', query: { run: SUB_RUN } })
    expect(w.find('a').text()).toBe(`Open run #${SUB_RUN}`)
    expect(w.text()).not.toContain('Approve')
  })

  // ADM-1399 live test: a media step waiting on its price card left only "Run #N: waiting" in the strip.
  it('a Generate media step waiting on its card says so and opens the Timeline with the card', async () => {
    const run = makeRun({ states: { img: { status: 'waiting', output: { awaiting_media_job: true, job_id: 'j1' } } } })
    const w = mountConsole(run)
    expect(w.text()).toContain('Poster is waiting for your Generate')
    await w.findAll('button').find((b) => b.text().includes('Review the price')).trigger('click')
    expect(w.emitted('update:open')).toEqual([[true]])
    expect(w.text()).not.toContain('Approve')
  })

  const approvalWait = { approval: true, subworkflow: false, subRunIds: [], resumeAt: null }

  it('a waiting approval step gets Approve and Reject when the server says this person may decide (ADM-1339)', async () => {
    const run = makeRun({ states: { ok: { status: 'waiting', output: { can_decide: true, approvers: [] } } }, waitingOn: approvalWait })
    const w = mountConsole(run)
    expect(w.text()).toContain('Manager OK needs your approval')
    await w.findAll('button').find((b) => b.text() === 'Approve').trigger('click')
    expect(run.decide).toHaveBeenCalledWith('ok', 'approve')
  })

  it('anyone else is told who decides, with no Approve or Reject', () => {
    const output = { can_decide: false, approvers: [{ user_id: ANN, name: 'Ann', email: 'ann@x.test' }, { user_id: BO, name: '', email: 'bo@x.test' }] }
    const run = makeRun({ states: { ok: { status: 'waiting', output } }, waitingOn: approvalWait })
    const w = mountConsole(run)
    expect(w.text()).toContain('Manager OK: Waiting for Ann or bo@x.test to decide.')
    expect(w.findAll('button').some((b) => ['Approve', 'Reject'].includes(b.text()))).toBe(false)
  })

  it('no approvers: the owner decides, named when the server sent the owner', () => {
    doc.meta.owner = { id: OWNER, name: 'Olga Owner', email: 'o@x.test' }
    try {
      const run = makeRun({ states: { ok: { status: 'waiting', output: { can_decide: false, approvers: [] } } }, waitingOn: approvalWait })
      expect(mountConsole(run).text()).toContain('Waiting for the owner, Olga Owner, to decide.')
    } finally {
      doc.meta.owner = null
    }
  })

  it('no decision is offered before the server has said who may decide (no can_decide yet)', () => {
    const run = makeRun({ states: { ok: { status: 'waiting' } }, waitingOn: approvalWait })
    const w = mountConsole(run)
    expect(w.text()).not.toContain('Approve')
    expect(w.text()).toContain('Waiting for the owner to decide.')
  })

  it('no prompt when the run is not waiting on a decision', () => {
    const run = makeRun({ states: { ok: { status: 'waiting' } }, waitingOn: { approval: false, subworkflow: false, subRunIds: [], resumeAt: '2026-11-20T10:00:00Z' } })
    expect(mountConsole(run).text()).not.toContain('Approve')
  })

  it('shows the counts of the run on screen', () => {
    const run = makeRun({ status: 'running', states: { a: { status: 'succeeded' }, b: { status: 'failed' }, c: { status: 'running' } } })
    const counts = mountConsole(run).find('.wfb-console__counts').text()
    expect(counts).toContain('1 succeeded')
    expect(counts).toContain('1 failed')
  })
})

describe('WfConsole runs', () => {
  it('a failed run offers the re-run only to a person who may run (ADM-1339)', async () => {
    const failed = { id: RUN, status: 'failed', node_runs: [], timeline: [] }
    for (const [canRun, shown] of [[true, true], [false, false]]) {
      const run = makeRun({ status: 'failed' })
      run.running.value = false
      run.shownRun.value = failed
      const w = mountConsole(run, {}, { canRun })
      await w.setProps({ open: true })
      await w.findAll('[role="tab"]').find((t) => t.text() === 'Timeline').trigger('click')
      expect(w.findAll('button').some((b) => b.text() === 'Re-run the failed steps')).toBe(shown)
      w.unmount()
    }
  })

  // ADM-1399 live test: the try that only waited for Generate read "Succeeded, 3 min 53 s" next to the try that made it.
  it('a Generate media try that only waited for the card says so; the try that made the media says Succeeded', async () => {
    const run = makeRun({ status: 'success' })
    run.running.value = false
    run.shownRun.value = { id: RUN, status: 'success', node_runs: [], timeline: [
      { node_id: 'img', attempt: 1, status: 'succeeded', superseded: true, duration_ms: 233000, output: { awaiting_media_job: true, job_id: 'j1', decision: 'approve' } },
      { node_id: 'img', attempt: 2, status: 'succeeded', superseded: false, duration_ms: 134, output: { url: 'https://x/y.png' } },
    ] }
    const w = mountConsole(run)
    await w.setProps({ open: true })
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Timeline').trigger('click')
    const rows = w.findAll('.wfb-tl-row').map((r) => r.text())
    expect(rows[0]).toContain('Waited for your Generate')
    expect(rows[0]).not.toContain('Succeeded')
    expect(rows[1]).toContain('Succeeded, try 2')
  })

  // ADM-1520: a retry connection's loop (backend plan §4): each pass of the steps it runs again says "attempt N of M".
  it('says "attempt N of M" on each pass of a retry loop, from the reasons its superseded rows carry', async () => {
    const run = makeRun({ status: 'success' })
    run.running.value = false
    run.shownRun.value = { id: RUN, status: 'success', node_runs: [], timeline: [
      { node_id: 'dev', attempt: 1, status: 'succeeded', superseded: true, superseded_reason: 'retry from dev (1 of 2)' },
      { node_id: 'qa', attempt: 1, status: 'failed', superseded: true, superseded_reason: 'retry from dev (1 of 2)' },
      { node_id: 'dev', attempt: 2, status: 'succeeded', superseded: false },
      { node_id: 'qa', attempt: 2, status: 'succeeded', superseded: false },
    ] }
    const w = mountConsole(run)
    await w.setProps({ open: true })
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Timeline').trigger('click')
    expect(w.findAll('.wfb-tl-row').map((r) => r.find('.wfb-tl-row__retry').exists() ? r.get('.wfb-tl-row__retry').text() : ''))
      .toEqual(['attempt 1 of 3', 'attempt 1 of 3', 'attempt 2 of 3', 'attempt 2 of 3'])
  })

  // ADM-1413 live check: Run on a workflow the server refused (409) showed nothing: the strip still said "No runs yet".
  it("says the server's sentence on the strip when a start was refused", async () => {
    const run = makeRun({ status: 'success' })
    run.live.value = null
    run.running.value = false
    run.startError = shallowRef({ code: null, status: 409, errors: [], message: 'This workflow is a draft: publish it to start runs.' })
    const w = mountConsole(run)
    expect(w.get('.wfb-console__summary').text()).toBe('The run did not start: This workflow is a draft: publish it to start runs.')
    run.startError.value = null
    await w.vm.$nextTick()
    expect(w.get('.wfb-console__summary').text()).not.toContain('did not start')
  })

  // ADM-1413 live check: a Router ran once per item with attempt 1..4 (the engine numbers attempts across items); that
  // read "Succeeded, try 2 / 3 / 4" although nothing was retried. A try is counted per step AND per item.
  it('says "try N" only for a step retried within the same item, never for its next items', async () => {
    const run = makeRun({ status: 'success' })
    run.running.value = false
    run.shownRun.value = { id: OTHER_RUN, status: 'success', node_runs: [], timeline: [
      { node_id: 'route', attempt: 1, status: 'succeeded', iteration: 1, iteration_of: 'it' },
      { node_id: 'route', attempt: 2, status: 'succeeded', iteration: 2, iteration_of: 'it' },
      { node_id: 'route', attempt: 3, status: 'failed', iteration: 3, iteration_of: 'it' },
      { node_id: 'route', attempt: 4, status: 'succeeded', iteration: 3, iteration_of: 'it' },
      { node_id: 'route', attempt: 5, status: 'succeeded', iteration: 4, iteration_of: 'it' },
    ] }
    const w = mountConsole(run)
    await w.setProps({ open: true })
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Timeline').trigger('click')
    const rows = w.findAll('.wfb-tl-row').map((r) => r.text())
    expect(rows).toHaveLength(5)
    expect(rows.filter((r) => /try \d/.test(r))).toEqual([expect.stringContaining('Succeeded, try 2')])
    expect(rows[3]).toContain('Succeeded, try 2')
    expect(rows[1]).not.toContain('try')
    expect(rows[4]).not.toContain('try')
  })

  // ADM-1413 (plan §9.1): inside an Iterator each attempt names its item; the Timeline heads each item's rows.
  it('groups the attempts inside an Iterator under "Iteration n of total"', async () => {
    const run = makeRun({ status: 'success' })
    run.running.value = false
    const step = (node, i) => ({ node_id: node, attempt: 1, status: 'succeeded', iteration: i, iteration_of: 'loop' })
    run.shownRun.value = { id: RUN, status: 'success', node_runs: [
      { node_id: 'loop', status: 'succeeded', iteration: null, iteration_of: null, output: { total: 3, text: '3 items' } },
      { ...step('child', 3), iterations: 3 },
    ], timeline: [
      { node_id: 'loop', attempt: 1, status: 'succeeded', iteration: null, iteration_of: null },
      step('child', 1), step('img', 1), step('child', 2), { ...step('child', 2), attempt: 2 }, step('child', 3),
      { node_id: 'ok', attempt: 1, status: 'succeeded', iteration: null, iteration_of: null },
    ] }
    const w = mountConsole(run)
    await w.setProps({ open: true })
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Timeline').trigger('click')
    const items = w.findAll('.wfb-timeline > li')
    const kinds = items.map((li) => (li.classes('wfb-tl-group') ? li.find('.wfb-tl-group__text').text() : li.find('.wfb-tl-row__title').text()))
    expect(kinds).toEqual(['loop', 'Iteration 1 of 3', 'Sub-workflow', 'Poster', 'Iteration 2 of 3', 'Sub-workflow', 'Sub-workflow', 'Iteration 3 of 3', 'Sub-workflow', 'Manager OK'])
    expect(items[2].classes()).toContain('is-in-iteration')
    expect(items.at(-1).classes()).not.toContain('is-in-iteration')
  })

  it('a refused run list shows the server sentence', async () => {
    const api = {
      getWorkflowGraphRuns: vi.fn().mockRejectedValueOnce({ response: { status: 403, data: { error: 'Your role cannot see these runs.', code: 'forbidden_role' } } }),
      getWorkflowGraphMetrics: vi.fn().mockResolvedValue({ data: null }),
    }
    const w = mountConsole(makeRun({ status: 'success' }), api)
    await w.setProps({ open: true })
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Runs').trigger('click')
    await flushPromises()
    expect(w.find('[role="alert"]').text()).toContain('Your role cannot see these runs.')
  })

  it('reads cursor pages and refuses a plain list', async () => {
    const api = {
      getWorkflowGraphRuns: vi.fn().mockResolvedValueOnce({ data: [{ id: LISTED_RUN }] }),
      getWorkflowGraphMetrics: vi.fn().mockResolvedValue({ data: null }),
    }
    const run = makeRun({ status: 'success' })
    const w = mountConsole(run, api)
    await w.setProps({ open: true })
    await w.findAll('[role="tab"]').find((t) => t.text() === 'Runs').trigger('click')
    await flushPromises()
    expect(api.getWorkflowGraphRuns).toHaveBeenCalledWith(GRAPH, { limit: 50 })
    expect(w.find('[role="alert"]').text()).toContain('a shape this page does not read')
  })
})

// ADM-1517: a frame workflow is tested in the Run panel beside the canvas (WfRunPanel); the console has no Test tab.
describe('WfConsole has no Test tab', () => {
  it('offers Log, Runs and Timeline only, for any workflow', () => {
    const w = mountConsole(makeRun({ status: 'success' }), {}, { open: true })
    expect(w.findAll('[role="tab"]').map((t) => t.text())).toEqual(['Log', 'Runs', 'Timeline', 'Agent'])
  })
})
