// An AI Agent's attached Model, Memory, Tool and Skill nodes (ADM-1471 part A): the graph rules, the Tool node made from a
// picker item, "Let the agent decide", the builder's own checks and where tidy up puts them.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ getWorkflowToolInputs: vi.fn() }))
vi.mock('@/services/api', () => ({ default: api }))

const {
  AI_PORTS, agentDecides, agentDecidesPatch, agentOf, attachConnectionValid, attachOps, attachSkillOps, attachToolOps, attachedBadge,
  attachedSkillIds, skillData,
  attachedIcon, attachedIssues, attachedPlaces, attachmentsOf, isAttachEdge, isResourceTool, isToolItem, missingFixed, portIsFree,
  resourceToolItems, stepToFollow, toolDataFromItem, toolRef,
} = await import('./aiAttach')
const { loadToolInputs, resetToolInputs, toolInputsState } = await import('./settings/toolInputs')
const { applyWorkflowOps } = await import('@/composables/useWorkflowDoc')
// MCP servers and knowledge bases are named by their UUIDs (ADM-1452).
const SHOP_SERVER = '00000000-0000-4000-8000-000000000004'
const KB_HANDBOOK = '00000000-0000-4000-8000-000000000001'
const KB_FAQ = '00000000-0000-4000-8000-000000000002'
const KB_THIRD = '00000000-0000-4000-8000-000000000003'
const KB_OTHER = '00000000-0000-4000-8000-000000000007'

const agent = (id = 'agent', x = 400, y = 200) => ({ id, type: 'agent.run', position: { x, y }, data: { prompt: 'p' } })
const att = (id, type, data = {}) => ({ id, type, position: { x: 0, y: 0 }, data })
const plug = (source, target, port) => ({ id: `e_${source}_attach_${target}`, source, target, sourceHandle: 'attach', targetHandle: port })

const INPUTS = [
  { name: 'jql', type: 'string', required: true },
  { name: 'max_results', type: 'int', required: false },
  { name: 'path.issueIdOrKey', type: 'string', required: true, wrapper: 'path' },
  { name: 'model', type: 'string', required: false, required_when: 'no_agent' },
]

beforeEach(() => { resetToolInputs(); api.getWorkflowToolInputs.mockReset() })

describe('the ports and the attachment edges', () => {
  it('has Model, Memory, Tools and Skills ports, left to right; Tools and Skills take many', () => {
    expect(AI_PORTS.map((p) => [p.id, p.type, p.label, p.many])).toEqual([
      ['ai_model', 'ai.model', 'Model', false], ['ai_memory', 'ai.memory', 'Memory', false], ['ai_tool', 'ai.tool', 'Tools', true],
      ['ai_skill', 'ai.skill', 'Skills', true],
    ])
  })
  it('knows an attachment edge by its handles, and finds what is plugged in where', () => {
    const nodes = [agent(), att('m', 'ai.model'), att('t1', 'ai.tool'), att('t2', 'ai.tool'), att('loose', 'ai.memory')]
    const edges = [plug('m', 'agent', 'ai_model'), plug('t1', 'agent', 'ai_tool'), plug('t2', 'agent', 'ai_tool'), { id: 'x', source: 'a', target: 'agent' }]
    expect(isAttachEdge(edges[0])).toBe(true)
    expect(isAttachEdge(edges[3])).toBe(false)
    const a = attachmentsOf('agent', nodes, edges)
    expect(a.ai_model.map((n) => n.id)).toEqual(['m'])
    expect(a.ai_tool.map((n) => n.id)).toEqual(['t1', 't2'])
    expect(a.ai_memory).toEqual([])
    expect(agentOf('t2', edges)).toBe('agent')
    expect(agentOf('loose', edges)).toBeNull()
    expect(portIsFree('agent', 'ai_model', nodes, edges)).toBe(false)
    expect(portIsFree('agent', 'ai_memory', nodes, edges)).toBe(true)
    expect(portIsFree('agent', 'ai_tool', nodes, edges)).toBe(true)
  })
})

