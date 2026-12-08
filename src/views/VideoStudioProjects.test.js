// @vitest-environment jsdom
// The Projects page (owner, 2026-10-20): a project opens in the chat it was last open in; one never opened in a chat
// opens with ?project= (a new chat). Opening a project made a new, empty chat every time before.
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { CHAT } = vi.hoisted(() => ({ CHAT: '00000000-0000-4000-8000-000000002876' }))
vi.mock('../services/api', () => ({ default: { get: vi.fn().mockResolvedValue({ data: { projects: [
  { project_id: 'p-apple', title: 'apple', aspect_ratio: '9:16', updated_at: '2026-10-20T12:53:00Z', conversation_id: CHAT, thumbnail_url: '/api/library/v1/thumbnail/' },
  { project_id: 'p-pear', title: 'pear', aspect_ratio: '1:1', updated_at: '2026-10-19T10:00:00Z', conversation_id: null },
] } }), post: vi.fn().mockResolvedValue({data:{project_id:'new'}}), put: vi.fn().mockResolvedValue({ data: {} }) }, clearApiCache: vi.fn() }))

import VideoStudioProjects from './VideoStudioProjects.vue'
import api from '../services/api'
import { useWorkspace, _nav } from '../composables/useWorkspace'
const WS_ACME = '00000000-0000-4000-8000-000000000007'
const WS_TESTS = '00000000-0000-4000-8000-000000000004'
const ORG_ACME = '00000000-0000-4000-8000-000000000001'
const ORG_TESTS = '00000000-0000-4000-8000-000000000002'
const ANA = '00000000-0000-4000-8001-000000000009'
const ME = '00000000-0000-4000-8001-000000000001'
const FOLDER = '00000000-0000-4000-8000-000000000003'

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('VideoStudioProjects', () => {
  it('links a project to its last chat, and a project in no chat to a new one', async () => {
    const w = mount(VideoStudioProjects, { global: { stubs: { RouterLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' } } } })
    await flush(); await flush()
    const to = w.findAll('[data-test="vsp-project"]').map((a) => JSON.parse(a.attributes('data-to')))
    expect(to).toEqual([{ name: 'video-studio-dashboard', query: { conversation: CHAT } }, { name: 'video-studio-dashboard', query: { project: 'p-pear' } }])
  })
  it("shows a project's own video picture, and its shape with a note when it has none or the picture fails", async () => {
    const w = mount(VideoStudioProjects, { global: { stubs: { RouterLink: { props: ['to'], template: '<a><slot /></a>' } } } })
    await flush(); await flush()
    const [apple, pear] = w.findAll('[data-test="vsp-project"]')
    expect(apple.get('[data-test="vsp-thumbnail"]').attributes('src')).toBe('/api/library/v1/thumbnail/')
    expect(apple.text()).not.toContain('No video yet')
    expect(pear.find('[data-test="vsp-thumbnail"]').exists()).toBe(false)
    expect(pear.text()).toContain('No video yet')
    await apple.get('img').trigger('error')
    expect(apple.find('img').exists()).toBe(false)
    expect(apple.text()).toContain('No video yet')
  })
})

it('creates a named project only on explicit confirmation using the existing endpoint',async()=>{
 const w=mount(VideoStudioProjects,{global:{stubs:{RouterLink:{props:['to'],template:'<a><slot /></a>'}}}})
 await flush();const dialog=w.get('dialog').element;dialog.showModal=vi.fn();dialog.close=vi.fn()
 await w.get('[data-test="vsp-new"]').trigger('click');expect(api.post).not.toHaveBeenCalled()
 expect(w.get('button[type="submit"]').attributes('disabled')).toBeDefined()
 await w.get('input[type="text"]').setValue('  Launch film  ');await w.get('form').trigger('submit');await flush()
 expect(api.post).toHaveBeenCalledExactlyOnceWith('/video/projects/',{title:'Launch film'});expect(dialog.close).toHaveBeenCalledOnce();w.unmount()
})

// Team sharing (ADM-1248): scope tabs, folders, the trash, and what a card shows about who it belongs to.
describe('VideoStudioProjects sharing', () => {
  const stubs = { RouterLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' }, ProjectShareDialog: { props: ['open', 'projectId'], template: '<div v-if="open" data-test="share-stub">{{ projectId }}</div>' } }
  const shared = { project_id: 'p-shared', title: 'Their film', updated_at: '2026-11-10T10:00:00Z', my_role: 'commenter', owner: { id: ANA, name: 'Ana' },
    abilities: { view: true, comment: true, manage: false, own: false }, review_status: 'changes_requested', workspace_id: WS_ACME, folder_id: null }
  const mine = { project_id: 'p-mine', title: 'My film', updated_at: '2026-11-10T10:00:00Z', my_role: 'owner', owner: { id: ME, name: 'Me' }, visibility: 'workspace',
    abilities: { view: true, comment: true, edit: true, manage: true, own: true }, review_status: 'approved', workspace_id: WS_ACME, folder_id: null }
  const trashed = { project_id: 'p-old', title: 'Old film', trashed_at: '2026-11-01T00:00:00Z', restore_until: '2026-12-01T00:00:00Z', my_role: 'owner', abilities: { own: true } }
  function route(url, config) {
    if (url === '/video/folders/') return Promise.resolve({ data: { folders: [{ folder_id: FOLDER, workspace_id: WS_ACME, name: 'Launch', shared: true, pinned: true, project_count: 1, can_manage: true }] } })
    if (config?.params?.trash) return Promise.resolve({ data: { projects: [trashed] } })
    return Promise.resolve({ data: { projects: [mine, shared] } })
  }

  // The active workspace is Acme film (ISSUE-19, ADM-1418): its folders are listed.
  beforeEach(async () => { vi.spyOn(_nav, 'reload').mockImplementation(() => {}); await useWorkspace().switchWorkspace({ id: WS_ACME, name: 'Acme film' }, { id: ORG_ACME, name: 'Acme', slug: 'acme' }) })

  it("labels a shared project with its owner, my role and its review, and opens the share dialog from the card", async () => {
    api.get.mockImplementation(route)
    const w = mount(VideoStudioProjects, { global: { stubs } }); await flush(); await flush()
    const badges = w.findAll('[data-test="vsp-badges"]').map(b => b.text())
    expect(badges[0]).toContain('Shared with the workspace'); expect(badges[0]).toContain('Approved')
    expect(badges[1]).toContain('Ana, you are commenter'); expect(badges[1]).toContain('Changes requested')
    // Only the owner can move a project to the trash; only a manager can move it between folders.
    expect(w.findAll('[data-test="vsp-trash"]')).toHaveLength(1)
    expect(w.findAll('[data-test="vsp-move"]')).toHaveLength(1)
    await w.findAll('[data-test="vsp-share"]')[1].trigger('click')
    expect(w.get('[data-test="share-stub"]').text()).toBe('p-shared')
  })

  it('lists folders with the pinned one first and filters by a folder', async () => {
    api.get.mockClear(); api.get.mockImplementation(route)
    const w = mount(VideoStudioProjects, { global: { stubs } }); await flush(); await flush()
    expect(w.get('[data-test="vsp-folder"]').text()).toContain('Launch')
    await w.get('[data-test="vsp-folder"]').trigger('click'); await flush()
    expect(api.get).toHaveBeenLastCalledWith('/video/projects/', { params: { scope: 'all', folder: FOLDER, page: 1, page_size: 50 } })
  })

  it('moves a project to the trash only after a second click, and restores or deletes for good from the trash', async () => {
    api.get.mockImplementation(route); api.post.mockClear(); api.post.mockResolvedValue({ data: {} }); api.delete = vi.fn().mockResolvedValue({})
    const w = mount(VideoStudioProjects, { global: { stubs } }); await flush(); await flush()
    await w.get('[data-test="vsp-trash"]').trigger('click')
    expect(api.post).not.toHaveBeenCalled()
    await w.get('[data-test="vsp-trash-confirm"]').trigger('click'); await flush()
    expect(api.post).toHaveBeenCalledWith('/video/projects/p-mine/trash/')
    await w.get('[data-test="vsp-scope-trash"]').trigger('click'); await flush()
    expect(w.text()).toContain('Can be restored until')
    await w.get('[data-test="vsp-restore"]').trigger('click'); await flush()
    expect(api.post).toHaveBeenCalledWith('/video/projects/p-old/restore/')
    await w.findAll('button').find(b => b.text() === 'Delete for good').trigger('click')
    await w.get('[data-test="vsp-purge"]').trigger('click'); await flush()
    expect(api.delete).toHaveBeenCalledWith('/video/projects/p-old/')
  })

  // ISSUE-19, ADM-1418: folders and projects follow the ACTIVE workspace only; there is no workspace picker here.
  it('opens on the active workspace, shows it as a label, and reloads its data when the active workspace changes', async () => {
    const ws = useWorkspace(); await ws.switchWorkspace({ id: WS_ACME, name: 'Acme film' }, { id: ORG_ACME, name: 'Acme', slug: 'acme' })
    api.get.mockClear(); api.get.mockImplementation(route)
    const w = mount(VideoStudioProjects, { global: { stubs } }); await flush(); await flush()
    expect(w.get('[data-test="vsp-workspace-name"]').text()).toContain('ACME FILM')
    expect(api.get).toHaveBeenCalledWith('/video/folders/', { params: { workspace_id: WS_ACME } })
    // Every request is about the active workspace: no list of "my workspaces", no other workspace's folders.
    const urls = api.get.mock.calls.map(c => c[0])
    expect(urls).not.toContain('/v2/workspaces/')
    expect(api.get.mock.calls.filter(c => c[0] === '/video/folders/').map(c => c[1].params.workspace_id)).toEqual([WS_ACME])
    api.get.mockClear()
    await ws.switchWorkspace({ id: WS_TESTS, name: 'ADM-243 Acceptance 2026-08-31' }, { id: ORG_TESTS, name: 'Tests', slug: 'tests' }); await flush(); await flush()
    expect(w.get('[data-test="vsp-workspace-name"]').text()).toContain('ADM-243 ACCEPTANCE 2026-08-31')
    expect(api.get).toHaveBeenCalledWith('/video/folders/', { params: { workspace_id: WS_TESTS } })
    expect(api.get).toHaveBeenCalledWith('/video/projects/', { params: { scope: 'all', page: 1, page_size: 50 } })
    // (Earlier tests' pages are still mounted and follow the switch too: every folder read is for that workspace.)
    const after = api.get.mock.calls.filter(c => c[0] === '/video/folders/').map(c => c[1].params.workspace_id)
    expect(after.length).toBeGreaterThan(0); expect(after.every(id => id === WS_TESTS)).toBe(true)
    w.unmount()
  })

  it('has no workspace picker on the page', async () => {
    api.get.mockImplementation(route)
    const w = mount(VideoStudioProjects, { global: { stubs } }); await flush(); await flush()
    expect(w.find('[data-test="vsp-workspace"]').exists()).toBe(false)
    // The only select left is a project's folder (vsp-move), never a workspace.
    expect(w.findAll('select').every(el => el.attributes('data-test') === 'vsp-move')).toBe(true)
    expect(w.text()).not.toMatch(/choose a workspace/i)
  })

  it('names the workspace and the folder by their UUID strings when a folder is made and a project moved (ADM-1452)', async () => {
    api.get.mockImplementation(route); api.post.mockClear(); api.post.mockResolvedValue({ data: {} }); api.patch = vi.fn().mockResolvedValue({ data: {} })
    const w = mount(VideoStudioProjects, { global: { stubs } }); await flush(); await flush()
    await w.get('[data-test="vsp-move"]').setValue(FOLDER); await flush()
    expect(api.patch).toHaveBeenCalledWith('/video/projects/p-mine/sharing/', { folder_id: FOLDER })
    await w.get('[data-test="vsp-folder-new"]').trigger('click')
    await w.get('[data-test="vsp-folder-form"] input[type="text"]').setValue('Reels')
    await w.get('[data-test="vsp-folder-form"]').trigger('submit'); await flush()
    expect(api.post).toHaveBeenCalledWith('/video/folders/', { workspace_id: WS_ACME, name: 'Reels', shared: true })
    w.unmount()
  })
})

// ADM-1444 B3/B12: the list is paged (never cut at 100), searched on the server, and its empty state is true in both modes.
describe('VideoStudioProjects paging and search', () => {
  const stubs = { RouterLink: { props: ['to'], template: '<a><slot /></a>' }, ProjectShareDialog: true }
  const row = (n) => ({ project_id: `p${n}`, title: `Reel ${n}`, updated_at: '2026-12-01T10:00:00Z' })
  beforeEach(() => { api.get.mockReset() })

  it('loads the next page with "Load more projects" and adds it, until the server says there is no more', async () => {
    api.get.mockImplementation((url, config) => {
      if (url !== '/video/projects/') return Promise.resolve({ data: [] })
      const page = config.params.page
      return Promise.resolve({ data: page === 1 ? { projects: [row(1), row(2)], page: 1, has_more: true }
        : { projects: [row(3)], page: 2, has_more: false } })
    })
    const w = mount(VideoStudioProjects, { global: { stubs } }); await flush(); await flush()
    expect(w.findAll('[data-test="vsp-project"]')).toHaveLength(2)
    await w.get('[data-test="vsp-more"]').trigger('click'); await flush()
    expect(api.get).toHaveBeenLastCalledWith('/video/projects/', { params: { scope: 'all', page: 2, page_size: 50 } })
    expect(w.findAll('[data-test="vsp-project"]').map((a) => a.text())).toEqual([expect.stringContaining('Reel 1'), expect.stringContaining('Reel 2'), expect.stringContaining('Reel 3')])
    expect(w.find('[data-test="vsp-more"]').exists()).toBe(false)
  })

  it('searches every project on the server, not only the loaded page, and says when none matches', async () => {
    vi.useFakeTimers()
    try {
      api.get.mockImplementation((url, config) => Promise.resolve({ data: url !== '/video/projects/' ? []
        : config.params.q === 'old' ? { projects: [row(250)], page: 1, has_more: false }
        : config.params.q ? { projects: [], page: 1, has_more: false } : { projects: [row(1)], page: 1, has_more: true } }))
      const w = mount(VideoStudioProjects, { global: { stubs } }); await vi.runAllTimersAsync()
      await w.get('[data-test="vsp-search"]').setValue('old'); await vi.advanceTimersByTimeAsync(350)
      expect(api.get).toHaveBeenLastCalledWith('/video/projects/', { params: { scope: 'all', q: 'old', page: 1, page_size: 50 } })
      expect(w.findAll('[data-test="vsp-project"]').map((a) => a.text())).toEqual([expect.stringContaining('Reel 250')])
      await w.get('[data-test="vsp-search"]').setValue('nothing'); await vi.advanceTimersByTimeAsync(350)
      expect(w.get('[data-test="vsp-no-match"]').text()).toBe('No project matches “nothing”.')
      expect(w.find('[data-test="vsp-search"]').exists()).toBe(true)          // the box stays to change the search
    } finally { vi.useRealTimers() }
  })

  it('says how a project is made in both Agent and Manual mode when there is none', async () => {
    api.get.mockImplementation((url) => Promise.resolve({ data: url === '/video/projects/' ? { projects: [], page: 1, has_more: false } : [] }))
    const w = mount(VideoStudioProjects, { global: { stubs } }); await flush(); await flush()
    const text = w.get('[data-test="vsp-empty-how"]').text()
    expect(text).toContain('in Manual mode when you ask for your first estimate, image or story plan')
    expect(text).toContain('in Agent mode when the agent plans your video\'s scenes')
  })
})
