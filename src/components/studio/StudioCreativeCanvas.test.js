// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }))
import api from '../../services/api'
import StudioCreativeCanvas from './StudioCreativeCanvas.vue'
import canvasSource from './StudioCreativeCanvas.vue?raw'
import { useVideoStore } from '../../stores/useVideoStore'
const stubs = { MediaViewer: { name: 'MediaViewer', props: ['items', 'index'], emits: ['close'], template: '<div data-test="viewer" />' } }
beforeEach(() => { vi.clearAllMocks(); setActivePinia(createPinia()) })
describe('Creative canvas', () => {
  it('shows the person’s own newest result and opens it in the app viewer, never a native dialog', async () => {
    api.get.mockResolvedValue({ data: { items: [{ attachment_id: 'a1', media_type: 'image', title: 'beach.png', url: '/media/a1.png', thumbnail_url: '/media/a1-small.png' }] } })
    const w = mount(StudioCreativeCanvas, { global: { stubs } }); await flushPromises()
    expect(api.get).toHaveBeenCalledWith('/video/library/', { params: { source: 'generated', type: 'all', page: 1, limit: 1 } })
    expect(w.get('[data-test="creative-canvas-picture"]').attributes('src')).toBe('/media/a1-small.png')
    expect(w.find('dialog').exists()).toBe(false)
    expect(w.html()).not.toContain('/studio/looks/')
    await w.get('[data-test="creative-canvas-preview"]').trigger('click')
    expect(w.getComponent({ name: 'MediaViewer' }).props('items')[0]).toMatchObject({ attachment_id: 'a1', url: '/media/a1.png' })
    await w.getComponent({ name: 'MediaViewer' }).vm.$emit('close')
    expect(w.find('[data-test="viewer"]').exists()).toBe(false); w.unmount()
  })
  it('with nothing made yet it is a media-free empty state', async () => {
    api.get.mockResolvedValue({ data: { items: [] } })
    const w = mount(StudioCreativeCanvas, { global: { stubs } }); await flushPromises()
    expect(w.find('[data-test="creative-canvas-empty"]').exists()).toBe(true)
    expect(w.find('img').exists()).toBe(false); expect(w.find('[data-test="creative-canvas-preview"]').exists()).toBe(false); w.unmount()
  })
  it('an unsafe address or a failed read shows no media', async () => {
    api.get.mockResolvedValue({ data: { items: [{ attachment_id: 'a1', media_type: 'image', title: 'x', url: 'javascript:alert(1)' }] } })
    let w = mount(StudioCreativeCanvas, { global: { stubs } }); await flushPromises()
    expect(w.find('img').exists()).toBe(false); w.unmount()
    api.get.mockRejectedValue(new Error('down'))
    w = mount(StudioCreativeCanvas, { global: { stubs } }); await flushPromises()
    expect(w.get('[data-test="creative-canvas-empty"]').text()).toContain('could not be loaded'); w.unmount()
  })
  it('on the Image or Video page it shows that page\'s kind, not a speech line made elsewhere (ADM-1535)', async () => {
    api.get.mockResolvedValue({ data: { items: [] } })
    const w = mount(StudioCreativeCanvas, { props: { type: 'video' }, global: { stubs } }); await flushPromises()
    expect(api.get).toHaveBeenCalledWith('/video/library/', { params: { source: 'generated', type: 'video', page: 1, limit: 1 } })
    w.unmount()
  })
  it('reads the newest result again when the open chat gets a new version, keeping only the latest answer', async () => {
    api.get.mockResolvedValueOnce({ data: { items: [{ attachment_id: 'old', media_type: 'image', title: 'old.png', url: '/media/old.png' }] } })
    const w = mount(StudioCreativeCanvas, { props: { type: 'image' }, global: { stubs } }); await flushPromises()
    expect(w.get('footer').text()).toContain('old.png')
    api.get.mockResolvedValueOnce({ data: { items: [{ attachment_id: 'new', media_type: 'image', title: 'new.png', url: '/media/new.png' }] } })
    useVideoStore().imageVersions = [{ attachment_id: 'new' }]
    await nextTick(); await flushPromises()
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(w.get('footer').text()).toContain('new.png'); w.unmount()
  })
  it('has no pan or zoom animation', () => {
    expect(canvasSource).not.toMatch(/@keyframes|transform\s*:|animation\s*:/)
  })
})
