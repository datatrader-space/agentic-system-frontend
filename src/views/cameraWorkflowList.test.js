// @vitest-environment jsdom
// ADM-1106 phase 6: "Build a workflow" on a camera's page opens the builder with that camera's event trigger already on
// a new workflow's canvas (utils/cameraWorkflow.js); an ordinary visit still just lists the workflows.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({ getWorkflowGraphs: vi.fn(), createWorkflowGraph: vi.fn() }))
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }))
const router = vi.hoisted(() => ({ push: vi.fn(() => Promise.resolve()) }))
const route = vi.hoisted(() => ({ params: {}, query: {} }))
vi.mock('../services/api', () => ({ default: api, isAbortError: () => false }))
vi.mock('vue-router', () => ({ useRouter: () => router, useRoute: () => route }))
vi.mock('@/composables/useNotify', () => ({ notify }))
vi.mock('@/composables/useConfirm', () => ({ confirm: vi.fn() }))

import WorkflowsList from './WorkflowsList.vue'

// The camera, its workspace and the new workflow are named by their UUIDs (ADM-1452).
const CAMERA = '00000000-0000-4000-8000-000000000012'
const WORKSPACE = '00000000-0000-4000-8000-000000000007'
const OTHER_WORKSPACE = '00000000-0000-4000-8000-000000000009'
const WORKFLOW = '00000000-0000-4000-8000-000000000041'

const stubs = { Icon: true, PageLoader: true, RouterLink: true, 'router-link': true }

beforeEach(() => {
  vi.clearAllMocks()
  api.getWorkflowGraphs.mockResolvedValue({ data: [] })
  api.createWorkflowGraph.mockResolvedValue({ data: { id: WORKFLOW } })
})

describe('WorkflowsList from a camera', () => {
  it("creates the workflow in the camera's workspace with the camera event trigger and opens it", async () => {
    route.query = { trigger: 'training.stream_event', source: CAMERA, camera: 'Gate camera', rule: '3', workspace: WORKSPACE }
    mount(WorkflowsList, { global: { stubs } })
    await flushPromises()
    expect(api.createWorkflowGraph).toHaveBeenCalledTimes(1)
    const body = api.createWorkflowGraph.mock.calls[0][0]
    expect(body.name).toBe('Gate camera events')
    expect(body.workspace).toBe(WORKSPACE)
    // An old link's rule is ignored: rules are gone (ADM-1448); the trigger listens for an event name instead.
    expect(body.graph.nodes.map((n) => [n.type, n.data])).toEqual([['trigger.training.stream_event', { source: CAMERA, source_name: 'Gate camera', event_name: '' }]])
    expect(router.push).toHaveBeenCalledWith(`/dashboard/workflow-builder/${WORKFLOW}`)
  })

  it("a person who cannot use the camera's workspace is told so plainly, and nothing is opened", async () => {
    const refusal = 'You cannot use that workspace, so the workflow was not made there or anywhere else.'
    api.createWorkflowGraph.mockRejectedValue({ response: { status: 403, data: { error: refusal, code: 'workspace_not_allowed' } } })
    route.query = { trigger: 'training.stream_event', source: CAMERA, camera: 'Gate', workspace: OTHER_WORKSPACE }
    mount(WorkflowsList, { global: { stubs } })
    await flushPromises()
    expect(api.createWorkflowGraph).toHaveBeenCalledTimes(1)
    expect(notify.error).toHaveBeenCalledWith(refusal)
    expect(router.push).not.toHaveBeenCalled()
    expect(api.getWorkflowGraphs).toHaveBeenCalledTimes(1)              // the list is shown instead
  })

  it("a link that does not name the camera's workspace makes nothing", async () => {
    route.query = { trigger: 'training.stream_event', source: CAMERA, camera: 'Gate' }
    mount(WorkflowsList, { global: { stubs } })
    await flushPromises()
    expect(api.createWorkflowGraph).not.toHaveBeenCalled()
    expect(notify.error.mock.calls[0][0]).toContain('does not say which workspace the camera is in')
    expect(api.getWorkflowGraphs).toHaveBeenCalledTimes(1)
  })

  it('a link made before ADM-1452 names the camera by a number: nothing is made, the list is shown', async () => {
    route.query = { trigger: 'training.stream_event', source: '12', camera: 'Gate', workspace: '7' }
    mount(WorkflowsList, { global: { stubs } })
    await flushPromises()
    expect(api.createWorkflowGraph).not.toHaveBeenCalled()
    expect(api.getWorkflowGraphs).toHaveBeenCalledTimes(1)
  })

  it('a camera named by its UUID in a workspace named by a number makes nothing and says the workspace is missing', async () => {
    route.query = { trigger: 'training.stream_event', source: CAMERA, camera: 'Gate', workspace: '7' }
    mount(WorkflowsList, { global: { stubs } })
    await flushPromises()
    expect(api.createWorkflowGraph).not.toHaveBeenCalled()
    expect(notify.error.mock.calls[0][0]).toContain('does not say which workspace the camera is in')
  })

  it('an ordinary visit creates nothing', async () => {
    route.query = {}
    mount(WorkflowsList, { global: { stubs } })
    await flushPromises()
    expect(api.createWorkflowGraph).not.toHaveBeenCalled()
    expect(api.getWorkflowGraphs).toHaveBeenCalledTimes(1)
  })
})