describe('attachConnectionValid: a port takes only its own kind of node', () => {
  const nodes = [agent(), agent('other'), att('m', 'ai.model'), att('m2', 'ai.model'), att('mem', 'ai.memory'), att('t', 'ai.tool'),
    { id: 'step', type: 'action.http', position: { x: 0, y: 0 }, data: {} }]
  const c = (source, target, targetHandle, sourceHandle = 'attach') => ({ source, target, sourceHandle, targetHandle })
  it('accepts each attached node on its matching port of an AI Agent', () => {
    expect(attachConnectionValid(c('m', 'agent', 'ai_model'), nodes, [])).toBe(true)
    expect(attachConnectionValid(c('mem', 'agent', 'ai_memory'), nodes, [])).toBe(true)
    expect(attachConnectionValid(c('t', 'agent', 'ai_tool'), nodes, [])).toBe(true)
  })
  it('refuses the wrong port, a step that is not an AI Agent, and a step connection onto a port', () => {
    expect(attachConnectionValid(c('m', 'agent', 'ai_tool'), nodes, [])).toBe(false)
    expect(attachConnectionValid(c('t', 'step', null), nodes, [])).toBe(false)
    // A normal connection out of an attached node (no attach handle) into a step, or into an agent's own input.
    expect(attachConnectionValid(c('t', 'step', null, null), nodes, [])).toBe(false)
    expect(attachConnectionValid(c('t', 'agent', null, null), nodes, [plug('t', 'agent', 'ai_tool')])).toBe(false)
    expect(attachConnectionValid(c('step', 'agent', 'ai_tool', null), nodes, [])).toBe(false)
  })
  it('a one-node port takes one; an attached node is on one agent at a time', () => {
    const edges = [plug('m', 'agent', 'ai_model')]
    expect(attachConnectionValid(c('m2', 'agent', 'ai_model'), nodes, edges)).toBe(false)
    expect(attachConnectionValid(c('m', 'other', 'ai_model'), nodes, edges)).toBe(false)
    expect(attachConnectionValid(c('m2', 'other', 'ai_model'), nodes, edges)).toBe(true)
  })
  it('leaves an ordinary step connection to the canvas (null)', () => {
    expect(attachConnectionValid({ source: 'step', target: 'agent', sourceHandle: null, targetHandle: null }, nodes, [])).toBeNull()
  })
})

describe('stepToFollow: a step added after an attached node follows its agent', () => {
  const step = { id: 'step', type: 'action.http', position: { x: 0, y: 0 }, data: {} }
  const nodes = [agent(), step, att('t', 'ai.tool'), att('m', 'ai.model'), att('loose', 'ai.memory')]
  const edges = [plug('t', 'agent', 'ai_tool'), plug('m', 'agent', 'ai_model'), { id: 'x', source: 'agent', target: 'step' }]
  it('a step is followed itself; a Tool or Model node by the AI Agent it is plugged into', () => {
    expect(stepToFollow('step', nodes, edges)).toBe(step)
    expect(stepToFollow('agent', nodes, edges).id).toBe('agent')
    expect(stepToFollow('t', nodes, edges).id).toBe('agent')
    expect(stepToFollow('m', nodes, edges).id).toBe('agent')
  })
  it('an attached node on no agent, or a node that is gone, is followed by nothing', () => {
    expect(stepToFollow('loose', nodes, edges)).toBeNull()
    expect(stepToFollow('nope', nodes, edges)).toBeNull()
  })
})

