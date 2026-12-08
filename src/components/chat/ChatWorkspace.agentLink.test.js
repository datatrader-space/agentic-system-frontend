// @vitest-environment jsdom
// A chat opened from an agent link is ready at once (ADM-1442, production 2026-12-03). The agent in
// /dashboard/chat/new?agent=<id> is selected before its card has loaded (the server checks it on every message),
// and an agent the person cannot open falls back to the Platform Super Agent with a message that says so.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

const { KB_AGENT } = vi.hoisted(() => ({ KB_AGENT: '00000000-0000-4000-8000-000000003629' }))
const { push, replace, route, warning } = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  route: { path: '/dashboard/chat/new', params: {}, query: { agent: KB_AGENT } },
  warning: vi.fn(),
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push, replace }),
  useRoute: () => route,
}))
vi.mock('../../services/api', () => ({ default: { getAgent: vi.fn() } }))
vi.mock('../../composables/useNotify', () => ({ notify: { warning, error: vi.fn(), success: vi.fn(), info: vi.fn() } }))

import ChatWorkspace from './ChatWorkspace.vue'
import { useChatStore } from '../../stores/useChatStore'
const SUPER_ID = '00000000-0000-4000-8000-000000000001'

const SUPER = { id: SUPER_ID, name: 'Platform Super Agent', is_platform_super_agent: true }

let chat
let resolveCard
const setup = ({ cardFound = true } = {}) => {
  setActivePinia(createPinia())
  chat = useChatStore()
  chat.loadAgents = vi.fn().mockResolvedValue(undefined)
  chat.ensureSuperAgent = vi.fn().mockResolvedValue(SUPER)
  chat.connectEarly = vi.fn()
  chat.reset = vi.fn()
  chat.ensureAgent = vi.fn(() => new Promise((resolve) => {
    resolveCard = () => {
      if (cardFound) chat.agents.push({ id: KB_AGENT, name: 'KB check' })
      resolve(cardFound ? { id: KB_AGENT } : null)
    }
  }))
  return mount(ChatWorkspace, { shallow: true, attachTo: document.body })
}

beforeEach(() => {
  push.mockClear()
  replace.mockClear()
  warning.mockClear()
  route.path = '/dashboard/chat/new'
  route.params = {}
  route.query = { agent: KB_AGENT }
})

describe('a chat opened from an agent link', () => {
  it('selects the agent at once, before its card has loaded', async () => {
    setup()
    await flushPromises()
    expect(chat.selectedAgentId).toBe(KB_AGENT)      // a send works now
    expect(chat.agentLoading).toBe(true)           // and the chip says the card is loading
    resolveCard()
    await flushPromises()
    expect(chat.agentLoading).toBe(false)
    expect(chat.selectedAgentId).toBe(KB_AGENT)
    expect(warning).not.toHaveBeenCalled()
  })

  it('an agent the person cannot open falls back to the Super Agent and says so', async () => {
    setup({ cardFound: false })
    await flushPromises()
    resolveCard()
    await flushPromises()
    expect(chat.selectedAgentId).toBe(SUPER_ID)
    expect(warning).toHaveBeenCalledWith(expect.stringMatching(/not available to you/))
  })

  it('with no agent in the link, the chat waits for the Super Agent and holds nothing back', async () => {
    route.query = {}
    setup()
    expect(chat.agentPending).toBeTruthy()          // a first message would wait for it
    await flushPromises()
    expect(chat.selectedAgentId).toBe(SUPER_ID)
    expect(chat.agentPending).toBe(null)
  })
})
