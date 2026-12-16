// @vitest-environment jsdom
// ADM-1571: the agent's Workspace page says where its tools really run. It said "Tools execute locally on the
// server", but commands and code run in a cloud sandbox and never on AADML's servers; the panel always lists the
// files the agent saved on AADML, so its header is "Agent files" whether or not a computer is connected.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  getAgentWorkspaceRouting: vi.fn(),
  getAgentWorkspace: vi.fn(),
}))
vi.mock('../services/api', () => ({ default: api }))

import AgentWorkspacePanel from './AgentWorkspacePanel.vue'

const AGENT = { id: '00000000-0000-4000-8000-000000001571', name: 'a1571' }

async function mountWith(routing) {
  api.getAgentWorkspaceRouting.mockResolvedValue({ data: routing })
  api.getAgentWorkspace.mockResolvedValue({ data: { files: [], total_size: 0 } })
  const wrapper = mount(AgentWorkspacePanel, { props: { agent: AGENT, modelValue: true, embedded: true } })
  await flushPromises()
  return wrapper
}

describe('AgentWorkspacePanel wording (ADM-1571)', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('with no computer connected, says commands run in a cloud sandbox and never on the server', async () => {
    const w = await mountWith({ routed: false, workspace: null })
    const text = w.text()
    expect(w.find('h2').text()).toBe('Agent files')
    expect(w.find('[data-test="routing-note"]').text()).toContain('cloud sandbox, never on AADML\'s servers')
    expect(text).not.toContain('execute locally on the server')
    expect(text).not.toContain('Local Workspace')
  })

  it('with a computer connected, names it and says the list is the files saved on AADML', async () => {
    const w = await mountWith({ routed: true, workspace: { workspace_name: 'TITAN' } })
    const text = w.text()
    expect(w.find('h2').text()).toBe('Agent files')
    expect(text).toContain('Connected to TITAN')
    expect(w.find('[data-test="routing-note"]').text()).toContain('run on that computer')
    expect(text).not.toContain('Remote Workspace')
  })
})