describe('attachOps: the + under a port', () => {
  it('adds the node under the agent and plugs it in, as one history entry', () => {
    const a = agent()
    const { node, ops } = attachOps(a, 'ai.memory', { mode: 'run' }, { nodes: [a], edges: [] })
    expect(node.type).toBe('ai.memory')
    expect(node.position.y).toBeGreaterThan(a.position.y + 64)
    const { state } = applyWorkflowOps({ name: 'W', nodes: [a], edges: [], vars: {} }, ops)
    expect(state.edges).toEqual([{ id: expect.any(String), source: node.id, target: 'agent', sourceHandle: 'attach', targetHandle: 'ai_memory' }])
  })
  it('refuses a second model, and a node under a step that is not an AI Agent', () => {
    const a = agent()
    const nodes = [a, att('m', 'ai.model')]
    expect(() => attachOps(a, 'ai.model', {}, { nodes, edges: [plug('m', 'agent', 'ai_model')] })).toThrow(/already has a model/)
    expect(() => attachOps({ id: 's', type: 'action.http', position: { x: 0, y: 0 } }, 'ai.tool', {})).toThrow(/Only an AI Agent/)
  })
})

describe('a Tool node from a picker item', () => {
  it('an app action, an MCP tool and a sub-workflow; the agent decides every input it knows', () => {
    expect(toolDataFromItem({ kind: 'tool', toolName: 'JIRA_SEARCH', label: 'Search issues' }, { inputs: INPUTS })).toMatchObject({
      tool_type: 'action.tool', tool: 'JIRA_SEARCH', label: 'Search issues', params: {},
      agent_decides: ['jql', 'max_results', 'path.issueIdOrKey', 'model'],
    })
    expect(toolDataFromItem({ kind: 'mcp-tool', serverId: SHOP_SERVER, serverName: 'Shop', toolName: 'MCP_SHOP_LIST_ORDERS', label: 'List orders' })).toMatchObject({
      tool_type: 'action.mcp_tool', server_id: SHOP_SERVER, server_name: 'Shop', tool_name: 'MCP_SHOP_LIST_ORDERS', label: 'Shop: List orders',
    })
    const wf = toolDataFromItem({ kind: 'node', nodeType: 'action.subworkflow', label: 'Run workflow' })
    expect(wf).toMatchObject({ tool_type: 'action.subworkflow', workflow_id: null })
    expect(wf).not.toHaveProperty('agent_decides')
  })
  it('without loaded inputs leaves agent_decides out, which means the same: every input is the agent\'s', () => {
    const d = toolDataFromItem({ kind: 'tool', toolName: 'JIRA_SEARCH' })
    expect(d).not.toHaveProperty('agent_decides')
    expect([...agentDecides(INPUTS, d)]).toEqual(['jql', 'max_results', 'path.issueIdOrKey', 'model'])
  })
  it('refuses a step that is not a tool', () => {
    expect(isToolItem({ kind: 'node', nodeType: 'logic.delay' })).toBe(false)
    expect(isToolItem({ kind: 'ai-tool', toolType: 'action.tool' })).toBe(false)
    expect(() => toolDataFromItem({ kind: 'node', nodeType: 'logic.delay' })).toThrow(/tool is an app/)
  })
  it('a knowledge base, a database and an MCP server: the three resource items, each with nothing chosen yet', () => {
    const items = resourceToolItems()
    expect(items.map((i) => [i.id, i.kind, i.toolType, i.label, i.icon])).toEqual([
      ['aitool:kb', 'ai-tool', 'kb', 'Knowledge base', 'lucide:book-open'],
      ['aitool:database', 'ai-tool', 'database', 'Database', 'lucide:database'],
      ['aitool:mcp_server', 'ai-tool', 'mcp_server', 'MCP server', 'lucide:server'],
    ])
    expect(items.every((i) => isToolItem(i) && i.description)).toBe(true)
    expect(toolDataFromItem(items[0])).toEqual({ tool_type: 'kb', label: 'Knowledge base', kb_ids: [], kb_names: [] })
    expect(toolDataFromItem(items[1])).toEqual({
      tool_type: 'database', label: 'Database', connection_id: null, connection_name: '', engine: '', tables: [], allow_writes: false,
    })
    expect(toolDataFromItem(items[2])).toEqual({ tool_type: 'mcp_server', label: 'MCP server', server_id: null, server_name: '', tools: 'all' })
    // An MCP app's "whole server" row, from the agent's Tools +: that server, every tool.
    expect(toolDataFromItem({ kind: 'mcp-server', serverId: SHOP_SERVER, serverName: 'Shop' })).toEqual({
      tool_type: 'mcp_server', label: 'Shop', server_id: SHOP_SERVER, server_name: 'Shop', tools: 'all',
    })
    for (const t of ['kb', 'database', 'mcp_server']) expect(isResourceTool(t)).toBe(true)
    expect(isResourceTool('action.tool')).toBe(false)
  })
  it('attachToolOps adds a resource Tool node on the Tools port and reads no inputs', () => {
    const a = agent()
    const { node, ops } = attachToolOps(resourceToolItems()[1], a, { nodes: [a], edges: [] })
    expect(node).toMatchObject({ type: 'ai.tool', data: { tool_type: 'database', tables: [], allow_writes: false } })
    expect(ops[1].edge).toMatchObject({ source: node.id, target: 'agent', sourceHandle: 'attach', targetHandle: 'ai_tool' })
    expect(api.getWorkflowToolInputs).not.toHaveBeenCalled()
    for (const d of resourceToolItems().map((i) => toolDataFromItem(i))) expect(toolRef(d)).toEqual({ tool: '', serverId: null })
  })
  it('attachToolOps reads the tool\'s loaded inputs (and asks for them otherwise)', async () => {
    api.getWorkflowToolInputs.mockResolvedValue({ data: { inputs: INPUTS } })
    const a = agent()
    const first = attachToolOps({ kind: 'tool', toolName: 'JIRA_SEARCH' }, a, { nodes: [a], edges: [] })
    expect(first.node.data).not.toHaveProperty('agent_decides')
    await loadToolInputs('JIRA_SEARCH')
    expect(api.getWorkflowToolInputs).toHaveBeenCalledWith('JIRA_SEARCH')
    const second = attachToolOps({ kind: 'tool', toolName: 'JIRA_SEARCH' }, a, { nodes: [a], edges: [] })
    expect(second.node.data.agent_decides).toEqual(['jql', 'max_results', 'path.issueIdOrKey', 'model'])
    expect(second.ops[1].edge).toMatchObject({ target: 'agent', targetHandle: 'ai_tool', sourceHandle: 'attach' })
  })
  it('an MCP tool\'s inputs are asked for with its server', async () => {
    api.getWorkflowToolInputs.mockResolvedValue({ data: { inputs: [] } })
    expect(toolRef({ tool_type: 'action.mcp_tool', server_id: SHOP_SERVER, tool_name: 'list_orders' })).toEqual({ tool: 'list_orders', serverId: SHOP_SERVER })
    await loadToolInputs('list_orders', { serverId: SHOP_SERVER })
    expect(api.getWorkflowToolInputs).toHaveBeenCalledWith('list_orders', SHOP_SERVER)
    expect(toolInputsState('list_orders', SHOP_SERVER).items).toEqual([])
  })
})

