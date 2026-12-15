// @vitest-environment jsdom
// The Asset Library upload queue (ADM-1556, libraryUploads.js): a file goes up in parts straight to the bucket's links,
// only the parts the server does not have are sent, a part that fails is sent again with a fresh link, a refreshed page
// picks the same file again, and Cancel deletes the upload on the server.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'

const WS = '11111111-2222-4333-8444-000000000001'
vi.mock('./activeWorkspace', () => ({ getActiveWorkspaceId: () => '11111111-2222-4333-8444-000000000001' }))
const api = vi.hoisted(() => ({
  startLibraryUpload: vi.fn(),
  getLibraryUpload: vi.fn(),
  libraryUploadLinks: vi.fn(),
  completeLibraryUpload: vi.fn(),
  cancelLibraryUpload: vi.fn(),
  listLibraryUploads: vi.fn(),
}))
vi.mock('./api', () => ({ default: api }))

import { addFiles, attachFile, cancel, onUploaded, queue, restore } from './libraryUploads'

const UP = 'aaaaaaaa-bbbb-4ccc-8ddd-000000000001'
const ROW = { attachment_id: 'att-1', title: 'traffic.mp4', url: '/media/library/w/r/traffic.mp4', size_bytes: 40 }

// S3 as XMLHttpRequest sees it: `answer(xhr)` gives the status of each PUT.
const puts = []
let answer = () => 200
class FakeXHR {
  constructor() { this.upload = {} }
  open(method, url) { this.method = method; this.url = url }
  send(body) {
    puts.push({ url: this.url, size: body.size })
    queueMicrotask(() => {
      this.status = answer(this)
      if (this.status === 200) this.upload.onprogress?.({ loaded: body.size })
      this.onload()
    })
  }
  abort() { this.onabort?.() }
}

function videoFile() { return new File([new Uint8Array(40)], 'traffic.mp4', { type: 'video/mp4', lastModified: 1 }) }
function linksFor(_id, numbers) { return Promise.resolve({ data: { links: numbers.map((n) => ({ number: n, url: `https://bucket/part${n}?sig=${Math.random()}` })) } }) }

beforeEach(() => {
  vi.clearAllMocks()
  queue.items.splice(0)
  puts.length = 0
  answer = () => 200
  globalThis.XMLHttpRequest = FakeXHR
  api.startLibraryUpload.mockResolvedValue({ data: { id: UP, kind: 'video', parts: 3, part_bytes: 16 } })
  api.getLibraryUpload.mockResolvedValue({ data: { state: 'uploading', received: [], received_bytes: 0 } })
  api.libraryUploadLinks.mockImplementation(linksFor)
  api.completeLibraryUpload.mockResolvedValue({ data: { file: ROW } })
  api.cancelLibraryUpload.mockResolvedValue({ data: {} })
})
afterEach(() => { vi.useRealTimers() })

describe('libraryUploads', () => {
  it('sends only the parts the server does not have, then finishes the file into the Asset Library', async () => {
    api.getLibraryUpload.mockResolvedValue({ data: { state: 'uploading', received: [{ number: 1, size: 16 }], received_bytes: 16 } })
    const arrived = vi.fn()
    const stop = onUploaded(arrived)
    const [item] = await addFiles([videoFile()])
    await flushPromises()
    expect(api.startLibraryUpload).toHaveBeenCalledWith({ name: 'traffic.mp4', size: 40, mime_type: 'video/mp4', fingerprint: 'traffic.mp4|40|1' })
    expect(puts.map((p) => p.url.split('?')[0]).sort()).toEqual(['https://bucket/part2', 'https://bucket/part3'])
    expect(puts.map((p) => p.size).sort()).toEqual([16, 8])            // the last part is the rest of the file
    expect(api.completeLibraryUpload).toHaveBeenCalledWith(UP)
    expect(item).toMatchObject({ state: 'done', sent: 40, file_row: ROW, workspace: WS })
    expect(arrived).toHaveBeenCalledWith(item)
    stop()
  })

  it('a part the bucket refuses is sent again with a fresh link', async () => {
    vi.useFakeTimers()
    let first = true
    answer = (xhr) => (xhr.url.includes('part2') && first ? ((first = false), 503) : 200)
    const [item] = await addFiles([videoFile()])
    await vi.advanceTimersByTimeAsync(5000)
    expect(puts.filter((p) => p.url.includes('part2'))).toHaveLength(2)
    expect(api.libraryUploadLinks.mock.calls.some(([, numbers]) => numbers[0] === 2 && numbers.length === 1)).toBe(true)
    expect(item.state).toBe('done')
  })

  it('a refused link (403) pauses the upload with the reason, and nothing is finished', async () => {
    api.libraryUploadLinks.mockRejectedValue(Object.assign(new Error('x'), { response: { status: 403, data: { error: 'You may not upload here.' } } }))
    const [item] = await addFiles([videoFile()])
    await flushPromises()
    expect(item).toMatchObject({ state: 'paused', error: 'You may not upload here.' })
    expect(api.completeLibraryUpload).not.toHaveBeenCalled()
  })

  it('a file the server refuses as not what it claims to be fails with the reason', async () => {
    api.completeLibraryUpload.mockRejectedValue(Object.assign(new Error('x'), { response: { status: 422, data: { error: 'This is not a video.', code: 'refused' } } }))
    const [item] = await addFiles([videoFile()])
    await flushPromises()
    expect(item).toMatchObject({ state: 'failed', error: 'This is not a video.' })
  })

  it('after a refresh an unfinished upload waits for the same file, and refuses another', async () => {
    api.listLibraryUploads.mockResolvedValue({ data: { uploads: [{ id: UP, name: 'traffic.mp4', size_bytes: 40, kind: 'video', parts: 3, part_bytes: 16, keep_until: '2026-12-22T00:00:00Z' }] } })
    api.getLibraryUpload.mockResolvedValue({ data: { state: 'uploading', received: [{ number: 1, size: 16 }, { number: 2, size: 16 }], received_bytes: 32 } })
    await restore()
    await flushPromises()
    const [item] = queue.items
    expect(item).toMatchObject({ id: UP, state: 'needs_file', sent: 32, workspace: WS })
    expect(attachFile(item, new File([new Uint8Array(41)], 'traffic.mp4'))).toBe(false)
    expect(item.error).toContain('Choose the same file: traffic.mp4')
    expect(puts).toHaveLength(0)
    expect(attachFile(item, videoFile())).toBe(true)
    await flushPromises()
    expect(puts.map((p) => p.url.split('?')[0])).toEqual(['https://bucket/part3'])
    expect(item.state).toBe('done')
  })

  it('Cancel deletes the upload on the server and takes it off the list', async () => {
    api.startLibraryUpload.mockResolvedValue({ data: { id: UP, kind: 'video', parts: 3, part_bytes: 16 } })
    answer = () => 200
    api.getLibraryUpload.mockReturnValue(new Promise(() => {}))   // still opening when Cancel is pressed
    const [item] = await addFiles([videoFile()])
    await cancel(item)
    expect(api.cancelLibraryUpload).toHaveBeenCalledWith(UP)
    expect(queue.items).not.toContain(item)
    expect(item.state).toBe('cancelled')
  })
})
