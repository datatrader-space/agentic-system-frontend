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
import { resetDataLists } from './dataLists'
import AiCheckList from './AiCheckList.vue'
import { FIXTURE_MCP_SERVER, RAW_APPS } from '@/test/wfAppsFixture'

// The objects' ids, UUIDs as the API names them (ADM-1452); the old number is the last digits.
const GRAPH = '00000000-0000-4000-8000-000000000007'
const AGENT = '00000000-0000-4000-8000-000000000003'
const JIRA_SERVICE = '00000000-0000-4000-8000-000000000004'
const SHOP_SERVER = '00000000-0000-4000-8000-000000000104'
const WS_TEAM = '00000000-0000-4000-8000-000000000005'
const WS_OTHER = '00000000-0000-4000-8000-000000000009'
const KB_HANDBOOK = '00000000-0000-4000-8000-000000000203'
const KB_HELP = '00000000-0000-4000-8000-000000000209'
const KB_OLD = '00000000-0000-4000-8000-000000000244'
const GONE_SERVER = '00000000-0000-4000-8000-000000000099'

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
  listKnowledge: vi.fn(), getDatabaseConnections: vi.fn(), getDatabaseConnectionSchema: vi.fn(),
}))
vi.mock('@/services/api', () => ({ default: api }))

let wrapper
beforeEach(() => {
  resetToolInputs()
  api.getWorkflowToolInputs.mockReset()
  api.getWorkflowToolInputs.mockImplementation(async (tool) => ({ data: { tool, inputs: tool === JIRA_NODE.data.tool ? JQL_INPUTS : INPUTS } }))
  // Part C's status of the node's app, judged by the server in the workflow's workspace (wfConnections.js).
  resetConnectionStatuses()
  setConnectionsGraph(GRAPH)
  api.getWorkflowConnections.mockReset()
  api.getWorkflowConnections.mockImplementation(async (_graph, refs) => ({
    data: { refs: Object.fromEntries(refs.map((r) => [r, {
      app: { key: 'connector.jira', name: 'Jira', kind: 'connector' }, state: 'not_connected', connected: false,
      connect: { service: 'jira', service_id: JIRA_SERVICE, auth: 'oauth' }, message: 'Jira is not connected. Connect it to use it in this workflow.',
    }])) },
  }))
})
afterEach(() => { wrapper?.unmount(); wrapper = null; document.body.innerHTML = '' })

const agent = { id: 'agent', type: 'agent.run', data: { prompt: 'p', agent_id: AGENT, label: 'Triage' } }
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
    expect(api.getWorkflowConnections).toHaveBeenCalledWith(GRAPH, ['JIRA_GET_ISSUE'])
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
    await mountNode({ id: 'tool', type: 'ai.tool', data: { tool_type: 'action.mcp_tool', server_id: SHOP_SERVER, server_name: 'Shop', tool_name: 'list_orders', params: {} } })
    expect(api.getWorkflowToolInputs).toHaveBeenCalledWith('list_orders', SHOP_SERVER)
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

// ── ADM-1471: a whole resource on the Tools port ──
const KBS = [
  { id: KB_HANDBOOK, name: 'Handbook', kind: 'file', status: 'completed', chunk_count: 120 },
  { id: KB_HELP, name: 'Help site', kind: 'website', status: 'crawling', chunk_count: 0 },
]
const CONNECTIONS = [
  { id: 'c1', name: 'Orders DB', engine: 'postgres', engine_label: 'PostgreSQL', access: 'read_only' },
  { id: 'c2', name: 'Shop DB', engine: 'mysql', engine_label: 'MySQL / MariaDB', access: 'read_write' },
  { id: 'c3', name: 'Cache', engine: 'redis', engine_label: 'Redis', access: 'read_write' },
  { id: 'c4', name: 'Events', engine: 'mongodb', engine_label: 'MongoDB', access: 'read_write' },
]
const SCHEMAS = {
  c1: [{ name: 'users', schema: 'public', table: 'users', kind: 'table', columns: [] }, { name: 'sales.orders', schema: 'sales', table: 'orders', kind: 'view', columns: [] }],
  c2: [{ name: 'products', kind: 'table', columns: [] }],
  c4: [{ name: 'events', kind: 'collection', columns: [] }],
}

