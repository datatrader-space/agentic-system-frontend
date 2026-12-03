import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useChatStore } from './useChatStore'
import api from '../services/api'

// A Super Agent chat waited for the agent LIBRARY list (the slowest of three requests, 16.7s on a loaded
// machine) before it had its agent, and when the list came first it picked the first library agent, so the
// page loaded that agent's model, voice and effort settings before switching (2026-10-22).
vi.mock('../services/api', () => ({
  default: {
    getAgents: vi.fn(),
    getSuperAgentCard: vi.fn(),
    listBuiltinAgents: vi.fn(),
    getAgent: vi.fn(),
  },
}))

const SUPER = { id: 3261, name: 'Platform Super Agent', is_platform_super_agent: true }

let releaseList
beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  api.getAgents.mockReturnValue(new Promise((resolve) => {
    releaseList = () => resolve({ data: [{ id: 2971, name: 'Kurumera Agent' }] })
  }))
  api.getSuperAgentCard.mockResolvedValue({ data: SUPER })
  api.listBuiltinAgents.mockResolvedValue({ data: [] })
  api.getAgent.mockRejectedValue(new Error('404'))
})

describe('a chat has its agent without waiting for the agent library', () => {
  it('resolves the Super Agent while the library list is still loading', async () => {
    const chat = useChatStore()
    const agent = await chat.ensureAgent(3261)
    expect(agent && agent.name).toBe('Platform Super Agent')
    expect(chat.agentsLoaded).toBe(false)        // the list has not answered yet
    releaseList()
  })

  it('still finds an own agent that only the library list carries', async () => {
    const chat = useChatStore()
    const pending = chat.ensureAgent(2971)
    releaseList()
    expect((await pending).name).toBe('Kurumera Agent')
    // ADM-1442: the agent is asked for by id AT THE SAME TIME (here refused), never after the list.
    expect(api.getAgent).toHaveBeenCalledTimes(1)
  })

  it('the library list never picks an agent for the chat', async () => {
    const chat = useChatStore()
    const loading = chat.loadAgents()
    releaseList()
    await loading
    expect(chat.agents.map((a) => a.id)).toContain(2971)
    expect(chat.selectedAgentId).toBe(null)
  })

  it('asks for the Super Agent card once when several callers want it at the same time', async () => {
    const chat = useChatStore()
    await Promise.all([chat.ensureSuperAgent(), chat.ensureSuperAgent(), chat.ensureAgent(3261)])
    expect(api.getSuperAgentCard).toHaveBeenCalledTimes(1)
    releaseList()
  })
})

// ADM-1442 (production, 2026-12-03): a chat opened from /dashboard/chat/new?agent=<id> showed the agent but refused a
// message with "Select an agent" for 24-75 s, while the library list was read page after page.
describe('a chat opened from an agent link is ready at once', () => {
  it('loads the agent by id without waiting for the library list', async () => {
    api.getAgent.mockResolvedValue({ data: { id: 3629, name: 'KB check', image_model: null } })
    const chat = useChatStore()
    const agent = await chat.ensureAgent(3629)      // the list has not answered
    expect(agent && agent.name).toBe('KB check')
    expect(chat.agentsLoaded).toBe(false)
    expect(api.getAgent).toHaveBeenCalledWith(3629)
    releaseList()
  })

  it('a first message sent while the agent is being chosen waits for it and goes, never refused', async () => {
    const chat = useChatStore()
    api.startAgentChat = vi.fn().mockResolvedValue({ data: { conversation_id: 99 } })
    chat._connect = vi.fn()
    chat.loadSessions = vi.fn()
    chat.loadAllSessions = vi.fn()
    let choose
    chat.agentPending = new Promise((resolve) => { choose = () => { chat.setAgent('3261'); resolve() } })
    chat.connectEarly = vi.fn()
    const started = chat.ensureConversation()       // sent before the agent is chosen
    choose()
    expect(await started).toBe('99')
    expect(api.startAgentChat).toHaveBeenCalledWith('3261', null, null)
    expect(chat.error == null || !/Select an agent/.test(chat.error)).toBe(true)
    releaseList()
  })

  it('says the agent is loading while it is chosen but its card is not in yet', () => {
    const chat = useChatStore()
    expect(chat.agentLoading).toBe(false)
    chat.connectEarly = vi.fn()
    chat.setAgent('3629')
    expect(chat.agentLoading).toBe(true)            // chosen from the link, card not loaded
    chat.agents.push({ id: 3629, name: 'KB check' })
    expect(chat.agentLoading).toBe(false)
    releaseList()
  })

  it('with no agent and nothing pending, a send is still refused with the reason', async () => {
    const chat = useChatStore()
    expect(await chat.ensureConversation()).toBe(null)
    expect(chat.error).toMatch(/Select an agent/)
    releaseList()
  })
})

describe('the agent list landing after an agent loaded by id keeps that agent (ADM-1442)', () => {
  it('a workspace-shared agent the list does not carry is not wiped', async () => {
    api.getAgent.mockResolvedValue({ data: { id: 55, name: 'Team agent' } })
    const chat = useChatStore()
    const agent = await chat.ensureAgent(55)        // loaded by id while the list is still on its way
    expect(agent && agent.name).toBe('Team agent')
    releaseList()                                    // the list lands: it does not carry agent 55
    await chat.loadAgents()
    expect(chat.agents.map((a) => String(a.id))).toEqual(expect.arrayContaining(['2971', '55']))
  })
})
