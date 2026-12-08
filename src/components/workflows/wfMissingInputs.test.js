// @vitest-environment jsdom
// Steps missing a required input (ADM-1470): the server's refusal read, the canvas marks, the check before a run or a
// publish (from the tools' inputs and the last Validate's findings that still hold), and the dialog with Go to step.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { MISSING_INPUT, findingKey, inputLabel, issueMap, missingFromResponse, precheckMissing, resourceLabel, stillMissing } from './wfMissingInputs'
import { loadToolInputs, resetToolInputs } from './settings/toolInputs'
import WfMissingInputs from './WfMissingInputs.vue'
import { NOT_CONNECTED, resetConnectionStatuses, setConnectionsGraph } from './wfConnections'

const INPUTS = {
  GENERATE_VIDEO: [
    { name: 'prompt', type: 'string', required: true },
    { name: 'model', type: 'string', required: false, required_when: 'no_agent' },
  ],
  JIRA_GET_ISSUE: [{ name: 'path.issueIdOrKey', type: 'string', required: true, wrapper: 'path' }],
}
const api = vi.hoisted(() => ({ getWorkflowToolInputs: vi.fn(), getWorkflowConnections: vi.fn() }))
// The workflow, the agent, the Jira service, the knowledge bases and the MCP server are named by their UUIDs (ADM-1452).
const GRAPH = '00000000-0000-4000-8000-000000000042'
const AGENT = '00000000-0000-4000-8000-000000000004'
const JIRA_SERVICE = '00000000-0000-4000-8000-000000000007'
const KB_HANDBOOK = '00000000-0000-4000-8000-000000000003'
const KB_OLD = '00000000-0000-4000-8000-000000000009'
const SHOP_SERVER = '00000000-0000-4000-8000-000000000005'
vi.mock('@/services/api', () => ({ default: api }))

beforeEach(() => {
  api.getWorkflowToolInputs.mockImplementation(async (tool) => {
    if (!INPUTS[tool]) throw Object.assign(new Error('x'), { response: { status: 500 } })
    return { data: { tool, inputs: INPUTS[tool] } }
  })
})
afterEach(() => { resetToolInputs(); resetConnectionStatuses(); document.body.innerHTML = '' })

const tool = (id, toolName, params, extra = {}) => ({ id, type: 'action.tool', position: { x: 0, y: 0 }, data: { tool: toolName, params, ...extra } })
const finding = (node_id, input, message = `${input} is missing.`) => ({ node_id, path: `nodes.${node_id}.data.params.${input}`, code: MISSING_INPUT, input, message })

describe('the server refusal and the marks', () => {
  it('reads the 400 missing_inputs list and nothing else; a step missing two inputs says both on its card', () => {
    const body = { error: 'missing_inputs', message: 'Some steps are missing inputs.', errors: [finding('v1', 'prompt'), finding('v1', 'model'), { node_id: 'x', code: 'other', message: 'no' }] }
    expect(missingFromResponse(body)).toHaveLength(2)
    expect(missingFromResponse({ error: 'concurrency_limit' })).toBe(null)
    expect(issueMap(body.errors)).toEqual({ v1: 'prompt is missing. model is missing.' })
    expect(inputLabel('path.issueIdOrKey')).toBe('issueIdOrKey (Path)')
    expect(inputLabel('prompt')).toBe('prompt')
  })
})

