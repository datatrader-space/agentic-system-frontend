// @vitest-environment jsdom
// The chat's agent map (ADM-1483, AADML Code's /agent-map): the chat's agent, the subagents it launched under it with
// their type, state (in words), tokens, cost and messages, and Open for a background subagent.
import { describe, it, expect, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

vi.mock('@/composables/useConfirm', () => ({ confirm: vi.fn(), confirmState: { open: false } }))

import LcAgentMap from './LcAgentMap.vue'

const MAP = {
  conversation_id: 61, root: { id: 'chat', name: 'Coding Agent' }, running: 1, total: 2, total_tokens: 1500,
  total_cost_usd: 0.0123,
  agents: [
    { id: 'd1', parent_id: 'chat', depth: 1, type: 'reviewer', description: 'Review the API', state: 'running',
      background: true, task_id: 't1', conversation_id: 90, started_at: '2026-12-07T10:00:00Z', ended_at: null,
      tokens: 1200, cost_usd: 0.01, messages: { sent: 2, replies: 1 } },
    { id: 'd2', parent_id: 'chat', depth: 1, type: 'Explore', description: 'Find callers', state: 'done',
      background: false, task_id: null, conversation_id: 91, started_at: '2026-12-07T10:00:00Z',
      ended_at: '2026-12-07T10:01:05Z', tokens: 300, cost_usd: 0.0023, messages: { sent: 0, replies: 0 } },
  ],
}

const mountMap = async (client) => {
  const w = mount(LcAgentMap, { props: { conversationId: 61, client }, global: { stubs: { Icon: true } } })
  await flushPromises()
  return w
}

describe('the agent map', () => {
  it('shows who launched whom, each state in words, tokens, cost and messages', async () => {
    const client = { agentMap: vi.fn(() => Promise.resolve({ data: MAP })) }
    const w = await mountMap(client)
    expect(client.agentMap).toHaveBeenCalledWith(61)
    expect(w.find('[data-test="lc-agent-map-summary"]').text()).toContain('1 running of 2')
    const reviewer = w.find('[data-test="lc-agent-node-d1"]')
    expect(reviewer.text()).toContain('reviewer')
    expect(reviewer.text()).toContain('Running')
    expect(reviewer.text()).toContain('2 sent, 1 replies')
    const explore = w.find('[data-test="lc-agent-node-d2"]')
    expect(explore.text()).toContain('Done')
    expect(explore.text()).toContain('ran 1m 5s')
    expect(w.find('[data-test="lc-agent-open-d2"]').exists()).toBe(false)
    await w.find('[data-test="lc-agent-open-d1"]').trigger('click')
    expect(w.emitted('open-task')[0]).toEqual(['t1'])
  })

  it('is read again when a subagent changes, and says when there are none or it failed', async () => {
    const client = { agentMap: vi.fn(() => Promise.resolve({ data: { ...MAP, agents: [], running: 0, total: 0 } })) }
    const w = await mountMap(client)
    expect(w.find('[data-test="lc-agent-map-empty"]').exists()).toBe(true)
    await w.setProps({ refreshKey: 'x' })
    await flushPromises()
    expect(client.agentMap).toHaveBeenCalledTimes(2)
    client.agentMap.mockRejectedValueOnce({ response: { data: { error: 'You cannot open this workspace.' } } })
    await w.find('[data-test="lc-agent-map-reload"]').trigger('click')
    await flushPromises()
    expect(w.text()).toContain('You cannot open this workspace.')
  })
})
