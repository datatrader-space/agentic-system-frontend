// @vitest-environment jsdom
// A Run tool step's inputs as a form (ADM-1413 plan §4.3; ADM-1470), from GET /api/workflow-graphs/tool-inputs/, saved in
// data.params where the engine reads them: enum labels, required_when, connected-service wrappers (nested write-back),
// the missing-input mark, Fill from previous step and Edit as JSON.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import ToolParamsSettings from './ToolParamsSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'
import { serializeNode } from '../wfNodeData'
import { resetToolInputs } from './toolInputs'

const INPUTS = {
  GITHUB_CREATE_ISSUE: [
    { name: 'repo', type: 'string', required: true, default: null, description: 'owner/name', enum: null },
    { name: 'body', type: 'string', required: true, default: null, description: 'The issue text', enum: null },
    { name: 'count', type: 'int', required: false, default: 1, description: '', enum: null },
    { name: 'draft', type: 'bool', required: false, default: false, description: '', enum: null },
    { name: 'state', type: 'choice', required: false, default: 'open', description: '', enum: ['open', 'closed'] },
    { name: 'labels', type: 'list', required: false, default: null, description: '', enum: null },
  ],
  GENERATE_VIDEO: [
    { name: 'prompt', type: 'string', required: true, description: 'What the video shows', enum: null, default: null },
    {
      name: 'model', type: 'string', required: false, required_when: 'no_agent', description: 'The video model',
      enum: ['veo-3', 'kling-2'], enum_labels: { 'veo-3': 'Veo 3', 'kling-2': 'Kling 2' }, default: null,
    },
    { name: 'duration', type: 'int', required: false, description: '', enum: null, default: 5 },
  ],
  // A connected service's tool: its arguments are in wrappers, flattened by the server as "<wrapper>.<field>".
  JIRA_GET_ISSUE: [
    { name: 'path.issueIdOrKey', type: 'string', required: true, description: 'The issue', wrapper: 'path', enum: null, default: null },
    { name: 'query.jql', type: 'string', required: false, description: 'A JQL filter', wrapper: 'query', enum: null, default: null },
  ],
}

const api = vi.hoisted(() => ({ get: null, getWorkflowToolInputs: null }))
vi.mock('@/services/api', () => ({ default: api }))
const confirmMock = vi.hoisted(() => ({ fn: null }))
vi.mock('@/composables/useConfirm', () => ({ confirm: (...a) => confirmMock.fn(...a) }))

const TOOL_LIST = Object.keys(INPUTS).map((name) => ({ name, description: name === 'GITHUB_CREATE_ISSUE' ? 'Create an issue in a repository.' : '' }))

let wrapper
beforeEach(() => {
  resetToolInputs()
  api.get = vi.fn(async () => ({ data: [] }))
  api.getWorkflowToolInputs = vi.fn(async (tool) => {
    if (!INPUTS[tool]) throw Object.assign(new Error('404'), { response: { status: 404, data: {} } })
    return { data: { tool, inputs: INPUTS[tool] } }
  })
  confirmMock.fn = vi.fn(async () => true)
})
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

async function mountTool(data, { readOnly = false, nodes = [], edges = [], validation = null } = {}) {
  const ctx = editorHarness({
    nodeId: 'tool', nodes: [...nodes, { id: 'tool', type: 'action.tool', data }], edges, toolList: TOOL_LIST, readOnly, validation,
    render: () => h(ToolParamsSettings),
  })
  wrapper = mount(ctx.Host, { attachTo: document.body })
  await flushPromises()
  return ctx
}
const field = (name) => wrapper.get(`[id$="-p-${name}"]`)
const button = (text) => wrapper.findAll('button').find((b) => b.text().includes(text))
const jsonSwitch = () => wrapper.findAll('input[role="switch"]').find((i) => i.element.closest('label')?.textContent.includes('Edit as JSON'))
async function typeInto(el, value) { el.element.value = value; await el.trigger('input') }

