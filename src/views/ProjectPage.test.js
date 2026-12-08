// @vitest-environment jsdom
//
// A project's own page (agentic-docs/CHAT_PROJECTS_PLAN.md, phase 3): its name, the instructions every chat in
// it is given, and its chats. Another person's project reads as one that does not exist.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises, RouterLinkStub } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

const { notify } = vi.hoisted(() => ({
  notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))
vi.mock('../composables/useNotify', () => ({ notify }))

const { api } = vi.hoisted(() => ({
  api: {
    getChatProject: vi.fn(),
    getConversations: vi.fn(),
    updateChatProject: vi.fn(),
    getChatProjectFiles: vi.fn(),
    uploadChatProjectFile: vi.fn(),
    deleteGenericFile: vi.fn(),
  },
}))
vi.mock('../services/api', () => ({ default: api }))

// The project, the person's agent, a chat and two files, each named by its UUID (ADM-1452).
const { PROJECT } = vi.hoisted(() => ({ PROJECT: '00000000-0000-4000-8000-000000000007' }))
const AGENT = '00000000-0000-4000-8000-000000003163'
const CONV = '00000000-0000-4000-8000-000000000041'
const FILE_5 = '00000000-0000-4000-8000-000000000005'
const FILE_6 = '00000000-0000-4000-8000-000000000006'

const push = vi.fn()
vi.mock('vue-router', () => ({
  useRouter: () => ({ push }),
  useRoute: () => ({ params: { id: PROJECT }, query: {} }),
}))

import ProjectPage from './ProjectPage.vue'
import { useChatStore } from '../stores/useChatStore'

const mountP = async () => {
  const w = mount(ProjectPage, { global: { stubs: { RouterLink: RouterLinkStub, 'router-link': RouterLinkStub } } })
  await flushPromises()
  return w
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(api).forEach((fn) => fn.mockReset())
  push.mockClear()
  api.getChatProject.mockResolvedValue({ data: { id: PROJECT, name: 'Amsal Foods', instructions: 'Quote in PKR.' } })
  api.getConversations.mockResolvedValue({ data: { results: [{ id: CONV, title: 'Price list', agent_profile_name: 'Sales' }], count: 1 } })
  api.getChatProjectFiles.mockResolvedValue({ data: [{ id: FILE_5, name: 'rates.pdf', status: 'ready' }] })
})

