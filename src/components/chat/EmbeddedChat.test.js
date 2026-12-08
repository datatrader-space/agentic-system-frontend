// @vitest-environment jsdom
// The main chat embedded in a page (ADM-1419) as the Workflow Builder's AI panel uses it (ADM-1471): the conversation in
// order in the main chat's own list, which is the scroller (it follows the newest text at the end and leaves a person
// reading further up alone); a page's cards under the message they belong to; and, for a narrow panel, the task list
// as one line under the agent's current reply, each answer's details folded, and the minimal composer.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { reactive, nextTick, h } from 'vue'

const store = vi.hoisted(() => ({ current: null }))
const SUPER_AGENT = '00000000-0000-4000-8000-000000000007'
function makeStore(over = {}) {
  return reactive({
    messages: [], hitlRequests: [], todos: [], pendingAttachments: [], error: '', isBusy: false, isStreaming: false,
    latestTurnIsWork: false, connectionLost: false, conversationId: null, selectedAgentId: null, repoId: 0, turnMode: 'chat',
    currentAgent: null, isSharedAgent: true, workflowContext: null, pageContext: null, surfaceHandler: null,
    messagesHasMore: false, loadingOlder: false,
    reset: vi.fn(function () { this.messages = [] }),
    setAgent: vi.fn(function (id) { this.selectedAgentId = String(id) }),
    ensureSuperAgent: vi.fn(async () => ({ id: SUPER_AGENT })),
    openConversation: vi.fn(async () => {}),
    sendMessage: vi.fn(async () => true),
    stop: vi.fn(), reconnectNow: vi.fn(), respondHitl: vi.fn(), dismissHitl: vi.fn(), skipHitl: vi.fn(),
    addAttachments: vi.fn(), removeAttachment: vi.fn(),
    ...over,
  })
}
vi.mock('@/stores/useChatStore', () => ({ useChatStore: () => store.current }))

// One message is its role and text; the composer and the cards are stand-ins (their own tests cover them).
vi.mock('@/components/chat/ChatMessage.vue', () => ({
  default: {
    name: 'ChatMessage', props: { message: Object, workBox: Boolean, foldDetails: Boolean },
    render() { return h('div', { class: 'stub-msg', 'data-role': this.message.role, 'data-id': this.message.id }, this.message.content) },
  },
}))
vi.mock('@/components/chat/ChatComposer.vue', () => ({
  default: { name: 'ChatComposer', props: { minimal: Boolean, placeholder: String }, render() { return h('div', { 'data-test': 'composer' }) } },
}))
vi.mock('@/components/HITLModal.vue', () => ({ default: { name: 'HITLModal', render() { return h('div', { 'data-test': 'hitl' }) } } }))

class FakeResizeObserver { constructor(cb) { this.cb = cb } observe() {} disconnect() {} }

const { default: EmbeddedChat } = await import('./EmbeddedChat.vue')

const TALK = [
  { id: 'u1', role: 'user', content: 'Send me the news every morning', status: 'done' },
  { id: 'a1', role: 'assistant', content: 'Here is a schedule and an email step.', status: 'done' },
  { id: 'u2', role: 'user', content: 'Make it 8 am', status: 'done' },
  { id: 'a2', role: 'assistant', content: 'Changed to 8 am.', status: 'done' },
]

function mountChat(props = {}, slots = {}) {
  return mount(EmbeddedChat, {
    props: { superAgent: true, ...props },
    slots,
    attachTo: document.body,
    global: { stubs: { Icon: true } },
  })
}

beforeEach(() => {
  store.current = makeStore()
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
})

