// @vitest-environment jsdom
// An AI Agent's attached nodes in the step window (ADM-1471 part A): a Tool node's inputs with "Let the agent decide"
// (the explicit list written, a fixed value cleared when the agent takes it over, the fixed inputs as fields), its
// connection, and the attached node's plug note and Model empty text; a Memory node's checks.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import AiAttachedSettings from './AiAttachedSettings.vue'
import { editorHarness } from '../wfNodeModal.testHarness'
import { resetToolInputs } from './toolInputs'
import { resetConnectionStatuses, setConnectionsGraph } from '../wfConnections'

const INPUTS = [
  { name: 'path.issueIdOrKey', type: 'string', required: true, description: 'The issue', wrapper: 'path', enum: null, default: null },
  { name: 'query.fields', type: 'string', required: false, description: 'Fields to read', wrapper: 'query', enum: null, default: null },
]
// JIRA_SEARCHISSUESUSINGJQLENHANCED as the server lists it (tool_inputs.inputs_of_schema flattens its body).
const JQL_INPUTS = [
  { name: 'body.jql', type: 'string', required: false, description: 'A JQL expression', wrapper: 'body', enum: null, default: null },
  { name: 'body.fields', type: 'array', required: false, description: 'The fields to return', wrapper: 'body', enum: null, default: null },
  { name: 'body.maxResults', type: 'integer', required: false, description: 'The most issues to return', wrapper: 'body', enum: null, default: null },
]
// The Tool node of workflow 205 on production (live test 2026-12-07), as stored.
const JIRA_NODE = Object.freeze({
  id: 'jira_search_tool', type: 'ai.tool',
  data: Object.freeze({
    tool: 'JIRA_SEARCHISSUESUSINGJQLENHANCED', tool_type: 'action.tool', agent_decides: [],
    params: { body: { jql: 'project = ADM AND updated >= -1d ORDER BY updated DESC', fields: ['summary', 'status', 'assignee'] } },
  }),
})
const api = vi.hoisted(() => ({
  get: vi.fn(async () => ({ data: [] })), getWorkflowToolInputs: vi.fn(), getWorkflowConnections: vi.fn(),
}))
vi.mock('@/services/api', () => ({ default: api }))

let wrapper
beforeEach(() => {
  resetToolInputs()
  api.getWorkflowToolInputs.mockReset()
  api.getWorkflowToolInputs.mockImplementation(async (tool) => ({ data: { tool, inputs: tool === JIRA_NODE.data.tool ? JQL_INPUTS : INPUTS } }))
  // Part C's status of the node's app, judged by the server in the workflow's workspace (wfConnections.js).
  resetConnectionStatuses()
  setConnectionsGraph('7')
  api.getWorkflowConnections.mockReset()
  api.getWorkflowConnections.mockImplementation(async (_graph, refs) => ({
    data: { refs: Object.fromEntries(refs.map((r) => [r, {
      app: { key: 'connector.jira', name: 'Jira', kind: 'connector' }, state: 'not_connected', connected: false,
      connect: { service: 'jira', service_id: 4, auth: 'oauth' }, message: 'Jira is not connected. Connect it to use it in this workflow.',
    }])) },
  }))
})
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

const agent = { id: 'agent', type: 'agent.run', data: { prompt: 'p', agent_id: 3, label: 'Triage' } }
const plug = (source, port) => ({ id: `p_${source}`, source, target: 'agent', sourceHandle: 'attach', targetHandle: port })

async function mountNode(node, { attached = true, agentData = agent.data, validation = null } = {}) {
  const ctx = editorHarness({
    nodeId: node.id, nodes: [{ ...agent, data: agentData }, node],
    edges: attached ? [plug(node.id, { 'ai.model': 'ai_model', 'ai.memory': 'ai_memory', 'ai.tool': 'ai_tool' }[node.type])] : [],
    toolList: [{ name: 'JIRA_GET_ISSUE', category: 'jira', description: 'Reads one issue.' }], validation,
    render: () => h(AiAttachedSettings),
  })
  wrapper = mount(ctx.Host, { attachTo: document.body, global: { stubs: { Icon: true } } })
  await flushPromises()
  return ctx
}
const switches = () => wrapper.findAll('.at-row')
const rowFor = (name) => switches().find((r) => r.find('.at-name').text().startsWith(name))