describe('ProjectPage', () => {
  it('shows the name, the instructions and the chats', async () => {
    const w = await mountP()
    expect(w.find('[data-test="project-name"]').text()).toBe('Amsal Foods')
    expect(w.find('[data-test="project-instructions"]').element.value).toBe('Quote in PKR.')
    expect(w.findAll('[data-test="project-chat"]')).toHaveLength(1)
    expect(api.getConversations).toHaveBeenCalledWith(expect.objectContaining({ project: PROJECT }))
  })

  it('reads the project, its chats and its files by the UUID in its route, as the string it is', async () => {
    await mountP()
    expect(api.getChatProject).toHaveBeenCalledWith(PROJECT)
    expect(api.getConversations).toHaveBeenCalledWith(expect.objectContaining({ project: PROJECT }))
    expect(api.getChatProjectFiles).toHaveBeenCalledWith(PROJECT, expect.anything())
  })

  it('saves edited instructions', async () => {
    api.updateChatProject.mockResolvedValue({ data: { id: PROJECT, name: 'Amsal Foods', instructions: 'Quote in USD.' } })
    const w = await mountP()
    await w.find('[data-test="project-instructions"]').setValue('Quote in USD.')
    await w.find('[data-test="save-instructions"]').trigger('click')
    await flushPromises()
    expect(api.updateChatProject).toHaveBeenCalledWith(PROJECT, { instructions: 'Quote in USD.' })
    expect(w.text()).toContain('Saved')
  })

  it('a project that is not the person\'s reads as one that does not exist', async () => {
    api.getChatProject.mockRejectedValue({ response: { status: 404 } })
    const w = await mountP()
    expect(w.text()).toContain('does not exist, or it is not yours')
  })

  it('New chat starts a chat inside this project, keeping the selected agent', async () => {
    const w = await mountP()
    useChatStore().selectedAgentId = AGENT
    await w.find('[data-test="project-new-chat"]').trigger('click')
    expect(push).toHaveBeenCalledWith({ path: '/dashboard/chat/new', query: { project: PROJECT, agent: AGENT } })
  })

  it('lists the project files with whether each is searchable', async () => {
    const w = await mountP()
    const rows = w.findAll('[data-test="project-file"]')
    expect(rows).toHaveLength(1)
    expect(rows[0].text()).toContain('rates.pdf')
    expect(rows[0].text()).toContain('Searchable')
  })

  it('uploads picked files to this project and refreshes the list', async () => {
    api.uploadChatProjectFile.mockResolvedValue({ data: { id: FILE_6 } })
    const w = await mountP()
    api.getChatProjectFiles.mockResolvedValue({ data: [{ id: FILE_6, name: 'menu.md', status: 'ready' }, { id: FILE_5, name: 'rates.pdf', status: 'ready' }] })
    const input = w.find('[data-test="project-file-input"]')
    const file = new File(['# Menu'], 'menu.md', { type: 'text/markdown' })
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    await input.trigger('change')
    await flushPromises()
    expect(api.uploadChatProjectFile).toHaveBeenCalledWith(PROJECT, file)
    expect(w.findAll('[data-test="project-file"]')).toHaveLength(2)
  })

  it('removes a file only after the second, explicit click', async () => {
    api.deleteGenericFile.mockResolvedValue({})
    const w = await mountP()
    await w.find('[data-test="remove-file"]').trigger('click')
    expect(api.deleteGenericFile).not.toHaveBeenCalled()
    await w.find('[data-test="confirm-remove-file"]').trigger('click')
    await flushPromises()
    expect(api.deleteGenericFile).toHaveBeenCalledWith(FILE_5)
    expect(w.findAll('[data-test="project-file"]')).toHaveLength(0)
  })
  it('asks for the files a page at a time and Show more appends the page after the rows on screen', async () => {
    api.getChatProjectFiles
      .mockResolvedValueOnce({ data: { count: 2, next: 'n', results: [{ id: FILE_6, name: 'menu.md', status: 'ready' }] } })
      .mockResolvedValueOnce({ data: { count: 2, next: null, results: [{ id: FILE_5, name: 'rates.pdf', status: 'ready' }] } })
    const w = await mountP()
    expect(api.getChatProjectFiles).toHaveBeenLastCalledWith(PROJECT, { limit: 20, offset: 0 })
    await w.find('[data-test="project-more-files"]').trigger('click')
    await flushPromises()
    expect(api.getChatProjectFiles).toHaveBeenLastCalledWith(PROJECT, { limit: 20, offset: 1 })
    expect(w.findAll('[data-test="project-file"]').map((r) => r.text())).toEqual([
      expect.stringContaining('menu.md'), expect.stringContaining('rates.pdf')])
    expect(w.find('[data-test="project-more-files"]').exists()).toBe(false)
  })

  it('polls a file that is still being read, stops when it is searchable, and never after leaving', async () => {
    vi.useFakeTimers()
    try {
      api.getChatProjectFiles
        .mockResolvedValueOnce({ data: [{ id: FILE_5, name: 'rates.pdf', status: 'processing' }] })
        .mockResolvedValueOnce({ data: [{ id: FILE_5, name: 'rates.pdf', status: 'ready' }] })
      const w = await mountP()
      expect(api.getChatProjectFiles).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(4000)
      expect(api.getChatProjectFiles).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(20000)
      expect(api.getChatProjectFiles).toHaveBeenCalledTimes(2)   // ready: polling stopped

      api.getChatProjectFiles.mockResolvedValue({ data: [{ id: FILE_5, name: 'rates.pdf', status: 'processing' }] })
      const w2 = await mountP()
      const before = api.getChatProjectFiles.mock.calls.length
      w2.unmount()
      w.unmount()
      await vi.advanceTimersByTimeAsync(30000)
      expect(api.getChatProjectFiles.mock.calls.length).toBe(before)  // nothing after leaving
    } finally {
      vi.useRealTimers()
    }
  })
})
