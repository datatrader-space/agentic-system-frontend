// @vitest-environment jsdom
// The settings editors of the ADM-1413 steps (plan §5): what each writes must be the exact §9.1 data shape.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import RouterSettings from './RouterSettings.vue'
import AggregatorSettings from './AggregatorSettings.vue'
import SetVariableSettings from './SetVariableSettings.vue'
import WebhookResponseSettings from './WebhookResponseSettings.vue'
import IteratorSettings from './IteratorSettings.vue'
import NodeSettings from './NodeSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }))

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

function mountEditor(component, { nodeId, nodes, edges = [], vars = {}, readOnly = false, props = {} }) {
  const ctx = editorHarness({ nodeId, nodes, edges, vars, readOnly, render: () => h(component, props) })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
const draft = (ctx) => ctx.editor.data.value
async function typeInto(el, value) { el.element.value = value; await el.trigger('input') }

describe('RouterSettings (logic.router)', () => {
  const router = (data) => [{ id: 'r', type: 'logic.router', data }]

  it('a route kept from an old Condition shows its test and keeps it on an edit; Use filters instead switches it', async () => {
    const condition = { expression: '{{trigger.n}} > 5' }
    const ctx = mountEditor(RouterSettings, { nodeId: 'r', nodes: router({ routes: [{ id: 'true', label: '', match: 'all', filters: [], condition }], fallback: true, fallback_id: 'false' }) })
    expect(wrapper.text()).toContain('From the old Condition step')
    expect(wrapper.get('code.rt-kept__test').text()).toBe('{{trigger.n}} > 5')
    expect(wrapper.text()).not.toContain('No filters: this route always runs.')
    await typeInto(wrapper.get('input[id$="-l0"]'), 'Big')
    expect(draft(ctx).routes[0]).toMatchObject({ label: 'Big', condition })
    await wrapper.findAll('button').find((b) => b.text() === 'Use filters instead').trigger('click')
    expect(draft(ctx).routes[0]).not.toHaveProperty('condition')
    expect(draft(ctx).routes[0].filters).toEqual([{ left: '', op: 'eq', right: '' }])
    expect(wrapper.find('code.rt-kept__test').exists()).toBe(false)
  })

  it('adds, edits and reorders routes; Save writes exactly the §9.1 shape as one entry', async () => {
    const ctx = mountEditor(RouterSettings, { nodeId: 'r', nodes: router({ routes: [], fallback: true }) })
    const add = () => wrapper.findAll('button').find((b) => b.text() === 'Add route')
    await add().trigger('click')
    await add().trigger('click')
    expect(draft(ctx).routes.map((r) => r.id)).toEqual(['route_1', 'route_2'])

    await typeInto(wrapper.get('input[id$="-l0"]'), 'Paid')
    await typeInto(wrapper.get('textarea[id$="-f0-0-left"], input[id$="-f0-0-left"]'), '{{trigger.status}}')
    await wrapper.get('select[aria-label="Route 1 filter 1 operator"]').setValue('ne')
    await typeInto(wrapper.get('input[id$="-f0-0-right"]'), 'void')
    await wrapper.findAll('button').filter((b) => b.text() === 'Add filter')[0].trigger('click')
    await wrapper.get('select[aria-label="Route 1 filter 2 operator"]').setValue('exists')
    expect(wrapper.find('input[id$="-f0-1-right"]').exists()).toBe(false)
    await wrapper.get('select[id$="-m0"]').setValue('any')
    await wrapper.get('button[aria-label="Move route 2 up"]').trigger('click')

    expect(ctx.history.past.value).toHaveLength(0)
    expect(ctx.save()).toBe(true)
    expect(ctx.history.past.value).toHaveLength(1)
    expect(ctx.doc.nodes.value[0].data).toEqual({
      routes: [
        { id: 'route_2', label: '', match: 'all', filters: [{ left: '', op: 'eq', right: '' }] },
        { id: 'route_1', label: 'Paid', match: 'any', filters: [{ left: '{{trigger.status}}', op: 'ne', right: 'void' }, { left: '', op: 'exists', right: '' }] },
      ],
      fallback: true,
    })
  })

  it('the fallback switch writes fallback; removing a route removes its connection on save', async () => {
    const edges = [{ id: 'e1', source: 'r', target: 'x', sourceHandle: 'route_1' }, { id: 'e2', source: 'r', target: 'y', sourceHandle: 'route_2' }]
    const nodes = [...router({ routes: [{ id: 'route_1', label: '', match: 'all', filters: [] }, { id: 'route_2', label: '', match: 'all', filters: [] }], fallback: true }),
      { id: 'x', type: 'action.http', data: {} }, { id: 'y', type: 'action.http', data: {} }]
    const ctx = mountEditor(RouterSettings, { nodeId: 'r', nodes, edges })
    await wrapper.get('input[role="switch"]').setValue(false)
    await wrapper.get('button[aria-label="Remove route 1"]').trigger('click')
    expect(wrapper.text()).toContain('No filters: this route always runs.')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data).toEqual({ routes: [{ id: 'route_2', label: '', match: 'all', filters: [] }], fallback: false })
    expect(ctx.doc.edges.value.map((e) => e.id)).toEqual(['e2'])
    ctx.history.undo()
    expect(ctx.doc.edges.value.map((e) => e.id)).toEqual(['e1', 'e2'])
  })
})