describe('a Tool node', () => {
  it('lists every input with "Set here"; with none set here, the agent decides them all', async () => {
    await mountNode({ id: 'tool', type: 'ai.tool', data: { tool_type: 'action.tool', tool: 'JIRA_GET_ISSUE', params: {} } })
    expect(api.getWorkflowToolInputs).toHaveBeenCalledWith('JIRA_GET_ISSUE')
    expect(switches().map((r) => r.find('.at-name').text())).toEqual(['issueIdOrKeyPathrequiredThe agent decides', 'fieldsQueryThe agent decides'])
    expect(switches().every((r) => !r.find('input[role="switch"]').element.checked)).toBe(true)
    expect(wrapper.find('.at-fixed-set').exists()).toBe(false)
    // Its connection: part C's status for the node's tool, with Connect (nothing stored on the node).
    expect(api.getWorkflowConnections).toHaveBeenCalledWith('7', ['JIRA_GET_ISSUE'])
    expect(wrapper.text()).toContain('Jira is not connected.')
    expect(wrapper.find('button[aria-label="Connect Jira"]').exists()).toBe(true)
  })

  it('setting an input here writes the explicit list and shows its field; the agent taking it back clears the value', async () => {
    const ctx = await mountNode({ id: 'tool', type: 'ai.tool', data: { tool_type: 'action.tool', tool: 'JIRA_GET_ISSUE', params: {} } })
    await rowFor('issueIdOrKey').find('input[role="switch"]').setValue(true)
    expect(ctx.editor.data.value.agent_decides).toEqual(['query.fields'])
    expect(wrapper.find('.at-fixed-set').exists()).toBe(true)
    const field = wrapper.find('.at-fixed-set input, .at-fixed-set textarea, .at-fixed-set [contenteditable]')
    expect(field.exists()).toBe(true)
    // a value given here, then handed back to the agent: the value goes, the list grows
    ctx.editor.patch({ params: { path: { issueIdOrKey: 'ADM-1' } } })
    await flushPromises()
    await rowFor('issueIdOrKey').find('input[role="switch"]').setValue(false)
    expect(ctx.editor.data.value.agent_decides).toEqual(['path.issueIdOrKey', 'query.fields'])
    expect(ctx.editor.data.value.params).toEqual({})
    ctx.save()
    expect(ctx.doc.nodes.value.find((n) => n.id === 'tool').data).toMatchObject({ agent_decides: ['path.issueIdOrKey', 'query.fields'], params: {} })
  })

  describe('with values in a wrapper (the live node: params.body.jql and .fields fixed, agent_decides [])', () => {
    const live = () => JSON.parse(JSON.stringify(JIRA_NODE))
    const nodeData = (ctx) => ctx.doc.nodes.value.find((n) => n.id === JIRA_NODE.id).data

    it('shows every input as set here, and the jql and fields with their values', async () => {
      await mountNode(live())
      expect(switches().map((r) => r.find('.at-name').text())).toEqual(['jqlBody', 'fieldsBody', 'maxResultsBody'])
      expect(switches().every((r) => r.find('input[role="switch"]').element.checked)).toBe(true)
      expect(wrapper.findAll('.at-tag--agent')).toHaveLength(0)
      const fixed = wrapper.find('.at-fixed-set')
      expect(fixed.html()).toContain('project = ADM AND updated &gt;= -1d ORDER BY updated DESC')
      for (const f of ['summary', 'status', 'assignee']) expect(fixed.html()).toContain(f)
    })

    it('Save without an edit keeps the node exactly as it was', async () => {
      const ctx = await mountNode(live())
      ctx.save()
      expect(nodeData(ctx)).toEqual(JIRA_NODE.data)
    })

    it('handing an input to the agent and back keeps the other values nested in body', async () => {
      const ctx = await mountNode(live())
      await rowFor('maxResults').find('input[role="switch"]').setValue(false)
      expect(ctx.editor.data.value.agent_decides).toEqual(['body.maxResults'])
      expect(ctx.editor.data.value.params).toEqual(JIRA_NODE.data.params)
      await rowFor('jql').find('input[role="switch"]').setValue(false)
      expect(ctx.editor.data.value.agent_decides).toEqual(['body.jql', 'body.maxResults'])
      expect(ctx.editor.data.value.params).toEqual({ body: { fields: ['summary', 'status', 'assignee'] } })
      await rowFor('jql').find('input[role="switch"]').setValue(true)
      await rowFor('maxResults').find('input[role="switch"]').setValue(true)
      ctx.save()
      expect(nodeData(ctx)).toEqual({ ...JIRA_NODE.data, agent_decides: [], params: { body: { fields: ['summary', 'status', 'assignee'] } } })
    })
  })

  it('a required input set here with no value shows the server\'s missing-input finding under its field', async () => {
    await mountNode(
      { id: 'tool', type: 'ai.tool', data: { tool_type: 'action.tool', tool: 'JIRA_GET_ISSUE', params: {}, agent_decides: ['query.fields'] } },
      { validation: { errors: [{ node_id: 'tool', path: 'nodes.tool.data.params.path.issueIdOrKey', code: 'tool.missing_input', input: 'path.issueIdOrKey', message: 'Give issueIdOrKey a value.' }] } },
    )
    expect(wrapper.find('.at-fixed-set').text()).toContain('Give issueIdOrKey a value.')
  })

  it('an MCP tool reads its inputs with its server; a sub-workflow tool has no inputs, only its workflow', async () => {
    await mountNode({ id: 'tool', type: 'ai.tool', data: { tool_type: 'action.mcp_tool', server_id: 4, server_name: 'Shop', tool_name: 'list_orders', params: {} } })
    expect(api.getWorkflowToolInputs).toHaveBeenCalledWith('list_orders', 4)
    expect(wrapper.text()).toContain('Shop: list_orders')
    wrapper.unmount()
    const ctx = await mountNode({ id: 'wf', type: 'ai.tool', data: { tool_type: 'action.subworkflow', workflow_id: null } })
    expect(wrapper.find('.at-inputs').exists()).toBe(false)
    expect(wrapper.find('select[name="workflow"]').exists()).toBe(true)
    expect(ctx.editor.data.value.workflow_id).toBeNull()
  })
})

