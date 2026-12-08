// @vitest-environment jsdom
// The Library drawer (VIDEO_STUDIO_AGENT_FLOW_PLAN.md D4): every chat's files, used in this video with a role,
// and saved as named ingredients.
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('../../composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))
vi.mock('../../stores/useChatStore', () => ({
  useChatStore: () => ({ conversationId: 'c1', ensureConversation: vi.fn(() => Promise.resolve('c1')) }),
}))

import api from '../../services/api'
import VideoLibrary from './VideoLibrary.vue'
import { useVideoStore } from '../../stores/useVideoStore'
import { studioLooks, LOOK_ID } from '../../services/studioLooks'
const IMAGE_CHAT = '00000000-0000-4000-8000-000000000009'
const CANDLE_CHAT = '00000000-0000-4000-8000-000000002874'
const OLD_CHAT = '00000000-0000-4000-8000-000000000015'

const ITEMS = [
  { attachment_id: 'img-1', source: 'uploaded', media_type: 'image', title: 'sneaker.png', url: '/s.png', created_at: '2026-10-19T10:00:00Z', ingredients: [] },
  { attachment_id: 'vid-1', source: 'generated', media_type: 'video', title: 'boat', url: '/b.mp4', created_at: '2026-10-18T10:00:00Z', ingredients: ['Boat'] },
]
const flush = () => new Promise((r) => setTimeout(r, 0))

describe('VideoLibrary', () => {
  let video
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    video = useVideoStore()
    video.project = { project_id: 'p1', scenes: [] }
    video.libraryOpen = true
    api.get.mockImplementation((url) => Promise.resolve({ data: url === '/video/library/'
      ? { items: ITEMS, page: 1, has_more: false } : { ingredients: [] } }))
  })

  it('cleans the Library and viewer From chat names', async () => {
    api.get.mockResolvedValue({data:{items:[{...ITEMS[0],conversation_id:IMAGE_CHAT,conversation_name:'I am on the Image page. My chosen preset is Quiet tabletop.'}],ingredients:[]}})
    const w=mount(VideoLibrary,{props:{mode:'page'},attachTo:document.body,global:{stubs:{RouterLink:{props:['to'],template:'<a><slot /></a>'}}}})
    await flush()
    expect(document.querySelector('[data-test="lib-chat"]').textContent).toBe('From Image chat '+String.fromCharCode(183)+' Quiet tabletop')
    // Open the original file through the existing preview control.
    document.querySelector('[data-test="lib-preview"]').click()
    await flush()
    expect(document.querySelector('[data-test="media-viewer-chat"]').textContent).toBe('Image chat '+String.fromCharCode(183)+' Quiet tabletop')
    w.unmount()
  })

  it('a file with no chat says where it came from, on the card and in the preview (ADM-1247)', async () => {
    const origin = { kind: 'studio', label: 'From Enhance ' + String.fromCharCode(183) + ' Trim', detail: 'Enhance ' + String.fromCharCode(183) + ' Trim', inferred: false }
    api.get.mockResolvedValue({ data: { items: [{ ...ITEMS[0], conversation_id: null, origin }], ingredients: [] } })
    const w = mount(VideoLibrary, { props: { mode: 'page' }, attachTo: document.body,
                                    global: { stubs: { RouterLink: { props: ['to'], template: '<a><slot /></a>' } } } })
    await flush()
    expect(document.querySelector('[data-test="lib-chat"]')).toBeNull()
    expect(document.querySelector('[data-test="lib-origin"]').textContent).toBe(origin.label)
    document.querySelector('[data-test="lib-preview"]').click()
    await flush()
    expect(document.querySelector('[data-test="media-viewer-origin"]').textContent).toBe(origin.label)
    w.unmount()
  })

  it('the page lists the files of one look when opened from its "See all", and "Show all files" asks to drop the filter', async () => {
    const look = studioLooks.find((item) => LOOK_ID.test(item.id))
    const w = mount(VideoLibrary, { props: { mode: 'page', preset: look.id }, attachTo: document.body, global: { stubs: { RouterLink: { props: ['to'], template: '<a><slot /></a>' } } } })
    await flush()
    expect(api.get).toHaveBeenCalledWith('/video/library/', { params: expect.objectContaining({ preset: look.id }) })
    expect(w.get('[data-test="lib-look"]').text()).toContain(`Made with ${look.title}`)
    await w.get('[data-test="lib-look-clear"]').trigger('click')
    expect(w.emitted('clear-preset')).toHaveLength(1)
    await w.setProps({ preset: '' }); await flush()
    expect(api.get.mock.calls.filter((c) => c[0] === '/video/library/').at(-1)[1].params.preset).toBeUndefined()
    expect(w.find('[data-test="lib-look"]').exists()).toBe(false)
    w.unmount()
  })

  it('the drawer never keeps a look filter from the Library page', async () => {
    video.library.preset = 'neon-noir'
    const w = mount(VideoLibrary, { attachTo: document.body })
    await flush()
    expect(api.get.mock.calls.find((c) => c[0] === '/video/library/')[1].params.preset).toBeUndefined()
    w.unmount()
  })

  it('the picker names an audio file "Audio", never "Image"', async () => {
    api.get.mockImplementation((url) => Promise.resolve({ data: url === '/video/library/'
      ? { items: [{ attachment_id: 'aud-1', source: 'generated', media_type: 'audio', title: 'a door creaking', url: '/d.mp3',
                    created_at: '2026-10-27T10:00:00Z', ingredients: [] }], page: 1, has_more: false } : { ingredients: [] } }))
    const w = mount(VideoLibrary, { attachTo: document.body })
    await flush()
    expect(document.querySelector('[data-test="lib-item"] .lib-thumb').textContent).toBe('Audio')
    w.unmount()
  })

  it('lists files from every chat and uses one with a role', async () => {
    const w = mount(VideoLibrary, { attachTo: document.body })
    await flush()
    const dialog = document.querySelector('[data-test="video-library"]')
    expect(dialog.getAttribute('role')).toBe('dialog')
    expect(document.querySelectorAll('[data-test="lib-item"]').length).toBe(2)
    expect(dialog.textContent).toContain('Boat')                          // ingredient membership is shown
    api.post.mockResolvedValueOnce({ data: { project_id: 'p1', scenes: [], assets: [] } })
    document.querySelector('[data-test="lib-use"]').click()
    await flush()
    document.querySelector('[data-test="lib-role"]').click()
    await flush()
    Array.from(document.querySelectorAll('[data-test="lib-role-panel"] .vch-opt')).find((o) => o.textContent.includes('Style')).click()
    await flush()
    document.querySelector('[data-test="lib-use-confirm"]').click()
    await flush()
    expect(api.post).toHaveBeenCalledWith('/video/projects/p1/assets/', { attachment_id: 'img-1', role: 'style', source: 'library' })
    expect(video.refs[0]).toMatchObject({ attachment_id: 'img-1', role: 'style' })
    w.unmount()
  })

  it('saves selected files as a named ingredient', async () => {
    const w = mount(VideoLibrary, { attachTo: document.body })
    await flush()
    document.querySelector('[aria-label="Select sneaker.png"]').click()
    await flush()
    const name = document.querySelector('[data-test="lib-ing-name"]')
    name.value = 'Red sneaker'
    name.dispatchEvent(new Event('input'))
    await flush()
    api.post.mockResolvedValueOnce({ data: { ingredient_id: 'i1', name: 'Red sneaker', kind: 'product', role: 'subject', files: [] } })
    document.querySelector('[data-test="lib-save-ingredient"]').dispatchEvent(new Event('submit'))
    await flush()
    expect(api.post).toHaveBeenCalledWith('/video/ingredients/', { kind: 'product', name: 'Red sneaker', description: '', attachment_ids: ['img-1'] })
    expect(document.querySelector('[data-test="lib-tab-ingredients"]').getAttribute('aria-selected')).toBe('true')
    w.unmount()
  })

  it('saves one audio file as a Voice Element, and says in words what each Kind takes', async () => {
    const SOUND = { attachment_id: 'aud-1', source: 'uploaded', media_type: 'audio', title: 'my voice.mp3', url: '/v.mp3', created_at: '2026-10-19T10:00:00Z', ingredients: [] }
    const SOUND2 = { ...SOUND, attachment_id: 'aud-2', title: 'second take.mp3' }
    api.get.mockImplementation((url) => Promise.resolve({ data: url === '/video/library/'
      ? { items: [...ITEMS, SOUND, SOUND2], page: 1, has_more: false } : { ingredients: [] } }))
    const w = mount(VideoLibrary, { attachTo: document.body })
    await flush()
    const pick = async title => { document.querySelector(`[aria-label="Select ${title}"]`).click(); await flush() }
    const problem = () => document.querySelector('[data-test="lib-pick-problem"]')?.textContent || ''
    const save = () => document.querySelector('[data-test="lib-save-ingredient"] button[type="submit"]')
    const kind = async label => {
      document.querySelector('[data-test="lib-ing-kind"]').click(); await flush()
      Array.from(document.querySelectorAll('[data-test="lib-ing-kind-panel"] .vch-opt')).find((o) => o.textContent.includes(label)).click(); await flush()
    }
    await pick('my voice.mp3')
    const nameInput = document.querySelector('[data-test="lib-ing-name"]')
    nameInput.value = 'Narrator'; nameInput.dispatchEvent(new Event('input')); await flush()
    expect(problem()).toContain('Audio files make a Voice Element only. Choose Voice as the Kind')
    expect(save().disabled).toBe(true)
    await kind('Voice')
    expect(problem()).toBe('')
    expect(save().disabled).toBe(false)
    await pick('second take.mp3')
    expect(problem()).toContain('A Voice Element takes exactly one audio file; 2 are selected.')
    await pick('second take.mp3')
    await pick('sneaker.png')
    expect(problem()).toContain('A Voice Element is one audio file (a voice sample).')
    expect(save().disabled).toBe(true)
    await pick('sneaker.png')
    api.post.mockResolvedValueOnce({ data: { ingredient_id: 'i2', name: 'Narrator', kind: 'voice', role: 'audio', files: [] } })
    document.querySelector('[data-test="lib-save-ingredient"]').dispatchEvent(new Event('submit'))
    await flush()
    expect(api.post).toHaveBeenCalledWith('/video/ingredients/', { kind: 'voice', name: 'Narrator', description: '', attachment_ids: ['aud-1'] })
    w.unmount()
  })

  it('says so when a ninth file is picked, and leaves it unpicked', async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ ...ITEMS[0], attachment_id: `img-${i}`, title: `shot ${i}.png` }))
    api.get.mockImplementation((url) => Promise.resolve({ data: url === '/video/library/'
      ? { items: many, page: 1, has_more: false } : { ingredients: [] } }))
    const w = mount(VideoLibrary, { attachTo: document.body })
    await flush()
    for (let i = 0; i < 9; i++) { document.querySelector(`[aria-label="Select shot ${i}.png"]`).click(); await flush() }
    expect(document.querySelector('.lib-save-title').textContent).toContain('Save 8 files')
    expect(document.querySelector('[data-test="lib-pick-note"]').textContent).toBe('An Element holds at most 8 files, so shot 8.png was not added. Clear one to add another.')
    expect(document.querySelector('[aria-label="Select shot 8.png"]').checked).toBe(false)
    document.querySelector('[aria-label="Select shot 0.png"]').click(); await flush()
    expect(document.querySelector('[data-test="lib-pick-note"]')).toBeNull()
    w.unmount()
  })

  it('lists documents to open, never to use in a video', async () => {
    api.get.mockImplementation((url) => Promise.resolve(url === '/video/library/'
      ? { data: { items: [...ITEMS, { attachment_id: 'doc-1', source: 'uploaded', media_type: 'document', title: 'ad script.pdf',
          url: '/files/script.pdf', ext: 'pdf', size_bytes: 2202009, created_at: '2026-10-17T10:00:00Z', ingredients: [] }], has_more: false } }
      : url === '/video/projects/' ? { data: { projects: [] } } : { data: { ingredients: [] } }))
    const w = mount(VideoLibrary, { attachTo: document.body })
    await flush()
    const cards = Array.from(document.querySelectorAll('[data-test="lib-item"]'))
    const doc = cards.find((c) => c.textContent.includes('ad script.pdf'))
    expect(doc.textContent).toContain('PDF')
    expect(doc.textContent).toContain('2.1 MB')
    expect(doc.querySelector('[data-test="lib-open"]').getAttribute('href')).toBe('/files/script.pdf')
    expect(doc.querySelector('[data-test="lib-open"]').getAttribute('rel')).toContain('noopener')
    expect(doc.querySelector('[data-test="lib-use"]')).toBeNull()
    expect(doc.querySelector('input[type="checkbox"]')).toBeNull()
    expect(Array.from(document.querySelectorAll('.lib-chip')).map((b) => b.textContent.trim())).toContain('Documents')
    w.unmount()
  })

  it('filters by project when the person has projects', async () => {
    api.get.mockImplementation((url) => Promise.resolve(url === '/video/projects/'
      ? { data: { projects: [{ project_id: 'p9', title: 'Boat ad' }] } }
      : url === '/video/library/' ? { data: { items: ITEMS, has_more: false } } : { data: { ingredients: [] } }))
    const w = mount(VideoLibrary, { attachTo: document.body })
    await flush()
    document.querySelector('[data-test="lib-project"]').click()
    await flush()
    Array.from(document.querySelectorAll('[data-test="lib-project-panel"] .vch-opt')).find((o) => o.textContent.includes('Boat ad')).click()
    await flush()
    expect(api.get).toHaveBeenCalledWith('/video/library/', { params: expect.objectContaining({ project_id: 'p9' }) })
    w.unmount()
  })

  it('closes on Escape', async () => {
    const w = mount(VideoLibrary, { attachTo: document.body })
    await flush()
    document.querySelector('[data-test="video-library"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(video.libraryOpen).toBe(false)
    w.unmount()
  })
})