describe('precheckMissing', () => {
  it('finds each Tool step whose required input has no value; a fixed value or a reference counts; an agent supplies the model', async () => {
    const nodes = [
      tool('v1', 'GENERATE_VIDEO', { prompt: '{{nodes.a.output.prompt}}' }),
      tool('v2', 'GENERATE_VIDEO', { prompt: 'a cat', model: 'veo-3' }),
      tool('v3', 'GENERATE_VIDEO', { prompt: 'a cat' }, { agent_id: AGENT }),
      tool('j1', 'JIRA_GET_ISSUE', { issueIdOrKey: 'A-1' }),        // not nested: the tool reads path.issueIdOrKey
      tool('off', 'GENERATE_VIDEO', {}, { disabled: true }),          // a step turned off does not run
    ]
    const found = await precheckMissing({ nodes })
    expect(found.map((e) => [e.node_id, e.input])).toEqual([['v1', 'model'], ['j1', 'path.issueIdOrKey']])
    expect(found[1]).toMatchObject({ code: MISSING_INPUT, path: 'data.params.path.issueIdOrKey', message: expect.stringContaining('issueIdOrKey (Path)') })
  })

  it('a test up to a step checks only that step and the steps before it', async () => {
    const nodes = [tool('a', 'GENERATE_VIDEO', {}), tool('b', 'GENERATE_VIDEO', {})]
    const found = await precheckMissing({ nodes, edges: [{ id: 'e', source: 'a', target: 'b' }], untilNode: 'a' })
    expect(new Set(found.map((e) => e.node_id))).toEqual(new Set(['a']))
  })

  it("adds the last Validate's findings that still hold, drops the ones fixed since, and leaves an unreadable tool to the server", async () => {
    const nodes = [tool('x', 'UNKNOWN_TOOL', {}), tool('y', 'UNKNOWN_TOOL', { q: 'set' })]
    const found = await precheckMissing({ nodes, validationErrors: [finding('x', 'q'), finding('y', 'q'), finding('gone', 'q')] })
    expect(found.map((e) => e.node_id)).toEqual(['x'])
  })

  it('stillMissing keeps a refusal\'s finding until its input is given', async () => {
    await loadToolInputs('JIRA_GET_ISSUE')
    const errors = [finding('j', 'path.issueIdOrKey')]
    expect(stillMissing(errors, [tool('j', 'JIRA_GET_ISSUE', {})])).toHaveLength(1)
    expect(stillMissing(errors, [tool('j', 'JIRA_GET_ISSUE', { path: { issueIdOrKey: 'A-1' } })])).toHaveLength(0)
    expect(stillMissing(errors, [])).toHaveLength(0)
  })
})

describe('an app step that is not connected (ADM-1471 C)', () => {
  const jira = { app: { key: `remote.${JIRA_SERVICE}`, name: 'Jira', kind: 'service' }, state: 'not_connected', connect: { service_id: JIRA_SERVICE, auth: 'oauth' }, message: 'Jira is not connected.' }

  it('is in the same list as a missing input, marked on its card and named before a run or a publish', async () => {
    const appFinding = { node_id: 'j', path: 'nodes.j.data.tool', code: NOT_CONNECTED, message: 'Jira is not connected.' }
    expect(missingFromResponse({ error: 'missing_inputs', errors: [appFinding, finding('v', 'prompt')] })).toHaveLength(2)
    expect(issueMap([appFinding])).toEqual({ j: 'Jira is not connected.' })
    setConnectionsGraph(GRAPH)
    api.getWorkflowConnections.mockResolvedValue({ data: { refs: { JIRA_GET_ISSUE: jira } } })
    const found = await precheckMissing({ nodes: [tool('j', 'JIRA_GET_ISSUE', { path: { issueIdOrKey: 'A-1' } })] })
    expect(found.map((e) => [e.node_id, e.code, e.service_id])).toEqual([['j', NOT_CONNECTED, JIRA_SERVICE]])
    expect(stillMissing(found, [tool('j', 'JIRA_GET_ISSUE', {})])).toHaveLength(1)
    expect(stillMissing(found, [])).toHaveLength(0)
  })
})

