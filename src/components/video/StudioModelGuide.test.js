// @vitest-environment jsdom
// The live part of Video Studio's Help (ADM-1444): "which model for which video" is computed from the models the
// person can use now (so it never goes stale), and Try it opens the Dashboard in Manual mode, ready, sending nothing.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), getVideoStudioAgent: vi.fn() }))
vi.mock('../../services/api', () => ({ default: api }))
vi.mock('../../composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))

import StudioModelGuide from './StudioModelGuide.vue'
import { useVideoStore } from '../../stores/useVideoStore'
const VEO = '00000000-0000-4000-8000-000000000001'
const WAN = '00000000-0000-4000-8000-000000000002'
const ALEPH = '00000000-0000-4000-8000-000000000003'
const STUDIO_AGENT = '00000000-0000-4000-8000-000000000900'

const plainRoute = (i) => `00000000-0000-4000-8000-0000000000${10 + i}`
const ROUTES = [
  { route_id: VEO, name: 'Google: Veo 3.1 Fast', state: 'active', connections: [{ route_id: VEO, connection: 'AADML' }],
    offered: ['text_to_video', 'image_to_video', 'first_last_frame'], outputs: { durations: [4, 6, 8], resolutions: ['720p', '4K'], aspect_ratios: ['16:9', '9:16'], audio: true } },
  { route_id: WAN, name: 'Alibaba: Wan 3.0', state: 'active', connections: [{ route_id: WAN, connection: 'my openrouter' }],
    offered: ['text_to_video', 'image_to_video'], outputs: { durations: [2, 30], resolutions: ['1080p'], aspect_ratios: ['16:9'], audio: false } },
  { route_id: ALEPH, name: 'Runway: Aleph 2.0', state: 'active', connections: [{ route_id: ALEPH, connection: 'AADML' }], offered: [], outputs: {} },
]
const stubs = { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } }

let video
beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  video = useVideoStore()
  video.routes = ROUTES
  video.defaultRouteId = VEO
})

describe('StudioModelGuide', () => {
  it('lists the models that fit each goal from the person\'s own list, with the reason, and says when none does', async () => {
    const w = mount(StudioModelGuide, { global: { stubs } })
    expect(w.text()).toContain('Auto uses Google Veo 3.1 Fast')
    expect(w.get('[data-test="help-goal-photo"]').text()).toContain('Veo 3.1 Fast')
    expect(w.get('[data-test="help-goal-photo"]').text()).toContain('Wan 3.0')
    expect(w.get('[data-test="help-goal-frames"]').text()).not.toContain('Wan 3.0')
    expect(w.get('[data-test="help-goal-long"]').text()).toContain('Wan 3.0, up to 30 s')
    expect(w.get('[data-test="help-goal-sharp"]').text()).toMatch(/Veo 3\.1 Fast, up to 4K[\s\S]*Wan 3\.0, up to 1080p/)
    expect(w.get('[data-test="help-goal-draft"]').text()).toContain('Veo 3.1 Fast')
    expect(w.get('[data-test="help-goal-long"]').text()).toContain('Your key')
    expect(w.get('[data-test="help-goal-edit"]').text()).toContain('None of your models does this yet.')
    expect(w.text()).not.toContain('Aleph 2.0')                          // offers nothing yet: never suggested
  })

  it('lists the models that do the most first, and shows the rest on request', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ route_id: plainRoute(i), name: `Maker: Plain ${i}`, state: 'active',
      connections: [{ route_id: plainRoute(i), connection: 'AADML' }], offered: ['text_to_video', 'image_to_video'], outputs: { durations: [5] } }))
    video.routes = [...many, ROUTES[0]]
    const w = mount(StudioModelGuide, { global: { stubs } })
    const photo = w.get('[data-test="help-goal-photo"]')
    expect(photo.findAll('.chip').at(0).text()).toContain('Google Veo 3.1 Fast')   // frames, sound, 4K: first
    expect(photo.findAll('li.chip')).toHaveLength(6)
    await photo.get('[data-test="help-more-photo"]').trigger('click')
    expect(photo.findAll('li.chip')).toHaveLength(9)
    expect(photo.get('[data-test="help-more-photo"]').text()).toBe('Show fewer')
  })

  it('Try it fills the Dashboard in Manual mode with the task and the example prompt, on a fresh session, and sends nothing', async () => {
    const w = mount(StudioModelGuide, { global: { stubs } })
    await w.get('[data-test="help-try-ad"]').trigger('click')
    expect(video.task).toBe('story')
    expect(video.studioMode).toBe('manual')           // the recipe's steps are Manual controls
    expect(video.studioDraft).toContain('30-second ad')
    expect(push).toHaveBeenCalledWith({ name: 'video-studio-dashboard', query: { new: '1' } })
    expect(api.post).not.toHaveBeenCalled()
  })

  it('loads the models through the Video Studio agent when none are loaded yet', async () => {
    video.routes = []
    api.getVideoStudioAgent.mockResolvedValue({ data: { id: STUDIO_AGENT } })
    api.get.mockResolvedValue({ data: { routes: ROUTES, default_route_id: WAN } })
    const w = mount(StudioModelGuide, { global: { stubs } })
    await flushPromises()
    expect(api.get).toHaveBeenCalledWith('/video/capabilities/', { params: { agent_id: STUDIO_AGENT } })
    expect(w.text()).toContain('Auto uses Alibaba Wan 3.0')
  })
})
