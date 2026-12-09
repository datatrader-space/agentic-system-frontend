// @vitest-environment jsdom
// ADM-1520: one workflow's dashboard. The page talks to the server through the REAL src/services/api.js (only axios'
// transport is replaced), so the request is checked as it leaves: the active workspace in X-Workspace-ID, the URL, and
// the range as since / until (backend plan §8). Positive: the numbers drawn. Negative: another workspace's workflow is
// the server's 403/404, shown as an error with Retry, never a silent switch.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

const net = vi.hoisted(() => ({ calls: [], routes: {} }))
vi.mock('../services/api', async (importOriginal) => {
  const axios = (await import('axios')).default
  axios.defaults.adapter = async (config) => {
    const url = config.url
    net.calls.push({ method: config.method, url, params: { ...(config.params || {}) }, headers: { ...config.headers } })
    const route = net.routes[`${config.method} ${url}`] || { status: 404, data: { detail: 'Not found.' } }
    const response = { status: route.status, statusText: '', data: route.data, headers: {}, config, request: {} }
    if (route.status >= 200 && route.status < 300) return response
    throw new axios.AxiosError(`Request failed with status code ${route.status}`, 'ERR_BAD_RESPONSE', config, {}, response)
  }
  return importOriginal()
})

import WorkflowDashboardPage from './WorkflowDashboardPage.vue'

const WS = '00000000-0000-4000-8001-000000000007'
const WF = '00000000-0000-4000-8002-000000000001'
const DASH = `get /workflow-graphs/${WF}/dashboard/`
const ANSWER = {
  workflow: { id: WF, name: 'Automius' },
  runs: { total: 12, active: 2, succeeded: 8, failed: 2 },
  active_runs: [{ id: '00000000-0000-4000-8003-000000000001', status: 'running', started_at: '2026-12-09T10:00:00Z', task: 'ADM-12', step: 'dev' }],
  cost: { total_usd: 3.21, per_run_usd: 0.27, per_task_usd: 0.8 },
  tasks: [{ key: 'ADM-12', runs: 3, cost_usd: 1.1, seconds: 5400, status: 'success' }, { key: 'ADM-14', runs: 1, cost_usd: 0.3, seconds: 600, status: 'failed' }],
  time_per_task: { avg_seconds: 3600, p50_seconds: 3000, max_seconds: 7200, count: 4 },
  qa: { step: 'qa', field: 'passed', passed: 6, failed: 2, pass_rate: 0.75 },
  top_failure_reasons: [{ reason: 'tests failed', count: 3 }, { reason: 'timeout', count: 1 }],
}

async function page(query = {}) {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/wf/:id', name: 'dashboard-workflow-canvas', component: { template: '<div />' } },
    { path: '/wf/:id/dashboard', name: 'dashboard-workflow-dashboard', component: WorkflowDashboardPage },
    { path: '/runs', name: 'dashboard-workflow-runs', component: { template: '<div />' } },
  ] })
  await router.push({ name: 'dashboard-workflow-dashboard', params: { id: WF }, query })
  await router.isReady()
  const w = mount({ template: '<RouterView />' }, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  return { w, router }
}

beforeEach(() => {
  net.calls = []
  net.routes = { [DASH]: { status: 200, data: ANSWER } }
  localStorage.setItem('activeWorkspaceId', WS)
})

describe('WorkflowDashboardPage', () => {
  it('reads the dashboard with the active workspace and the last 30 days by default', async () => {
    const { w } = await page()
    const call = net.calls.find((c) => c.url === `/workflow-graphs/${WF}/dashboard/`)
    expect(call.method).toBe('get')
    expect(call.headers['X-Workspace-ID']).toBe(WS)
    expect(Date.parse(call.params.until) - Date.parse(call.params.since)).toBe(30 * 86400e3)
    expect(w.get('h1').text()).toBe('Automius: dashboard')
    w.unmount()
  })

  it('draws the tiles, the active runs, cost and time per task, and the failure reasons, largest first', async () => {
    const { w } = await page()
    const tiles = w.findAll('.wd-tile').map((t) => t.text())
    expect(tiles[0]).toContain('2')
    expect(tiles[1]).toContain('8 succeeded, 2 failed')
    expect(tiles[2]).toContain('75%')
    expect(tiles[3]).toContain('$0.27')
    expect(tiles[4]).toContain('50 min 0 s')
    expect(w.findAll('.wd-table tbody tr')[0].text()).toContain('ADM-12')
    const bars = w.findAll('.wd-bars')
    expect(bars[0].findAll('tbody th').map((t) => t.text())).toEqual(['ADM-12', 'ADM-14'])
    expect(bars[1].text()).toContain('1 h 30 min')
    expect(bars[2].findAll('tbody th').map((t) => t.text())).toEqual(['tests failed', 'timeout'])
    expect(bars[2].get('.wd-bar').attributes('style')).toContain('width: 100%')
    w.unmount()
  })

  it('a range is kept in the URL and read again as since / until', async () => {
    const { w, router } = await page()
    await w.findAll('.wd-range-btn').find((b) => b.text() === '7 days').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.range).toBe('7d')
    const last = net.calls.filter((c) => c.url.endsWith('/dashboard/')).at(-1)
    expect(Date.parse(last.params.until) - Date.parse(last.params.since)).toBe(7 * 86400e3)
    expect(w.get('[aria-checked="true"]').text()).toBe('7 days')
    w.unmount()
  })

  it("another workspace's workflow is refused by the server: an error with Retry, no numbers", async () => {
    net.routes = { [DASH]: { status: 404, data: { detail: 'Not found.' } } }
    const { w } = await page()
    expect(w.text()).toContain('Not found.')
    expect(w.find('.wd-tiles').exists()).toBe(false)
    expect(net.calls.at(-1).headers['X-Workspace-ID']).toBe(WS)
    w.unmount()
  })
})
