// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const api = vi.hoisted(() => ({
  adminIssues: vi.fn(),
  adminIssue: vi.fn(),
  adminIssueUpdate: vi.fn(),
  adminIssueOccurrences: vi.fn(),
  adminIssueDeveloperText: vi.fn(),
  adminIssueCreateJira: vi.fn(),
}))
vi.mock('../../services/api', () => ({ default: api }))
const notifyMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('@/composables/useNotify', () => ({ notify: notifyMock }))
const confirmMock = vi.hoisted(() => vi.fn(() => Promise.resolve(true)))
vi.mock('@/composables/useConfirm', () => ({ confirm: confirmMock }))

import AdminIssues from './AdminIssues.vue'

const AUTO = '00000000-0000-4000-8000-0000000000a1'
const MANUAL = '00000000-0000-4000-8000-0000000000b2'
const hoursAgo = (h) => new Date(Date.now() - h * 3600_000).toISOString()

const automatic = () => ({
  id: AUTO, reference: 'RPT-AUTO1234', title: 'TypeError in render (assets/index.js) on /dashboard/agents/:id', body: 'Filed automatically',
  source: 'automatic', severity: 'high', status: 'open', is_open: true, context: { kind: 'client_crash' },
  reporter_label: 'AADML (automatic)', reported_by_name: '', resolved_by_name: '', resolution: '', created_at: hoursAgo(50),
  kind: 'client_crash', surface: 'web_app', occurrences: 1234, first_seen_at: hoursAgo(50), last_seen_at: hoursAgo(2),
  affected_users: 7, affected_workspaces: 3, first_release: 'aaaaaaaaaaaaaaa', last_release: 'bbbbbbbbbbbbbbbb',
  regression: true, jira_key: '', jira_url: '', trend: [0, 0, 1, 2, 0, 0, 0, 3, 5, 0, 0, 1, 4, 9],
})
const manual = () => ({
  id: MANUAL, reference: 'RPT-MAN56789', title: 'The export button does nothing', body: 'Clicked export, nothing happened.',
  source: 'mcp', severity: 'medium', status: 'open', is_open: true, context: { tool: 'aadml_export' },
  reporter_label: 'Claude Desktop', reported_by_name: 'ben', resolved_by_name: '', resolution: '', created_at: hoursAgo(3),
  kind: '', surface: '', occurrences: 0, first_seen_at: null, last_seen_at: null, affected_users: 0, affected_workspaces: 0,
  first_release: '', last_release: '', regression: false, jira_key: '', jira_url: '', trend: null,
})

const autoDetail = () => ({
  ...automatic(), transcript: null,
  history: [
    { at: hoursAgo(50), event: 'filed' },
    { at: hoursAgo(10), event: 'regression', note: 'came back on bbbbbbbb' },
    { at: hoursAgo(1), event: 'status', by: 'sajid', note: 'investigating' },
  ],
  latest_occurrence: {
    id: 'occ-1', occurred_at: hoursAgo(2), release: 'bbbbbbbbbbbbbbbb', surface: 'web_app', request_id: 'req-42', run_id: '',
    conversation_id: '', trace_id: 'trace-9',
    evidence: { error_name: 'TypeError', error_message: "Cannot read properties of undefined (reading 'id')", source: 'vue',
      route: '/dashboard/agents/:id', frames: [{ file: 'assets/index.js', line: 12, function: 'render' }] },
  },
})

let w
function mountPage() {
  w = mount(AdminIssues, { attachTo: document.body })
  return w
}

beforeEach(() => {
  vi.clearAllMocks()
  api.adminIssues.mockResolvedValue({ data: { items: [automatic(), manual()], counts: { total: 9, open: 2, critical_open: 0 }, limit: 100, limit_max: 100, returned: 2 } })
  api.adminIssue.mockImplementation((id) => Promise.resolve({ data: id === AUTO ? autoDetail() : { ...manual(), transcript: null, history: [] } }))
})
afterEach(() => { if (w) w.unmount(); w = null })

