// @vitest-environment jsdom
// The help widget runs ONLY the AI Assistant slot agent over the chat engine (ADM-1403): no built-in Help
// Assistant, no HTTP fallback; an empty slot says so.
// Streaming safety (page-speed plan Phase 5 item 16):
//  - an answer that goes silent on an open socket ends (watchdog), so the typing dots and the disabled Send
//    cannot last forever;
//  - a socket is never opened after the widget is gone.
// Security S5: the token travels in a subprotocol, never in the URL. Phase 3: a socket dropped between
// answers reconnects by itself, with a fresh token.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  getAssistantConfig: vi.fn(),
  getConversationMessages: vi.fn(),
}))
vi.mock('../../services/api', () => ({ default: api }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

class FakeSocket {
  static instances = []
  static OPEN = 1
  constructor(url, protocols) { this.url = url; this.protocols = protocols; this.readyState = 0; this.sent = []; FakeSocket.instances.push(this) }
  send(d) { this.sent.push(d) }
  close() { this.readyState = 3 }
  open() { this.readyState = 1; this.onopen && this.onopen() }
  drop() { this.readyState = 3; this.onclose && this.onclose({ code: 1006 }) }
  emit(ev) { this.onmessage && this.onmessage({ data: JSON.stringify(ev) }) }
}

import HelpAssistantWidget from './HelpAssistantWidget.vue'

const transport = { mode: 'websocket', ws_url: '/ws/chat/agent/', engine: 'agent', token: 't', expires_in: 300 }
const SAVED_KEY = 'aadml.helpWidget.conversation'
const AGENT = '00000000-0000-4000-8000-000000003619'
const CONV = '00000000-0000-4000-8000-000000003640'
const OTHER_AGENT = '00000000-0000-4000-8000-000000003052'
const OTHER_CONV = '00000000-0000-4000-8000-000000003614'
const GONE_CONV = '00000000-0000-4000-8000-000000009999'
const stubs = { Icon: true, transition: false }

beforeEach(() => {
  vi.useFakeTimers()
  FakeSocket.instances = []
  globalThis.WebSocket = FakeSocket
  Object.values(api).forEach((f) => f.mockReset())
  api.getAssistantConfig.mockResolvedValue({ data: { available: true, agent_id: AGENT, transport } })
  localStorage.clear()
})
afterEach(() => vi.useRealTimers())

async function openAndAsk() {
  const w = mount(HelpAssistantWidget, { props: { open: false }, global: { stubs } })
  await w.setProps({ open: true })
  await flushPromises()
  w.vm.ask('How do I connect GitHub?')
  await flushPromises()
  return w
}

describe('HelpAssistantWidget', () => {
  it('a silent socket cannot keep the typing dots forever: the watchdog ends the turn and says it failed', async () => {
    const w = await openAndAsk()
    expect(FakeSocket.instances).toHaveLength(1)
    FakeSocket.instances[0].open()
    await flushPromises()
    expect(w.find('.typing').exists()).toBe(true)

    await vi.advanceTimersByTimeAsync(90000)
    await flushPromises()
    expect(w.find('.typing').exists()).toBe(false)
    expect(w.find('.err').text()).toContain('Something went wrong')
    w.unmount()
  })

  it('a silent socket after part of the answer keeps what arrived', async () => {
    const w = await openAndAsk()
    FakeSocket.instances[0].open()
    await flushPromises()
    FakeSocket.instances[0].emit({ type: 'assistant_message_chunk', chunk: 'Open Connectors' })
    await flushPromises()
    await vi.advanceTimersByTimeAsync(90000)
    await flushPromises()
    expect(w.text()).toContain('Open Connectors')
    expect(w.find('.err').exists()).toBe(false)
    expect(w.find('.typing').exists()).toBe(false)
    w.unmount()
  })

  it('a socket that never opens gives up and says it failed', async () => {
    const w = await openAndAsk()
    expect(FakeSocket.instances).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(15000)
    await flushPromises()
    expect(w.find('.typing').exists()).toBe(false)
    expect(w.find('.err').text()).toContain('Something went wrong')
    w.unmount()
  })

  it('an empty slot says the assistant is not set up and opens no socket', async () => {
    api.getAssistantConfig.mockResolvedValue({ data: { available: false, agent_id: null } })
    const w = mount(HelpAssistantWidget, { props: { open: false }, global: { stubs } })
    await w.setProps({ open: true })
    await flushPromises()
    expect(w.text()).toContain("isn't set up yet")
    expect(w.find('textarea').attributes('disabled')).toBeDefined()
    w.vm.ask('Anything?')
    await flushPromises()
    expect(FakeSocket.instances).toHaveLength(0)
    expect(w.findAll('.msg.user')).toHaveLength(0)
    w.unmount()
  })

  it('sends a chat_message to the slot agent and keeps its conversation between questions', async () => {
    const w = await openAndAsk()
    const sock = FakeSocket.instances[0]
    sock.open()
    await flushPromises()
    expect(JSON.parse(sock.sent[0])).toEqual({ type: 'chat_message', message: 'How do I connect GitHub?' })
    sock.emit({ type: 'conversation_created', conversation_id: 'c-1' })
    sock.emit({ type: 'assistant_message_complete', full_message: 'First', citations: [{ title: 'Connect GitHub', url: '/x' }] })
    await flushPromises()
    expect(w.find('.cite').text()).toContain('Connect GitHub')
    w.vm.ask('And billing?')
    await flushPromises()
    expect(JSON.parse(sock.sent[1])).toEqual({ type: 'chat_message', message: 'And billing?', conversation_id: 'c-1' })
    w.unmount()
  })

  it('opens no socket when the widget is gone before the token arrives', async () => {
    const w = mount(HelpAssistantWidget, { props: { open: false }, global: { stubs } })
    await w.setProps({ open: true })
    await flushPromises()
    let release
    api.getAssistantConfig.mockImplementationOnce(() => new Promise((r) => { release = r }))
    w.vm.ask('Anything?')
    await flushPromises()
    // detectMode() inside ask() is now waiting; finish it, then unmount while ensureSocket waits for its token.
    release({ data: { available: true, transport } })
    let releaseToken
    api.getAssistantConfig.mockImplementationOnce(() => new Promise((r) => { releaseToken = r }))
    await flushPromises()
    w.unmount()
    releaseToken?.({ data: { available: true, transport } })
    await flushPromises()
    expect(FakeSocket.instances).toHaveLength(0)
  })

  it('sends the token as a subprotocol, never in the URL', async () => {
    const w = await openAndAsk()
    expect(FakeSocket.instances).toHaveLength(1)
    const sock = FakeSocket.instances[0]
    expect(sock.url).toBe(`ws://${window.location.host}/ws/chat/agent/`)
    expect(sock.url).not.toContain('token')
    expect(sock.protocols).toEqual(['aadml.chat', 'aadml.auth.' + btoa('t').replace(/=+$/, '')])
    w.unmount()
  })

  it('a socket dropped between answers reconnects by itself with a fresh token', async () => {
    const w = await openAndAsk()
    const first = FakeSocket.instances[0]
    first.open()
    await flushPromises()
    first.emit({ type: 'assistant_message_complete', full_message: 'Over the socket' })
    await flushPromises()
    expect(w.text()).toContain('Over the socket')
    expect(w.find('.typing').exists()).toBe(false)

    api.getAssistantConfig.mockResolvedValue({ data: { available: true, transport: { ...transport, token: 'fresh' } } })
    const fetchesBefore = api.getAssistantConfig.mock.calls.length
    first.drop()
    await vi.advanceTimersByTimeAsync(1000)
    await flushPromises()
    expect(FakeSocket.instances).toHaveLength(2)
    expect(api.getAssistantConfig.mock.calls.length).toBe(fetchesBefore + 1)
    expect(FakeSocket.instances[1].protocols[1]).toBe('aadml.auth.' + btoa('fresh').replace(/=+$/, ''))

    // The next question goes over the reconnected socket.
    FakeSocket.instances[1].open()
    w.vm.ask('And billing?')
    await flushPromises()
    expect(FakeSocket.instances).toHaveLength(2)
    expect(JSON.parse(FakeSocket.instances[1].sent[0]).message).toBe('And billing?')
    w.unmount()
  })

  it('numbers each source as the answer does: [5] in the text is the source shown as 5', async () => {
    const w = await openAndAsk()
    const sock = FakeSocket.instances[0]
    sock.open()
    await flushPromises()
    sock.emit({ type: 'assistant_message_complete', full_message: 'Open the Knowledge tab [1][5].', citations: [
      { n: 1, title: 'Create your first agent', url: '/a#k' },
      { n: 5, title: 'Add a knowledge base', url: '/b#upload' },
    ] })
    await flushPromises()
    expect(w.findAll('.cite .c-num').map(e => e.text())).toEqual(['1', '5'])
    expect(w.findAll('.cite .c-text').map(e => e.text())).toEqual(['Create your first agent', 'Add a knowledge base'])
    w.unmount()
  })

  it('keeps the conversation it started, with the slot agent, for after a reload', async () => {
    const w = await openAndAsk()
    const sock = FakeSocket.instances[0]
    sock.open()
    await flushPromises()
    sock.emit({ type: 'conversation_created', conversation_id: CONV })
    sock.emit({ type: 'assistant_message_complete', full_message: 'Done' })
    await flushPromises()
    expect(JSON.parse(localStorage.getItem(SAVED_KEY))).toEqual({ agentId: AGENT, convId: CONV })
    w.unmount()
  })

  it('a reloaded page reads the conversation back, with the sources of each answer, and continues it', async () => {
    localStorage.setItem(SAVED_KEY, JSON.stringify({ agentId: AGENT, convId: CONV }))
    api.getConversationMessages.mockResolvedValue({ data: { results: [
      { role: 'user', content: 'How do I connect GitHub?' },
      { role: 'assistant', content: 'Open Connectors [2].', model_info: { citations: [
        { n: 2, title: 'Connect GitHub', section: 'Authorize', url: '/dashboard/help-center/article/connect-github#authorize' }] } },
    ] } })
    const w = mount(HelpAssistantWidget, { props: { open: false }, global: { stubs } })
    await w.setProps({ open: true })
    await flushPromises()
    expect(api.getConversationMessages).toHaveBeenCalledWith(CONV, { limit: 50 })
    expect(w.findAll('.msg.user').map(e => e.text())).toEqual(['How do I connect GitHub?'])
    expect(w.findAll('.cite .c-num').map(e => e.text())).toEqual(['2'])
    expect(w.find('.cite .c-text').text()).toBe('Connect GitHub › Authorize')
    expect(w.find('.hw-hint').exists()).toBe(false)
    w.vm.ask('And how do I disconnect it?')
    await flushPromises()
    FakeSocket.instances[0].open()
    await flushPromises()
    expect(JSON.parse(FakeSocket.instances[0].sent[0])).toEqual(
      { type: 'chat_message', message: 'And how do I disconnect it?', conversation_id: CONV })
    w.unmount()
  })

  it('a conversation kept for another agent is not read back', async () => {
    localStorage.setItem(SAVED_KEY, JSON.stringify({ agentId: OTHER_AGENT, convId: OTHER_CONV }))
    const w = mount(HelpAssistantWidget, { props: { open: false }, global: { stubs } })
    await w.setProps({ open: true })
    await flushPromises()
    expect(api.getConversationMessages).not.toHaveBeenCalled()
    expect(w.find('.hw-hint').exists()).toBe(true)
    w.unmount()
  })

  it('a conversation kept as numbers from before ADM-1452 is dropped and never read back or sent', async () => {
    localStorage.setItem(SAVED_KEY, JSON.stringify({ agentId: AGENT, convId: 3640 }))
    const w = mount(HelpAssistantWidget, { props: { open: false }, global: { stubs } })
    await w.setProps({ open: true })
    await flushPromises()
    expect(api.getConversationMessages).not.toHaveBeenCalled()
    expect(localStorage.getItem(SAVED_KEY)).toBeNull()
    expect(w.find('.hw-hint').exists()).toBe(true)
    w.vm.ask('Anything?')
    await flushPromises()
    FakeSocket.instances[0].open()
    await flushPromises()
    expect(JSON.parse(FakeSocket.instances[0].sent[0])).toEqual({ type: 'chat_message', message: 'Anything?' })
    w.unmount()

    localStorage.setItem(SAVED_KEY, JSON.stringify({ agentId: 3619, convId: 3640 }))
    const again = mount(HelpAssistantWidget, { props: { open: false }, global: { stubs } })
    await again.setProps({ open: true })
    await flushPromises()
    expect(api.getConversationMessages).not.toHaveBeenCalled()
    expect(localStorage.getItem(SAVED_KEY)).toBeNull()
    again.unmount()
  })

  it('a conversation the server no longer has is forgotten', async () => {
    localStorage.setItem(SAVED_KEY, JSON.stringify({ agentId: AGENT, convId: GONE_CONV }))
    api.getConversationMessages.mockRejectedValue({ response: { status: 404 } })
    const w = mount(HelpAssistantWidget, { props: { open: false }, global: { stubs } })
    await w.setProps({ open: true })
    await flushPromises()
    expect(localStorage.getItem(SAVED_KEY)).toBeNull()
    expect(w.find('.hw-hint').exists()).toBe(true)
    w.unmount()
  })

  it('closing the panel stops the reconnects', async () => {
    const w = await openAndAsk()
    const first = FakeSocket.instances[0]
    first.open()
    await flushPromises()
    first.emit({ type: 'assistant_message_complete', full_message: 'Done' })
    await flushPromises()
    await w.setProps({ open: false })
    await flushPromises()
    first.drop()
    await vi.advanceTimersByTimeAsync(120000)
    expect(FakeSocket.instances).toHaveLength(1)
    w.unmount()
  })
})
