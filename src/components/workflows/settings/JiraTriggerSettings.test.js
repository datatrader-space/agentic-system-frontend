// @vitest-environment jsdom
// ADM-1520: a Jira trigger's settings (backend plan §9): every event ticked in its group, admin-only events switch the
// registration, the filters and the command written as the server reads them, the webhook state and Refresh.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import JiraTriggerSettings from './JiraTriggerSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }))

const EVENTS = [
  { event_type: 'jira:issue_created', label: 'Issue created', provider: 'jira' },
  { event_type: 'comment_created', label: 'Comment created', provider: 'jira' },
  { event_type: 'worklog_created', label: 'Worklog created', provider: 'jira', registration: 'admin' },
  { event_type: 'sprint_started', label: 'Sprint started', provider: 'jira' },
]
let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

function mountJira(data = {}, { triggers = [{ node_id: 'jira', kind: 'connector' }], api, readOnly = false } = {}) {
  const ctx = editorHarness({
    nodeId: 'jira', readOnly, nodes: [{ id: 'jira', type: 'trigger.connector', data: { provider: 'jira', ...data } }], triggers,
    render: () => h(JiraTriggerSettings, { events: EVENTS, ...(api ? { api } : {}) }),
  })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
const saved = (ctx) => ctx.doc.nodes.value[0].data
const box = (label) => wrapper.findAll('.jt-ev').find((l) => l.text().includes(label)).get('input')

describe('JiraTriggerSettings', () => {
  it('shows every event in its group; none ticked says every event starts it', () => {
    mountJira()
    expect(wrapper.findAll('.jt-sum').map((s) => s.text())).toEqual(['Issues1', 'Comments1', 'Worklogs1', 'Sprints1'])
    expect(wrapper.findAll('.jt-ev')).toHaveLength(4)
    expect(wrapper.text()).toContain('None chosen: every event Jira sends starts the workflow.')
    expect(wrapper.findAll('.jt-tag').map((t) => t.text())).toEqual(['admin webhook'])
  })

  it('ticking events saves event_types; an admin-only one switches to an admin webhook', async () => {
    const ctx = mountJira()
    await box('Issue created').setValue(true)
    await box('Worklog created').setValue(true)
    ctx.save()
    expect(saved(ctx).event_types).toEqual(['jira:issue_created', 'worklog_created'])
    expect(saved(ctx).registration).toBe('admin')
    expect(wrapper.text()).toContain('Settings, then System, then WebHooks')
  })

  it('an admin-only event with dynamic registration is reported, with the fix one click away', async () => {
    const ctx = mountJira({ event_types: ['worklog_created'], registration: 'dynamic' })
    expect(wrapper.get('.jt-help.is-err').text()).toContain('Worklog created is an admin-only event.')
    await wrapper.get('.jt-help.is-err button').trigger('click')
    ctx.save()
    expect(saved(ctx).registration).toBe('admin')
  })

  it('writes the filters as lists, the JQL, the command prefix, commands only and the resume statuses', async () => {
    const ctx = mountJira()
    await wrapper.get('input[name="jira-projects"]').setValue('ADM, WEB, ')
    await wrapper.get('input[name="jira-labels"]').setValue('automius')
    await wrapper.get('textarea[name="jira-jql"]').setValue('project = ADM')
    await wrapper.get('input[name="jira-command-prefix"]').setValue('@automius')
    await wrapper.get('input[name="jira-commands-only"]').setValue(true)
    await wrapper.get('input[name="jira-resume-statuses"]').setValue('Needs Info')
    expect(wrapper.get('input[name="jira-projects"]').element.value).toBe('ADM, WEB, ')
    expect(wrapper.text()).toContain('{{trigger.command}}')
    ctx.save()
    expect(saved(ctx)).toMatchObject({
      projects: ['ADM', 'WEB'], labels: ['automius'], jql: 'project = ADM', command_prefix: '@automius',
      commands_only: true, resume_statuses: ['Needs Info'],
    })
  })

  it('a prefix that is not one @word is refused beside the field', async () => {
    mountJira({ command_prefix: 'automius bot' })
    expect(wrapper.text()).toContain('One word after @')
  })

  it("shows the binding's webhook state and Refresh asks the server, answering the new state", async () => {
    const api = { registerTrigger: vi.fn(async () => ({ data: { jira_webhook: { state: 'registered', expires_at: '2027-01-08T00:00:00Z' } } })) }
    mountJira({}, { triggers: [{ node_id: 'jira', kind: 'connector', jira_webhook: { state: 'expired' } }], api })
    expect(wrapper.get('.jt-badge').text()).toBe('Expired')
    await wrapper.get('.jt-btn').trigger('click')
    await flushPromises()
    expect(api.registerTrigger).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000001', 'jira')
    expect(wrapper.get('.jt-badge').text()).toBe('Registered')
  })

  it('a refused registration says why; an unsaved trigger is told to save first', async () => {
    const api = { registerTrigger: vi.fn(async () => { throw Object.assign(new Error('x'), { response: { status: 400, data: { error: 'Jira is not connected.' } } }) }) }
    mountJira({}, { api })
    await wrapper.get('.jt-btn').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Jira is not connected.')
    wrapper.unmount()
    mountJira({}, { triggers: [] })
    expect(wrapper.text()).toContain('Save the workflow to register it.')
  })

  // ADM-1548: a second event for an issue that already has a running run is skipped, unless switched off.
  it('One run per issue is on by default and saves false when switched off', async () => {
    const ctx = mountJira()
    const sw = wrapper.get('input[name="jira-one-run-per-issue"]')
    expect(sw.element.checked).toBe(true)
    expect(wrapper.text()).toContain('Skip an event for an issue that already has a running run')
    await sw.setValue(false)
    ctx.save()
    expect(saved(ctx).one_run_per_issue).toBe(false)
    expect(wrapper.text()).toContain('Every event starts a run')
    await wrapper.get('input[name="jira-one-run-per-issue"]').setValue(true)
    ctx.save()
    expect(saved(ctx).one_run_per_issue).toBe(true)
  })

  it('a viewer sees the settings but no Refresh', () => {
    mountJira({}, { readOnly: true })
    expect(wrapper.find('.jt-btn').exists()).toBe(false)
  })
})