describe("ToolParamsSettings: the form from the tool's inputs", () => {
  it("renders the tool's inputs as fields: Required first with a star, Optional opening with advanced settings", async () => {
    const ctx = await mountTool({ tool: 'GITHUB_CREATE_ISSUE', params: {}, params_json: '{}' })
    expect(api.getWorkflowToolInputs).toHaveBeenCalledWith('GITHUB_CREATE_ISSUE')
    expect(wrapper.text()).toContain('Create an issue in a repository.')
    expect(wrapper.findAll('.pf-sec-btn').map((b) => b.text().replace(/\d+$/, '').trim())).toEqual(['Required', 'Optional'])
    expect(field('repo').element.tagName).toBe('INPUT')
    expect(field('body').element.tagName).toBe('TEXTAREA')
    expect(wrapper.get('label[for$="-p-repo"]').find('.fs-star').exists()).toBe(true)
    expect(wrapper.text()).toContain('owner/name')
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
    const ctx = await mountTool({ tool: 'GITHUB_CREATE_ISSUE', params: {}, params_json: '{}' })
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
    const ctx = await mountTool({ tool: 'GITHUB_CREATE_ISSUE', params: { count: '{{nodes.n.output.n}}' } })
    expect(wrapper.get('input[aria-label="Map count from earlier steps"]').element.checked).toBe(true)
    expect(field('count').element.value).toBe('{{nodes.n.output.n}}')
    await field('count').trigger('focus')
    expect(ctx.editor.mapOpen.value).toBe(true)
    await wrapper.get('input[aria-label="Map count from earlier steps"]').setValue(false)
    expect(field('count').attributes('type')).toBe('number')
    expect('count' in ctx.editor.data.value.params).toBe(false)
  })

  it('an enum is a select with its labels; required_when "no_agent" is required only on a step with no agent', async () => {
    const ctx = await mountTool({ tool: 'GENERATE_VIDEO', params: { prompt: 'a cat' } })
    expect(wrapper.get('label[for$="-p-model"]').find('.fs-star').exists()).toBe(true)
    expect(field('model').findAll('option').map((o) => o.text())).toEqual(['Not set', 'Veo 3', 'Kling 2'])
    await field('model').setValue('kling-2')
    expect(ctx.editor.data.value.params).toEqual({ prompt: 'a cat', model: 'kling-2' })
    wrapper.unmount()
    await mountTool({ tool: 'GENERATE_VIDEO', agent_id: '00000000-0000-4000-8000-000000000004', params: { prompt: 'a cat' } })   // an agent's UUID (ADM-1452)
    const sections = wrapper.findAll('.pf-sec')
    expect(sections[0].text()).not.toContain('model')
    expect(sections[1].text()).toContain('Optional')
  })

  it('a list parameter has a JSON view; JSON that does not parse is said and Save waits', async () => {
    const ctx = await mountTool({ tool: 'GITHUB_CREATE_ISSUE', params: { labels: ['a'] } })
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

  it('keeps parameters the tool does not declare, and edits an unknown tool as keys and values without asking the server', async () => {
    await mountTool({ tool: 'GITHUB_CREATE_ISSUE', params: { repo: 'x', legacy: 1 } })
    expect(wrapper.text()).toContain('Other parameters')
    expect(wrapper.get('input[aria-label="Other parameter 1: key"]').element.value).toBe('legacy')
    wrapper.unmount()
    api.getWorkflowToolInputs.mockClear()
    const ctx = await mountTool({ tool: 'NOT_A_TOOL', params: { q: 'x' } })
    expect(api.getWorkflowToolInputs).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('This tool is not in your tool list. Check the name.')
    await typeInto(wrapper.get('input[aria-label="Parameter 1: key"]'), 'query')
    ctx.save()
    expect(ctx.doc.nodes.value[0].data.params).toEqual({ query: 'x' })
  })

  it('a tool the person may not use (404) says so, offers Try again and keeps the params as keys and values', async () => {
    api.getWorkflowToolInputs.mockImplementation(async () => { throw Object.assign(new Error('404'), { response: { status: 404 } }) })
    await mountTool({ tool: 'GITHUB_CREATE_ISSUE', params: { repo: 'x' } })
    expect(wrapper.get('[role="alert"]').text()).toContain('This tool is not one you can use here.')
    expect(wrapper.get('input[aria-label="Parameter 1: key"]').element.value).toBe('repo')
    api.getWorkflowToolInputs.mockImplementation(async (tool) => ({ data: { tool, inputs: INPUTS[tool] } }))
    await button('Try again').trigger('click')
    await flushPromises()
    expect(field('repo').element.value).toBe('x')
  })

  it('a viewer sees the fields and writes nothing', async () => {
    const ctx = await mountTool({ tool: 'GITHUB_CREATE_ISSUE', params: { repo: 'x' } }, { readOnly: true })
    expect(field('repo').element.disabled).toBe(true)
    await typeInto(field('repo'), 'y')
    expect(ctx.editor.dirty.value).toBe(false)
  })
})

describe('ToolParamsSettings: a connected service tool (inputs in wrappers)', () => {
  it('lists the inputs under Path and Query by their own names and writes each value nested', async () => {
    const ctx = await mountTool({ tool: 'JIRA_GET_ISSUE', params: {} })
    ctx.editor.advanced.value = true
    await flushPromises()
    expect(wrapper.findAll('.pf-group-h').map((x) => x.text())).toEqual(['Path', 'Query'])
    const label = wrapper.get('label[for$="-p-path-issueIdOrKey"]')
    expect(label.text()).toContain('issueIdOrKey')
    expect(label.text()).not.toContain('path.')
    expect(label.find('.fs-star').exists()).toBe(true)
    await typeInto(field('path-issueIdOrKey'), 'ADM-1470')
    await typeInto(field('query-jql'), 'project = ADM')
    expect(ctx.editor.data.value.params).toEqual({ path: { issueIdOrKey: 'ADM-1470' }, query: { jql: 'project = ADM' } })
    await typeInto(field('query-jql'), '')
    expect(ctx.editor.data.value.params).toEqual({ path: { issueIdOrKey: 'ADM-1470' } })   // an empty wrapper is left out
    expect(wrapper.text()).not.toContain('Other parameters')
    expect(ctx.save()).toBe(true)
    expect(ctx.doc.nodes.value[0].data.params).toEqual({ path: { issueIdOrKey: 'ADM-1470' } })
  })

  it('shows a missing-input finding under the input it names (a path from the graph root, or the input name)', async () => {
    const validation = {
      ok: false, warnings: [],
      errors: [{ node_id: 'tool', path: 'nodes.tool.data.params.path.issueIdOrKey', code: 'tool.missing_input', input: 'path.issueIdOrKey', message: 'issueIdOrKey is required.' }],
    }
    await mountTool({ tool: 'JIRA_GET_ISSUE', params: {} }, { validation })
    const shell = wrapper.get('label[for$="-p-path-issueIdOrKey"]').element.closest('.fs')
    expect(shell.classList.contains('fs--bad')).toBe(true)
    expect(shell.textContent).toContain('issueIdOrKey is required.')
    expect(field('path-issueIdOrKey').attributes('aria-describedby')).toContain('-err')
  })

  it('Fill from previous step matches the inner name of a wrapped input', async () => {
    const nodes = [{ id: 'agent', type: 'agent.run', data: { output_mode: 'schema', output_schema: [{ name: 'issueIdOrKey', type: 'string', required: true }] } }]
    const ctx = await mountTool({ tool: 'JIRA_GET_ISSUE', params: {} }, { nodes, edges: [{ id: 'e1', source: 'agent', target: 'tool' }] })
    await button('Fill from previous step').trigger('click')
    await flushPromises()
    expect(ctx.editor.data.value.params).toEqual({ path: { issueIdOrKey: '{{nodes.agent.output.issueIdOrKey}}' } })
    expect(confirmMock.fn).not.toHaveBeenCalled()
  })
})

describe('ToolParamsSettings: Fill from previous step and Edit as JSON', () => {
  const agent = { id: 'agent', type: 'agent.run', data: { output_mode: 'schema', output_schema: [{ name: 'prompt', type: 'string' }, { name: 'model', type: 'string' }] } }
  const edges = [{ id: 'e1', source: 'agent', target: 'tool' }]

  it('links each input named like a field of the step before; a value the person set is kept unless they say Replace', async () => {
    confirmMock.fn = vi.fn(async () => false)
    const ctx = await mountTool({ tool: 'GENERATE_VIDEO', params: { model: 'veo-3', duration: 5 } }, { nodes: [agent], edges })
    await button('Fill from previous step').trigger('click')
    await flushPromises()
    expect(confirmMock.fn).toHaveBeenCalledTimes(1)
    expect(confirmMock.fn.mock.calls[0][0].message).toContain('model has a value already')
    expect(ctx.editor.data.value.params).toEqual({ prompt: '{{nodes.agent.output.prompt}}', model: 'veo-3', duration: 5 })
    expect(wrapper.text()).toContain('Linked 1 input: prompt.')
    confirmMock.fn = vi.fn(async () => true)
    await button('Fill from previous step').trigger('click')
    await flushPromises()
    expect(ctx.editor.data.value.params).toEqual({ prompt: '{{nodes.agent.output.prompt}}', model: '{{nodes.agent.output.model}}', duration: 5 })
    await button('Fill from previous step').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Every matching input is already linked.')
  })

  it('is not offered with no step before', async () => {
    await mountTool({ tool: 'GENERATE_VIDEO', params: {} })
    expect(button('Fill from previous step')).toBeUndefined()
  })

  it('Edit as JSON shows the same params; valid JSON is saved, invalid JSON blocks Save and going back', async () => {
    const ctx = await mountTool({ tool: 'GENERATE_VIDEO', params: { prompt: 'a cat' } })
    await jsonSwitch().setValue(true)
    const ta = wrapper.get('textarea[id$="-json"]')
    expect(JSON.parse(ta.element.value)).toEqual({ prompt: 'a cat' })
    await typeInto(ta, '{ "prompt": "a dog", "model": "veo-3" }')
    expect(ctx.editor.data.value.params).toEqual({ prompt: 'a dog', model: 'veo-3' })
    await typeInto(ta, '{ "prompt": ')
    expect(wrapper.text()).toContain('This is not valid JSON.')
    expect(ctx.save()).toBe(false)
    expect(jsonSwitch().element.disabled).toBe(true)
    await typeInto(ta, '{ "prompt": "a dog" }')
    expect(jsonSwitch().element.disabled).toBe(false)
    await jsonSwitch().setValue(false)
    expect(field('prompt').element.value).toBe('a dog')
    expect(ctx.save()).toBe(true)
    expect(ctx.doc.nodes.value[0].data.params).toEqual({ prompt: 'a dog' })
  })
})