describe('Let the agent decide', () => {
  const data = { tool_type: 'action.tool', tool: 'JIRA_SEARCH', params: { jql: 'project = ADM', path: { issueIdOrKey: 'ADM-1' } } }
  it('absent: the inputs without a fixed value are the agent\'s', () => {
    expect([...agentDecides(INPUTS, data)]).toEqual(['max_results', 'model'])
  })
  it('turning it on writes the explicit list and removes the fixed value (it would never be sent)', () => {
    const p = { name: 'path.issueIdOrKey', wrapper: 'path', field: 'issueIdOrKey' }
    const patch = agentDecidesPatch(INPUTS, data, p, true)
    expect(patch.agent_decides).toEqual(['max_results', 'path.issueIdOrKey', 'model'])
    expect(patch.params).toEqual({ jql: 'project = ADM' })
  })
  it('turning it off keeps the params as they are: the person gives the value next', () => {
    const patch = agentDecidesPatch(INPUTS, { ...data, agent_decides: ['max_results', 'model'] }, { name: 'model' }, false)
    expect(patch.agent_decides).toEqual(['max_results'])
    expect(patch).not.toHaveProperty('params')
  })
  it('a required input set here without a value is missing; one the agent decides is not; required_when no_agent never is', () => {
    const d = { tool_type: 'action.tool', tool: 'X', params: { jql: '' }, agent_decides: ['max_results'] }
    expect(missingFixed(INPUTS, d).map((m) => m.input)).toEqual(['jql', 'path.issueIdOrKey'])
    expect(missingFixed(INPUTS, { ...d, agent_decides: ['jql', 'path.issueIdOrKey'] })).toEqual([])
  })
})

