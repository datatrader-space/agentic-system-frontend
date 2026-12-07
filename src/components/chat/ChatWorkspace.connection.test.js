// @vitest-environment jsdom
// The main chat's connection note (ADM-1484), the piece every chat shares (useChatConnectionState): the browser offline
// says so plainly with no button; online with the socket still failing, "Connection lost. Trying again…" and the
// shared Reconnect now.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useRoute: () => ({ path: '/dashboard/chat/2830', params: { sessionId: '2830' }, query: {} }),
}))
vi.mock('../../services/api', () => ({ default: { getAgent: vi.fn(), get: vi.fn(() => Promise.resolve({ data: {} })) } }))

import ChatWorkspace from './ChatWorkspace.vue'
import { useChatStore } from '../../stores/useChatStore'
import { useVideoStore } from '../../stores/useVideoStore'

let online = true
function setup() {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  setActivePinia(createPinia())
  const chat = useChatStore()
  chat.agents = [{ id: 3449, name: 'Agent' }]
  chat.selectedAgentId = '3449'
  chat.conversationId = '2830'
  chat.messages = [{ id: 'u1', role: 'user', content: 'hello', status: 'done' },
                   { id: 'a1', serverId: 91, role: 'assistant', content: 'Hi.', status: 'done' }]
  chat.loadAgents = vi.fn().mockResolvedValue(undefined)
  chat.openConversation = vi.fn().mockResolvedValue(undefined)
  chat.ensureSuperAgent = vi.fn().mockResolvedValue(null)
  chat.connectEarly = vi.fn()
  chat.setAgent = vi.fn()
  const video = useVideoStore()
  video.loadJobs = vi.fn().mockResolvedValue(undefined)
  video.loadProject = vi.fn().mockResolvedValue(null)
  const w = mount(ChatWorkspace, { shallow: true, attachTo: document.body })
  return { w, chat }
}
afterEach(() => { online = true; vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('ChatWorkspace: the connection note', () => {
  it('offline says so with no Reconnect now; online and lost offers it; connected shows nothing', async () => {
    const { w, chat } = setup()
    expect(w.find('[data-test="chat-connection"]').exists()).toBe(false)
    online = false
    window.dispatchEvent(new Event('offline'))
    await w.vm.$nextTick()
    const note = w.get('[data-test="chat-connection"]')
    expect(note.text()).toContain("You're offline. Check your internet connection")
    expect(note.attributes('aria-live')).toBe('polite')
    expect(note.find('reconnect-now-button-stub').exists()).toBe(false)
    online = true
    window.dispatchEvent(new Event('online'))
    chat.connectionLost = true
    await w.vm.$nextTick()
    expect(w.get('[data-test="chat-connection"]').text()).toContain('Connection lost. Trying again…')
    expect(w.find('[data-test="chat-connection"] reconnect-now-button-stub').exists()).toBe(true)
    chat.connectionLost = false
    await w.vm.$nextTick()
    expect(w.find('[data-test="chat-connection"]').exists()).toBe(false)
    w.unmount()
  })
})
