// @vitest-environment jsdom
// A Run tool step's parameters as real fields (ADM-1413 plan §4.3), saved in data.params where the engine reads them.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import ToolParamsSettings from './ToolParamsSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'
import { serializeNode } from '../wfNodeData'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }))

const TOOL = {
  name: 'GITHUB_CREATE_ISSUE', category: 'github', description: 'Create an issue in a repository.',
  parameters: [
    { name: 'repo', type: 'string', required: true, default: null, description: 'owner/name', choices: null },
    { name: 'body', type: 'string', required: true, default: null, description: 'The issue text', choices: null },
    { name: 'count', type: 'int', required: false, default: 1, description: '', choices: null },
    { name: 'draft', type: 'bool', required: false, default: false, description: '', choices: null },
    { name: 'state', type: 'choice', required: false, default: 'open', description: '', choices: ['open', 'closed'] },
    { name: 'labels', type: 'list', required: false, default: null, description: '', choices: null },
  ],
}

let wrapper
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

function mountTool(data, { readOnly = false } = {}) {
  const ctx = editorHarness({
    nodeId: 'tool', nodes: [{ id: 'tool', type: 'action.tool', data }], toolList: [TOOL], readOnly,
    render: () => h(ToolParamsSettings),
  })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  return ctx
}
const field = (name) => wrapper.get(`[id$="-p-${name}"]`)
async function typeInto(el, value) { el.element.value = value; await el.trigger('input') }

describe('ToolParamsSettings', () => {
  it("renders the tool's parameters as fields: Required first with a star, Optional opening with advanced settings", async () => {
    const ctx = mountTool({ tool: 'GITHUB_CREATE_ISSUE', params: {}, params_json: '{}' })
    expect(wrapper.text()).toContain('Create an issue in a repository.')
    expect(wrapper.findAll('.pf-sec-btn').map((b) => b.text().replace(/\d+$/, '').trim())).toEqual(['Required', 'Optional'])
    expect(field('repo').element.tagName).toBe('INPUT')
    expect(field('body').element.tagName).toBe('TEXTAREA')
    expect(wrapper.get('label[for$="-p-repo"]').find('.fs-star').exists()).toBe(true)
    const optional = wrapper.findAll('.pf-sec-btn')[1]
    expect(optional.attributes('aria-expanded')).toBe('false')
    ctx.editor.advanced.value = true
    await flushPromises()
    expect(optional.attributes('aria-expanded')).toBe('true')
    expect(field('count').attributes('type')).toBe('number')
    expect(field('draft').attributes('role')).toBe('switch')
    expect(field('state').findAll('option').map((o) => o.text())).toEqual(['Default (open)', 'open', 'closed'])
  })

  it('saves the values in data.params with their types, removes params_json, and serializes to the same object', async () => {
    const ctx = mountTool({ tool: 'GITHUB_CREATE_ISSUE', params: {}, params_json: '{}' })
    ctx.editor.advanced.value = true
    await flushPromises()
    await typeInto(field('repo'), 'me/app')
    await typeInto(field('body'), 'Seen {{trigger.text}}')
    await wrapper.get('input[aria-label="Map count from earlier steps"]').setValue(false)
    await typeInto(field('count'), '3')
    await field('draft').setValue(true)
    await field('state').setValue('closed')
    await wrapper.findAll('button').find((b) => b.text() === 'Add item').trigger('click')
    await typeInto(wrapper.get('[id$="-p-labels"]'), 'bug')
    expect(ctx.save()).toBe(true)
    const saved = ctx.doc.nodes.value[0].data
    expect(saved).toEqual({ tool: 'GITHUB_CREATE_ISSUE', params: { repo: 'me/app', body: 'Seen {{trigger.text}}', count: 3, draft: true, state: 'closed', labels: ['bug'] } })
    expect(serializeNode('action.tool', saved).params).toEqual(saved.params)
    expect(ctx.history.past.value).toHaveLength(1)
  })

  it('Map on lets a number take a mapped value (a template); switching Map off clears the template', async () => {
    const ctx = mountTool({ tool: 'GITHUB_CREATE_ISSUE', params: { count: '{{nodes.n.output.n}}' } })
    expect(wrapper.get('input[aria-label="Map count from earlier steps"]').element.checked).toBe(true)
    expect(field('count').element.value).toBe('{{nodes.n.output.n}}')
    await field('count').trigger('focus')
    expect(ctx.editor.mapOpen.value).toBe(true)
    await wrapper.get('input[aria-label="Map count from earlier steps"]').setValue(false)
    expect(field('count').attributes('type')).toBe('number')
    expect('count' in ctx.editor.data.value.params).toBe(false)
  })

  it('a list parameter has a JSON view; JSON that does not parse is said and Save waits', async () => {
    const ctx = mountTool({ tool: 'GITHUB_CREATE_ISSUE', params: { labels: ['a'] } })
    await wrapper.get('input[aria-label="Edit labels as JSON"]').setValue(true)
    const ta = wrapper.get('textarea[id$="-p-labels"]')
    expect(JSON.parse(ta.element.value)).toEqual(['a'])
    await typeInto(ta, '["a", ')
    expect(wrapper.text()).toContain('This is not valid JSON.')
    expect(ctx.save()).toBe(false)
    await typeInto(ta, '["a", "b"]')
    expect(ctx.save()).toBe(true)
    expect(ctx.doc.nodes.value[0].data.params).toEqual({ labels: ['a', 'b'] })
  })

  it('keeps parameters the tool does not declare, and edits an unknown tool as keys and values', async () => {
    mountTool({ tool: 'GITHUB_CREATE_ISSUE', params: { repo: 'x', legacy: 1 } })
    expect(wrapper.text()).toContain('Other parameters')
    expect(wrapper.get('input[aria-label="Other parameter 1: key"]').element.value).toBe('legacy')
    wrapper.unmount()
    const ctx = mountTool({ tool: 'NOT_A_TOOL', params: { q: 'x' } })
    expect(wrapper.text()).toContain('This tool is not in your tool list. Check the name.')
    await typeInto(wrapper.get('input[aria-label="Parameter 1: key"]'), 'query')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.params).toEqual({ query: 'x' })
  })

  it('a viewer sees the fields and writes nothing', async () => {
    const ctx = mountTool({ tool: 'GITHUB_CREATE_ISSUE', params: { repo: 'x' } }, { readOnly: true })
    expect(field('repo').element.disabled).toBe(true)
    await typeInto(field('repo'), 'y')
    expect(ctx.editor.dirty.value).toBe(false)
  })
})
