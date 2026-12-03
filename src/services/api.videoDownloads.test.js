// @vitest-environment jsdom
// "Download as a web page" (ADM-1252, P8) asks for a zip, so a refusal arrives as a Blob too. It is read back as the
// server's JSON ({error: {code, message, field}}): the page then says the server's words, never "[object Blob]".
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ instance: null, rawPost: null }))
vi.mock('axios', () => {
  h.rawPost = vi.fn()
  h.instance = {
    get: vi.fn(() => Promise.resolve({ data: {} })), post: h.rawPost, put: vi.fn(), patch: vi.fn(), delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } }, defaults: { withCredentials: true },
  }
  return { default: { create: () => h.instance, defaults: {} } }
})
import api, { clearApiCache } from './api'

beforeEach(() => { clearApiCache(); h.rawPost.mockReset() })

describe('downloadWebPage', () => {
  it('asks for the zip as a Blob and hands it back', async () => {
    const zip = new Blob(['PK'], { type: 'application/zip' })
    h.rawPost.mockResolvedValue({ data: zip })
    const { data } = await api.downloadWebPage({ video_id: 'v1', project_id: 'p1' })
    expect(data).toBe(zip)
    expect(h.rawPost.mock.calls[0][0]).toBe('/video/webpage/')
    expect(h.rawPost.mock.calls[0][2]).toMatchObject({ responseType: 'blob' })
  })

  it("reads a refusal's Blob back as the server's JSON error", async () => {
    const body = new Blob([JSON.stringify({ error: { code: 'not_found', message: 'That video is not in your library.', field: 'video_id' } })], { type: 'application/json' })
    h.rawPost.mockRejectedValue({ response: { status: 404, data: body } })
    const err = await api.downloadWebPage({ video_id: 'v1' }).catch(e => e)
    expect(err.response.data.error).toEqual({ code: 'not_found', message: 'That video is not in your library.', field: 'video_id' })
  })
})