describe('AggregatorSettings', () => {
  const nodes = (type, data) => [
    { id: 'it1', type: 'logic.iterator', data: { label: 'Each row', array: '{{trigger.rows}}' } },
    { id: 'it2', type: 'logic.iterator', data: {} },
    { id: 'later', type: 'logic.iterator', data: {} },
    { id: 'agg', type, data },
  ]
  const edges = [{ id: 'a', source: 'it1', target: 'agg' }, { id: 'b', source: 'it2', target: 'it1' }, { id: 'c', source: 'agg', target: 'later' }]

  it('Source lists only the Iterators upstream; an Array aggregator writes source, fields and group_by', async () => {
    const ctx = mountEditor(AggregatorSettings, { nodeId: 'agg', nodes: nodes('logic.array_aggregator', { source: '', fields: [], group_by: '' }), edges })
    const source = wrapper.get('select[id$="-src"]')
    expect(source.findAll('option').map((o) => o.element.value)).toEqual(['', 'it1', 'it2'])
    await source.setValue('it1')
    await wrapper.findAll('button').find((b) => b.text() === 'Add field').trigger('click')
    await typeInto(wrapper.get('input[aria-label="Field 1 name"]'), 'email')
    await typeInto(wrapper.get('[id$="-fv0"]'), '{{item.email}}')
    await typeInto(wrapper.get('[id$="-group"]'), '{{item.team}}')
    ctx.save()
    expect(ctx.doc.nodes.value[3].data).toEqual({ source: 'it1', fields: [{ name: 'email', value: '{{item.email}}' }], group_by: '{{item.team}}' })
  })

  it('a Source that is not upstream is marked; with no Iterator upstream the step says to connect one', async () => {
    mountEditor(AggregatorSettings, { nodeId: 'agg', nodes: nodes('logic.array_aggregator', { source: 'later' }), edges })
    expect(wrapper.text()).toContain('"later" is not an Iterator before this step')
    wrapper.unmount()
    mountEditor(AggregatorSettings, { nodeId: 'agg', nodes: nodes('logic.array_aggregator', { source: '' }), edges: [] })
    expect(wrapper.text()).toContain('Connect an Iterator before this step')
  })

  it('a Text aggregator writes text, separator (\\n typed as written) and group_separator', async () => {
    const data = { source: 'it1', text: '', separator: '\n', group_by: '', group_separator: '\n\n' }
    const ctx = mountEditor(AggregatorSettings, { nodeId: 'agg', nodes: nodes('logic.text_aggregator', data), edges })
    expect(wrapper.get('input[id$="-sep"]').element.value).toBe('\\n')
    await typeInto(wrapper.get('[id$="-text"]'), '{{item.name}}')
    await typeInto(wrapper.get('input[id$="-sep"]'), ',\\n')
    await typeInto(wrapper.get('[id$="-group"]'), '{{item.team}}')
    await typeInto(wrapper.get('input[id$="-gsep"]'), '\\n---\\n')
    ctx.save()
    expect(ctx.doc.nodes.value[3].data).toEqual({ source: 'it1', text: '{{item.name}}', separator: ',\n', group_by: '{{item.team}}', group_separator: '\n---\n' })
  })
})