// Owner, 2026-10-20: a file can be previewed (image whole, video and sound played), and each card says which chat it
// came from and opens it (a Studio chat in the Studio, any other in the main chat).
describe('VideoLibrary preview and source chat', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    const video = useVideoStore()
    video.libraryOpen = true
    api.get.mockImplementation((url) => Promise.resolve({ data: url === '/video/library/'
      ? { items: [
        { ...ITEMS[0], conversation_id: CANDLE_CHAT, conversation_name: 'Candle reel', conversation_in_studio: true },
        { ...ITEMS[1], conversation_id: OLD_CHAT, conversation_name: 'Old chat', conversation_in_studio: false },
        { attachment_id: 'doc-1', source: 'uploaded', media_type: 'document', title: 'notes.txt', url: '/n.txt', ext: 'txt' },
      ], page: 1, has_more: false } : { ingredients: [] } }))
  })
  const stubs = { global: { stubs: { RouterLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' } } } }

  it('opens the chat a file came from: the Studio for a Studio chat, the main chat otherwise', async () => {
    const w = mount(VideoLibrary, { attachTo: document.body, ...stubs })
    await flush()
    const links = Array.from(document.querySelectorAll('[data-test="lib-chat"]'))
    expect(links.map((a) => a.textContent.trim())).toEqual(['From Candle reel', 'From Old chat'])
    expect(JSON.parse(links[0].dataset.to)).toEqual({ path: '/dashboard/video-studio', query: { conversation: CANDLE_CHAT } })
    expect(JSON.parse(links[1].dataset.to)).toBe(`/dashboard/chat/${OLD_CHAT}`)
    links[0].click()                                    // following it leaves the Library
    expect(useVideoStore().libraryOpen).toBe(false)
    w.unmount()
  })

  it('previews an image and plays a video, moving between them; a document has no preview', async () => {
    const w = mount(VideoLibrary, { attachTo: document.body, ...stubs })
    await flush()
    const previews = document.querySelectorAll('[data-test="lib-preview"]')
    expect(previews.length).toBe(2)                                     // not the document
    previews[0].click()
    await flush()
    expect(document.querySelector('[data-test="media-viewer-image"]')).not.toBeNull()
    document.querySelector('[aria-label="Next file"]').click()
    await flush()
    expect(document.querySelector('[data-test="media-viewer-video"]')).not.toBeNull()
    document.querySelector('[data-test="media-viewer-close"]').click()
    await flush()
    expect(document.querySelector('[data-test="media-viewer"]')).toBeNull()
    w.unmount()
  })
})

// Owner, 2026-10-20: a card shows the server's small picture, not the whole file; when it cannot load, the file.
describe('VideoLibrary thumbnails', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    useVideoStore().libraryOpen = true
    api.get.mockImplementation((url) => Promise.resolve({ data: url === '/video/library/'
      ? { items: [{ ...ITEMS[1], thumbnail_url: '/api/video/library/vid-1/thumbnail/' }], page: 1, has_more: false }
      : { ingredients: [] } }))
  })

  it('shows the thumbnail of a video, and the video itself when the thumbnail fails', async () => {
    const w = mount(VideoLibrary, { attachTo: document.body })
    await flush()
    const thumb = document.querySelector('[data-test="lib-thumbnail"]')
    expect(thumb.getAttribute('src')).toBe('/api/video/library/vid-1/thumbnail/')
    expect(document.querySelector('[data-test="lib-preview"] video')).toBeNull()
    thumb.dispatchEvent(new Event('error'))
    await flush()
    expect(document.querySelector('[data-test="lib-thumbnail"]')).toBeNull()
    expect(document.querySelector('[data-test="lib-preview"] video')).not.toBeNull()
    w.unmount()
  })
  // ISSUE-9: a card shows a loading placeholder until its picture has loaded, and says so when it cannot be shown.
  it('shows a loading placeholder until the picture loads, never a bare black box', async () => {
    const w = mount(VideoLibrary, { attachTo: document.body })
    await flush()
    const card = document.querySelector('[data-test="lib-preview"]')
    expect(card.classList.contains('is-loading')).toBe(true)
    expect(card.getAttribute('aria-busy')).toBe('true')
    const thumb = document.querySelector('[data-test="lib-thumbnail"]')
    expect(thumb.getAttribute('loading')).toBe('lazy')
    thumb.dispatchEvent(new Event('load'))
    await flush()
    expect(card.classList.contains('is-loading')).toBe(false)
    expect(card.getAttribute('aria-busy')).toBeNull()
    w.unmount()
  })
  it('says "Preview unavailable" when neither the thumbnail nor the file can be shown', async () => {
    const w = mount(VideoLibrary, { attachTo: document.body })
    await flush()
    document.querySelector('[data-test="lib-thumbnail"]').dispatchEvent(new Event('error'))
    await flush()
    // The video itself is tried next; offscreen it asks for nothing until it is near the view.
    const film = document.querySelector('[data-test="lib-preview"] video')
    expect(document.querySelector('[data-test="lib-preview"]').classList.contains('is-loading')).toBe(true)
    film.dispatchEvent(new Event('error'))
    await flush()
    expect(document.querySelector('[data-test="lib-thumb-failed"]').textContent).toBe('Preview unavailable')
    expect(document.querySelector('[data-test="lib-preview"]').classList.contains('is-loading')).toBe(false)
    w.unmount()
  })
  it('keeps the shimmer still for people who ask for reduced motion', async () => {
    const src = (await import('./VideoLibrary.vue?raw')).default
    expect(src).toContain('@media (prefers-reduced-motion: reduce) { .lib-thumb-btn.is-loading::after { animation: none;')
    expect(src).toContain(':src="it.url" muted preload="none" class="lib-thumb"')
  })
  it('picks only accepted Library kinds without creating a project or starting a job', async () => {
    api.get.mockImplementation((url) => Promise.resolve({ data: url === '/video/library/'
      ? { items: ITEMS, page: 1, has_more: false } : { ingredients: [] } }))
    const w = mount(VideoLibrary, { global: { stubs: { RouterLink: true } }, props: { mode: 'picker', allowedKinds: ['image'] }, attachTo: document.body })
    await flush()
    expect(document.querySelectorAll('[data-test="lib-item"]')).toHaveLength(1)
    document.querySelector('[data-test="lib-use"]').click(); await flush()
    expect(w.emitted('pick')[0][0].attachment_id).toBe('img-1')
    expect(api.post).not.toHaveBeenCalled()
    expect(document.querySelector('[data-test="lib-preview"] img')).toBeNull()
    w.unmount()
  })
  it('shows a retry when Elements cannot load and clears stale items', async () => {
    useVideoStore().ingredients = [{ ingredient_id: 'stale', name: 'Old item', kind: 'product', files: [] }]
    api.get.mockImplementation(url => url === '/video/ingredients/' ? Promise.reject(new Error('Unavailable')) : Promise.resolve({ data: { items: [], projects: [] } }))
    const w = mount(VideoLibrary, { props: { mode: 'page', initialTab: 'ingredients' } })
    await flush()
    expect(w.get('[role="alert"]').text()).toContain('Could not load your Elements')
    expect(w.findAll('[data-test="lib-ingredient"]')).toHaveLength(0)
    api.get.mockResolvedValueOnce({ data: { ingredients: [] } })
    await w.get('[role="alert"] button').trigger('click'); await flush()
    expect(w.find('[role="alert"]').exists()).toBe(false)
    expect(w.text()).toContain('An Element is a named')
    w.unmount()
  })
  it('labels the existing Ingredients page as Elements', async () => {
    const w = mount(VideoLibrary, { props: { mode: 'page', initialTab: 'ingredients' } })
    await flush()
    expect(w.get('h1').text()).toBe('Elements')
    w.unmount()
  })

})
