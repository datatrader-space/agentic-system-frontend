// @vitest-environment jsdom
// ADM-1418 local browser check: opening another workspace's chat by its address showed an empty composer ("No AI
// model is available yet"), which would start a new chat at the old address. The chat page shows the chat's
// not-found state instead, with the way to the person's own chats.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

const { push, replace, route } = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  route: { path: '/dashboard/chat/9001', params: { sessionId: '9001' }, query: {} },
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push, replace }),
  useRoute: () => route,
}))
vi.mock('../../services/api', () => ({ default: { getAgent: vi.fn() } }))

import ChatWorkspace from './ChatWorkspace.vue'
import LoadError from '../common/LoadError.vue'
import { useChatStore } from '../../stores/useChatStore'

let chat
const setup = ({ notFound }) => {
  setActivePinia(createPinia())
  chat = useChatStore()
  chat.conversationId = '9001'
  chat.messages = []
  chat.notFoundConversationId = notFound ? '9001' : null
  chat.loadAgents = vi.fn().mockResolvedValue(undefined)
  chat.openConversation = vi.fn().mockResolvedValue(undefined)
  chat.ensureSuperAgent = vi.fn().mockResolvedValue(null)
  chat.prewarmAgent = vi.fn()
  chat.reset = vi.fn()
  // LoadError renders for real (its words are under test); every other child is stubbed.
  return mount(ChatWorkspace, {
    shallow: true, attachTo: document.body,
    global: { stubs: { LoadError, 'router-link': { props: ['to'], template: '<a :href="to"><slot /></a>' } } },
  })
}

beforeEach(() => { push.mockClear(); replace.mockClear() })

describe('ChatWorkspace — a chat that is not in this workspace', () => {
  it('shows the not-found state with the way to the chat list, never the welcome composer', async () => {
    const w = setup({ notFound: true })
    await w.vm.$nextTick()
    const box = w.find('[data-test="chat-not-found"]')
    expect(box.exists()).toBe(true)
    expect(box.text()).toContain('This chat is not in this workspace')
    expect(box.find('a[href="/dashboard/chat/new"]').exists()).toBe(true)
    expect(w.findComponent({ name: 'ChatWelcome' }).exists()).toBe(false)
    expect(w.findComponent({ name: 'ChatComposer' }).exists()).toBe(false)
    expect(w.find('.chat-footer').exists()).toBe(false)
    expect(w.find('.chat-header').exists()).toBe(false)
    w.unmount()
  })

  it('"Open your chats" opens the chat history (the list of this workspace\'s chats)', async () => {
    const w = setup({ notFound: true })
    await w.vm.$nextTick()
    const btn = w.findAll('[data-test="chat-not-found"] button').find(b => b.text() === 'Open your chats')
    await btn.trigger('click')
    expect(w.findComponent({ name: 'ChatHistoryDrawer' }).props('open')).toBe(true)
    w.unmount()
  })

  it('a chat of this workspace with no messages yet still shows the welcome composer', async () => {
    const w = setup({ notFound: false })
    await w.vm.$nextTick()
    expect(w.find('[data-test="chat-not-found"]').exists()).toBe(false)
    expect(w.findComponent({ name: 'ChatWelcome' }).exists()).toBe(true)
    w.unmount()
  })
})