describe('what the builder sees before the server', () => {
  it('an attached node with no agent, a Tool with no tool, and a required fixed input left empty', () => {
    const nodes = [agent(), att('loose', 'ai.memory', { mode: 'run' }), att('empty', 'ai.tool', { tool_type: 'action.tool' }),
      att('jira', 'ai.tool', { tool_type: 'action.tool', tool: 'JIRA_SEARCH', agent_decides: ['max_results'] }),
      att('wf', 'ai.tool', { tool_type: 'action.subworkflow' })]
    const edges = [plug('empty', 'agent', 'ai_tool'), plug('jira', 'agent', 'ai_tool'), plug('wf', 'agent', 'ai_tool')]
    const found = attachedIssues(nodes, edges, (d) => (d.tool === 'JIRA_SEARCH' ? INPUTS : null))
    expect(found.map((i) => [i.node_id, i.code, i.path])).toEqual([
      ['loose', 'attach.not_connected', ''],
      ['empty', 'config.missing', 'data.tool'],
      ['jira', 'tool.missing_input', 'data.params.jql'],
      ['jira', 'tool.missing_input', 'data.params.path.issueIdOrKey'],
      ['wf', 'config.missing', 'data.workflow_id'],
    ])
    expect(found[0].message).toBe("Connect this node to an AI Agent's Memory port.")
  })
  it('the card\'s badge line', () => {
    expect(attachedBadge('ai.model', {})).toEqual({ text: 'Default model', needsSetup: false })
    expect(attachedBadge('ai.memory', { mode: 'conversation', key: '{{trigger.chat_id}}', turns: 20 }).text).toBe('Last 20 turns')
    expect(attachedBadge('ai.memory', { mode: 'conversation', key: '' }).needsSetup).toBe(true)
    expect(attachedBadge('ai.tool', { tool_type: 'action.tool' })).toEqual({ text: 'Needs setup', needsSetup: true })
    expect(attachedBadge('ai.tool', { tool_type: 'action.tool', tool: 'JIRA_SEARCH' }).text).toBe('JIRA_SEARCH')
  })
  it('a resource Tool node\'s badge line and icon', () => {
    const setup = { text: 'Needs setup', needsSetup: true }
    expect(attachedBadge('ai.tool', { tool_type: 'kb', kb_ids: [] })).toEqual(setup)
    expect(attachedBadge('ai.tool', { tool_type: 'kb', kb_ids: [KB_HANDBOOK, KB_FAQ], kb_names: ['Handbook', 'FAQ'] })).toEqual({ text: 'Handbook, FAQ', needsSetup: false })
    expect(attachedBadge('ai.tool', { tool_type: 'kb', kb_ids: [KB_HANDBOOK, KB_FAQ, KB_THIRD], kb_names: ['Handbook'] }).text).toBe('3 knowledge bases')
    expect(attachedBadge('ai.tool', { tool_type: 'database', connection_id: null, tables: [] })).toEqual(setup)
    expect(attachedBadge('ai.tool', { tool_type: 'database', connection_id: 'c1', connection_name: 'Orders DB', tables: ['users', 'sales.orders'] }))
      .toEqual({ text: 'Orders DB · 2 tables', needsSetup: false })
    expect(attachedBadge('ai.tool', { tool_type: 'database', connection_id: 'c1', connection_name: 'Orders DB', tables: ['users'], allow_writes: true }).text)
      .toBe('Orders DB · 1 table · writes')
    expect(attachedBadge('ai.tool', { tool_type: 'database', connection_id: 'c1', connection_name: 'Orders DB', tables: [] }))
      .toEqual({ text: 'Orders DB · 0 tables', needsSetup: true })
    expect(attachedBadge('ai.tool', { tool_type: 'mcp_server', server_id: null, tools: 'all' })).toEqual(setup)
    expect(attachedBadge('ai.tool', { tool_type: 'mcp_server', server_id: SHOP_SERVER, server_name: 'Shop', tools: 'all' })).toEqual({ text: 'Shop · all tools', needsSetup: false })
    expect(attachedBadge('ai.tool', { tool_type: 'mcp_server', server_id: SHOP_SERVER, server_name: 'Shop', tools: ['list_orders', 'get_order'] }).text).toBe('Shop · 2 tools')
    expect(attachedBadge('ai.tool', { tool_type: 'mcp_server', server_id: SHOP_SERVER, server_name: 'Shop', tools: [] }).needsSetup).toBe(true)
    expect(attachedIcon('ai.tool', { tool_type: 'kb' })).toBe('lucide:book-open')
    expect(attachedIcon('ai.tool', { tool_type: 'database' })).toBe('lucide:database')
    expect(attachedIcon('ai.tool', { tool_type: 'mcp_server' })).toBe('lucide:server')
    expect(attachedIcon('ai.tool', { tool_type: 'action.tool' })).toBeNull()
    expect(attachedIcon('ai.model', {})).toBeNull()
  })
  it('a resource Tool node with nothing chosen is config.missing at the field it needs', () => {
    const nodes = [agent(),
      att('kb', 'ai.tool', { tool_type: 'kb', kb_ids: [] }),
      att('kbok', 'ai.tool', { tool_type: 'kb', kb_ids: [KB_OTHER] }),
      att('db', 'ai.tool', { tool_type: 'database', connection_id: null, tables: [] }),
      att('dbt', 'ai.tool', { tool_type: 'database', connection_id: 'c1', tables: [] }),
      att('dbok', 'ai.tool', { tool_type: 'database', connection_id: 'c1', tables: ['users'] }),
      att('srv', 'ai.tool', { tool_type: 'mcp_server', server_id: null, tools: 'all' }),
      att('srvt', 'ai.tool', { tool_type: 'mcp_server', server_id: SHOP_SERVER, tools: [] }),
      att('srvok', 'ai.tool', { tool_type: 'mcp_server', server_id: SHOP_SERVER, tools: 'all' })]
    const edges = nodes.slice(1).map((n) => plug(n.id, 'agent', 'ai_tool'))
    expect(attachedIssues(nodes, edges).map((i) => [i.node_id, i.code, i.path])).toEqual([
      ['kb', 'config.missing', 'data.kb_ids'],
      ['db', 'config.missing', 'data.connection_id'],
      ['dbt', 'config.missing', 'data.tables'],
      ['srv', 'config.missing', 'data.server_id'],
      ['srvt', 'config.missing', 'data.tools'],
    ])
  })
})

