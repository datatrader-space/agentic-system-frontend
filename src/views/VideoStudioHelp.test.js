// @vitest-environment jsdom
// Video Studio's Help (ADM-1444): the shared GuideHelp page reading the "video-studio" guides of the docs backend,
// guides at /dashboard/video-studio/help#guide/<slug>, an AADML page opening inside the app, and the live model guide
// on the home. The guides' own words are tested where they live (agent/tests/test_video_studio_help.py).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), getVideoStudioAgent: vi.fn() }))
vi.mock('../services/api', () => ({ default: api }))
vi.mock('../composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))

import VideoStudioHelp from './VideoStudioHelp.vue'
import { useVideoStore } from '../stores/useVideoStore'
const ROUTE = '00000000-0000-4000-8000-000000000001'

const PAGES = [
  { slug: 'vs-first-video', title: 'Your first video in five minutes', category: 'Get started', sort_order: 102, excerpt: 'Ask, approve, download.', tags: ['start-here'], parent_slug: 'video-studio' },
  { slug: 'vs-export', title: 'Export your video', category: 'The clip editor', sort_order: 505, excerpt: 'Formats.', tags: ['start-here', 'export'], parent_slug: 'video-studio' },
]
const GUIDE = { ...PAGES[0], content_html: '<h2 id="open-it">Open it</h2><p>See <a href="/dashboard/video-studio/help#guide/vs-export">export</a> and the <a href="/dashboard/video-studio/library">Library</a>.</p><h2 id="use-it">Use it</h2><p>x</p>' }

function answer(path) {
  if (path === '/content/pages/?type=doc&parent=video-studio') return Promise.resolve({ data: { pages: PAGES } })
  if (path === '/content/pages/vs-first-video/') return Promise.resolve({ data: { page: GUIDE } })
  if (path === '/content/pages/privacy-policy/') return Promise.resolve({ data: { page: { slug: 'privacy-policy', parent_slug: '', content_html: '<p>x</p>' } } })
  return Promise.resolve({ data: {} })
}

let mounted = []
const open = (opts) => { const w = mount(VideoStudioHelp, opts); mounted.push(w); return w }
const settle = async () => { await flushPromises(); await flushPromises() }
afterEach(() => { mounted.forEach(w => w.unmount()); mounted = [] })

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  useVideoStore().routes = [{ route_id: ROUTE, name: 'Google: Veo 3.1 Fast', state: 'active', connections: [], offered: ['text_to_video'], outputs: {} }]
  api.get.mockImplementation(answer)
  window.location.hash = ''
})

describe('VideoStudioHelp', () => {
  it('lists the Video Studio guides by topic, the Start here path, and the live model guide', async () => {
    const w = open()
    await settle()
    expect(api.get).toHaveBeenCalledWith('/content/pages/?type=doc&parent=video-studio')
    expect(w.text()).toContain('VIDEO STUDIO · HELP')
    expect(w.findAll('.start-step')).toHaveLength(2)
    expect(w.findAll('.category-card').map(c => c.find('h3').text())).toEqual(['Get started', 'The clip editor'])
    expect(w.find('[data-test="studio-model-guide"]').exists()).toBe(true)
    expect(w.find('a[href="#guide/vs-export"]').exists()).toBe(true)
  })

  it('opens a guide from its address, with its outline, and an AADML page opens inside the app', async () => {
    window.location.hash = '#guide/vs-first-video'
    const w = open({ attachTo: document.body })
    await settle()
    expect(w.get('.guide-title').text()).toBe('Your first video in five minutes')
    expect(w.findAll('.guide-toc li')).toHaveLength(2)
    const toGuide = w.get('.guide-body a[href="#guide/vs-export"]')
    expect(toGuide.attributes('target')).toBeUndefined()
    await w.get('.guide-body a[href="/dashboard/video-studio/library"]').trigger('click')
    expect(push).toHaveBeenCalledWith('/dashboard/video-studio/library')
  })

  it('never opens a page of another section, and Ask goes to the Studio agent', async () => {
    window.location.hash = '#guide/privacy-policy'
    const w = open()
    await settle()
    expect(w.text()).toContain('This guide is not here')
    window.location.hash = ''
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    await settle()
    await w.findAll('button').find(b => b.text().includes('Ask the Studio agent')).trigger('click')
    expect(push).toHaveBeenCalledWith('/dashboard/video-studio/dashboard')
  })
})
