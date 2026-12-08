// @vitest-environment jsdom
// An MCP tool step's parameters drawn from the tool's input_schema (ADM-1413), saved in data.params where the engine
// reads them (executor.py `_run_mcp_tool`); a tool with no schema keeps key and value rows.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import McpToolSettings from './McpToolSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'
import { serializeNode } from '../wfNodeData'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }))

const SCHEMA = {
  type: 'object', required: ['query'],
  properties: {
    query: { type: 'string', description: 'What to search' },
    limit: { type: 'integer', default: 10 },
    sort: { type: 'string', enum: ['new', 'top'] },
    tags: { type: 'array', items: { type: 'string' } },
  },
}
// Every id is a UUID, as the API names it (ADM-1452); the old number is the last digits.
const DOCS_SERVER = '00000000-0000-4000-8000-000000000007'
const HELPER = '00000000-0000-4000-8000-000000000001'
const SERVERS = [{ id: DOCS_SERVER, slug: 'docs', name: 'Docs', tools: [{ name: 'search', description: 'Search the docs.', input_schema: SCHEMA }, { name: 'ping', input_schema: null }] }]

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

function mountMcp(data, { readOnly = false } = {}) {
  const ctx = editorHarness({
    nodeId: 'm', nodes: [{ id: 'm', type: 'action.mcp_tool', data: { agent_id: HELPER, server_id: DOCS_SERVER, server_name: 'Docs', params_json: '{}', ...data } }],
    agents: [{ id: HELPER, name: 'Helper' }], mcpServers: SERVERS, readOnly, render: () => h(McpToolSettings),
  })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
const field = (name) => wrapper.get(`[id$="-p-${name}"]`)
async function typeInto(el, value) { el.element.value = value; await el.trigger('input') }

describe('McpToolSettings: the tool input_schema as fields', () => {
  it('draws the schema properties as fields, found by the full MCP_<SLUG>_<RAW> name too', async () => {
    const ctx = mountMcp({ tool_name: 'MCP_DOCS_SEARCH' })
    expect(wrapper.text()).toContain('Search the docs.')
    expect(wrapper.get('label[for$="-p-query"]').find('.fs-star').exists()).toBe(true)
    expect(wrapper.text()).toContain('What to search')
    ctx.editor.advanced.value = true
    await flushPromises()
    expect(field('limit').attributes('type')).toBe('number')
    expect(field('limit').attributes('placeholder')).toBe('10')
    expect(field('sort').findAll('option').map((o) => o.text())).toEqual(['Not set', 'new', 'top'])
  })

  it('saves typed values in data.params, removes params_json, and serializes to the same object', async () => {
    const ctx = mountMcp({ tool_name: 'search' })
    ctx.editor.advanced.value = true
    await flushPromises()
    await typeInto(field('query'), '{{trigger.q}}')
    await wrapper.get('input[aria-label="Map limit from earlier steps"]').setValue(false)
    await typeInto(field('limit'), '5')
    await field('sort').setValue('top')
    await wrapper.get('input[aria-label="Edit tags as JSON"]').setValue(true)
    await typeInto(wrapper.get('textarea[id$="-p-tags"]'), '["a", "b"]')
    expect(ctx.save()).toBe(true)
    const saved = ctx.doc.nodes.value[0].data
    expect(saved.params).toEqual({ query: '{{trigger.q}}', limit: 5, sort: 'top', tags: ['a', 'b'] })
    expect('params_json' in saved).toBe(false)
    expect(serializeNode('action.mcp_tool', saved).params).toEqual(saved.params)
  })

  it('a tool with no schema, or one the MCP list does not have, keeps key and value rows', async () => {
    const ctx = mountMcp({ tool_name: 'ping', params: { x: '1' }, params_json: '{"x":"1"}' })
    expect(wrapper.text()).toContain('This tool declares no parameters.')
    expect(wrapper.get('input[aria-label="Parameter 1: key"]').element.value).toBe('x')
    await typeInto(wrapper.get('input[aria-label="Parameter 1: key"]'), 'y')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.params).toEqual({ y: '1' })
    wrapper.unmount()
    mountMcp({ tool_name: 'gone' })
    expect(wrapper.text()).toContain('This tool is not in the MCP list yet')
  })

  it('names the server, else a generic word: never its id', () => {
    mountMcp({ tool_name: 'search' })
    expect(wrapper.get('.mt-facts').text()).toContain('Docs')
    wrapper.unmount()
    mountMcp({ tool_name: 'search', server_name: '' })
    expect(wrapper.get('.mt-facts').text()).toContain('Unnamed server')
    expect(wrapper.get('.mt-facts').text()).not.toContain(DOCS_SERVER)
  })

  it('a viewer writes nothing', async () => {
    const ctx = mountMcp({ tool_name: 'search', params: { query: 'a' } }, { readOnly: true })
    await typeInto(field('query'), 'b')
    expect(ctx.editor.dirty.value).toBe(false)
  })
})