describe('a Skill node (ADM-1549)', () => {
  const SKILL = { id: '00000000-0000-4000-8000-00000000000A', name: 'Release notes', description: 'd', source: 'builtin' }
  it('is the skill\'s public id and its name, plugged into the Skills port; several skills per agent', () => {
    expect(skillData(SKILL)).toEqual({ skill_id: SKILL.id, name: 'Release notes' })
    expect(() => skillData({})).toThrow('Choose a skill.')
    const nodes = [agent()]
    const { node, ops } = attachSkillOps(SKILL, nodes[0], { nodes, edges: [] })
    expect(node.type).toBe('ai.skill')
    expect(node.data).toEqual({ skill_id: SKILL.id, name: 'Release notes' })
    expect(ops[1].edge).toMatchObject({ source: node.id, target: 'agent', sourceHandle: 'attach', targetHandle: 'ai_skill' })
    const doc = applyWorkflowOps({ name: 'W', nodes, edges: [], vars: {} }, ops).state
    const second = attachSkillOps({ ...SKILL, id: '00000000-0000-4000-8000-00000000000b', name: 'Other' }, nodes[0], doc)
    const both = applyWorkflowOps(doc, second.ops).state
    expect(attachmentsOf('agent', both.nodes, both.edges).ai_skill.map((n) => n.data.name)).toEqual(['Release notes', 'Other'])
    expect(attachedSkillIds('agent', both.nodes, both.edges)).toEqual(new Set([SKILL.id.toLowerCase(), '00000000-0000-4000-8000-00000000000b']))
  })
  it('the same skill twice on one agent is refused', () => {
    const nodes = [agent()]
    const doc = applyWorkflowOps({ name: 'W', nodes, edges: [], vars: {} }, attachSkillOps(SKILL, nodes[0], { nodes, edges: [] }).ops).state
    expect(() => attachSkillOps({ ...SKILL, id: SKILL.id.toLowerCase() }, nodes[0], doc)).toThrow('already has the skill Release notes')
  })
  it('only plugs into an AI Agent\'s Skills port, and the builder names a Skill node with no skill', () => {
    const nodes = [agent(), att('s', 'ai.skill', { skill_id: SKILL.id, name: 'x' }), att('t', 'ai.tool', { tool_type: 'action.tool', tool: 'X' })]
    expect(attachConnectionValid({ source: 's', target: 'agent', sourceHandle: 'attach', targetHandle: 'ai_skill' }, nodes, [])).toBe(true)
    expect(attachConnectionValid({ source: 's', target: 'agent', sourceHandle: 'attach', targetHandle: 'ai_tool' }, nodes, [])).toBe(false)
    expect(attachConnectionValid({ source: 't', target: 'agent', sourceHandle: 'attach', targetHandle: 'ai_skill' }, nodes, [])).toBe(false)
    expect(attachedBadge('ai.skill', { skill_id: SKILL.id })).toEqual({ text: 'Skill', needsSetup: false })
    const empty = [agent(), att('e', 'ai.skill', { skill_id: null, name: '' })]
    expect(attachedIssues(empty, [plug('e', 'agent', 'ai_skill')]).map((i) => [i.node_id, i.code, i.path]))
      .toEqual([['e', 'config.missing', 'data.skill_id']])
    expect(attachedIssues(empty, []).map((i) => i.code)).toEqual(['attach.not_connected', 'config.missing'])
  })
})

describe('attachedPlaces: a row under the agent', () => {
  it('Model, Memory, then Tools left to right, centred under the agent; a loose one is not placed', () => {
    const nodes = [agent(), att('t', 'ai.tool'), att('m', 'ai.model'), att('mem', 'ai.memory'), att('loose', 'ai.tool')]
    const edges = [plug('t', 'agent', 'ai_tool'), plug('m', 'agent', 'ai_model'), plug('mem', 'agent', 'ai_memory')]
    const places = attachedPlaces(nodes, edges, { agent: { x: 400, y: 200 } }, {})
    expect(Object.keys(places)).toEqual(['m', 'mem', 't'])
    expect(places.m.x).toBeLessThan(places.mem.x)
    expect(places.mem.x).toBeLessThan(places.t.x)
    expect(places.m.y).toBe(places.t.y)
    expect(places.m.y).toBeGreaterThan(264)
    // centred: the row's middle is the agent's middle (x 400 + 115: a 230 px agent, 68 px circles)
    expect((places.m.x + places.t.x + 68) / 2).toBe(515)
  })
})
