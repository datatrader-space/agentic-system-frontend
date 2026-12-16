// @vitest-environment jsdom
// The Let's Code chat is the SAME chat as the main agent chat (owner, 2026-11-06): the shared store streams it and
// chat-ui's Transcript draws it (AADML Code W1). This panel only points the store at the project (its socket and the shared Coding
// Agent), sends through it, and adds a project turn's own lines under the answer: the files it changed (which open
// Source control) and the running app. There is no diff card: the person commits and pushes in Source control.
import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from 'vitest'
import { nextTick, reactive } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
const REPO = '00000000-0000-4000-8000-000000000014'
const SYSTEM = '00000000-0000-4000-8000-000000000005'
const PREVIOUS_AGENT = '00000000-0000-4000-8000-000000000007'
const CODING_AGENT = '00000000-0000-4000-8000-000000003527'
const CHAT_5 = '00000000-0000-4000-8000-000000000005'
const CHAT_6 = '00000000-0000-4000-8000-000000000006'
const CHAT_31 = '00000000-0000-4000-8000-000000000031'
const CHAT_40 = '00000000-0000-4000-8000-000000000040'
const CHAT_55 = '00000000-0000-4000-8000-000000000055'
const CHAT_60 = '00000000-0000-4000-8000-000000000060'
const CHAT_70 = '00000000-0000-4000-8000-000000000070'
const CHAT_77 = '00000000-0000-4000-8000-000000000077'
const CHAT_78 = '00000000-0000-4000-8000-000000000078'
const CHAT_80 = '00000000-0000-4000-8000-000000000080'
const CHAT_88 = '00000000-0000-4000-8000-000000000088'
const CHAT_91 = '00000000-0000-4000-8000-000000000091'
const CHAT_92 = '00000000-0000-4000-8000-000000000092'
const CHAT_93 = '00000000-0000-4000-8000-000000000093'
const CHAT_94 = '00000000-0000-4000-8000-000000000094'
const CHAT_999 = '00000000-0000-4000-8000-000000000999'
const MSG_9 = '00000000-0000-4000-8000-000000000009'
const MSG_500 = '00000000-0000-4000-8000-000000000500'
const MSG_501 = '00000000-0000-4000-8000-000000000501'
const MSG_502 = '00000000-0000-4000-8000-000000000502'
const MSG_503 = '00000000-0000-4000-8000-000000000503'
const MSG_504 = '00000000-0000-4000-8000-000000000504'
const MSG_610 = '00000000-0000-4000-8000-000000000610'
const MSG_902 = '00000000-0000-4000-8000-000000000902'
const DIFF_9 = '00000000-0000-4000-8001-000000000009'

