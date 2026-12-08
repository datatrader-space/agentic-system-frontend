// @vitest-environment jsdom
// A machine's bridge token is shown once (2026-12-08): right after the sandbox is made or regenerated the modal has it
// (those answers carry it) and offers Copy; on any later visit the server sends only `token_hint`, so the modal shows
// that hint, no Copy, the setup commands say <TOKEN>, and Regenerate is the way to get a new one.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('../../services/api', () => ({ default: api }))
vi.mock('@/composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn() } }))
const confirmMock = vi.hoisted(() => vi.fn(() => Promise.resolve(true)))
vi.mock('@/composables/useConfirm', () => ({ confirm: confirmMock }))

import WorkspaceManageModal from './WorkspaceManageModal.vue'

const TOKEN = 'dt_ws_test_0123456789abcdefWXYZ'

beforeEach(() => {
  api.get.mockReset()
  api.post.mockReset()
  // Every read the modal makes; the detail read carries only the hint, as the server now answers.
  api.get.mockImplementation((url) => {
    if (url.endsWith('/agents/')) return Promise.resolve({ data: { assignments: [], agents: [] } })
    if (url.includes('/activity/')) return Promise.resolve({ data: { activity: [] } })
    if (url.endsWith('/bridges/')) return Promise.resolve({ data: { bridges: [] } })
    return Promise.resolve({ data: { id: 'w1', name: 'laptop', token_hint: 'WXYZ', status: 'disconnected' } })
  })
})

const mountWith = async (workspace) => {
  const w = mount(WorkspaceManageModal, { props: { workspace }, attachTo: document.body })
  await flushPromises()
  return w
}

describe('the bridge token in the sandbox settings', () => {
  it('right after making the sandbox: the token can be copied once, and the commands carry it', async () => {
    const w = await mountWith({ id: 'w1', name: 'laptop', token: TOKEN, status: 'disconnected' })
    expect(w.get('[data-test="ws-token-note"]').text()).toContain('shown only this once')
    expect(w.find('[data-test="ws-token-copy"]').exists()).toBe(true)
    expect(w.html()).toContain(`--token ${TOKEN}`)
    w.unmount()
  })

  it('on a later visit: only the hint, no Copy, the commands say <TOKEN>, Regenerate is offered', async () => {
    const w = await mountWith({ id: 'w1', name: 'laptop', token_hint: 'WXYZ', status: 'disconnected' })
    expect(w.get('[data-test="ws-token"]').text()).toBe('dt_ws_••••••••WXYZ')
    expect(w.find('[data-test="ws-token-copy"]').exists()).toBe(false)
    expect(w.html()).not.toContain(TOKEN)
    expect(w.html()).toContain('--token &lt;TOKEN&gt;')
    expect(w.get('[data-test="ws-token-note"]').text()).toContain('press Regenerate')
    w.unmount()
  })

  it('Regenerate shows the new token once', async () => {
    api.post.mockResolvedValueOnce({ data: { token: TOKEN } })
    const w = await mountWith({ id: 'w1', name: 'laptop', token_hint: 'abcd', status: 'disconnected' })
    await w.findAll('button').find((b) => b.text() === 'Regenerate').trigger('click')
    await flushPromises()
    expect(api.post).toHaveBeenCalledWith('/workspaces/w1/regenerate-token/')
    expect(w.get('[data-test="ws-token"]').text()).toBe(TOKEN)
    expect(w.find('[data-test="ws-token-copy"]').exists()).toBe(true)
    w.unmount()
  })
})
