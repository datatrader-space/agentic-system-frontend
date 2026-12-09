// @vitest-environment jsdom
// The Connector event trigger (ADM-1413): Event type from the apps catalog's events, and the GitHub webhook steps.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { h, shallowRef } from 'vue'
import ConnectorTriggerSettings from './ConnectorTriggerSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }))

const APPS = [
  { key: 'connector.github', events: [
    { event_type: 'push', label: 'Push', description: 'Commits pushed to a branch', provider: 'github' },
    { event_type: 'issues', label: 'Issues', description: 'An issue opened or changed', provider: 'github' },
  ] },
  { key: 'connector.highlevel', events: [{ event_type: 'ContactCreate', label: 'Contact created', description: '', provider: 'highlevel' }] },
  { key: 'builtin.web', events: [] },
  { key: 'connector.jira', events: [
    { event_type: 'jira:issue_created', label: 'Issue created', provider: 'jira' },
    { event_type: 'comment_created', label: 'Comment created', provider: 'jira' },
  ] },
]

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

function mountTrigger(data, { triggers = [{ node_id: 'gh', kind: 'connector', connector_path: '/api/workflow-graph-hooks/connector/abc/' }], apps = APPS } = {}) {
  const ctx = editorHarness({ nodeId: 'gh', nodes: [{ id: 'gh', type: 'trigger.connector', data }], triggers, render: () => h(ConnectorTriggerSettings) })
  ctx.catalog.apps = shallowRef(apps)
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
const eventSelect = () => wrapper.get('select[id$="-event_type"]')

describe('ConnectorTriggerSettings', () => {
  it("Event type is a select of the provider's catalog events; a pick is saved as the event type", async () => {
    const ctx = mountTrigger({ provider: 'github', event_type: '' })
    expect(eventSelect().findAll('option').map((o) => o.text())).toEqual(['Choose an event…', 'Push (push)', 'Issues (issues)', 'Another event…'])
    await eventSelect().setValue('issues')
    expect(wrapper.text()).toContain('An issue opened or changed')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.event_type).toBe('issues')
  })

  it('"Another event…" and a saved value the list does not have are typed by hand', async () => {
    const ctx = mountTrigger({ provider: 'github', event_type: 'workflow_run' })
    expect(eventSelect().element.value).toBe('__other__')
    const typed = wrapper.get('input[aria-label="Event type, typed"]')
    expect(typed.element.value).toBe('workflow_run')
    typed.element.value = 'release'
    await typed.trigger('input')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.event_type).toBe('release')
  })

  it('without catalog events for the provider, Event type is a text field', () => {
    mountTrigger({ provider: 'stripe', event_type: '' })
    expect(wrapper.find('select[id$="-event_type"]').exists()).toBe(false)
    expect(wrapper.get('input[id$="-event_type"]').attributes('type')).toBe('text')
  })

  it('for GitHub, five steps say how to add the webhook, with the Payload URL to copy and application/json', () => {
    mountTrigger({ provider: 'GitHub', event_type: 'push' })
    const steps = wrapper.findAll('.ct-list > li').map((li) => li.text())
    expect(steps).toHaveLength(5)
    expect(steps[0]).toContain('Settings, then Webhooks, then Add webhook')
    expect(steps[1]).toContain('Payload URL')
    expect(steps[1]).toContain(`${window.location.origin}/api/workflow-graph-hooks/connector/abc/`)
    expect(wrapper.findAll('.ct-list button').some((b) => b.attributes('aria-label') === 'Copy the payload url')).toBe(true)
    expect(steps[2]).toContain('application/json')
    expect(steps[2]).toContain('arrives empty')
    expect(steps[3]).toContain('signing secret above')
    expect(steps[4]).toContain('(push)')
  })

  it('another provider gets the general note, not the GitHub steps', () => {
    mountTrigger({ provider: 'highlevel', event_type: 'ContactCreate' })
    expect(wrapper.find('.ct-steps').exists()).toBe(false)
    expect(wrapper.text()).toContain('Register this address with the provider')
  })

  // ADM-1520: a Jira trigger draws its own keys (events ticked in groups, filters, command, resume, webhook), not the
  // single Event type select, and keeps the inbound address and secret for an admin webhook.
  it('for Jira, the events are ticked in their groups by JiraTriggerSettings, never the single Event type', () => {
    mountTrigger({ provider: 'jira', event_types: [] })
    expect(wrapper.find('select[id$="-event_type"]').exists()).toBe(false)
    expect(wrapper.findAll('.jt-sum').map((s) => s.text())).toEqual(['Issues1', 'Comments1'])
    expect(wrapper.text()).toContain('Inbound address')
    expect(wrapper.find('.ct-steps').exists()).toBe(false)
  })
})