const chat = reactive({
  messages: [], hitlRequests: [], isBusy: false, connectionLost: false, conversationId: null,
  repoId: 0, newChatRepoId: null, selectedAgentId: PREVIOUS_AGENT, surfaceHandler: null, todos: [],
  parkedRuns: {}, parkedFrameHandler: null, keepRunsOnLeave: false,
  reset: vi.fn(function () { chat.messages = [] }), setAgent: vi.fn((id) => { chat.selectedAgentId = id }),
  sendMessage: vi.fn(() => Promise.resolve(true)), sendRaw: vi.fn(), stop: vi.fn(), openConversation: vi.fn(),
  respondHitl: vi.fn(), dismissHitl: vi.fn(), skipHitl: vi.fn(),
  pendingAttachments: [], refreshRestorePoints: vi.fn(),
  turnMode: 'chat',
  setTurnMode: vi.fn(function (m) { chat.turnMode = m }),
  addAttachments: vi.fn(function (files) { chat.pendingAttachments.push(...Array.from(files).map((f) => ({ name: f.name, file: f }))) }),
  removeAttachment: vi.fn(function (i) { chat.pendingAttachments.splice(i, 1) }),
  nextSuggestion: null, cacheExpiresAt: null,
  dismissNextSuggestion: vi.fn(function () { chat.nextSuggestion = null }),
})
vi.mock('@/stores/useChatStore', () => ({ useChatStore: () => chat }))
vi.mock('@/services/api', () => ({
  default: {
    unifiedConfig: vi.fn(() => Promise.resolve({ data: { agent_id: CODING_AGENT } })),
    getProjectPreview: vi.fn(() => Promise.resolve({ data: { url: 'https://3000-abcdefgh12345678.proxy.x' } })),
    getConversations: vi.fn(() => Promise.resolve({ data: [] })),
    getChatWorktrees: vi.fn(() => Promise.resolve({ data: { worktrees: [], count: 0, into: 'main' } })),
    restoreLetsCodeMessage: vi.fn(() => Promise.resolve({ data: { restored: true } })),
    getRepositoryFiles: vi.fn(() => Promise.resolve({ data: { entries: [
      { name: 'views.py', path: 'app/views.py', type: 'file' }, { name: 'app', path: 'app', type: 'directory' }] } })),
  },
}))
const confirmMock = vi.hoisted(() => vi.fn(() => Promise.resolve(true)))
vi.mock('@/composables/useConfirm', () => ({ confirm: confirmMock }))
vi.mock('@/composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))
vi.mock('@/composables/useVoiceInput', () => ({
  useVoiceInput: () => new Proxy({}, { get: (_t, k) => (k === 'toggle' ? () => {} : { value: false }) }),
}))

// The project's permission card, by its own name (chat-ui has a PermissionCard of its own, not used here).
const PermissionCardStub = { name: 'LcPermissionCard', props: ['requests'], emits: ['respond'], template: '<div class="pc-stub" />' }
// The main chat's share sheet, by its own name (it is fetched lazily).
const ShareModalStub = { name: 'ShareModal', props: ['open', 'conversationId', 'title', 'upToMessageId'], emits: ['close'], template: '<div class="share-stub" />' }
// The report form (ADM-1482), by its own name: its own test drives it (LcReportDialog.test.js).
const ReportStub = { name: 'LcReportDialog', props: ['open', 'kind', 'args', 'error', 'model', 'conversationId', 'title'],
                     emits: ['update:open'], template: '<div class="report-stub" />' }
const stubs = { Icon: true, HITLModal: true, PermissionCard: PermissionCardStub, AgentModelPicker: true, ShareModal: ShareModalStub,
                LcReportDialog: ReportStub }

// The page's chat-tab controller (the editor draws its tabs); each mount gets a fresh one, as each page does.
let ctl = null
async function mountChat(opts = {}) {
  const Chat = (await import('./UnifiedAgentChat.vue')).default
  const { CODING_CHAT_TABS, createCodingChatTabs } = await import('@/stores/useCodingChatTabs')
  ctl = createCodingChatTabs()
  const w = mount(Chat, { props: { systemId: SYSTEM, repoId: REPO, crsReady: true }, ...opts,
                          global: { stubs, provide: { [CODING_CHAT_TABS]: ctl } } })
  await flushPromises()
  return w
}

// The panel's first import compiles its whole tree (the shared chat list, the composer, Monaco's loaders) and took
// 9 s on a loaded machine, past the 5 s a test gets: compile it once before the tests, with the time it needs.
beforeAll(async () => { await import('./UnifiedAgentChat.vue') }, 120000)

beforeEach(() => {
  chat.nextSuggestion = null; chat.isBusy = false
  chat.messages = []; chat.repoId = 0; chat.selectedAgentId = PREVIOUS_AGENT; chat.surfaceHandler = null; chat.pendingAttachments = []
  vi.clearAllMocks()
})

describe('UnifiedAgentChat on the shared chat', () => {
  it('points the shared chat at the project and the shared Coding Agent, and gives it back on close', async () => {
    const w = await mountChat()
    expect(chat.repoId).toBe(REPO)
    expect(chat.newChatRepoId).toBe(REPO)
    expect(chat.setAgent).toHaveBeenCalledWith(CODING_AGENT)
    expect(typeof chat.surfaceHandler).toBe('function')
    w.unmount()
    expect(chat.surfaceHandler).toBe(null)
    expect(chat.repoId).toBe(0)
    expect(chat.newChatRepoId).toBe(null)
    expect(chat.selectedAgentId).toBe(PREVIOUS_AGENT)
  })

  it('sends through the shared chat, with no mode of its own', async () => {
    const w = await mountChat()
    await w.find('textarea').setValue('fix the header')
    await w.find('[data-test="composer-send"]').trigger('click')
    await flushPromises()
    expect(chat.sendMessage).toHaveBeenCalledWith('fix the header')
    expect(w.text()).not.toContain('Ask')
    w.unmount()
  })

  it('opens on Work, and offers the shared Chat / Work switch (Plan is in the Mode menu, owner 2026-11-19)', async () => {
    chat.turnMode = 'chat'
    const w = await mountChat()
    expect(chat.setTurnMode).toHaveBeenCalledWith('work')   // the Coding Agent's project chats work by default
    const labels = w.findAll('[role="radio"]').map((b) => b.text().trim())
    expect(labels).toEqual(['Chat', 'Work'])
    w.unmount()
  })

  it('puts the changed files and the running app under the answer they belong to, and leaves other frames to the chat', async () => {
    const w = await mountChat()
    chat.messages = [{ id: 'u1', role: 'user', content: 'run it' }, { id: 'a1', role: 'assistant', content: 'done' }]
    await flushPromises()
    const files = [{ path: 'app/page.tsx', status: 'modified' }, { path: 'app/new.tsx', status: 'added' }]
    expect(chat.surfaceHandler({ type: 'lets_code_changes', files, total: 2 })).toBe(true)
    expect(chat.surfaceHandler({ type: 'lets_code_preview', port: 3000 })).toBe(true)
    expect(chat.surfaceHandler({ type: 'assistant_message_chunk', chunk: 'x' })).toBe(false)
    expect(chat.surfaceHandler({ type: 'proposed_diff', proposed_diff_id: DIFF_9 })).toBe(false)
    await flushPromises()
    expect(w.find('.ai-changes-text').text()).toBe('Changed 2 files: page.tsx, new.tsx')
    expect(w.text()).toContain('The app is running on port 3000')
    expect(w.emitted('changes')).toHaveLength(1)
    w.unmount()
  })

  it('says when earlier changes are still waiting to be committed, and opens Source control on View changes', async () => {
    const w = await mountChat()
    chat.messages = [{ id: 'a1', role: 'assistant', content: 'done' }]
    chat.surfaceHandler({ type: 'lets_code_changes', files: [{ path: 'README.md', status: 'modified' }], total: 4 })
    await flushPromises()
    expect(w.find('.ai-changes-text').text()).toBe('Changed 1 file: README.md · 3 more changes not committed')
    await w.find('.ai-changes-open').trigger('click')
    expect(w.emitted('view-changes')).toHaveLength(1)
    w.unmount()
  })

  it('says a turn changed no files when it wrote nothing', async () => {
    const w = await mountChat()
    chat.messages = [{ id: 'a1', role: 'assistant', content: 'done' }]
    chat.surfaceHandler({ type: 'lets_code_changes', files: [], total: 0 })
    await flushPromises()
    expect(w.find('.ai-changes-text').text()).toBe('No files changed in this turn')
    w.unmount()
  })

  it('Open preview asks the page for its Preview tab on that port, never a sandbox link (ADM-1205 phase D)', async () => {
    const api = (await import('@/services/api')).default
    const w = await mountChat()
    chat.messages = [{ id: 'a1', role: 'assistant', content: 'done' }]
    chat.surfaceHandler({ type: 'lets_code_preview', port: 3000 })
    await flushPromises()
    const open = vi.spyOn(window, 'open')
    await w.find('.ai-preview-open').trigger('click')
    await flushPromises()
    expect(w.emitted('open-preview')).toEqual([[3000]])
    expect(open).not.toHaveBeenCalled()
    expect(api.getProjectPreview).not.toHaveBeenCalled()      // the Preview tab asks, each time it opens
    open.mockRestore()
    w.unmount()
  })

  // Phase 8 run 3, finding 34: a card from turn 1 kept live Allow buttons on later turns.
  it('a permission card from an earlier turn shows as expired once another turn starts', async () => {
    const w = await mountChat()
    chat.surfaceHandler({ type: 'permission_request', card: { capability: 'run_command', command: 'npm i', reason: 'it installs packages' } })
    await flushPromises()
    const card = () => w.findComponent(PermissionCardStub).props('requests')
    expect(card().map((r) => r.expired)).toEqual([false])
    expect(chat.surfaceHandler({ type: 'turn_started', conversation_id: CHAT_5, message_id: MSG_9 })).toBe(false)
    await flushPromises()
    expect(card().map((r) => r.expired)).toEqual([true])
    w.unmount()
  })

  // ADM-1185 / ADM-1200: only the end-of-turn card for a protected file's values runs the request again on Allow;
  // an action the agent is about to take pauses on the shared approval card and the same run goes on, never re-sent.
  it('runs the request again on Allow only for a protected file card, never for an action card', async () => {
    const w = await mountChat()
    await w.find('textarea').setValue('read the config')
    await w.find('[data-test="composer-send"]').trigger('click')
    await flushPromises()
    chat.sendMessage.mockClear()
    chat.surfaceHandler({ type: 'permission_request', card: { capability: 'access_secret', path: '.env' } })
    await flushPromises()
    const card = w.findComponent(PermissionCardStub)
    card.vm.$emit('respond', { card: { capability: 'run_command', command: 'curl x' }, choice: 'allow_once' })
    await flushPromises()
    expect(chat.sendRaw).toHaveBeenCalledWith(expect.objectContaining({ type: 'permission_response' }))
    expect(chat.sendMessage).not.toHaveBeenCalled()
    card.vm.$emit('respond', { card: { capability: 'access_secret', path: '.env' }, choice: 'deny' })
    await flushPromises()
    expect(chat.sendMessage).not.toHaveBeenCalled()
    card.vm.$emit('respond', { card: { capability: 'access_secret', path: '.env' }, choice: 'allow_project' })
    await flushPromises()
    expect(chat.sendMessage).toHaveBeenCalledWith('read the config')
    w.unmount()
  })
})

describe('UnifiedAgentChat: reopening a project continues its last chat (ADM-1209)', () => {
  // Each open used to start a blank chat, so every page load made a new conversation (2026-11-11).
  const open = async () => (await import('@/services/api')).default

  beforeEach(() => { chat.conversationId = null; chat.isBusy = false })

  it('opens the newest of this project\'s chats', async () => {
    const api = await open()
    api.getConversations.mockResolvedValueOnce({ data: [{ id: CHAT_88 }, { id: CHAT_70 }] })
    const w = await mountChat()
    expect(api.getConversations).toHaveBeenCalledWith({ repository: REPO })
    expect(chat.openConversation).toHaveBeenCalledWith(CHAT_88)
    expect(chat.repoId).toBe(REPO)                     // the chat stays on this project's socket
    w.unmount()
  })

  it('a project with no chat yet starts blank', async () => {
    const api = await open()
    api.getConversations.mockResolvedValueOnce({ data: { results: [] } })
    const w = await mountChat()
    expect(chat.openConversation).not.toHaveBeenCalled()
    w.unmount()
  })

  it('never replaces a chat already begun, or a New chat pressed while the last one loads', async () => {
    const api = await open()
    let resolve
    api.getConversations.mockImplementationOnce(() => new Promise((r) => { resolve = r }))
    const w = await mountChat()
    ctl.newChat()                                    // the editor's New chat button
    resolve({ data: [{ id: CHAT_88 }] })
    await flushPromises()
    expect(chat.openConversation).not.toHaveBeenCalled()
    w.unmount()

    api.getConversations.mockImplementationOnce(() => new Promise((r) => { resolve = r }))
    const w2 = await mountChat()
    chat.messages = [{ id: 1, role: 'user', content: 'hi' }]        // the person already sent something
    resolve({ data: [{ id: CHAT_88 }] })
    await flushPromises()
    expect(chat.openConversation).not.toHaveBeenCalled()
    w2.unmount()
  })

  it('a failed history read leaves the blank chat', async () => {
    const api = await open()
    api.getConversations.mockRejectedValueOnce(new Error('offline'))
    const w = await mountChat()
    expect(chat.openConversation).not.toHaveBeenCalled()
    w.unmount()
  })
})

describe('UnifiedAgentChat: restore to before a message (AGENT_ENGINE_CAPABILITIES_PLAN.md section 9)', () => {
  const apiOf = async () => (await import('@/services/api')).default
  const notifyOf = async () => (await import('@/composables/useNotify')).notify
  const thread = () => [
    { id: 'u1', serverId: MSG_501, role: 'user', content: 'add a route', restoreCheckpointId: 'cp-1' },
    { id: 'a1', serverId: MSG_502, role: 'assistant', content: 'Added.' },
    { id: 'u2', serverId: MSG_503, role: 'user', content: 'thanks' },
  ]

  beforeEach(() => { chat.conversationId = null; chat.isBusy = false; chat.todos = [] })

  it('offers it only on a user message that has a restore point', async () => {
    const w = await mountChat()
    chat.messages = thread()
    await flushPromises()
    const buttons = w.findAll('[data-test="restore-message"]')
    expect(buttons).toHaveLength(1)
    expect(buttons[0].text()).toBe('Restore to before this message')
    w.unmount()
  })

  it('offers Review changes beside it, kept after a reload (no turn card needed, ADM-1314)', async () => {
    const w = await mountChat()
    chat.conversationId = CHAT_31
    chat.messages = thread()                                     // as read back from history: no lcCard anywhere
    await flushPromises()
    const review = w.findAll('[data-test="review-message"]')
    expect(review).toHaveLength(1)
    expect(review[0].text()).toBe('Review changes')
    await review[0].trigger('click')
    expect(w.emitted('review-changes')).toEqual([[{ messageId: MSG_501, conversationId: CHAT_31, count: null }]])
    w.unmount()
  })

  it('asks first, and does nothing when the person cancels', async () => {
    const api = await apiOf()
    confirmMock.mockResolvedValueOnce(false)
    const w = await mountChat()
    chat.messages = thread()
    await flushPromises()
    await w.get('[data-test="restore-message"]').trigger('click')
    await flushPromises()
    expect(confirmMock).toHaveBeenCalledOnce()
    expect(confirmMock.mock.calls[0][0].message).toBe(
      "Restore the project's files to how they were before this message? Changes made after it are discarded. Files that git ignores are not touched.")
    expect(api.restoreLetsCodeMessage).not.toHaveBeenCalled()
    expect(w.emitted('changes')).toBeUndefined()
    w.unmount()
  })

  it('on confirm restores through the server, says Restored and refreshes the files and Source control', async () => {
    const api = await apiOf()
    const notify = await notifyOf()
    confirmMock.mockResolvedValueOnce(true)
    const w = await mountChat()
    chat.messages = thread()
    await flushPromises()
    await w.get('[data-test="restore-message"]').trigger('click')
    await flushPromises()
    expect(api.restoreLetsCodeMessage).toHaveBeenCalledExactlyOnceWith(REPO, MSG_501)
    expect(notify.success).toHaveBeenCalledWith('Restored')
    expect(w.emitted('changes')).toHaveLength(1)        // LetsCode.vue's onChanges: codeBrowser.refresh()
    w.unmount()
  })

  it("shows the server's error text when the restore fails", async () => {
    const api = await apiOf()
    const notify = await notifyOf()
    confirmMock.mockResolvedValueOnce(true)
    api.restoreLetsCodeMessage.mockRejectedValueOnce({ response: { data: { error: 'That checkpoint is gone.' } } })
    const w = await mountChat()
    chat.messages = thread()
    await flushPromises()
    await w.get('[data-test="restore-message"]').trigger('click')
    await flushPromises()
    expect(notify.error).toHaveBeenCalledWith('That checkpoint is gone.')
    expect(notify.success).not.toHaveBeenCalled()
    expect(w.emitted('changes')).toBeUndefined()
    w.unmount()
  })

  it('waits while the agent is working', async () => {
    const w = await mountChat()
    chat.messages = thread()
    chat.isBusy = true
    await flushPromises()
    expect(w.get('[data-test="restore-message"]').attributes('disabled')).toBeDefined()
    w.unmount()
  })
})

describe('UnifiedAgentChat: the task list (AGENT_ENGINE_CAPABILITIES_PLAN.md section 7)', () => {
  beforeEach(() => { chat.conversationId = null; chat.isBusy = false; chat.todos = [] })

  it("shows the shared chat's task list above the composer, and follows it live", async () => {
    chat.isStreaming = true
    const w = await mountChat()
    expect(w.find('[data-test="task-list"]').exists()).toBe(false)
    chat.todos = [
      { content: 'Read the router', status: 'completed', activeForm: '' },
      { content: 'Add the route', status: 'in_progress', activeForm: 'Adding the route' },
    ]
    await flushPromises()
    expect(w.get('[data-test="task-count"]').text()).toBe('1 of 2 done')
    expect(w.get('.ctl-now').text()).toBe('Adding the route')
    // ADM-1296: it spins only while the turn is live.
    chat.isStreaming = false
    await flushPromises()
    expect(w.get('.ctl-now').text()).toBe('Add the route')
    expect(w.find('[data-test="task-spinner"]').exists()).toBe(false)
    chat.todos = [{ content: 'Read the router', status: 'completed', activeForm: '' }, { content: 'Add the route', status: 'completed', activeForm: '' }]
    await flushPromises()
    expect(w.get('[data-test="task-count"]').text()).toBe('2 of 2 done')
    w.unmount()
  })
})

describe('UnifiedAgentChat: files and images go with a message (ADM-1205 phase E)', () => {
  beforeEach(() => { chat.conversationId = null; chat.isBusy = false; chat.todos = [] })

  it('the paperclip, a drop and the chips use the main chat store; files alone can be sent', async () => {
    const w = await mountChat()
    const input = w.get('input[type="file"]')
    const f = new File(['img'], 'screen.png', { type: 'image/png' })
    Object.defineProperty(input.element, 'files', { value: [f], configurable: true })
    await input.trigger('change')
    expect(chat.addAttachments).toHaveBeenCalledWith([f])
    expect(w.findAll('.attach-chip').map((c) => c.text())).toEqual([expect.stringContaining('screen.png')])
    const send = w.get('[aria-label="Send"]')
    expect(send.attributes('disabled')).toBeUndefined()
    await send.trigger('click')
    await flushPromises()
    expect(chat.sendMessage).toHaveBeenCalledWith('')

    const doc = new File(['d'], 'spec.pdf', { type: 'application/pdf' })
    await w.get('.uac-box').trigger('drop', { dataTransfer: { types: ['Files'], files: [doc] } })
    expect(chat.addAttachments).toHaveBeenLastCalledWith([doc])
    await w.get('[aria-label="Remove spec.pdf"]').trigger('click')
    expect(chat.removeAttachment).toHaveBeenCalled()
    w.unmount()
  })

  it('nothing is attached while the agent is working', async () => {
    chat.isBusy = true
    const w = await mountChat()
    // The Composer's paperclip asks for the file picker; the page opens none while the agent works.
    const click = vi.spyOn(HTMLInputElement.prototype, 'click')
    await w.get('button[aria-label="Attach images or files"]').trigger('click')
    expect(click).not.toHaveBeenCalled()
    click.mockRestore()
    await w.get('.uac-box').trigger('drop', { dataTransfer: { types: ['Files'], files: [new File(['x'], 'a.txt')] } })
    expect(chat.addAttachments).not.toHaveBeenCalled()
    w.unmount()
  })
})

describe('UnifiedAgentChat: @ mentions and the selection reach the agent as code context (ADM-1205 phase E)', () => {
  beforeEach(() => { chat.conversationId = null; chat.isBusy = false; chat.todos = []; localStorage.clear() })

  const typeInBox = async (w, text) => {
    const box = w.get('textarea')
    box.element.value = text
    box.element.selectionStart = box.element.selectionEnd = text.length
    await box.trigger('input')
    await flushPromises()
    await box.trigger('keyup')
  }

  it('@ searches the project like Go to file; Enter picks (never sends); the file goes with the message', async () => {
    const api = (await import('@/services/api')).default
    const w = await mountChat()
    await typeInBox(w, 'explain @views')
    await new Promise((r) => setTimeout(r, 160))
    await flushPromises()
    expect(api.getRepositoryFiles).toHaveBeenCalledWith(SYSTEM, REPO, { search: 'views' })
    // The Composer's `@` menu lists the project's files, under its heading.
    expect(w.findAll('.cp-menu-row').map((li) => li.text())).toEqual([expect.stringContaining('views.py')])
    expect(w.get('.cp-menu-head').text()).toBe('Files and context')
    await w.get('textarea').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(chat.sendMessage).not.toHaveBeenCalled()
    expect(w.get('textarea').element.value).toBe('explain @app/views.py ')
    await w.get('textarea').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(chat.sendMessage).toHaveBeenCalledWith('explain @app/views.py', { codeContext: { files: ['app/views.py'], selection: undefined } })
    w.unmount()
  })

  it('a mention deleted from the text is not sent; Escape closes the list', async () => {
    const w = await mountChat()
    await typeInBox(w, '@vie')
    await new Promise((r) => setTimeout(r, 160))
    await flushPromises()
    await w.get('textarea').trigger('keydown', { key: 'Escape' })
    expect(w.get('.cp-menu').isVisible()).toBe(false)
    await typeInBox(w, 'just text')
    await w.get('textarea').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(chat.sendMessage).toHaveBeenCalledWith('just text')
    w.unmount()
  })

  it('the editor selection shows as a chip and is sent with the next message, then cleared', async () => {
    const w = await mountChat()
    w.vm.addSelection({ path: 'app/views.py', start_line: 10, end_line: 24, text: 'def index(request):' })
    await flushPromises()
    expect(w.get('[data-test="uac-selection"]').text()).toContain('views.py:10-24')
    await typeInBox(w, 'why is this slow?')
    await w.get('textarea').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(chat.sendMessage).toHaveBeenCalledWith('why is this slow?', { codeContext: { files: [], selection: {
      path: 'app/views.py', start_line: 10, end_line: 24, text: 'def index(request):' } } })
    expect(w.find('[data-test="uac-selection"]').exists()).toBe(false)
    w.unmount()
  })
})

describe('UnifiedAgentChat: the editor context goes with every message (ADM-1568)', () => {
  // What the page's CodeBrowser gives (utils/codeMentions.editorContextOf): read when the message is sent.
  const dirtyText = "def index(request):\n    return render(request, 'new.html')\n"
  const EDITOR = { active: { path: 'app/views.py' }, selection: null }
  async function mountWithEditor(read = () => EDITOR, file = 'app/views.py') {
    const editorContext = vi.fn(read)
    const w = await mountChat({ props: { systemId: SYSTEM, repoId: REPO, crsReady: true, editorFile: file, editorContext } })
    return { w, editorContext }
  }
  async function sendText(w, text) {
    await w.find('textarea').setValue(text)
    await w.find('[data-test="composer-send"]').trigger('click')
    await flushPromises()
  }

  it('is sent by itself, naming the project and the active file (as Claude Code: path and selection only)', async () => {
    const { w, editorContext } = await mountWithEditor()
    expect(w.get('[data-test="uac-editor-file"]').text()).toContain('views.py')
    await sendText(w, 'why does this fail?')
    expect(editorContext).toHaveBeenCalledTimes(1)
    expect(chat.sendMessage).toHaveBeenCalledWith('why does this fail?', { codeContext: { files: [], selection: undefined,
      editor: { repo_id: REPO, ...EDITOR } } })
    w.unmount()
  })

  it('the chip\'s × leaves it out of that one message only', async () => {
    const { w, editorContext } = await mountWithEditor()
    await w.get('[data-test="uac-editor-file-x"]').trigger('click')
    expect(w.find('[data-test="uac-editor-file"]').exists()).toBe(false)
    await sendText(w, 'a general question')
    expect(chat.sendMessage).toHaveBeenLastCalledWith('a general question')
    expect(editorContext).not.toHaveBeenCalled()
    // The next message has it again.
    expect(w.find('[data-test="uac-editor-file"]').exists()).toBe(true)
    await sendText(w, 'and this file?')
    expect(chat.sendMessage).toHaveBeenLastCalledWith('and this file?', { codeContext: { files: [], selection: undefined,
      editor: { repo_id: REPO, ...EDITOR } } })
    w.unmount()
  })

  it('goes beside "Ask the Coding Agent about this", which keeps working as before', async () => {
    const { w } = await mountWithEditor()
    w.vm.addSelection({ path: 'app/views.py', start_line: 1, end_line: 2, text: dirtyText })
    await flushPromises()
    await sendText(w, 'explain')
    expect(chat.sendMessage).toHaveBeenCalledWith('explain', { codeContext: { files: [],
      selection: { path: 'app/views.py', start_line: 1, end_line: 2, text: dirtyText }, editor: { repo_id: REPO, ...EDITOR } } })
    w.unmount()
  })

  it('with no file open in the editor there is no chip and nothing extra is sent', async () => {
    const { w } = await mountWithEditor(() => null, '')
    expect(w.find('[data-test="uac-editor-file"]').exists()).toBe(false)
    await sendText(w, 'hello')
    expect(chat.sendMessage).toHaveBeenCalledWith('hello')
    w.unmount()
  })
})

describe('UnifiedAgentChat: the editor shares all its metadata, contents only when asked (owner 2026-12-16)', () => {
  const CTX = { v: 1, active: { path: 'app/views.py' }, selection: null, cursor: { path: 'app/views.py', line: 12, column: 3 },
    open_tabs: [{ path: 'app/views.py', active: true, dirty: true, buffer_version: '1:5:abc' },
                { path: 'app/models.py', active: false, dirty: false, buffer_version: null }], withheld: [] }
  async function mountEditor(extra = {}) {
    const props = { systemId: SYSTEM, repoId: REPO, crsReady: true, editorFile: 'app/views.py', editorContext: () => CTX,
      editorShared: CTX, editorBuffer: vi.fn(() => ({ open: true, dirty: true, buffer_version: '1:5:abc', content: 'draft' })),
      editorReplaced: vi.fn(), editorAct: vi.fn(() => Promise.resolve(true)), ...extra }
    const w = await mountChat({ props })
    chat.conversationId = CHAT_5
    return { w, props }
  }
  beforeEach(() => { chat.sendRaw.mockClear(); chat.respondHitl.mockClear(); chat.hitlRequests = [] })
  afterEach(() => { chat.hitlRequests = []; chat.conversationId = null })

  it('the chip says what goes: the cursor line, the other tabs and the unsaved ones; × leaves it all out once', async () => {
    const { w } = await mountEditor()
    expect(w.get('[data-test="uac-editor-file"]').text()).toContain('views.py:12 · +1 tab · 1 unsaved')
    await w.get('[data-test="uac-editor-file-x"]').trigger('click')
    expect(w.find('[data-test="uac-editor-file"]').exists()).toBe(false)
    w.unmount()
  })

  it("answers the server's buffer request for this chat at once, over the chat's socket", async () => {
    const { w, props } = await mountEditor()
    expect(chat.surfaceHandler({ type: 'editor_buffer_request', conversation_id: CHAT_5, request_id: 'rq1',
      path: 'app/views.py', want: 'content' })).toBe(true)
    expect(props.editorBuffer).toHaveBeenCalledWith('app/views.py', 'content')
    expect(chat.sendRaw).toHaveBeenCalledWith({ type: 'editor_buffer_response', conversation_id: CHAT_5, request_id: 'rq1',
      path: 'app/views.py', open: true, dirty: true, buffer_version: '1:5:abc', content: 'draft' })
    w.unmount()
  })

  const sentOfType = (type) => chat.sendRaw.mock.calls.map((c) => c[0]).filter((f) => f && f.type === type)

  it("another chat's request is not answered", async () => {
    const { w, props } = await mountEditor()
    chat.surfaceHandler({ type: 'editor_buffer_request', conversation_id: CHAT_6, request_id: 'rq2', path: 'a.py', want: 'content' })
    expect(props.editorBuffer).not.toHaveBeenCalled()
    expect(sentOfType('editor_buffer_response')).toEqual([])
    w.unmount()
  })

  it('an editor page says it has the editor for its chat, again every 20 s, and takes it back on leaving', async () => {
    vi.useFakeTimers()
    try {
      const { w } = await mountEditor()
      await nextTick()
      expect(sentOfType('editor_presence')).toEqual([{ type: 'editor_presence', conversation_id: CHAT_5, editor: true }])
      vi.advanceTimersByTime(20000)
      expect(sentOfType('editor_presence')).toHaveLength(2)
      chat.conversationId = CHAT_6
      await nextTick()
      expect(sentOfType('editor_presence').slice(-2)).toEqual([
        { type: 'editor_presence', conversation_id: CHAT_5, editor: false },
        { type: 'editor_presence', conversation_id: CHAT_6, editor: true }])
      w.unmount()
      expect(sentOfType('editor_presence').at(-1)).toEqual({ type: 'editor_presence', conversation_id: CHAT_6, editor: false })
    } finally {
      vi.useRealTimers()
    }
  })

  it('the phone view (no editor) says nothing; an editor page without the tab answers not open', async () => {
    const { w: phone } = await mountEditor({ editorBuffer: null })
    await nextTick()
    chat.surfaceHandler({ type: 'editor_buffer_request', conversation_id: CHAT_5, request_id: 'rq3', path: 'a.py', want: 'state' })
    expect(chat.sendRaw).not.toHaveBeenCalled()              // never registers as an editor page, never answers
    phone.unmount()
    const closed = vi.fn(() => ({ open: false, dirty: false, buffer_version: null, content: null }))
    const { w: desk } = await mountEditor({ editorBuffer: closed })
    chat.surfaceHandler({ type: 'editor_buffer_request', conversation_id: CHAT_5, request_id: 'rq4', path: 'a.py', want: 'content' })
    expect(closed).toHaveBeenCalledWith('a.py', 'content')
    expect(chat.sendRaw).toHaveBeenCalledWith({ type: 'editor_buffer_response', conversation_id: CHAT_5, request_id: 'rq4',
      path: 'a.py', open: false, dirty: false, buffer_version: null, content: null })
    desk.unmount()
  })

  it('the agent saved over unsaved text: the tab is told which version it had, and a delete', async () => {
    const { w, props } = await mountEditor()
    chat.surfaceHandler({ type: 'editor_buffer_replaced', conversation_id: CHAT_5, path: 'app/views.py', buffer_version: '1:5:abc' })
    expect(props.editorReplaced).toHaveBeenLastCalledWith('app/views.py', '1:5:abc', { deleted: false })
    chat.surfaceHandler({ type: 'editor_buffer_replaced', conversation_id: CHAT_5, path: 'app/old.py', deleted: true })
    expect(props.editorReplaced).toHaveBeenLastCalledWith('app/old.py', null, { deleted: true })
    // A restore or an image save: no version, not a delete: read from disk.
    chat.surfaceHandler({ type: 'editor_buffer_replaced', conversation_id: CHAT_5, path: 'logo.svg', buffer_version: null, deleted: false })
    expect(props.editorReplaced).toHaveBeenLastCalledWith('logo.svg', null, { deleted: false })
    w.unmount()
  })

  const unsavedCard = { request_id: 'h1', response_type: 'binary', payload: { kind: 'tool_approval',
    coding: { capability: 'editor_unsaved', path: 'app/views.py', choices: ['save_mine', 'discard_mine', 'apply_on_top'] } } }
  it.each(['save_mine', 'discard_mine', 'apply_on_top'])('"%s": the editor acts first, then the answer goes', async (choice) => {
    const { w, props } = await mountEditor()
    chat.hitlRequests = [unsavedCard]
    await flushPromises()
    const answer = { request_id: 'h1', response_value: { approved: true, scope: 'editor', choice }, feedback: '' }
    w.findComponent({ name: 'HITLModal' }).vm.$emit('respond', answer)
    await flushPromises()
    expect(props.editorAct).toHaveBeenCalledWith('app/views.py', choice)
    expect(chat.respondHitl).toHaveBeenCalledWith(answer)
    w.unmount()
  })

  it('a save that failed keeps the card; Decline goes as it is', async () => {
    const { w, props } = await mountEditor({ editorAct: vi.fn(() => Promise.resolve(false)) })
    chat.hitlRequests = [unsavedCard]
    await flushPromises()
    const modal = w.findComponent({ name: 'HITLModal' })
    modal.vm.$emit('respond', { request_id: 'h1', response_value: { approved: true, scope: 'editor', choice: 'save_mine' } })
    await flushPromises()
    expect(props.editorAct).toHaveBeenCalled()
    expect(chat.respondHitl).not.toHaveBeenCalled()
    modal.vm.$emit('respond', { request_id: 'h1', response_value: false, feedback: '' })
    await flushPromises()
    expect(chat.respondHitl).toHaveBeenCalledWith({ request_id: 'h1', response_value: false, feedback: '' })
    w.unmount()
  })
})

describe('UnifiedAgentChat: the chats are editor tabs, several running at once (ADM-1221)', () => {
  // The editor's tab bar draws the controller's tabs and calls these; the chat panel answers them.
  const open = async () => (await import('@/services/api')).default

  beforeEach(() => {
    chat.conversationId = null; chat.isBusy = false; chat.parkedRuns = {}; chat.messages = []
    chat.openConversation = vi.fn(async (id) => { chat.conversationId = String(id) })
    try { localStorage.clear() } catch { /* no storage */ }
  })

  it('binds the tabs while the project is open and puts the chat in front; unbinds on close', async () => {
    const w = await mountChat()
    expect(ctl.bound).toBe(true)
    expect(ctl.front).toBe(true)
    expect(ctl.tabs).toHaveLength(1)
    w.unmount()
    expect(ctl.bound).toBe(false)
    expect(ctl.tabs).toHaveLength(0)
  })

  it('New chat opens a new tab and never stops the chat that is running', async () => {
    const api = await open()
    api.getConversations.mockResolvedValueOnce({ data: [{ id: CHAT_88, title: 'Add the cart' }] })
    const w = await mountChat()
    chat.isBusy = true
    ctl.newChat()
    await flushPromises()
    expect(chat.stop).not.toHaveBeenCalled()
    expect(chat.reset).toHaveBeenCalled()
    expect(ctl.tabs).toHaveLength(2)
    expect(ctl.title(ctl.tabs[0])).toBe('Add the cart')
    expect(ctl.title(ctl.tabs[1])).toBe('New chat')
    w.unmount()
  })

  it('a tab opens its chat, and a chat from Chat history gets a tab of its own, in front', async () => {
    const api = await open()
    api.getConversations.mockResolvedValue({ data: [{ id: CHAT_88, title: 'Add the cart' }, { id: CHAT_70, title: 'Fix the footer' }] })
    const w = await mountChat()
    expect(chat.openConversation).toHaveBeenCalledWith(CHAT_88)
    ctl.showFiles()
    await w.find('button[aria-label="Chat history"]').trigger('click')
    await flushPromises()
    await w.findAll('.uac-hitem').find((b) => b.text().includes('Fix the footer')).trigger('click')
    await flushPromises()
    expect(chat.openConversation).toHaveBeenLastCalledWith(CHAT_70)
    expect(ctl.front).toBe(true)
    expect(ctl.tabs.map((t) => ctl.title(t))).toEqual(['Add the cart', 'Fix the footer'])
    await ctl.select(ctl.tabs[0])
    await flushPromises()
    expect(chat.openConversation).toHaveBeenLastCalledWith(CHAT_88)
    expect(ctl.isActive(ctl.tabs[0])).toBe(true)
    api.getConversations.mockReset()
    api.getConversations.mockImplementation(() => Promise.resolve({ data: [] }))
    w.unmount()
  })

  it('a chat running in the background shows its state on its tab', async () => {
    const api = await open()
    api.getConversations.mockResolvedValueOnce({ data: [{ id: CHAT_88 }, { id: CHAT_70 }] })
    localStorage.setItem(`aadml.lc.tabs.${REPO}`, JSON.stringify({ ids: [CHAT_70, CHAT_88], active: CHAT_88 }))
    const w = await mountChat()
    chat.parkedRuns = { [CHAT_70]: 'needs_input' }
    expect(ctl.state(ctl.tabs[0])).toBe('needs_input')
    expect(ctl.stateLabel(ctl.tabs[0])).toBe('Needs your answer')
    chat.isBusy = true
    expect(ctl.state(ctl.tabs[1])).toBe('working')
    w.unmount()
  })

  it('the tabs a project had open are opened again, on the one that was active', async () => {
    const api = await open()
    api.getConversations.mockResolvedValueOnce({ data: [{ id: CHAT_88 }, { id: CHAT_70 }, { id: CHAT_60 }] })
    localStorage.setItem(`aadml.lc.tabs.${REPO}`, JSON.stringify({ ids: [CHAT_70, CHAT_60, CHAT_999], active: CHAT_60 }))
    const w = await mountChat()
    expect(chat.openConversation).toHaveBeenCalledWith(CHAT_60)
    expect(ctl.tabs.map((t) => t.id)).toEqual([CHAT_70, CHAT_60])            // 999 is no longer in its history
    w.unmount()
  })

  // ADM-1452: a chat is named by its UUID. Tabs kept from before name chats by a number, which names nothing now.
  it('a kept tab or active chat named by an old number is dropped, never opened, even if a number came back', async () => {
    const api = await open()
    api.getConversations.mockResolvedValueOnce({ data: [{ id: CHAT_88 }, { id: 70 }] })
    localStorage.setItem(`aadml.lc.tabs.${REPO}`, JSON.stringify({ ids: ['70', CHAT_88], active: '70' }))
    const w = await mountChat()
    expect(chat.openConversation).toHaveBeenCalledTimes(1)
    expect(chat.openConversation).toHaveBeenCalledWith(CHAT_88)
    expect(ctl.tabs.map((t) => t.id)).toEqual([CHAT_88])
    w.unmount()
  })

  it('kept tabs that are all old numbers open the newest chat, and are written back as UUIDs only', async () => {
    const api = await open()
    api.getConversations.mockResolvedValueOnce({ data: [{ id: CHAT_88 }, { id: CHAT_70 }] })
    localStorage.setItem(`aadml.lc.tabs.${REPO}`, JSON.stringify({ ids: ['70', 88], active: 88 }))
    const w = await mountChat()
    expect(chat.openConversation).toHaveBeenCalledTimes(1)
    expect(chat.openConversation).toHaveBeenCalledWith(CHAT_88)
    expect(ctl.tabs.map((t) => t.id)).toEqual([CHAT_88])
    expect(JSON.parse(localStorage.getItem(`aadml.lc.tabs.${REPO}`))).toMatchObject({ ids: [CHAT_88], active: CHAT_88 })
    w.unmount()
  })

  it('a reopened tab keeps its words, and the server\'s "Chat with <agent>" never names a chat (phase 8 run 5)', async () => {
    const api = await open()
    api.getConversations.mockResolvedValueOnce({ data: [
      { id: CHAT_88, title: 'Chat with Coding Agent', last_message: { content: 'Done: RUNNING.md added' } },
      { id: CHAT_70, title: 'Chat with Coding Agent' }] })
    localStorage.setItem(`aadml.lc.tabs.${REPO}`, JSON.stringify({ ids: [CHAT_70, CHAT_88], labels: { [CHAT_70]: 'Build the store' }, active: CHAT_88 }))
    const w = await mountChat()
    expect(ctl.title(ctl.tabs[0])).toBe('Build the store')               // kept with the tab
    chat.conversationId = CHAT_70                                             // another tab in front: 88 is named by history
    expect(ctl.title(ctl.tabs[1])).toBe('Done: RUNNING.md added')
    ctl.tabs[1].label = 'Add a RUNNING.md'
    await ctl.select(ctl.tabs[1])
    await flushPromises()
    expect(JSON.parse(localStorage.getItem(`aadml.lc.tabs.${REPO}`)).labels).toEqual({ [CHAT_70]: 'Build the store', [CHAT_88]: 'Add a RUNNING.md' })
    w.unmount()
  })

  it('closing a tab never stops its chat; closing the last one puts the files in front', async () => {
    const api = await open()
    api.getConversations.mockResolvedValueOnce({ data: [{ id: CHAT_88 }, { id: CHAT_70 }] })
    localStorage.setItem(`aadml.lc.tabs.${REPO}`, JSON.stringify({ ids: [CHAT_70, CHAT_88], active: CHAT_88 }))
    const w = await mountChat()
    chat.isBusy = true
    await ctl.close(ctl.tabs[1])
    await flushPromises()
    expect(chat.stop).not.toHaveBeenCalled()
    expect(chat.openConversation).toHaveBeenLastCalledWith(CHAT_70)
    await ctl.close(ctl.tabs[0])
    expect(ctl.tabs).toHaveLength(0)
    expect(ctl.front).toBe(false)
    ctl.showChat()                                    // "Ask the Coding Agent about this" with no chat tab open
    expect(ctl.tabs).toHaveLength(1)
    expect(ctl.front).toBe(true)
    w.unmount()
  })

  it("a background chat's changed files reload the project's files, as this one's do", async () => {
    const w = await mountChat()
    chat.parkedFrameHandler(CHAT_70, { type: 'lets_code_changes', files: [] })
    expect(w.emitted('changes')).toBeTruthy()
    w.unmount()
    expect(chat.parkedFrameHandler).toBe(null)
  })

  it('a tab left for another keeps the first message it was opened with', async () => {
    const w = await mountChat()
    chat.messages = [{ id: 1, role: 'user', content: 'Look up the latest Next.js' }]
    chat.conversationId = CHAT_91
    await flushPromises()
    ctl.newChat()
    chat.messages = []
    chat.conversationId = null
    await flushPromises()
    expect(ctl.title(ctl.tabs[0])).toBe('Look up the latest Next.js')
    expect(ctl.title(ctl.tabs[1])).toBe('New chat')
    w.unmount()
  })

  it('the server\'s "New Conversation" is no title: the last message names the chat', async () => {
    const api = await open()
    api.getConversations.mockResolvedValueOnce({ data: [
      { id: CHAT_88, title: 'New Conversation', last_message: { content: 'Fix the footer links' } }] })
    localStorage.setItem(`aadml.lc.tabs.${REPO}`, JSON.stringify({ ids: [CHAT_88], active: CHAT_88 }))
    const w = await mountChat()
    chat.conversationId = null
    expect(ctl.title(ctl.tabs[0])).toBe('Fix the footer links')
    w.unmount()
  })
})

describe('UnifiedAgentChat: running chats are kept only for the Coding Agent (owner 2026-11-12)', () => {
  it('turns parking on while the project is open, and off when it closes', async () => {
    const w = await mountChat()
    expect(chat.keepRunsOnLeave).toBe(true)
    w.unmount()
    expect(chat.keepRunsOnLeave).toBe(false)
  })
})

// A chat in its own copy of the project (backend phase 7b): its tab names the branch.
describe('a chat in its own working copy', () => {
  it("the turn's lets_code_changes names the chat's branch, and that chat's tab shows it", async () => {
    await mountChat()
    chat.surfaceHandler({ type: 'lets_code_changes', files: [], total: 0, worktree: { chat_id: CHAT_77, branch: 'aadml/chat-77' } })
    expect(ctl.branches[CHAT_77]).toBe('aadml/chat-77')
    expect(ctl.branch({ id: CHAT_77 })).toBe('aadml/chat-77')
    expect(ctl.branch({ id: CHAT_78 })).toBe('')
  })

  it('a chat left running names its branch too', async () => {
    await mountChat()
    chat.parkedFrameHandler(CHAT_80, { type: 'lets_code_changes', files: [], worktree: { chat_id: CHAT_80, branch: 'aadml/chat-80' } })
    expect(ctl.branches[CHAT_80]).toBe('aadml/chat-80')
  })

  it('on opening the project the chats already in their own copy are read, so their tabs show it at once', async () => {
    const api = (await import('@/services/api')).default
    api.getChatWorktrees.mockResolvedValueOnce({ data: { worktrees: [
      { chat_id: CHAT_5, branch: 'aadml/chat-5', present: true }, { chat_id: CHAT_6, branch: 'aadml/chat-6', present: false }] } })
    await mountChat()
    expect(api.getChatWorktrees).toHaveBeenCalledWith(SYSTEM, REPO)
    expect(ctl.branches).toEqual({ [CHAT_5]: 'aadml/chat-5' })
  })
})

describe('UnifiedAgentChat: review the changes one at a time, and send review comments (ADM-1314, ADM-1329)', () => {
  const notifyOf = async () => (await import('@/composables/useNotify')).notify
  const turn = () => [
    { id: 'u0', serverId: MSG_500, role: 'user', content: 'first' },
    { id: 'a0', serverId: MSG_501, role: 'assistant', content: 'ok' },
    { id: 'u1', serverId: MSG_502, role: 'user', content: 'add a route', restoreCheckpointId: 'cp-1' },
    { id: 's1', serverId: MSG_503, role: 'user', content: 'and a test' },            // sent while it worked: same turn
    { id: 'a1', serverId: MSG_504, role: 'assistant', content: 'Added.' },
  ]
  beforeEach(() => { chat.conversationId = CHAT_31; chat.isBusy = false; chat.todos = [] })

  it("shows Review changes beside View changes, for the turn's own message, in this chat", async () => {
    const w = await mountChat()
    chat.messages = turn()
    chat.surfaceHandler({ type: 'lets_code_changes', files: [{ path: 'a.py', status: 'modified' }, { path: 'b.py', status: 'added' }], total: 2 })
    await flushPromises()
    expect(w.find('.ai-changes-open').text()).toBe('View changes')             // kept
    await w.find('[data-test="review-changes"]').trigger('click')
    await flushPromises()
    expect(w.emitted('review-changes')).toEqual([[{ messageId: MSG_502, conversationId: CHAT_31, count: 2 }]])
    w.unmount()
  })

  it('no Review changes when the turn changed nothing; a message not saved yet is read again first', async () => {
    const w = await mountChat()
    chat.messages = turn()
    chat.surfaceHandler({ type: 'lets_code_changes', files: [], total: 0 })
    await flushPromises()
    expect(w.find('[data-test="review-changes"]').exists()).toBe(false)

    chat.messages = [{ id: 'u9', serverId: null, role: 'user', content: 'go' }, { id: 'a9', role: 'assistant', content: 'done' }]
    chat.surfaceHandler({ type: 'lets_code_changes', files: [{ path: 'a.py', status: 'modified' }], total: 1 })
    await flushPromises()
    chat.refreshRestorePoints.mockImplementationOnce(async () => { chat.messages[0].serverId = MSG_610 })
    await w.find('[data-test="review-changes"]').trigger('click')
    await flushPromises()
    expect(chat.refreshRestorePoints).toHaveBeenCalled()
    expect(w.emitted('review-changes')).toEqual([[{ messageId: MSG_610, conversationId: CHAT_31, count: 1 }]])

    chat.messages[0].serverId = null
    await w.find('[data-test="review-changes"]').trigger('click')
    await flushPromises()
    expect((await notifyOf()).error).toHaveBeenCalledWith(expect.stringContaining('not saved yet'))
    expect(w.emitted('review-changes')).toHaveLength(1)
    w.unmount()
  })

  it("sends the comments as ONE message in the chat that made the change, opening it; the box keeps the person's draft", async () => {
    const w = await mountChat()
    chat.conversationId = CHAT_40
    chat.openConversation.mockImplementationOnce(async (id) => { chat.conversationId = String(id) })
    await w.find('textarea').setValue('my own draft')
    chat.pendingAttachments = []
    expect(await w.vm.sendReview({ conversationId: CHAT_31, text: '  ' })).toBe(false)
    expect(chat.sendMessage).not.toHaveBeenCalled()
    const ok = await w.vm.sendReview({ conversationId: CHAT_31, text: 'I reviewed your changes...\n\na.py:2\nWhy?' })
    expect(ok).toBe(true)
    expect(chat.openConversation).toHaveBeenCalledWith(CHAT_31)
    expect(ctl.tabs.some((t) => t.id === CHAT_31)).toBe(true)
    expect(ctl.front).toBe(true)
    expect(chat.sendMessage).toHaveBeenCalledTimes(1)
    expect(chat.sendMessage).toHaveBeenCalledWith('I reviewed your changes...\n\na.py:2\nWhy?')
    expect(w.find('textarea').element.value).toBe('my own draft')
    w.unmount()
  })

  it("the files waiting in the box are not sent with the comments, and stay for the person's message", async () => {
    const w = await mountChat()
    chat.conversationId = CHAT_31
    chat.pendingAttachments = [{ name: 'shot.png' }]
    let sentWith = null
    chat.sendMessage.mockImplementationOnce(async () => { sentWith = chat.pendingAttachments.slice(); return true })
    expect(await w.vm.sendReview({ conversationId: CHAT_31, text: 'a.py:1\nFix' })).toBe(true)
    expect(chat.openConversation).not.toHaveBeenCalled()                         // already the chat in front
    expect(sentWith).toEqual([])
    expect(chat.pendingAttachments).toEqual([{ name: 'shot.png' }])
    w.unmount()
  })

  it("the Preview tab's picture goes with ITS message only (ADM-1318); one the chat did not take is not left in the box", async () => {
    const w = await mountChat()
    chat.conversationId = CHAT_31
    chat.pendingAttachments = [{ name: 'mine.png' }]
    const pic = new File(['x'], 'preview-port-5173.png', { type: 'image/png' })
    let sentWith = null
    // As the store does: a message that is sent claims the files waiting in the box.
    chat.sendMessage.mockImplementationOnce(async () => {
      sentWith = chat.pendingAttachments.map((a) => a.name)
      chat.pendingAttachments = []
      return true
    })
    expect(await w.vm.sendReview({ text: 'About this element', files: [pic] })).toBe(true)
    expect(chat.sendMessage).toHaveBeenCalledTimes(1)
    expect(sentWith).toEqual(['preview-port-5173.png'])
    expect(chat.pendingAttachments).toEqual([{ name: 'mine.png' }])
    chat.sendMessage.mockImplementationOnce(async () => false)
    expect(await w.vm.sendReview({ text: 'About this element', files: [pic] })).toBe(false)
    expect(chat.pendingAttachments).toEqual([{ name: 'mine.png' }])
    w.unmount()
  })
})

describe('UnifiedAgentChat: a new chat may start on its own branch (ADM-1327)', () => {
  beforeEach(() => { chat.conversationId = null; chat.isBusy = false; chat.todos = [] })

  it('is off by default: a first message sent without it carries no ownBranch', async () => {
    const w = await mountChat()
    const toggle = w.find('[data-test="uac-own-branch"]')
    expect(toggle.exists()).toBe(true)
    expect(toggle.attributes('aria-pressed')).toBe('false')
    expect(toggle.attributes('aria-label')).toBe('Work on a new branch')
    await w.find('textarea').setValue('add a cart')
    await w.find('[data-test="composer-send"]').trigger('click')
    await flushPromises()
    expect(chat.sendMessage).toHaveBeenCalledWith('add a cart')
    w.unmount()
  })

  it('turned on, the first message asks for the branch, and the new chat names lets-code/<its id> on its tab', async () => {
    const w = await mountChat()
    await w.find('[data-test="uac-own-branch"]').trigger('click')
    expect(w.find('[data-test="uac-own-branch"]').attributes('aria-pressed')).toBe('true')
    await w.find('textarea').setValue('add a cart')
    await w.find('[data-test="composer-send"]').trigger('click')
    await flushPromises()
    expect(chat.sendMessage).toHaveBeenCalledWith('add a cart', { ownBranch: true })
    chat.conversationId = CHAT_91
    await flushPromises()
    expect(ctl.branches[CHAT_91]).toBe(`lets-code/${CHAT_91}`)
    // The option belongs to the chat's start: a chat with an id offers it no more, and a new chat starts with it off.
    expect(w.find('[data-test="uac-own-branch"]').exists()).toBe(false)
    chat.conversationId = null
    await flushPromises()
    expect(w.find('[data-test="uac-own-branch"]').attributes('aria-pressed')).toBe('false')
    w.unmount()
  })

  it('a message not taken by the chat does not mark the next chat as on a branch', async () => {
    chat.sendMessage.mockResolvedValueOnce(false)
    const w = await mountChat()
    await w.find('[data-test="uac-own-branch"]').trigger('click')
    await w.find('textarea').setValue('x')
    await w.find('[data-test="composer-send"]').trigger('click')
    await flushPromises()
    chat.conversationId = CHAT_92
    await flushPromises()
    expect(ctl.branches[CHAT_92]).toBeUndefined()
    w.unmount()
  })

  it('the turn-end branch frame names the branch on the tab, for this chat and a chat left running', async () => {
    const w = await mountChat()
    expect(chat.surfaceHandler({ type: 'lets_code_branch', chat_id: CHAT_93, branch: 'lets-code/93', own_branch: true })).toBe(true)
    expect(ctl.branches[CHAT_93]).toBe('lets-code/93')
    chat.parkedFrameHandler(CHAT_94, { type: 'lets_code_branch', chat_id: CHAT_94, branch: 'lets-code/94', own_branch: true })
    expect(ctl.branches[CHAT_94]).toBe('lets-code/94')
    w.unmount()
  })
})

describe('UnifiedAgentChat on the shared AADML Code chat components (plan 9.9, W1 to W3)', () => {
  beforeEach(() => { chat.conversationId = null; chat.isBusy = false; chat.isStreaming = false; chat.messages = []; chat.todos = [] })

  it("draws the conversation with chat-ui: the person's message, the agent's rail with its tool, the answer", async () => {
    const w = await mountChat()
    chat.messages = [
      { id: 'u1', role: 'user', content: 'run the tests', status: 'done' },
      { id: 'a1', role: 'assistant', content: 'All 12 pass.', status: 'done', turnMode: 'work', timeline: { steps: [
        { stepId: 's1', tool: 'CODE_RUN_COMMAND', label: 'npm test', status: 'ok', input: { command: 'npm test' },
          output: '{"ok":true}\n--- stdout ---\n12 passed', durationMs: 900 }] } },
    ]
    await flushPromises()
    expect(w.findAll('[data-test="user-message"]').map((x) => x.text())).toEqual([expect.stringContaining('run the tests')])
    expect(w.findAll('[data-test="tool-row"]')).toHaveLength(1)
    expect(w.text()).toContain('All 12 pass.')
    w.unmount()
  })

  it("the / menu lists the page's commands by group; a command is carried out, never sent", async () => {
    chat.compactNow = vi.fn()
    const w = await mountChat()
    const box = w.get('textarea')
    box.element.value = '/'
    box.element.selectionStart = box.element.selectionEnd = 1
    await box.trigger('input')
    await flushPromises()
    await box.trigger('keyup')
    expect(w.findAll('.cp-menu-head').map((x) => x.text()))
      .toEqual(['Session', 'Model', 'Context and cost', 'Project', 'Account and help'])
    expect(w.findAll('.cp-menu-row').map((x) => x.find('.cp-menu-label').text())).toContain('/compact [what to keep]')
    await box.setValue('/compact keep the API notes')
    await w.get('[data-test="composer-send"]').trigger('click')
    await flushPromises()
    expect(chat.compactNow).toHaveBeenCalledWith('keep the API notes')
    expect(chat.sendMessage).not.toHaveBeenCalled()
    expect(box.element.value).toBe('')
    await box.setValue('/plan')
    await w.get('[data-test="composer-send"]').trigger('click')
    expect(chat.setTurnMode).toHaveBeenLastCalledWith('plan')
    w.unmount()
  })

  it('a command that asks the agent is sent as typed; /btw is answered in the command panel, never sent', async () => {
    const api = (await import('@/services/api')).default
    api.post = vi.fn(() => Promise.resolve({ data: { kind: 'btw', answer: 'It changed src/login.vue.' } }))
    chat.conversationId = 61
    const w = await mountChat()
    const box = w.get('textarea')
    await box.setValue('/init')
    await w.get('[data-test="composer-send"]').trigger('click')
    await flushPromises()
    expect(chat.sendMessage).toHaveBeenCalledWith('/init')
    chat.sendMessage.mockClear()
    await box.setValue('/btw which file changed?')
    await w.get('[data-test="composer-send"]').trigger('click')
    await flushPromises()
    expect(chat.sendMessage).not.toHaveBeenCalled()
    expect(api.post).toHaveBeenCalledWith('/lets-code/conversations/61/side-question/',
      { kind: 'btw', question: 'which file changed?' })
    expect(w.get('[data-test="lc-command-text"]').text()).toBe('It changed src/login.vue.')
    // Said to a screen reader by the chat's live line; Escape in the message box closes the panel.
    expect(w.get('[data-test="uac-cmd-live"]').text()).toContain('It changed src/login.vue.')
    await box.trigger('keydown', { key: 'Escape' })
    expect(w.find('[data-test="lc-command-panel"]').exists()).toBe(false)
    await box.setValue('/help')
    await w.get('[data-test="composer-send"]').trigger('click')
    await flushPromises()
    await w.get('[data-test="lc-command-close"]').trigger('click')
    expect(w.find('[data-test="lc-command-panel"]').exists()).toBe(false)
    // A goal's check reaches the person as a line of this chat's panel; another chat's is not shown here.
    chat.surfaceHandler({ type: 'lets_code_notice', conversation_id: 99, text: 'Goal achieved: other', level: 'info' })
    await flushPromises()
    expect(w.find('[data-test="lc-command-panel"]').exists()).toBe(false)
    chat.surfaceHandler({ type: 'lets_code_notice', conversation_id: 61, text: 'Goal not met yet (check 1): 2 fail', level: 'info' })
    await flushPromises()
    expect(w.get('[data-test="lc-command-text"]').text()).toBe('Goal not met yet (check 1): 2 fail')
    chat.conversationId = null
    w.unmount()
  })

  // ADM-1482: "Fork from here" on the person's message, as AADML Code: the copy ends with that message (its saved id),
  // and it opens in a new tab as /fork's does. A message saved with no restore point can be forked from too.
  it('"Fork from here" forks the chat up to that message and opens the copy', async () => {
    const api = (await import('@/services/api')).default
    const MSG = 'c9d1c2b4-0000-4000-8000-000000000041'
    api.post = vi.fn(() => Promise.resolve({ data: { id: '9a0f0000-0000-4000-8000-000000000091', title: 'go (fork)', messages: 1,
                                                     working_copy: 'shared', branch: null, start: null } }))
    chat.conversationId = '61000000-0000-4000-8000-000000000061'
    chat.openConversation = vi.fn((id) => { chat.conversationId = String(id); return Promise.resolve() })
    const w = await mountChat()
    chat.messages = [{ id: 'u1', role: 'user', content: 'go', status: 'done', serverId: MSG },
      { id: 'a1', role: 'assistant', content: 'done', status: 'done' }]
    await flushPromises()
    await w.get('button[aria-label="Message actions"]').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    const fork = w.findAll('[role="menuitem"]').find((x) => x.text().includes('Fork from here'))
    expect(fork).toBeTruthy()
    expect(fork.attributes('aria-disabled')).not.toBe('true')
    await fork.trigger('click')
    await flushPromises()
    expect(api.post).toHaveBeenCalledWith('/lets-code/conversations/61000000-0000-4000-8000-000000000061/fork/',
                                          { message_id: MSG })
    expect(chat.openConversation).toHaveBeenCalledWith('9a0f0000-0000-4000-8000-000000000091')
    chat.conversationId = null
    w.unmount()
  })

  // ADM-1482: /fork asks the server for a copy of this chat and opens it in a tab of its own, named "<title> (fork)",
  // with its branch when it works on its own; the prompt typed after /fork is its first message there.
  it('/fork opens the copy in a new tab and sends the prompt there; this chat keeps its tab', async () => {
    const api = (await import('@/services/api')).default
    api.post = vi.fn(() => Promise.resolve({ data: { id: '9a0f0000-0000-4000-8000-000000000090', title: 'Fix the cart (fork)', repository: '14000000-0000-4000-8000-000000000014', messages: 2,
                                                     working_copy: 'own_branch', branch: 'lets-code/90', start: 'lets-code/61' } }))
    chat.conversationId = '61000000-0000-4000-8000-000000000061'
    chat.openConversation = vi.fn((id) => { chat.conversationId = String(id); return Promise.resolve() })
    const w = await mountChat()
    chat.messages = [{ id: 'u1', role: 'user', content: 'Fix the cart', status: 'done', serverId: 41 }]
    await flushPromises()
    const box = w.get('textarea')
    await box.setValue('/fork try the other approach')
    await w.get('[data-test="composer-send"]').trigger('click')
    await flushPromises()
    expect(api.post).toHaveBeenCalledWith('/lets-code/conversations/61000000-0000-4000-8000-000000000061/fork/', {})
    expect(chat.openConversation).toHaveBeenCalledWith('9a0f0000-0000-4000-8000-000000000090')
    const forkTab = ctl.tabs.find((x) => x.id === '9a0f0000-0000-4000-8000-000000000090')
    expect(forkTab).toMatchObject({ label: 'Fix the cart (fork)', named: true })
    expect(ctl.tabs.length).toBeGreaterThan(1)                       // a tab of its own, beside the one it came from
    expect(ctl.branches['9a0f0000-0000-4000-8000-000000000090']).toBe('lets-code/90')
    expect(chat.sendMessage).toHaveBeenCalledWith('try the other approach')
    const { notify } = await import('@/composables/useNotify')
    expect(notify.success.mock.calls[0][0]).toContain('lets-code/90')
    chat.conversationId = null
    w.unmount()
  })

  // ADM-1482: an error answer offers "Report a problem" (under it, when its card offers Try again); /bug and /feedback
  // open the same form, about this chat, with what was typed.
  it('an error answer and /bug open the report form about this chat', async () => {
    const api = (await import('@/services/api')).default
    api.getAgentModelOptions = vi.fn(() => Promise.resolve({ data: { current: { id: 4, name: 'Coder Large', model_id: 'coder-large' } } }))
    chat.conversationId = 61
    const w = await mountChat()
    chat.messages = [{ id: 'u1', role: 'user', content: 'go', status: 'done', serverId: 41 },
      { id: 'a1', role: 'assistant', content: '', status: 'error', error: 'The provider is down.', errorCode: 'provider_down', retryable: true }]
    await flushPromises()
    await w.get('[data-test="report-error"]').trigger('click')
    await flushPromises()
    const form = w.findComponent({ name: 'LcReportDialog' })
    expect(form.props()).toMatchObject({ open: true, kind: 'bug', conversationId: 61, model: 'coder-large',
                                         error: { code: 'provider_down', message: 'The provider is down.', requestId: '' } })
    form.vm.$emit('update:open', false)
    await flushPromises()
    const box = w.get('textarea')
    await box.setValue('/feedback love the review tab')
    await w.get('[data-test="composer-send"]').trigger('click')
    await flushPromises()
    expect(form.props()).toMatchObject({ open: true, kind: 'feedback', args: 'love the review tab', error: null })
    expect(chat.sendMessage).not.toHaveBeenCalled()
    chat.conversationId = null
    w.unmount()
  })

  it('a 5,000-message chat keeps a bounded DOM: only the rows near the view are drawn', async () => {
    const w = await mountChat()
    const list = []
    for (let i = 0; i < 2500; i++) {
      list.push({ id: `u${i}`, role: 'user', content: `question ${i}`, status: 'done' })
      list.push({ id: `a${i}`, role: 'assistant', content: `answer ${i}`, status: 'done', turnMode: 'work', timeline: { steps: [] } })
    }
    chat.messages = list
    await flushPromises()
    const rows = w.findAll('.vl-row').length
    expect(rows).toBeGreaterThan(0)
    expect(rows).toBeLessThan(80)
    expect(w.findAll('[data-test="user-message"]').length).toBeLessThan(80)
    w.unmount()
  })
})

// Everything the person had under a message before the chat moved to chat-ui (no regression), drawn with the main
// chat's own parts in the Transcript's `after-entry` slot.
describe('UnifiedAgentChat keeps every message action of the main chat (no regression)', () => {
  beforeEach(() => {
    chat.conversationId = CHAT_55; chat.isBusy = false; chat.isStreaming = false; chat.todos = []; chat.messages = []
    chat.shareOpen = false; chat.shareAnchorId = null
    chat.editAndResend = vi.fn(); chat.setFeedback = vi.fn(); chat.openShare = vi.fn(); chat.closeShare = vi.fn()
    chat.regenerate = vi.fn()
  })
  const answer = (extra = {}) => ({ id: 'a1', role: 'assistant', content: 'Done.', status: 'done', serverId: MSG_902, ...extra })

  it('1. edit and resend: the main chat editor, then editAndResend with the new words', async () => {
    const w = await mountChat()
    chat.messages = [{ id: 'u1', role: 'user', content: 'fix it', status: 'done' }, answer()]
    await flushPromises()
    await w.get('[data-test="edit-message"]').trigger('click')
    const ta = w.get('[data-test="user-edit"] textarea')
    expect(ta.element.value).toBe('fix it')
    await ta.setValue('fix the header')
    await w.get('[data-test="user-edit"] button.ue-save').trigger('click')
    expect(chat.editAndResend).toHaveBeenCalledWith('u1', 'fix the header')
    expect(w.find('[data-test="user-edit"]').exists()).toBe(false)
    w.unmount()
  })

  it('2. share: opens the share sheet at this answer, and the main chat share sheet shows', async () => {
    const w = await mountChat()
    chat.messages = [answer()]
    await flushPromises()
    await w.get('[data-test="share"]').trigger('click')
    expect(chat.openShare).toHaveBeenCalledWith(MSG_902)
    chat.shareOpen = true; chat.shareAnchorId = MSG_902
    await vi.waitFor(() => expect(w.findComponent(ShareModalStub).exists()).toBe(true), { timeout: 20000 })
    expect(w.findComponent(ShareModalStub).props()).toMatchObject({ open: true, conversationId: CHAT_55, upToMessageId: MSG_902 })
    w.findComponent(ShareModalStub).vm.$emit('close')
    expect(chat.closeShare).toHaveBeenCalled()
    w.unmount()
  })

  it('3. thumbs down records the thumb, then the reasons sheet sends why', async () => {
    const w = await mountChat()
    chat.messages = [answer()]
    await flushPromises()
    await w.get('[data-test="fb-down"]').trigger('click')
    expect(chat.setFeedback).toHaveBeenCalledWith('a1', 'down')
    await w.findAll('[data-test="fb-sheet"] .fb-chip')[1].trigger('click')
    await w.get('[data-test="fb-sheet"] button.fb-submit').trigger('click')
    expect(chat.setFeedback).toHaveBeenLastCalledWith('a1', 'down', { reasons: ['not_helpful'], comment: '' })
    expect(w.find('[data-test="fb-sheet"]').exists()).toBe(false)
    await w.get('[data-test="fb-up"]').trigger('click')
    expect(chat.setFeedback).toHaveBeenLastCalledWith('a1', 'up')
    w.unmount()
  })

  it('4. the sources and the provenance footer of an answer', async () => {
    const w = await mountChat()
    chat.messages = [answer({ citations: [{ id: 1, title: 'README.md' }, { id: 2, title: 'docs/api.md' }],
                              answerBasis: { answer_basis: 'sources', citations: [{ id: 2, title: 'docs/api.md' }] } })]
    await flushPromises()
    expect(w.findComponent({ name: 'SourcesList' }).props('citations')).toEqual([{ id: 2, title: 'docs/api.md' }])
    expect(w.findComponent({ name: 'ProvenanceFooter' }).props('basis')).toMatchObject({ answer_basis: 'sources' })
    w.unmount()
  })

  it('5. the token-usage and the stop-reason badges', async () => {
    const w = await mountChat()
    chat.messages = [answer({ usage: { prompt_tokens: 1200, completion_tokens: 300, total_tokens: 1500 },
                              stopReason: 'user_input_required', confidence: 'medium' })]
    await flushPromises()
    expect(w.findComponent({ name: 'TokenUsage' }).props('usage')).toMatchObject({ total_tokens: 1500 })
    expect(w.get('[data-test="stop-badge"]').text()).toContain('Needs your input')
    w.unmount()
  })

  it('6. "Show full answer" loads the long answer and the transcript shows the whole text', async () => {
    const api = (await import('@/services/api')).default
    api.get = vi.fn(() => Promise.resolve({ data: { content: 'The whole long answer, every line.' } }))
    const w = await mountChat()
    chat.messages = [answer({ content: 'The whole long', isLongResponse: true, longAnswerRef: 'la-1', conversationId: CHAT_55 })]
    await flushPromises()
    await w.get('[data-test="show-full"]').trigger('click')
    await flushPromises()
    expect(api.get).toHaveBeenCalledWith(`/conversations/${CHAT_55}/long-answer/`, { params: { ref: 'la-1' } })
    expect(w.text()).toContain('The whole long answer, every line.')
    expect(w.find('[data-test="show-full"]').exists()).toBe(false)
    w.unmount()
  })

  it('7. a picture the person sent is a thumbnail again, and opens in the lightbox; an image link in an answer too', async () => {
    const w = await mountChat({ attachTo: document.body })
    chat.messages = [{ id: 'u1', role: 'user', content: 'see this', status: 'done',
                       attachments: [{ name: 'shot.png', isImage: true, url: 'https://cdn.example/shot.png' }] }, answer()]
    await flushPromises()
    const thumb = w.get('[data-test="user-thumb"]')
    expect(thumb.element.tagName).toBe('IMG')
    await thumb.trigger('click')
    await flushPromises()
    expect(document.querySelector('[data-test="img-lightbox"] img').getAttribute('src')).toBe('https://cdn.example/shot.png')
    document.querySelector('[data-test="img-lightbox"]').click()
    await flushPromises()
    w.findComponent({ name: 'Transcript' }).vm.$emit('open-link', 'https://cdn.example/chart.webp')
    await flushPromises()
    expect(document.querySelector('[data-test="img-lightbox"] img').getAttribute('src')).toBe('https://cdn.example/chart.webp')
    w.unmount()
  })
})

// THE PLAN CARD (ADM-1481): the plan the agent gave in plan mode is answered with its buttons, the same answer as a
// typed one (the store's answerPlan). Cancel is asked first in the app's own dialog.
describe('UnifiedAgentChat plan card', () => {
  const planMsgs = (state) => [
    { id: 'u1', role: 'user', content: 'plan a login page', status: 'done' },
    { id: 'a1', serverId: 91, role: 'assistant', content: 'Two steps.', status: 'done',
      planFile: { path: 'docs/plans/2026-12-07-login-1a2b3c4d.md', plan_version_id: 'pv-3', ...(state ? { state } : {}) } },
  ]
  beforeEach(() => {
    chat.conversationId = 61; chat.isBusy = false; chat.messages = []
    chat.answerPlan = vi.fn(() => Promise.resolve(true))
  })

  it('Approve with the mode chosen reaches the store with the message it answers', async () => {
    const w = await mountChat()
    chat.messages = planMsgs()
    await flushPromises()
    expect(w.get('[data-test="plan-review-card"]').attributes('data-status')).toBe('waiting')
    await w.get('[data-test="plan-mode-autonomous"]').setValue(true)
    await w.get('[data-test="plan-approve"]').trigger('click')
    await flushPromises()
    expect(chat.answerPlan).toHaveBeenCalledWith(chat.messages[1], { decision: 'approve', mode: 'autonomous' })
    expect(confirmMock).not.toHaveBeenCalled()
    w.unmount()
  })

  it('Cancel is asked first; kept, nothing is sent', async () => {
    const w = await mountChat()
    chat.messages = planMsgs()
    await flushPromises()
    confirmMock.mockResolvedValueOnce(false)
    await w.get('[data-test="plan-cancel"]').trigger('click')
    await flushPromises()
    expect(confirmMock).toHaveBeenCalledWith(expect.objectContaining({ title: 'Cancel this plan?', danger: true }))
    expect(chat.answerPlan).not.toHaveBeenCalled()
    await w.get('[data-test="plan-cancel"]').trigger('click')
    await flushPromises()
    expect(chat.answerPlan).toHaveBeenCalledWith(chat.messages[1], { decision: 'cancel' })
    w.unmount()
  })

  it('an answered plan says what was chosen, and an older plan no longer waits', async () => {
    const w = await mountChat()
    chat.messages = [...planMsgs({ status: 'approved', tool_mode: 'manual' }),
      { id: 'u2', role: 'user', content: 'another', status: 'done' },
      { id: 'a2', role: 'assistant', content: 'New plan.', status: 'done',
        planFile: { path: 'docs/plans/p2.md', plan_version_id: 'pv-4' } },
      { id: 'a3', role: 'assistant', content: 'Newest plan.', status: 'done',
        planFile: { path: 'docs/plans/p3.md', plan_version_id: 'pv-5' } }]
    await flushPromises()
    const cards = w.findAll('[data-test="plan-review-card"]').map((c) => c.attributes('data-status'))
    expect(cards).toEqual(['approved', 'closed', 'waiting'])
    expect(w.text()).toContain('Manual: the agent asks you before risky changes.')
    w.unmount()
  })
})

// "Reconnect now" (ADM-1484): the main chat's own button under the message box once reconnecting has failed a few times.
describe('UnifiedAgentChat Reconnect now', () => {
  beforeEach(() => { chat.connectionLost = false; chat.reconnectNow = vi.fn() })

  it('shows only while reconnecting, and makes the socket try now', async () => {
    const w = await mountChat()
    expect(w.find('[data-test="uac-reconnect"]').exists()).toBe(false)
    chat.connectionLost = true
    await flushPromises()
    const btn = w.get('[data-test="uac-reconnect"]')
    expect(btn.text()).toBe('Reconnect now')
    await btn.trigger('click')
    expect(chat.reconnectNow).toHaveBeenCalledTimes(1)
    chat.connectionLost = false
    w.unmount()
  })
})

// The browser offline (ADM-1484): said plainly instead of "Reconnecting", with no "Reconnect now" (there is nothing to
// reach); back online, "Reconnecting" and the button again while the socket still fails.
describe('UnifiedAgentChat offline', () => {
  let online = true
  beforeEach(() => {
    online = true
    chat.connectionLost = false
    chat.reconnectNow = vi.fn()
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  })

  it('offline says so; online with the socket still failing says Reconnecting with Reconnect now', async () => {
    const w = await mountChat()
    expect(w.get('[data-test="uac-conn"]').text()).toBe('Connected')
    online = false
    window.dispatchEvent(new Event('offline'))
    chat.connectionLost = true
    await flushPromises()
    expect(w.get('[data-test="uac-conn"]').text())
      .toBe("You're offline. Check your internet connection; the chat reconnects by itself when you're back.")
    expect(w.find('.uac-hint').classes()).not.toContain('quiet')
    expect(w.find('[data-test="uac-reconnect"]').exists()).toBe(false)
    online = true
    window.dispatchEvent(new Event('online'))
    await flushPromises()
    expect(w.get('[data-test="uac-conn"]').text()).toBe('Reconnecting')
    expect(w.find('[data-test="uac-reconnect"]').exists()).toBe(true)
    chat.connectionLost = false
    w.unmount()
  })
})

describe('UnifiedAgentChat: the suggested next message (ADM-1565)', () => {
  it("shows the chat's suggestion in the empty box, and Tab puts it in the box", async () => {
    const w = await mountChat()
    chat.conversationId = CHAT_5
    chat.nextSuggestion = { conversationId: CHAT_5, messageId: MSG_9, text: 'Now add the tests' }
    await flushPromises()
    expect(w.find('[data-test="composer-suggestion"]').text()).toContain('Now add the tests')
    await w.find('textarea').trigger('keydown', { key: 'Tab' })
    await flushPromises()
    expect(w.find('textarea').element.value).toBe('Now add the tests')
    expect(chat.dismissNextSuggestion).toHaveBeenCalled()
    expect(w.find('[data-test="composer-suggestion"]').exists()).toBe(false)
    w.unmount()
  })

  it("never shows another chat's suggestion, or one while a reply is being written", async () => {
    const w = await mountChat()
    chat.conversationId = CHAT_5
    chat.nextSuggestion = { conversationId: CHAT_6, messageId: MSG_9, text: 'From the other chat' }
    await flushPromises()
    expect(w.find('[data-test="composer-suggestion"]').exists()).toBe(false)
    chat.nextSuggestion = { conversationId: CHAT_5, messageId: MSG_9, text: 'Now add the tests' }
    chat.isBusy = true
    await flushPromises()
    expect(w.find('[data-test="composer-suggestion"]').exists()).toBe(false)
    w.unmount()
  })
})
