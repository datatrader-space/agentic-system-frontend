// @vitest-environment jsdom
// The per-tool approval card names the agent's tools from the agent record itself (its `tools` are full
// ToolDefinition rows). It used to download every page of /tools/definitions/ to do that
// (page-speed plan Phase 5 item 5).
import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const { api, AGENT } = vi.hoisted(() => ({ AGENT: '00000000-0000-4000-8000-000000000007', api: {
  get: vi.fn(() => Promise.resolve({ data: {} })),
  getAgent: vi.fn(),
} }))
vi.mock('../services/api', () => ({ default: api }))
vi.mock('vue-router', () => ({ useRoute: () => ({ params: { id: AGENT }, query: {} }) }))
vi.mock('@/composables/useNotify', () => ({ notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

import AgentApprovalsPage from './AgentApprovalsPage.vue'

describe('AgentApprovalsPage — tool names', () => {
  it('lists the selected tools by name without fetching the tool catalog', async () => {
    api.getAgent.mockResolvedValue({ data: {
      id: AGENT, agent_policy: {}, agent_run_mode: 'manual',
      tools: [{ id: '00000000-0000-4000-8000-000000000003', name: 'SEND_EMAIL', display_name: 'Send email' }, { id: '00000000-0000-4000-8000-000000000004', name: 'WEB_SEARCH', display_name: 'Web search' }],
    } })
    const w = mount(AgentApprovalsPage, { global: { stubs: { Icon: true } } })
    await flushPromises()
    expect(api.getAgent).toHaveBeenCalledWith(AGENT)   // the route's UUID, as the string it is
    const urls = api.get.mock.calls.map(c => String(c[0]))
    expect(urls.some(u => u.startsWith('/tools/definitions'))).toBe(false)
    expect(w.text()).toContain('Send email')
    expect(w.text()).toContain('Web search')
  })
})
