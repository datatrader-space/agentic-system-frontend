// @vitest-environment jsdom
// The Connector event trigger (ADM-1413): Event type from the apps catalog's events; GitHub and Jira draw their own.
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
  { key: 'remote.lin', events: [
    { event_type: 'Issue', label: 'Issues', provider: 'linear', actions: ['create', 'update', 'remove'] },
    { event_type: 'Comment', label: 'Comments', provider: 'linear', actions: ['create', 'update', 'remove'] },
  ] },
  { key: 'connector.jira', events: [
    { event_type: 'jira:issue_created', label: 'Issue created', provider: 'jira' },
    { event_type: 'comment_created', label: 'Comment created', provider: 'jira' },
  ] },
]

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

function mountTrigger(data, { triggers = [{ node_id: 'gh', kind: 'connector', connector_path: '/api/workflow-graph-hooks/connector/abc/' }], apps = APPS, vars = {} } = {}) {
  const ctx = editorHarness({ nodeId: 'gh', nodes: [{ id: 'gh', type: 'trigger.connector', data }], triggers, vars, render: () => h(ConnectorTriggerSettings) })
  ctx.catalog.apps = shallowRef(apps)
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
const eventSelect = () => wrapper.get('select[id$="-event_type"]')

describe('ConnectorTriggerSettings', () => {
  it("Event type is a select of the provider's catalog events; a pick is saved as the event type", async () => {
    const ctx = mountTrigger({ provider: 'highlevel', event_type: '' })
    expect(eventSelect().findAll('option').map((o) => o.text())).toEqual(['Choose an event…', 'Contact created (ContactCreate)', 'Another event…'])
    await eventSelect().setValue('ContactCreate')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.event_type).toBe('ContactCreate')
  })

  it('"Another event…" and a saved value the list does not have are typed by hand', async () => {
    const ctx = mountTrigger({ provider: 'highlevel', event_type: 'InboundMessage' })
    expect(eventSelect().element.value).toBe('__other__')
    const typed = wrapper.get('input[aria-label="Event type, typed"]')
    expect(typed.element.value).toBe('InboundMessage')
    typed.element.value = 'ContactUpdate'
    await typed.trigger('input')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.event_type).toBe('ContactUpdate')
  })

  it('without catalog events for the provider, Event type is a text field', () => {
    mountTrigger({ provider: 'stripe', event_type: '' })
    expect(wrapper.find('select[id$="-event_type"]').exists()).toBe(false)
    expect(wrapper.get('input[id$="-event_type"]').attributes('type')).toBe('text')
  })

  // ADM-1548: a GitHub trigger draws its own keys (events grouped with a search, actions, repository, the webhook on
  // GitHub), never the single Event type, and keeps the inbound address and the signing secret.
  it('for GitHub, GithubTriggerSettings draws the events, never the single Event type', () => {
    mountTrigger({ provider: 'GitHub', event_type: 'push' })
    expect(wrapper.find('select[id$="-event_type"]').exists()).toBe(false)
    expect(wrapper.find('input[id$="-repository"]').exists()).toBe(false)
    expect(wrapper.findAll('.gt-ev')).toHaveLength(2)
    expect(wrapper.text()).toContain('Inbound address')
    expect(wrapper.text()).not.toContain('Register this address with the provider')
  })

  it('another provider gets the general note, not the GitHub steps', () => {
    mountTrigger({ provider: 'highlevel', event_type: 'ContactCreate' })
    expect(wrapper.find('.gt-steps').exists()).toBe(false)
    expect(wrapper.text()).toContain('Register this address with the provider')
  })

  // ADM-1520: a Jira trigger draws its own keys (events ticked in groups, filters, command, resume, webhook), not the
  // single Event type select, and keeps the inbound address and secret for an admin webhook.
  it('for Jira, the events are ticked in their groups by JiraTriggerSettings, never the single Event type', () => {
    mountTrigger({ provider: 'jira', event_types: [] })
    expect(wrapper.find('select[id$="-event_type"]').exists()).toBe(false)
    expect(wrapper.findAll('.jt-sum').map((s) => s.text())).toEqual(['Issues1', 'Comments1'])
    expect(wrapper.text()).toContain('Inbound address')
    expect(wrapper.find('.gt-steps').exists()).toBe(false)
  })

  // ADM-1553: Linear signs with ITS secret, kept as a secret variable: the picker of secret variables and the steps to
  // add the webhook in Linear, never AADML's reveal/rotate secret field; the filters are the registry's fields.
  it('for Linear, the secret is a secret variable picked here, and the Linear steps show the address', async () => {
    const ctx = mountTrigger({ provider: 'linear', event_types: ['Issue'] }, { vars: { linear_secret: { secret: true }, plain: {} } })
    expect(wrapper.find('select[id$="-event_type"]').exists()).toBe(false)
    expect(wrapper.find('input[id$="-secret_var"]').exists()).toBe(false)
    expect(wrapper.find('input[id$="-teams"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Webhook in Linear')
    expect(wrapper.text()).toContain('Issue')
    expect(wrapper.text()).not.toContain('Inbound address')
    expect(wrapper.text()).not.toContain('Register this address with the provider')
    const secret = wrapper.get('.csf select')
    expect(secret.findAll('option').map((o) => o.text())).toEqual(['No secret chosen', 'linear_secret'])
    await secret.setValue('linear_secret')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.secret_var).toBe('linear_secret')
  })
})
