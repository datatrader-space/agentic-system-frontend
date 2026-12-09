// @vitest-environment jsdom
// The Workflow Builder's import (ADM-1487) as it leaves the browser. Live on 2026-12-09 an exported workflow file was
// sent as application/json (the instance's default), axios turned the FormData into JSON, and the server read no file:
// "Choose a file or paste the workflow JSON."
import { describe, it, expect, beforeEach, vi } from 'vitest'

const h = vi.hoisted(() => ({ instance: null, rawPost: null }))

vi.mock('axios', () => {
  h.rawPost = vi.fn(() => Promise.resolve({ data: {} }))
  h.instance = {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: h.rawPost,
    put: vi.fn(), patch: vi.fn(), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
    defaults: { withCredentials: true },
  }
  return { default: { create: () => h.instance, defaults: {} } }
})

import api, { clearApiCache } from './api'

beforeEach(() => {
  clearApiCache()
  h.rawPost.mockReset()
  h.rawPost.mockResolvedValue({ data: {} })
})

describe('importWorkflowGraph', () => {
  it('sends an uploaded or pasted file as multipart, with the file in it', async () => {
    const fd = new FormData()
    fd.append('file', new File(['{"format":"workflow-graph/v1"}'], 'flow.workflow.json'), 'flow.workflow.json')
    fd.append('format', 'aadml')
    await api.importWorkflowGraph(fd)
    const [url, form, config] = h.rawPost.mock.calls[0]
    expect(url).toBe('/workflow-graphs/import/')
    expect(form).toBe(fd)
    expect(form.get('file')).toBeInstanceOf(File)
    expect(config.headers['Content-Type']).toBe('multipart/form-data')
  })

  it('keeps an object (Copy, older callers) as JSON', async () => {
    await api.importWorkflowGraph({ graph: { nodes: [], edges: [] }, name: 'Copy' })
    const call = h.rawPost.mock.calls[0]
    expect(call[0]).toBe('/workflow-graphs/import/')
    expect(call[1]).toEqual({ graph: { nodes: [], edges: [] }, name: 'Copy' })
    expect(call[2]).toBeUndefined()
  })
})