describe('a knowledge base, database or MCP server Tool node (ADM-1471)', () => {
  beforeEach(() => {
    resetDataLists()
    api.listKnowledge.mockReset()
    api.listKnowledge.mockResolvedValue({ data: { resources: KBS, scope: 'user' } })
    api.getDatabaseConnections.mockReset()
    api.getDatabaseConnections.mockResolvedValue({ data: { connections: CONNECTIONS } })
    api.getDatabaseConnectionSchema.mockReset()
    api.getDatabaseConnectionSchema.mockImplementation(async (id) => ({ data: { tables: SCHEMAS[id] || [] } }))
  })
  afterEach(() => { localStorage.clear() })

  async function mountResource(data, { validation = null, workspace = WS_TEAM, apps = RAW_APPS } = {}) {
    const node = { id: 'res', type: 'ai.tool', data }
    const ctx = editorHarness({
      nodeId: node.id, nodes: [agent, node], edges: [plug(node.id, 'ai_tool')], validation, workspace, apps,
      render: () => h(AiAttachedSettings),
    })
    wrapper = mount(ctx.Host, { attachTo: document.body, global: { stubs: { Icon: true } } })
    await flushPromises()
    return ctx
  }
  const boxes = () => wrapper.findAll('.acl-row')
  const box = (label) => boxes().find((r) => r.find('.acl-label').text() === label).find('input[type="checkbox"]')

  describe('a knowledge base', () => {
    it('lists the person\'s knowledge bases; ticking writes kb_ids and the names for the card', async () => {
      const ctx = await mountResource({ tool_type: 'kb', label: 'Knowledge base', kb_ids: [], kb_names: [] })
      expect(api.listKnowledge).toHaveBeenCalledTimes(1)
      expect(wrapper.text()).toContain('The agent searches only these knowledge bases, and only when it decides a question needs them')
      expect(wrapper.text()).toContain('Its answer names the sources it used.')
      expect(boxes().map((r) => r.text())).toEqual(['HandbookFile, 120 passages', 'Help siteWebsite, crawling, nothing indexed yet'])
      await box('Help site').setValue(true)
      await box('Handbook').setValue(true)
      expect(ctx.editor.data.value).toMatchObject({ kb_ids: [KB_HANDBOOK, KB_HELP], kb_names: ['Handbook', 'Help site'] })
      await box('Help site').setValue(false)
      expect(ctx.editor.data.value).toMatchObject({ kb_ids: [KB_HANDBOOK], kb_names: ['Handbook'] })
      // a knowledge base calls no app: no connection status
      expect(wrapper.find('.ac').exists()).toBe(false)
    })

    it('one the person can no longer use stays ticked and marked, with the server\'s finding', async () => {
      const ctx = await mountResource({ tool_type: 'kb', kb_ids: [KB_HANDBOOK, KB_OLD], kb_names: ['Handbook', 'Old notes'] }, {
        validation: { errors: [{ node_id: 'res', path: 'nodes.res.data.kb_ids', code: 'kb.unknown', kb_id: KB_OLD, message: 'Knowledge base 44 is not one you can use.' }] },
      })
      expect(wrapper.text()).toContain('Knowledge base 44 is not one you can use.')
      const gone = wrapper.find('.acl-row.is-unknown')
      expect(gone.text()).toContain('Old notes')
      await gone.find('input').setValue(false)
      expect(ctx.editor.data.value).toMatchObject({ kb_ids: [KB_HANDBOOK], kb_names: ['Handbook'] })
    })

    it('none yet: a link to the Knowledge page and Check again', async () => {
      api.listKnowledge.mockResolvedValue({ data: { resources: [], scope: 'user' } })
      await mountResource({ tool_type: 'kb', kb_ids: [], kb_names: [] })
      expect(wrapper.text()).toContain('You have no knowledge bases yet.')
      const link = wrapper.find('a[href="/dashboard/knowledge"]')
      expect(link.attributes('target')).toBe('_blank')
      await wrapper.findAll('button').find((b) => b.text() === 'Check again').trigger('click')
      await flushPromises()
      expect(api.listKnowledge).toHaveBeenCalledTimes(2)
    })

    it('a workflow of another workspace lists none of this workspace\'s knowledge bases', async () => {
      localStorage.setItem('activeWorkspaceId', WS_TEAM)
      await mountResource({ tool_type: 'kb', kb_ids: [], kb_names: [] }, { workspace: WS_OTHER })
      expect(api.listKnowledge).not.toHaveBeenCalled()
      expect(wrapper.text()).toContain('This workflow is in another workspace.')
      expect(wrapper.find('.acl-row').exists()).toBe(false)
    })
  })

  describe('a database', () => {
    it('reads the workflow\'s workspace\'s connections; a Redis one is listed but cannot be chosen', async () => {
      await mountResource({ tool_type: 'database', label: 'Database', connection_id: null, connection_name: '', engine: '', tables: [], allow_writes: false })
      expect(api.getDatabaseConnections).toHaveBeenCalledWith({ workspace: WS_TEAM })
      const options = wrapper.findAll('select[name="connection"] option')
      expect(options.map((o) => [o.text(), o.element.disabled])).toEqual([
        ['Choose a connection…', true],
        ['Orders DB (PostgreSQL, read only)', false],
        ['Shop DB (MySQL / MariaDB, read and write)', false],
        ['Cache (Redis, read and write): no tables', true],
        ['Events (MongoDB, read and write)', false],
      ])
      expect(wrapper.text()).toContain('A Redis connection cannot be given to an agent: it has no tables to choose.')
      // nothing chosen yet: no tables, no writes switch
      expect(wrapper.find('.acl').exists()).toBe(false)
      expect(wrapper.find('.ad-writes').exists()).toBe(false)
    })

    it('a connection, its tables ticked, and Allow writes off and disabled on a read-only connection', async () => {
      const ctx = await mountResource({ tool_type: 'database', label: 'Database', connection_id: null, connection_name: '', engine: '', tables: [], allow_writes: false })
      await wrapper.find('select[name="connection"]').setValue('c1')
      await flushPromises()
      expect(ctx.editor.data.value).toMatchObject({ connection_id: 'c1', connection_name: 'Orders DB', engine: 'postgres', tables: [], allow_writes: false })
      expect(api.getDatabaseConnectionSchema).toHaveBeenCalledWith('c1', { fresh: false })
      expect(api.getWorkflowConnections).toHaveBeenCalledWith(GRAPH, ['database.c1'])
      expect(boxes().map((r) => r.text())).toEqual(['users', 'sales.ordersView'])
      expect(wrapper.text()).toContain('It cannot send a raw SQL query, which could reach any table.')
      await box('sales.orders').setValue(true)
      expect(ctx.editor.data.value.tables).toEqual(['sales.orders'])
      const writes = wrapper.find('.ad-writes input[role="switch"]')
      expect(writes.element.disabled).toBe(true)
      expect(writes.element.checked).toBe(false)
      expect(wrapper.find('.ad-writes').text()).toContain('This connection is read only, so the agent can only read.')
      // another connection: the tables are cleared, and a read-and-write one lets writes be turned on
      await wrapper.find('select[name="connection"]').setValue('c2')
      await flushPromises()
      expect(ctx.editor.data.value).toMatchObject({ connection_id: 'c2', tables: [], allow_writes: false })
      expect(wrapper.find('.ad-writes input[role="switch"]').element.disabled).toBe(false)
      await wrapper.find('.ad-writes input[role="switch"]').setValue(true)
      expect(ctx.editor.data.value.allow_writes).toBe(true)
    })

    it('MongoDB: collections, and what the agent may do with them', async () => {
      await mountResource({ tool_type: 'database', connection_id: 'c4', connection_name: 'Events', engine: 'mongodb', tables: ['events'], allow_writes: false })
      expect(wrapper.text()).toContain('Collections')
      expect(wrapper.text()).toContain('The agent may find, count and aggregate only in the ticked collections.')
      expect(box('events').element.checked).toBe(true)
    })

    it('the server\'s findings show at their fields; a table the schema no longer has is marked', async () => {
      await mountResource({ tool_type: 'database', connection_id: 'c1', connection_name: 'Orders DB', engine: 'postgres', tables: ['users', 'old_table'], allow_writes: false }, {
        validation: { errors: [{ node_id: 'res', path: 'nodes.res.data.tables', code: 'database.unknown_table', table: 'old_table', message: 'old_table is not in the database.' }] },
      })
      expect(wrapper.text()).toContain('old_table is not in the database.')
      expect(wrapper.find('.acl-row.is-unknown').text()).toContain('old_table')
      wrapper.unmount()
      await mountResource({ tool_type: 'database', connection_id: 'gone', connection_name: 'Old DB', tables: ['users'] }, {
        validation: { errors: [{ node_id: 'res', path: 'nodes.res.data.connection_id', code: 'database.unknown_connection', message: 'That connection is not one you can use.' }] },
      })
      expect(wrapper.text()).toContain('That connection is not one you can use.')
      expect(wrapper.text()).toContain('This connection is no longer one you can use')
      expect(wrapper.find('select[name="connection"]').element.value).toBe('gone')
    })
  })

  describe('an MCP server', () => {
    it('chooses a server from the apps; all its tools by default, or only the ticked ones (its own tool names)', async () => {
      const ctx = await mountResource({ tool_type: 'mcp_server', label: 'MCP server', server_id: null, server_name: '', tools: 'all' })
      const options = wrapper.findAll('select[name="mcp-server"] option')
      expect(options.map((o) => o.text())).toEqual(['Choose an MCP server…', 'Fixture MCP'])
      expect(wrapper.find('fieldset.am-tools').exists()).toBe(false)
      await wrapper.find('select[name="mcp-server"]').setValue(FIXTURE_MCP_SERVER)
      await flushPromises()
      expect(ctx.editor.data.value).toMatchObject({ server_id: FIXTURE_MCP_SERVER, server_name: 'Fixture MCP', tools: 'all' })
      expect(api.getWorkflowConnections).toHaveBeenCalledWith(GRAPH, [`mcp.${FIXTURE_MCP_SERVER}`])
      expect(wrapper.find('input[type="radio"][value="all"]').element.checked).toBe(true)
      expect(wrapper.find('.acl').exists()).toBe(false)
      await wrapper.find('input[type="radio"][value="some"]').setValue(true)
      expect(ctx.editor.data.value.tools).toEqual([])
      expect(boxes().map((r) => r.find('.acl-label').text())).toEqual(['Read fixture (fixture_read)'])
      await box('Read fixture (fixture_read)').setValue(true)
      expect(ctx.editor.data.value.tools).toEqual(['fixture_read'])
      await wrapper.find('input[type="radio"][value="all"]').setValue(true)
      expect(ctx.editor.data.value.tools).toBe('all')
    })

    it('the server\'s findings show at their fields; a server that is gone says so', async () => {
      await mountResource({ tool_type: 'mcp_server', server_id: FIXTURE_MCP_SERVER, server_name: 'Fixture MCP', tools: ['fixture_read', 'old_tool'] }, {
        validation: { errors: [{ node_id: 'res', path: 'nodes.res.data.tools', code: 'mcp.unknown_tool', tool: 'old_tool', message: 'old_tool is not one of its tools.' }] },
      })
      expect(wrapper.text()).toContain('old_tool is not one of its tools.')
      expect(wrapper.find('.acl-row.is-unknown').text()).toContain('old_tool')
      wrapper.unmount()
      await mountResource({ tool_type: 'mcp_server', server_id: GONE_SERVER, server_name: 'Gone server', tools: 'all' }, {
        validation: { errors: [{ node_id: 'res', path: 'nodes.res.data.server_id', code: 'mcp.unknown_server', message: 'That MCP server is not one you can use.' }] },
      })
      expect(wrapper.text()).toContain('That MCP server is not one you can use.')
      expect(wrapper.text()).toContain('This MCP server is no longer one you can use')
    })
  })
})

