// @vitest-environment jsdom
// The Coding Agent's chats are EDITOR tabs, as Claude Code's are in VS Code (ADM-1221, owner 2026-11-12: "want claude
// code chats as editor tabs"). The Let's Code page provides a chat-tab controller; the editor draws its tabs before the
// files, shows the chat (the page's "chat" slot) while a chat tab is in front, and keeps it mounted while a file is.
import { describe, it, expect, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { CODING_CHAT_TABS, createCodingChatTabs } from '@/stores/useCodingChatTabs'
const REPO = '00000000-0000-4000-8000-000000000004'
const SYSTEM = '00000000-0000-4000-8000-000000000005'
const CHAT_91 = '00000000-0000-4000-8000-000000000091'
const CHAT_92 = '00000000-0000-4000-8000-000000000092'

vi.mock('@/utils/lazyComponent', () => ({
  lazyComponent: () => ({ props: ['value', 'language'], template: '<div class="monaco-stub">{{ value }}</div>' }),
}))
vi.mock('../services/api', () => ({
  default: {
    getRepositoryFiles: vi.fn(() => Promise.resolve({ data: { entries: [] } })),
    getFileContent: vi.fn(() => Promise.resolve({ data: { content: 'print(1)\n' } })),
  },
}))
vi.mock('@/composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/composables/useConfirm', () => ({ confirm: vi.fn(() => Promise.resolve(true)) }))

function boundController() {
  const ctl = createCodingChatTabs()
  const handlers = {
    select: vi.fn(), newChat: vi.fn(), close: vi.fn(),
    title: (t) => t.label || 'New chat',
    state: (t) => t.state || 'idle',
    stateLabel: (t) => (t.state === 'working' ? 'Working' : 'Idle'),
    isActive: (t) => t.key === 'a',
  }
  ctl.bind(handlers)
  ctl.tabs.push({ key: 'a', id: CHAT_91, label: 'Add the cart', state: 'idle' })
  ctl.tabs.push({ key: 'b', id: CHAT_92, label: 'Fix the footer', state: 'working' })
  ctl.front = true
  return { ctl, handlers }
}

async function browser(ctl) {
  const CodeBrowser = (await import('./CodeBrowser.vue')).default
  const w = mount(CodeBrowser, {
    props: { repositoryId: REPO, systemId: SYSTEM, editable: true },
    slots: { chat: '<div class="fake-chat">the chat</div>' },
    global: {
      stubs: { Icon: true, SourceControlPanel: { template: '<div />', emits: ['open-diff', 'count'] } },
      provide: ctl ? { [CODING_CHAT_TABS]: ctl } : {},
    },
  })
  await flushPromises()
  return w
}

describe('CodeBrowser: the Coding Agent chats are editor tabs (ADM-1221)', () => {
  it('draws the chat tabs in the tab bar with their titles and what each is doing, the chat in front', async () => {
    const { ctl } = boundController()
    const w = await browser(ctl)
    const tabs = w.findAll('[data-test="cb-chat-tab"]')
    expect(tabs.map((t) => t.find('.tab-name').text())).toEqual(['Add the cart', 'Fix the footer'])
    expect(tabs[0].classes()).toContain('active')
    expect(tabs[0].attributes('aria-selected')).toBe('true')
    expect(tabs[0].find('[data-test="cb-chat-dot"]').exists()).toBe(false)         // idle: no dot
    expect(tabs[1].find('[data-test="cb-chat-dot"]').classes()).toContain('working')
    expect(w.find('[data-test="cb-chat-host"]').isVisible()).toBe(true)
    expect(w.find('.fake-chat').exists()).toBe(true)
    w.unmount()
  })

  it('a file opened comes in front; the chat stays mounted behind it; its tab brings it back', async () => {
    const { ctl, handlers } = boundController()
    const w = await browser(ctl)
    await w.vm.$.setupState.openFile('app.py')
    await flushPromises()
    expect(ctl.front).toBe(false)
    expect(w.find('.monaco-stub').exists()).toBe(true)
    expect(w.find('.fake-chat').exists()).toBe(true)                               // never unmounted: never stopped
    expect(w.find('[data-test="cb-chat-host"]').isVisible()).toBe(false)
    expect(w.findAll('[data-test="cb-chat-tab"]')[0].classes()).not.toContain('active')
    await w.findAll('[data-test="cb-chat-tab"]')[1].trigger('click')
    expect(handlers.select).toHaveBeenCalledWith(ctl.tabs[1])
    expect(ctl.front).toBe(true)
    w.unmount()
  })

  // ADM-1582 (live): after a file tab and back to the chat, the transcript was blank. The chat stayed mounted behind the
  // file with display:none, and chat-ui's VirtualList measured its rows as 0 px high and drew none when the chat came
  // back. Behind a file the chat now stays laid out, only unseen and inert. jsdom has no layout, so the test checks that
  // mechanism (never display:none) with the real VirtualList, and that its rows are drawn when the chat is back.
  it('behind a file tab the chat stays laid out (never display:none), and its rows render when it is back (ADM-1582)', async () => {
    const { h } = await import('vue')
    const { VirtualList } = await import('@aadml/chat-ui')
    const items = [{ id: 'm1', text: 'Add a cart' }, { id: 'm2', text: 'Done: the cart is in.' }]
    const { ctl } = boundController()
    const CodeBrowser = (await import('./CodeBrowser.vue')).default
    const w = mount(CodeBrowser, {
      props: { repositoryId: REPO, systemId: SYSTEM, editable: true },
      slots: { chat: () => h(VirtualList, { items }, { default: ({ item }) => h('p', { class: 'row-text' }, item.text) }) },
      global: { stubs: { Icon: true, SourceControlPanel: { template: '<div />', emits: ['open-diff', 'count'] } }, provide: { [CODING_CHAT_TABS]: ctl } },
      attachTo: document.body,
    })
    await flushPromises()
    const host = () => w.get('[data-test="cb-chat-host"]').element
    expect(w.findAll('.vl-row')).toHaveLength(2)
    expect(host().hasAttribute('inert')).toBe(false)

    await w.vm.$.setupState.openFile('app.py')
    await flushPromises()
    expect(w.find('[data-test="cb-chat-host"]').isVisible()).toBe(false)
    expect(host().style.display).not.toBe('none')                 // laid out: its rows keep their heights
    expect(host().style.visibility).toBe('hidden')
    expect(host().hasAttribute('inert')).toBe(true)               // no click, key or screen reader reaches it
    expect(host().getAttribute('aria-hidden')).toBe('true')
    expect(w.findAll('.vl-row')).toHaveLength(2)                  // the transcript is still drawn behind the file

    await w.findAll('[data-test="cb-chat-tab"]')[0].trigger('click')
    await flushPromises()
    expect(ctl.front).toBe(true)
    expect(w.find('[data-test="cb-chat-host"]').isVisible()).toBe(true)
    expect(host().getAttribute('style') || '').toBe('')
    expect(host().hasAttribute('inert')).toBe(false)
    expect(w.findAll('.vl-row').map((r) => r.text())).toEqual(['Add a cart', 'Done: the cart is in.'])
    w.unmount()
  })

  it('New chat and the close button go to the chat; closing never touches the file tabs', async () => {
    const { ctl, handlers } = boundController()
    const w = await browser(ctl)
    await w.find('[data-test="cb-new-chat"]').trigger('click')
    expect(handlers.newChat).toHaveBeenCalled()
    await w.findAll('[data-test="cb-chat-close"]')[0].trigger('click')
    expect(handlers.close).toHaveBeenCalledWith(ctl.tabs[0])
    expect(handlers.select).not.toHaveBeenCalled()                                 // the × does not open the tab
    w.unmount()
  })

  it('anywhere the page provides no chat (other uses of the editor), there are no chat tabs', async () => {
    const w = await browser(null)
    expect(w.find('[data-test="cb-chat-tab"]').exists()).toBe(false)
    expect(w.find('[data-test="cb-new-chat"]').exists()).toBe(false)
    expect(w.find('[data-test="cb-chat-host"]').isVisible()).toBe(false)
    w.unmount()
  })
})

describe('CodeBrowser: a chat in its own working copy (backend phase 7b)', () => {
  it('its tab shows the branch it works on; a chat on the shared copy shows none', async () => {
    const { ctl } = boundController()
    ctl.setBranch(CHAT_92, 'aadml/chat-92')
    const w = await browser(ctl)
    const tabs = w.findAll('[data-test="cb-chat-tab"]')
    expect(tabs[0].find('[data-test="cb-chat-branch"]').exists()).toBe(false)
    expect(tabs[1].find('[data-test="cb-chat-branch"]').text()).toBe('aadml/chat-92')
    ctl.setBranch(CHAT_92, '')                     // merged or discarded: back on the shared copy
    await flushPromises()
    expect(w.findAll('[data-test="cb-chat-tab"]')[1].find('[data-test="cb-chat-branch"]').exists()).toBe(false)
    w.unmount()
  })

  it("a chat's change from Source control opens as that chat's diff, read from its own copy", async () => {
    const api = (await import('../services/api')).default
    api.getSourceControlDiff = vi.fn(() => Promise.resolve({ data: { original: 'a', modified: 'b' } }))
    const { ctl } = boundController()
    const w = await browser(ctl)
    await w.vm.$.setupState.openDiff({ path: 'app/page.tsx', status: 'modified', chat: CHAT_92, chatLabel: 'aadml/chat-92' })
    await flushPromises()
    expect(api.getSourceControlDiff).toHaveBeenCalledWith(SYSTEM, REPO, 'app/page.tsx', { chat: CHAT_92 })
    expect(w.text()).toContain('page.tsx (aadml/chat-92)')
    w.unmount()
  })

  it("a workflow run's change opens read only from the run's own folder (run=), with no Stage buttons (ADM-1548)", async () => {
    const api = (await import('../services/api')).default
    const RUN = '00000000-0000-4000-8000-0000000000a1'
    api.getSourceControlDiff = vi.fn(() => Promise.resolve({ data: { original: 'a', modified: 'b' } }))
    api.getSourceControlHunks = vi.fn(() => Promise.resolve({ data: { unstaged: { hunks: [] }, staged: { hunks: [] } } }))
    const w = await browser(null)
    await w.vm.$.setupState.openDiff({ path: 'src/app.js', status: 'modified', run: RUN, chatLabel: 'aadml/run-a1' })
    await flushPromises()
    expect(api.getSourceControlDiff).toHaveBeenCalledWith(SYSTEM, REPO, 'src/app.js', { run: RUN })
    expect(api.getSourceControlHunks).not.toHaveBeenCalled()     // the hunks are the shared copy's: never for a run
    expect(w.text()).toContain('app.js (aadml/run-a1)')
    w.unmount()
  })

  it("a run's file it has committed says so instead of showing two equal sides", async () => {
    const api = (await import('../services/api')).default
    const RUN = '00000000-0000-4000-8000-0000000000a2'
    api.getSourceControlDiff = vi.fn(() => Promise.resolve({ data: { original: 'same', modified: 'same' } }))
    const w = await browser(null)
    await w.vm.$.setupState.openDiff({ path: 'README.md', status: 'modified', run: RUN, chatLabel: 'aadml/run-a2' })
    await flushPromises()
    expect(w.text()).toContain('The run has committed this change on its branch')
    w.unmount()
  })
})