describe('EmbeddedChat', () => {
  it('draws the conversation in order, the newest last, in the main chat\'s list', async () => {
    const w = mountChat()
    await flushPromises()
    store.current.messages = TALK
    await nextTick()
    expect(w.findAll('.stub-msg').map((m) => m.attributes('data-id'))).toEqual(['u1', 'a1', 'u2', 'a2'])
    expect(w.find('.ec-thread .msg-list').exists()).toBe(true)
  })

  it('puts a page\'s card under the message it belongs to, and tells it which reply is the newest', async () => {
    const w = mountChat({}, {
      'after-message': ({ message, latest }) => (message.role === 'assistant'
        ? h('p', { class: 'card', 'data-for': message.id, 'data-latest': String(latest) }, 'card') : null),
    })
    await flushPromises()
    store.current.messages = TALK
    await nextTick()
    const order = [...w.element.querySelectorAll('.stub-msg, .card')].map((n) => n.dataset.id || `card:${n.dataset.for}`)
    expect(order).toEqual(['u1', 'a1', 'card:a1', 'u2', 'a2', 'card:a2'])
    expect(w.get('[data-for="a1"]').attributes('data-latest')).toBe('false')
    expect(w.get('[data-for="a2"]').attributes('data-latest')).toBe('true')
  })

  it('tasks-inline: the task list is one line under the agent\'s current reply, not a box above the composer', async () => {
    const w = mountChat({ tasksInline: true })
    await flushPromises()
    Object.assign(store.current, { messages: TALK, todos: [{ content: 'Test the workflow', status: 'in_progress', activeForm: 'Testing the workflow' }, { content: 'Report', status: 'pending' }] })
    await nextTick()
    const lines = w.findAll('[data-test="ec-tasks-line"]')
    expect(lines).toHaveLength(1)
    expect(lines[0].element.previousElementSibling.dataset.id).toBe('a2')
    expect(lines[0].find('.ctl.line').exists()).toBe(true)
    expect(lines[0].text()).toContain('Testing the workflow')
    expect(lines[0].text()).toContain('1 of 2')
    expect(w.find('.ec-foot [data-test="task-list"]').exists()).toBe(false)

    // Before the agent has a reply, the line ends the thread.
    store.current.messages = [TALK[0]]
    await nextTick()
    expect(w.findAll('[data-test="ec-tasks-line"]')).toHaveLength(1)
  })

  it('without tasks-inline the task list stays above the composer, as elsewhere', async () => {
    const w = mountChat()
    await flushPromises()
    Object.assign(store.current, { messages: TALK, todos: [{ content: 'Test the workflow', status: 'in_progress' }] })
    await nextTick()
    expect(w.find('[data-test="ec-tasks-line"]').exists()).toBe(false)
    expect(w.find('.ec-foot [data-test="task-list"]').exists()).toBe(true)
  })

  it('passes a narrow panel\'s choices on: the minimal composer, each answer\'s details folded', async () => {
    const w = mountChat({ minimalComposer: true, foldDetails: true })
    await flushPromises()
    store.current.messages = TALK
    await nextTick()
    expect(w.findComponent({ name: 'ChatComposer' }).props('minimal')).toBe(true)
    expect(w.findAllComponents({ name: 'ChatMessage' }).every((m) => m.props('foldDetails'))).toBe(true)
    const plain = mountChat()
    await flushPromises()
    expect(plain.findComponent({ name: 'ChatComposer' }).props('minimal')).toBe(false)
  })

  it('the greeting shows while empty, inside the scrolling list', async () => {
    const w = mountChat({}, { intro: () => h('p', { 'data-test': 'hello' }, 'Hi') })
    await flushPromises()
    expect(w.find('.msg-list [data-test="hello"]').exists()).toBe(true)
    store.current.messages = TALK
    await nextTick()
    expect(w.find('[data-test="hello"]').exists()).toBe(false)
  })

  it('a person who scrolled up to read is left there while the answer grows; a question the agent asks is brought into view', async () => {
    const w = mountChat()
    await flushPromises()
    store.current.messages = TALK.slice(0, 3)
    await flushPromises()                                         // the list's own jump to the end, done
    const el = w.get('.msg-list').element
    let top = 0
    let content = 2000
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => 500 })
    Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => content })
    Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => top, set: (v) => { top = Math.max(0, Math.min(v, content - 500)) } })
    el.scrollTop = 1500
    el.dispatchEvent(new Event('scroll'))
    // They scroll up to read.
    top = 400
    el.dispatchEvent(new Event('scroll'))
    content = 2600
    store.current.messages = [...store.current.messages, { id: 'a2', role: 'assistant', content: 'A long answer', status: 'streaming' }]
    await nextTick(); await nextTick()
    expect(top).toBe(400)
    expect(w.find('[data-test="jump-latest"]').exists()).toBe(true)

    store.current.hitlRequests = [{ id: 'q1' }]
    await nextTick(); await nextTick()
    expect(top).toBe(2100)
    expect(w.find('[data-test="hitl"]').exists()).toBe(true)
  })
})