describe('AdminIssues list', () => {
  it('renders automatic issues with their count, trend, seen times, people and chips', async () => {
    mountPage()
    await flushPromises()
    const row = w.find(`tr[data-issue="${AUTO}"]`)
    expect(row.text()).toContain('1,234')
    expect(row.text()).toContain('Web app crash')
    expect(row.text()).toContain('Web app')
    expect(row.text()).toContain('Regression')
    expect(row.text()).toContain('Automatic')
    expect(row.text()).toContain('2 hours ago')
    expect(row.text()).toContain('first 2 days ago')
    expect(row.text()).toContain('7 people')
    expect(row.text()).toContain('3 workspaces')
    const svg = row.find('svg[role="img"]')
    expect(svg.exists()).toBe(true)
    expect(svg.attributes('aria-label')).toContain('25 in total')
    expect(row.text()).toContain('25 in 14 days')
  })

  it('renders a filed (manual or MCP) issue whose automatic fields are empty or null', async () => {
    mountPage()
    await flushPromises()
    const row = w.find(`tr[data-issue="${MANUAL}"]`)
    expect(row.text()).toContain('The export button does nothing')
    expect(row.text()).toContain('MCP client')
    expect(row.text()).toContain('ben')
    expect(row.text()).not.toContain('Regression')
    expect(row.find('svg').exists()).toBe(false)
    expect(row.text()).toContain('tool: aadml_export')
  })

  it('sends the new filters and sort, and only the ones set', async () => {
    mountPage()
    await flushPromises()
    expect(api.adminIssues).toHaveBeenLastCalledWith({ limit: 100, status: 'open_only', sort: 'created' })
    await w.find('select[aria-label="Kind"]').setValue('client_crash')
    await w.find('select[aria-label="Regression"]').setValue('true')
    await w.find('select[aria-label="Sort"]').setValue('occurrences')
    await flushPromises()
    expect(api.adminIssues).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'client_crash', regression: 'true', sort: 'occurrences' }))
  })
})

