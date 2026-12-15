// @vitest-environment jsdom
// The upload queue (ADM-1556): the active workspace's uploads only, the kinds asked for, an upload stopped by a refresh
// asks for its file again, and Cancel is confirmed before the parts are deleted.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { reactive } from 'vue'

const WS = '11111111-2222-4333-8444-000000000001'
const OTHER = '11111111-2222-4333-8444-000000000002'
const state = vi.hoisted(() => ({ queue: null, answer: true }))
vi.mock('@/services/activeWorkspace', () => ({ getActiveWorkspaceId: () => '11111111-2222-4333-8444-000000000001' }))
vi.mock('@/composables/useConfirm', () => ({ confirm: vi.fn(async () => state.answer) }))
vi.mock('@/services/libraryUploads', async (original) => {
  const real = await original()
  const { reactive: r } = await import('vue')
  state.queue = r({ items: [] })
  return {
    queue: state.queue, formatBytes: real.formatBytes, timeLeft: real.timeLeft,
    restore: vi.fn(async () => {}), attachFile: vi.fn(() => true), pause: vi.fn(), resume: vi.fn(), cancel: vi.fn(), remove: vi.fn(),
  }
})

import UploadQueue from './UploadQueue.vue'
import { attachFile, cancel, restore } from '@/services/libraryUploads'
import { confirm } from '@/composables/useConfirm'

function item(fields) {
  return reactive({ key: Math.random(), id: 'u', name: 'traffic.mp4', size: 2 * 1024 ** 3, kind: 'video', workspace: WS, state: 'uploading', sent: 1024 ** 3, error: '', rate: 0, ...fields })
}

beforeEach(() => { vi.clearAllMocks(); state.queue.items.splice(0); state.answer = true })

describe('UploadQueue', () => {
  it('lists the active workspace\'s uploads with their progress, and asks the server for unfinished ones', async () => {
    state.queue.items.push(item({}), item({ name: 'other-ws.mp4', workspace: OTHER }))
    const w = mount(UploadQueue)
    await flushPromises()
    expect(restore).toHaveBeenCalled()
    const rows = w.findAll('[data-test="upload-item"]')
    expect(rows).toHaveLength(1)
    expect(rows[0].text()).toContain('traffic.mp4')
    expect(rows[0].text()).toContain('1.0 GB of 2.0 GB')
    expect(rows[0].get('[role="progressbar"]').attributes('aria-valuenow')).toBe('50')
  })

  it('shows only the kinds asked for', async () => {
    state.queue.items.push(item({}), item({ name: 'scan.pdf', kind: 'document' }))
    const w = mount(UploadQueue, { props: { kinds: ['video'] } })
    expect(w.findAll('[data-test="upload-item"]').map((r) => r.find('.upq__name').text())).toEqual(['traffic.mp4'])
  })

  it('an upload stopped by a refresh asks for the same file again', async () => {
    const it0 = item({ state: 'needs_file', keep_until: '2026-12-22T00:00:00Z' })
    state.queue.items.push(it0)
    const w = mount(UploadQueue)
    expect(w.text()).toContain('Choose the same file to send the rest')
    const input = w.get('input[type="file"]')
    const f = new File(['x'], 'traffic.mp4')
    Object.defineProperty(input.element, 'files', { value: [f] })
    await input.trigger('change')
    expect(attachFile).toHaveBeenCalledWith(it0, f)
  })

  it('Cancel is confirmed first; not confirmed, the upload goes on', async () => {
    const it0 = item({})
    state.queue.items.push(it0)
    const w = mount(UploadQueue)
    state.answer = false
    await w.get('[aria-label="Cancel the upload of traffic.mp4"]').trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ danger: true }))
    expect(cancel).not.toHaveBeenCalled()
    state.answer = true
    await w.get('[aria-label="Cancel the upload of traffic.mp4"]').trigger('click')
    await flushPromises()
    expect(cancel).toHaveBeenCalledWith(it0)
  })
})
