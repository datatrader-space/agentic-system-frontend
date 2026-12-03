// @vitest-environment jsdom
// ADM-1454: a 403 {code: csrf_failed} fetches the CSRF cookie from /auth/check and sends the request again ONCE.
import { describe, it, expect, beforeEach, vi } from 'vitest'

const h = vi.hoisted(() => ({ instance: null, rawGet: null, request: null, onError: null }))

vi.mock('axios', () => {
  h.rawGet = vi.fn(() => Promise.resolve({ data: { authenticated: false } }))
  h.request = vi.fn(() => Promise.resolve({ data: { success: true } }))
  h.instance = {
    get: h.rawGet,
    request: h.request,
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
    patch: vi.fn(() => Promise.resolve({ data: {} })),
    delete: vi.fn(() => Promise.resolve({ data: {} })),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn((_ok, err) => { h.onError = err }) } },
    defaults: { withCredentials: true },
  }
  return { default: { create: () => h.instance, defaults: {} } }
})

import { clearApiCache } from './api'

const refusal = (config) => ({ config, response: { status: 403, data: { code: 'csrf_failed', error: 'Your browser\'s security check failed. Refresh the page and try again.' } } })

beforeEach(() => { clearApiCache(); h.rawGet.mockClear(); h.request.mockClear(); vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('CSRF refusal retry', () => {
  it('fetches the token from /auth/check and sends the request again once', async () => {
    const config = { method: 'post', url: '/auth/login', data: '{"username":"a"}' }
    const res = await h.onError(refusal(config))
    expect(h.rawGet).toHaveBeenCalledTimes(1)
    expect(h.rawGet.mock.calls[0][0]).toBe('/auth/check')
    expect(h.request).toHaveBeenCalledWith(expect.objectContaining({ url: '/auth/login', _csrfRetried: true }))
    expect(res.data.success).toBe(true)
  })
  it('does not retry a second time: the refusal reaches the caller', async () => {
    const config = { method: 'post', url: '/auth/login', _csrfRetried: true }
    await expect(h.onError(refusal(config))).rejects.toMatchObject({ response: { status: 403 } })
    expect(h.request).not.toHaveBeenCalled()
  })
  it('leaves any other 403 alone', async () => {
    const err = { config: { method: 'post', url: '/x' }, response: { status: 403, data: { error: 'workspace_access_denied' } } }
    await expect(h.onError(err)).rejects.toBe(err)
    expect(h.rawGet).not.toHaveBeenCalled()
    expect(h.request).not.toHaveBeenCalled()
  })
})