describe('AdminIssues detail', () => {
  async function openAuto() {
    mountPage()
    await flushPromises()
    await w.find(`tr[data-issue="${AUTO}"] .titlebtn`).trigger('click')
    await flushPromises()
    return w.find(`#issue-${AUTO}`)
  }

  it('shows the history, the latest occurrence evidence, frames and ids', async () => {
    const d = await openAuto()
    expect(api.adminIssue).toHaveBeenCalledWith(AUTO)
    expect(d.text()).toContain('Filed')
    expect(d.text()).toContain('Came back after it was resolved')
    expect(d.text()).toContain('Status set to Investigating')
    expect(d.text()).toContain('by sajid')
    expect(d.text()).toContain("Cannot read properties of undefined (reading 'id')")
    expect(d.text()).toContain('/dashboard/agents/:id')
    expect(d.text()).toContain('render')
    expect(d.text()).toContain('assets/index.js:12')
    expect(d.text()).toContain('req-42')
    expect(d.text()).toContain('trace-9')
    // The audited occurrence list loads only when asked.
    expect(api.adminIssueOccurrences).not.toHaveBeenCalled()
  })

  it('pages the occurrences list', async () => {
    api.adminIssueOccurrences
      .mockResolvedValueOnce({ data: { items: [{ id: 'o1', occurred_at: hoursAgo(1), release: 'abc', surface: 'web_app', request_id: 'r1', evidence: {}, user: { id: 'u', name: 'ann' }, workspace: { id: 'w', name: 'Acme' } }], total: 2, stored: 2, occurrences: 1234, limit: 25, offset: 0, next_offset: 25 } })
      .mockResolvedValueOnce({ data: { items: [{ id: 'o2', occurred_at: hoursAgo(5), release: '', surface: 'web_app', request_id: '', evidence: {}, user: null, workspace: null }], total: 2, stored: 2, occurrences: 1234, limit: 25, offset: 25, next_offset: null } })
    const d = await openAuto()
    await d.findAll('button').find((b) => b.text() === 'Show occurrences').trigger('click')
    await flushPromises()
    expect(api.adminIssueOccurrences).toHaveBeenLastCalledWith(AUTO, { limit: 25, offset: 0 })
    expect(w.find(`#issue-${AUTO}`).text()).toContain('ann')
    expect(w.find(`#issue-${AUTO}`).text()).toContain('Acme')
    expect(w.find(`#issue-${AUTO}`).text()).toContain('2 stored of 1,234')
    await w.find(`#issue-${AUTO}`).findAll('button').find((b) => b.text() === 'Load more').trigger('click')
    await flushPromises()
    expect(api.adminIssueOccurrences).toHaveBeenLastCalledWith(AUTO, { limit: 25, offset: 25 })
    expect(w.findAll('.occ-row')).toHaveLength(2)
    expect(w.find(`#issue-${AUTO}`).findAll('button').some((b) => b.text() === 'Load more')).toBe(false)
  })

  it('Copy for developer puts the server Markdown on the clipboard and confirms it', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    api.adminIssueDeveloperText.mockResolvedValue({ data: { markdown: '## RPT-AUTO1234\nTypeError…' } })
    const d = await openAuto()
    await d.findAll('button').find((b) => b.text() === 'Copy for developer').trigger('click')
    await flushPromises()
    expect(api.adminIssueDeveloperText).toHaveBeenCalledWith(AUTO)
    expect(writeText).toHaveBeenCalledWith('## RPT-AUTO1234\nTypeError…')
    expect(notifyMock.success).toHaveBeenCalledWith(expect.stringContaining('Copied'))
    delete navigator.clipboard
  })

  it('Create Jira issue: a 503 says Jira is not set up', async () => {
    api.adminIssueCreateJira.mockRejectedValue({ response: { status: 503, data: { error: 'jira_not_configured' } } })
    const d = await openAuto()
    await d.findAll('button').find((b) => b.text() === 'Create Jira issue').trigger('click')
    await flushPromises()
    expect(notifyMock.error).toHaveBeenCalledWith('Jira is not set up for the platform yet.')
  })

  it('Create Jira issue: 409 and 502 give their own honest reasons', async () => {
    const d = await openAuto()
    api.adminIssueCreateJira.mockRejectedValueOnce({ response: { status: 409, data: { error: 'jira_in_progress' } } })
    await d.findAll('button').find((b) => b.text() === 'Create Jira issue').trigger('click')
    await flushPromises()
    expect(notifyMock.error).toHaveBeenLastCalledWith(expect.stringContaining('already being created'))
    api.adminIssueCreateJira.mockRejectedValueOnce({ response: { status: 502, data: { error: 'jira_failed', detail: 'project ADM not found', jira_status: 404 } } })
    await w.find(`#issue-${AUTO}`).findAll('button').find((b) => b.text() === 'Create Jira issue').trigger('click')
    await flushPromises()
    expect(notifyMock.error).toHaveBeenLastCalledWith('Jira refused the new issue (HTTP 404): project ADM not found')
  })

  it('Create Jira issue: success shows the link in place of the button', async () => {
    api.adminIssueCreateJira.mockResolvedValue({ data: { jira_key: 'ADM-1600', jira_url: 'https://northrays.atlassian.net/browse/ADM-1600', created: true } })
    const d = await openAuto()
    await d.findAll('button').find((b) => b.text() === 'Create Jira issue').trigger('click')
    await flushPromises()
    expect(notifyMock.success).toHaveBeenCalledWith('Created ADM-1600 in Jira.')
    const link = w.find(`#issue-${AUTO}`).find('a[href="https://northrays.atlassian.net/browse/ADM-1600"]')
    expect(link.exists()).toBe(true)
    expect(link.attributes('rel')).toContain('noopener')
    expect(w.find(`tr[data-issue="${AUTO}"]`).text()).toContain('ADM-1600')
  })

  it('a stored jira_url that is not https is never rendered as a link', async () => {
    api.adminIssues.mockResolvedValue({ data: { items: [{ ...manual(), jira_key: 'ADM-1', jira_url: 'javascript:alert(1)' }], counts: null } })
    mountPage()
    await flushPromises()
    expect(w.find('a[href^="javascript"]').exists()).toBe(false)
    expect(w.text()).toContain('ADM-1')
  })

  it('a manual issue opens with its body and no automatic blocks, and status changes still work', async () => {
    api.adminIssueUpdate.mockResolvedValue({ data: { ...manual(), status: 'resolved', is_open: false, history: [] } })
    mountPage()
    await flushPromises()
    await w.find(`tr[data-issue="${MANUAL}"] .titlebtn`).trigger('click')
    await flushPromises()
    const d = w.find(`#issue-${MANUAL}`)
    expect(d.text()).toContain('Clicked export, nothing happened.')
    expect(d.text()).not.toContain('Latest occurrence')
    expect(d.text()).toContain('Nothing is recorded for this issue yet.')
    // The queue reloads after the change; the resolved issue has left the open-only filter.
    api.adminIssues.mockResolvedValue({ data: { items: [automatic()], counts: { total: 9, open: 1, critical_open: 0 } } })
    await w.find(`tr[data-issue="${MANUAL}"]`).findAll('button').find((b) => b.text() === 'Resolve').trigger('click')
    await flushPromises()
    expect(confirmMock).toHaveBeenCalled()
    expect(api.adminIssueUpdate).toHaveBeenCalledWith(MANUAL, { status: 'resolved', resolution: '' })
    expect(w.find(`tr[data-issue="${MANUAL}"]`).exists()).toBe(false)
  })
})
