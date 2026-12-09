// @vitest-environment jsdom
// ADM-1520: the Automius calls go through the REAL shared client (only axios' transport is replaced): each carries the
// active workspace (X-Workspace-ID) and names the workflow and step in its URL.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const net = vi.hoisted(() => ({ calls: [] }))
vi.mock('./api', async (importOriginal) => {
  const axios = (await import('axios')).default
  axios.defaults.adapter = async (config) => {
    net.calls.push({ method: config.method, url: config.url, params: { ...(config.params || {}) }, headers: { ...config.headers } })
    return { status: 200, statusText: '', data: { jira_webhook: { state: 'registered' } }, headers: {}, config, request: {} }
  }
  return importOriginal()
})
import automiusApi from './workflowAutomiusApi'

const WS = '00000000-0000-4000-8001-000000000009'
const WF = '00000000-0000-4000-8002-000000000002'
beforeEach(() => { net.calls = []; localStorage.setItem('activeWorkspaceId', WS) })

describe('workflowAutomiusApi', () => {
  it("registers a Jira trigger's webhook for that workflow and step, in the active workspace", async () => {
    await automiusApi.registerTrigger(WF, 'jira_1')
    expect(net.calls[0]).toMatchObject({ method: 'post', url: `/workflow-graphs/${WF}/triggers/jira_1/registration/` })
    expect(net.calls[0].headers['X-Workspace-ID']).toBe(WS)
  })
  it('reads the dashboard with since / until, in the active workspace', async () => {
    await automiusApi.getWorkflowDashboard(WF, { since: '2026-12-01T00:00:00Z', until: '2026-12-09T00:00:00Z' })
    expect(net.calls[0]).toMatchObject({ method: 'get', url: `/workflow-graphs/${WF}/dashboard/`, params: { since: '2026-12-01T00:00:00Z', until: '2026-12-09T00:00:00Z' } })
    expect(net.calls[0].headers['X-Workspace-ID']).toBe(WS)
  })
})