describe('SetVariableSettings (data.set_variable)', () => {
  it('writes { variables: [{ name, value }] }; a bad name is said and Save waits', async () => {
    const ctx = mountEditor(SetVariableSettings, { nodeId: 'sv', nodes: [{ id: 'sv', type: 'data.set_variable', data: { variables: [] } }], vars: { total: 0 } })
    await wrapper.findAll('button').find((b) => b.text() === 'Add variable').trigger('click')
    const name = wrapper.get('input[aria-label="Variable 1 name"]')
    await typeInto(name, '1st')
    expect(wrapper.get('[role="alert"]').text()).toContain('not starting with a digit')
    expect(name.attributes('aria-invalid')).toBe('true')
    expect(ctx.editor.hasProblems.value).toBe(true)
    expect(ctx.save()).toBe(false)
    expect(ctx.history.past.value).toHaveLength(0)
    await typeInto(name, 'total')
    expect(wrapper.text()).toContain('Replaces the workflow variable of this name')
    await typeInto(wrapper.get('[id$="-v0"]'), '{{nodes.sum.output.n}}')
    expect(ctx.editor.hasProblems.value).toBe(false)
    expect(ctx.save()).toBe(true)
    expect(ctx.doc.nodes.value[0].data).toEqual({ variables: [{ name: 'total', value: '{{nodes.sum.output.n}}' }] })
  })
})

describe('WebhookResponseSettings (action.webhook_response)', () => {
  const data = { status: 200, body: '', content_type: 'application/json', headers: [] }

  it('writes status, content type, body and header rows; a denied header is warned about', async () => {
    const nodes = [{ id: 'hook', type: 'trigger.webhook', data: { respond: 'webhook_response' } }, { id: 'resp', type: 'action.webhook_response', data }]
    const ctx = mountEditor(WebhookResponseSettings, { nodeId: 'resp', nodes })
    expect(wrapper.find('.wr-warn').exists()).toBe(false)
    const status = wrapper.get('input[id$="-status"]')
    status.element.value = '201'
    await status.trigger('input')
    await typeInto(wrapper.get('[id$="-body"]'), '{ "ok": true }')
    await wrapper.findAll('button').find((b) => b.text() === 'Add header').trigger('click')
    await typeInto(wrapper.get('input[aria-label="Header 1 name"]'), 'Set-Cookie')
    expect(wrapper.get('.wr-hwarn').text()).toContain('Set-Cookie cannot be set by a workflow')
    await typeInto(wrapper.get('input[aria-label="Header 1 name"]'), 'X-Id')
    expect(wrapper.find('.wr-hwarn').exists()).toBe(false)
    await typeInto(wrapper.get('[id$="-hv0"]'), '{{trigger.id}}')
    ctx.save()
    expect(ctx.doc.nodes.value[1].data).toEqual({ status: 201, body: '{ "ok": true }', content_type: 'application/json', headers: [{ name: 'X-Id', value: '{{trigger.id}}' }] })
  })

  it('says when the Webhook trigger answers at once, so this response would not be sent', () => {
    mountEditor(WebhookResponseSettings, { nodeId: 'resp', nodes: [{ id: 'hook', type: 'trigger.webhook', data: {} }, { id: 'resp', type: 'action.webhook_response', data }] })
    expect(wrapper.get('.wr-warn').text()).toContain('Set its Respond to "From a Webhook response step"')
  })
})

describe('the Webhook trigger Respond setting and the Iterator array', () => {
  it('Respond writes "immediately" or "webhook_response"', async () => {
    const ctx = mountEditor(NodeSettings, { nodeId: 'hook', nodes: [{ id: 'hook', type: 'trigger.webhook', data: {} }] })
    await flushPromises()
    const respond = wrapper.get('select[id$="-respond"]')
    expect(respond.element.value).toBe('immediately')
    await respond.setValue('webhook_response')
    expect(wrapper.text()).toContain('waits up to 30 seconds')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data).toEqual({ respond: 'webhook_response' })
  })

  it('an Iterator writes { array } from a mapped field', async () => {
    const ctx = mountEditor(IteratorSettings, { nodeId: 'it', nodes: [{ id: 'it', type: 'logic.iterator', data: { array: '' } }] })
    const array = wrapper.get('[id$="-array"]')
    await array.trigger('focus')
    expect(ctx.editor.mapOpen.value).toBe(true)
    await typeInto(array, '{{trigger.rows}}')
    expect(wrapper.text()).toContain('{{nodes.it.output.value}}')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data).toEqual({ array: '{{trigger.rows}}' })
  })
})

describe('read only', () => {
  it('a viewer sees the router and nothing is written', async () => {
    const ctx = mountEditor(NodeSettings, { nodeId: 'r', readOnly: true, nodes: [{ id: 'r', type: 'logic.router', data: { routes: [{ id: 'route_1', label: 'A', match: 'all', filters: [] }], fallback: false } }] })
    expect(wrapper.get('fieldset.ns-set').element.disabled).toBe(true)
    expect(wrapper.get('input[id$="-l0"]').element.value).toBe('A')
    await wrapper.findAll('button').find((b) => b.text() === 'Add route').trigger('click')
    expect(ctx.editor.dirty.value).toBe(false)
    expect(ctx.save()).toBe(false)
  })
})