describe('AiCheckList', () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ value: `t${i}`, label: i < 5 ? `sales.t${i}` : `hr.t${i}` }))
  it('a long list gets a filter; Tick all shown ticks only the rows shown; every row is listed', async () => {
    const w = mount(AiCheckList, { props: { id: 'l', items, modelValue: [], noun: 'table' }, global: { stubs: { Icon: true } } })
    expect(w.findAll('.acl-row')).toHaveLength(10)
    expect(w.find('.acl-count').text()).toBe('0 of 10 tables ticked')
    await w.find('input[type="search"]').setValue('hr')
    expect(w.findAll('.acl-row')).toHaveLength(5)
    await w.findAll('button').find((b) => b.text() === 'Tick all shown').trigger('click')
    expect(w.emitted('update:modelValue')[0][0]).toEqual(['t5', 't6', 't7', 't8', 't9'])
    await w.find('input[type="search"]').setValue('nothing')
    expect(w.text()).toContain('No tables match “nothing”.')
  })
  it('a short list has no filter; a disabled row cannot be ticked', () => {
    const w = mount(AiCheckList, { props: { id: 'l', items: [{ value: 'a', label: 'a' }, { value: 'b', label: 'b', disabled: true, hint: 'Switched off' }], modelValue: [] }, global: { stubs: { Icon: true } } })
    expect(w.find('input[type="search"]').exists()).toBe(false)
    expect(w.findAll('input[type="checkbox"]').map((b) => b.element.disabled)).toEqual([false, true])
  })
})
