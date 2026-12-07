// @vitest-environment jsdom
// Quick Test (ADM-1419): the main chat, embedded, with the monitored agent; `ran` when a test turn ends; Clear starts a
// new conversation; the page context and the store are given back when the page closes.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { reactive, nextTick } from 'vue'

const store = vi.hoisted(() => ({ current: null }))
function makeStore() {
  return reactive({
    messages: [], hitlRequests: [], todos: [], pendingAttachments: [], error: '', isBusy: false, isStreaming: false,
    latestTurnIsWork: false, connectionLost: false, conversationId: null, selectedAgentId: 'main', repoId: 3,
    currentAgent: null, isSharedAgent: false, workflowContext: null, pageContext: null, surfaceHandler: null,
    reset: vi.fn(function () { this.messages = []; this.conversationId = null }),
    setAgent: vi.fn(function (id) { this.selectedAgentId = String(id) }),
    ensureAgent: vi.fn(async () => ({ id: 12 })), ensureSuperAgent: vi.fn(),
    openConversation: vi.fn(), sendMessage: vi.fn(async () => true), stop: vi.fn(), reconnectNow: vi.fn(),
    respondHitl: vi.fn(), dismissHitl: vi.fn(), skipHitl: vi.fn(), addAttachments: vi.fn(), removeAttachment: vi.fn(),
  })
}
vi.mock('@/stores/useChatStore', () => ({ useChatStore: () => store.current }))
vi.mock('../../stores/useChatStore', () => ({ useChatStore: () => store.current }))
const stub = (name) => ({ default: { name, render() { return null } } })
// The list is the chat's scroller: the page's greeting and cards are drawn in it (its before and after slots).
vi.mock('../chat/ChatMessageList.vue', async () => {
  const { h } = await import('vue')
  return { default: { name: 'ChatMessageList', render() { return h('div', [this.$slots.before?.(), this.$slots.after?.()]) } } }
})
vi.mock('../chat/ChatComposer.vue', () => stub('ChatComposer'))
vi.mock('../chat/ChatTaskList.vue', () => stub('ChatTaskList'))
vi.mock('../HITLModal.vue', () => stub('HITLModal'))

const { default: Panel } = await import('./AgentQuickTestPanel.vue')

beforeEach(() => { store.current = makeStore() })

describe('AgentQuickTestPanel', () => {
  it('is the main chat with the monitored agent, and says ran when a test turn ends', async () => {
    const w = mount(Panel, { props: { agentId: 12 } })
    await flushPromises()
    expect(store.current.setAgent).toHaveBeenCalledWith('12')
    expect(store.current.repoId).toBe(0)
    expect(w.text()).toContain('Send a message to test this agent live.')
    store.current.isBusy = true
    await nextTick()
    store.current.isBusy = false
    await nextTick()
    expect(w.emitted('ran')).toHaveLength(1)
  })

  it('Clear starts a new conversation; the store is given back when the page closes', async () => {
    const w = mount(Panel, { props: { agentId: 12 } })
    await flushPromises()
    store.current.messages = [{ id: 1, role: 'user' }]
    await nextTick()
    const resets = store.current.reset.mock.calls.length
    await w.get('[data-test="qt-clear"]').trigger('click')
    expect(store.current.reset.mock.calls.length).toBe(resets + 1)
    w.unmount()
    expect(store.current.repoId).toBe(3)
    expect(store.current.selectedAgentId).toBe('main')
  })

  it('shows when the connection is lost', async () => {
    const w = mount(Panel, { props: { agentId: 12 } })
    store.current.connectionLost = true
    await nextTick()
    expect(w.get('[data-test="qt-connection"]').text()).toBe('Reconnecting…')
  })
})
