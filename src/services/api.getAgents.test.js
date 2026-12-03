// @vitest-environment jsdom
// getAgents() reads every page of the agent list AT ONCE (ADM-1442, 2026-12-03): page 1 gives the total, every other
// page is asked for together. Walking `next` one page after another made 320 agents four waits in a row on production.
import { describe, it, expect, beforeEach, vi } from 'vitest'

const h = vi.hoisted(() => ({ instance: null, get: null, resolvers: {} }))
vi.mock('axios', () => {
  h.get = vi.fn()
  h.instance = {
    get: h.get, post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
    defaults: { withCredentials: true },
  }
  return { default: { create: () => h.instance, defaults: {} } }
})

import api, { clearApiCache } from './api'

const page = (n, count, size = 100) => ({
  data: {
    count,
    next: n * size < count ? `/agents/?page=${n + 1}` : null,
    results: Array.from({ length: Math.min(size, count - (n - 1) * size) }, (_, i) => ({ id: (n - 1) * size + i + 1 })),
  },
})

beforeEach(() => { clearApiCache(); vi.clearAllMocks() })

describe('getAgents reads every page at once', () => {
  it('asks for pages 2..N together after page 1, and keeps them in order', async () => {
    const pending = {}
    h.get.mockImplementation((url, cfg) => {
      const n = cfg.params.page
      if (n === 1) return Promise.resolve(page(1, 320))
      return new Promise((resolve) => { pending[n] = () => resolve(page(n, 320)) })
    })
    const all = api.getAgents()
    await new Promise((r) => setTimeout(r, 0))
    await new Promise((r) => setTimeout(r, 0))
    // Pages 2, 3 and 4 are all in flight before any of them answered: not one after another.
    expect(Object.keys(pending).map(Number).sort()).toEqual([2, 3, 4])
    pending[4](); pending[2](); pending[3]()       // answers out of order
    const res = await all
    expect(res.data).toHaveLength(320)
    expect(res.data.map((a) => a.id)).toEqual(Array.from({ length: 320 }, (_, i) => i + 1))
    expect(h.get).toHaveBeenCalledTimes(4)
  })

  it('one page is one request', async () => {
    h.get.mockResolvedValue(page(1, 12))
    const res = await api.getAgents()
    expect(res.data).toHaveLength(12)
    expect(h.get).toHaveBeenCalledTimes(1)
  })

  it('never asks for more than 50 pages', async () => {
    h.get.mockImplementation((url, cfg) => Promise.resolve(page(cfg.params.page, 999999)))
    await api.getAgents()
    expect(h.get).toHaveBeenCalledTimes(50)
  })

  it('a server with no count is still read in full by following next', async () => {
    h.get.mockImplementation((url, cfg) => {
      const p = page(cfg.params.page, 250)
      delete p.data.count
      return Promise.resolve(p)
    })
    const res = await api.getAgents()
    expect(res.data).toHaveLength(250)
    expect(h.get).toHaveBeenCalledTimes(3)
  })
})