describe('WfMissingInputs (the dialog)', () => {
  it('names each step, input and reason, with Go to step; Close closes', async () => {
    const nodes = [tool('v1', 'GENERATE_VIDEO', {}, { label: 'Make the video' })]
    const w = mount(WfMissingInputs, { attachTo: document.body, props: { open: true, nodes, errors: [finding('v1', 'model', 'Choose a video model.'), finding('gone', 'q')] } })
    await w.vm.$nextTick()
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('Some steps are missing inputs')
    expect(dialog.textContent).toContain('2 steps need a value')
    const rows = [...dialog.querySelectorAll('li')]
    expect(rows[0].textContent).toContain('Make the video')
    expect(rows[0].textContent).toContain('model')
    expect(rows[0].textContent).toContain('Choose a video model.')
    // A step that is no longer on the canvas has nothing to go to.
    expect(rows[1].querySelector('button')).toBe(null)
    rows[0].querySelector('button[aria-label="Go to step Make the video"]').click()
    expect(w.emitted('go')).toEqual([['v1']])
    ;[...dialog.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Close').click()
    expect(w.emitted('update:open')).toEqual([[false]])
    w.unmount()
  })
})

describe('an AI Agent\'s Tool node (ADM-1471)', () => {
  const agent = { id: 'agent', type: 'agent.run', position: { x: 0, y: 0 }, data: { prompt: 'p' } }
  const aiTool = (id, data) => ({ id, type: 'ai.tool', position: { x: 0, y: 0 }, data: { tool_type: 'action.tool', tool: 'JIRA_GET_ISSUE', params: {}, ...data } })
  const plug = (source) => ({ id: `p_${source}`, source, target: 'agent', sourceHandle: 'attach', targetHandle: 'ai_tool' })

  it('a required input it sets here with no value is caught before a run; one the agent decides is not', async () => {
    const nodes = [agent, aiTool('fixed', { agent_decides: [] }), aiTool('agentic', {}), aiTool('loose', { agent_decides: [] })]
    const found = await precheckMissing({ nodes, edges: [plug('fixed'), plug('agentic')] })
    expect(found.map((e) => [e.node_id, e.input, e.code])).toEqual([['fixed', 'path.issueIdOrKey', MISSING_INPUT]])
    expect(found[0].message).toContain('let the agent decide it')
  })

  it('a server finding about it still holds while the input is set here and empty, not once the agent decides it', async () => {
    await loadToolInputs('JIRA_GET_ISSUE')
    const f = [finding('fixed', 'path.issueIdOrKey')]
    expect(stillMissing(f, [aiTool('fixed', { agent_decides: [] })])).toHaveLength(1)
    expect(stillMissing(f, [aiTool('fixed', { agent_decides: ['path.issueIdOrKey'] })])).toHaveLength(0)
    expect(stillMissing(f, [aiTool('fixed', { agent_decides: [], params: { path: { issueIdOrKey: 'ADM-1' } } })])).toHaveLength(0)
  })
})

describe("an AI Agent's knowledge base, database or MCP server Tool node (ADM-1471)", () => {
  const agent = { id: 'agent', type: 'agent.run', position: { x: 0, y: 0 }, data: { prompt: 'p' } }
  const res = (id, data) => ({ id, type: 'ai.tool', position: { x: 0, y: 0 }, data: { label: id, ...data } })
  const plug = (source) => ({ id: `p_${source}`, source, target: 'agent', sourceHandle: 'attach', targetHandle: 'ai_tool' })
  const nodes = [agent,
    res('kb', { tool_type: 'kb', kb_ids: [KB_HANDBOOK, KB_OLD], kb_names: ['Handbook', 'Old'] }),
    res('db', { tool_type: 'database', connection_id: 'c1', connection_name: 'Orders DB', tables: ['users', 'sales.orders'], allow_writes: false }),
    res('srv', { tool_type: 'mcp_server', server_id: SHOP_SERVER, server_name: 'Shop', tools: ['list_orders', 'gone_tool'] })]
  const errors = [
    { node_id: 'kb', path: 'nodes.kb.data.kb_ids', code: 'kb.unknown', kb_id: KB_OLD, message: 'The knowledge base Old is not one you can use.' },
    { node_id: 'db', path: 'nodes.db.data.connection_id', code: 'database.unknown_connection', message: 'The connection is gone.' },
    { node_id: 'db', path: 'nodes.db.data.tables', code: 'database.unknown_table', table: 'sales.orders', message: 'sales.orders is not in the database.' },
    { node_id: 'db', path: 'nodes.db.data.tables', code: 'database.unknown_table', table: 'users', message: 'users is not in the database.' },
    { node_id: 'srv', path: 'nodes.srv.data.server_id', code: 'mcp.unknown_server', message: 'The MCP server is gone.' },
    { node_id: 'srv', path: 'nodes.srv.data.tools', code: 'mcp.unknown_tool', tool: 'gone_tool', message: 'gone_tool is not one of its tools.' },
  ]

  it('its findings are in the refusal list, marked on its card, each kept apart', () => {
    expect(missingFromResponse({ error: 'missing_inputs', errors })).toHaveLength(6)
    expect(issueMap(errors).db).toBe('The connection is gone. sales.orders is not in the database. users is not in the database.')
    expect(new Set(errors.map(findingKey)).size).toBe(6)
    expect(errors.map(resourceLabel)).toEqual([`Knowledge base ${KB_OLD}`, 'Database connection', 'Table sales.orders', 'Table users', 'MCP server', 'Tool gone_tool'])
  })

  it('a finding holds while the node still names that choice', () => {
    expect(stillMissing(errors, nodes.slice(1))).toHaveLength(6)
    const changed = [res('kb', { tool_type: 'kb', kb_ids: [KB_HANDBOOK] }), res('db', { tool_type: 'database', connection_id: 'c1', tables: ['users'] }),
      res('srv', { tool_type: 'mcp_server', server_id: null, tools: 'all' })]
    expect(stillMissing(errors, changed).map((e) => [e.node_id, e.code])).toEqual([
      ['db', 'database.unknown_connection'], ['db', 'database.unknown_table']])
    expect(stillMissing(errors, changed).at(-1).table).toBe('users')
    expect(stillMissing([{ ...errors[1], connection_id: 'c0' }], nodes)).toHaveLength(0)       // another connection chosen since
  })

  it("the last Validate's findings that still hold are named before a run, for an agent in scope", async () => {
    const found = await precheckMissing({ nodes, edges: [plug('kb'), plug('db'), plug('srv')], validationErrors: errors })
    expect(found).toHaveLength(6)
    expect(await precheckMissing({ nodes, edges: [], validationErrors: errors })).toEqual([])
  })

  it('the dialog names what each finding names, with Go to step', async () => {
    const w = mount(WfMissingInputs, { attachTo: document.body, props: { open: true, nodes, errors: errors.slice(0, 3) } })
    await w.vm.$nextTick()
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('Some agent tools name what you cannot use')
    expect(dialog.textContent).toContain('2 steps need another choice')
    expect(dialog.querySelector('ul').getAttribute('aria-label')).toBe('3 choices to change')
    const rows = [...dialog.querySelectorAll('li')]
    expect(rows.map((r) => r.querySelector('.wfb-missing__input').textContent)).toEqual([`Knowledge base ${KB_OLD}`, 'Database connection', 'Table sales.orders'])
    rows[2].querySelector('button[aria-label="Go to step db"]').click()
    expect(w.emitted('go')).toEqual([['db']])
    w.unmount()
  })

  it('with a missing input too, the dialog says the steps need attention', async () => {
    const w = mount(WfMissingInputs, { attachTo: document.body, props: { open: true, nodes, errors: [errors[0], finding('v', 'prompt')] } })
    await w.vm.$nextTick()
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('Some steps need attention')
    expect(dialog.querySelector('ul').getAttribute('aria-label')).toBe('1 missing input, 1 choice to change')
    w.unmount()
  })
})