describe('an attached node\'s window', () => {
  it('says which agent it is plugged into, or that it is not used yet', async () => {
    await mountNode({ id: 'mem', type: 'ai.memory', data: { mode: 'run' } })
    expect(wrapper.find('.aa-note').text()).toContain('Triage')
    wrapper.unmount()
    await mountNode({ id: 'mem', type: 'ai.memory', data: { mode: 'run' } }, { attached: false })
    expect(wrapper.find('.aa-warn').text()).toContain("AI Agent's Memory port")
  })

  it('a Model node says what empty means: the saved agent\'s own model, or the platform default when built here', async () => {
    await mountNode({ id: 'model', type: 'ai.model', data: { model_id: null } })
    expect(wrapper.text()).toContain('the agent\'s own model is used')
    wrapper.unmount()
    await mountNode({ id: 'model', type: 'ai.model', data: { model_id: null } }, { agentData: { prompt: 'p', agent_source: 'here' } })
    expect(wrapper.text()).toContain('Empty: the platform default model is used.')
  })

  it('a Conversation memory needs its key and 1 to 1000 turns', async () => {
    const ctx = await mountNode({ id: 'mem', type: 'ai.memory', data: { mode: 'conversation', key: '', turns: 20 } })
    expect(wrapper.text()).toContain('Give the conversation a key')
    ctx.editor.patch({ key: '{{trigger.chat_id}}', turns: 0 })
    await flushPromises()
    expect(wrapper.text()).not.toContain('Give the conversation a key')
    expect(wrapper.text()).toContain('Remember from 1 to 1000 turns.')
    ctx.editor.set('mode', 'run')
    await flushPromises()
    expect(wrapper.text()).not.toContain('Turns to remember')
  })
})
