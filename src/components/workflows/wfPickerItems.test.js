// What choosing an item in the node picker does to the document (ADM-1333 plan §3.1, F13; the apps picker ADM-1413).
// The items themselves are tested in picker/wfApps.test.js.
import { describe, it, expect } from 'vitest'
import { createNode, connectOps, placeFor, needsInput, loadRecent, pushRecent, RECENT_SIZE } from './wfPickerItems'
import { applyWorkflowOps } from '@/composables/useWorkflowDoc'
// The MCP server and the agent are named by their UUIDs (ADM-1452).
const FIXTURE_SERVER = '00000000-0000-4000-8000-000000000007'
const AGENT = '00000000-0000-4000-8000-000000000001'

const nodes = [
  { id: 'start', type: 'trigger.manual', position: { x: 0, y: 0 }, data: {} },
  { id: 'check', type: 'logic.condition', position: { x: 300, y: 0 }, data: { expression: '1 == 1' } },
  { id: 'log', type: 'action.channel', position: { x: 600, y: 0 }, data: { kind: 'log', message: 'x' } },
]
const edges = [{ id: 'e_start_check', source: 'start', target: 'check' }, { id: 'e_check_true_log', source: 'check', target: 'log', sourceHandle: 'true' }]
const state = () => ({ name: 'W', nodes: JSON.parse(JSON.stringify(nodes)), edges: JSON.parse(JSON.stringify(edges)), vars: {} })

describe('needsInput', () => {
  it('is true only when the new step gets a connection into it', () => {
    expect(needsInput({ mode: 'from', source: { nodeId: 'log' } })).toBe(true)
    expect(needsInput({ mode: 'insert', edgeId: 'x' })).toBe(true)
    expect(needsInput({ mode: 'into' })).toBe(false)
    expect(needsInput({ mode: 'free' })).toBe(false)
  })
})

describe('createNode', () => {
  it('makes a step with a condition-grammar id and the type defaults', () => {
    const n = createNode({ kind: 'node', nodeType: 'logic.delay' }, { existingIds: ['logic_delay'], position: { x: 10.4, y: 20.6 } })
    expect(n).toMatchObject({ id: 'logic_delay_2', type: 'logic.delay', position: { x: 10, y: 21 }, data: { seconds: 5 } })
  })
  it('makes a tool step named after the action, else after the tool', () => {
    expect(createNode({ kind: 'tool', toolName: 'SLACK_POST' }).data).toMatchObject({ tool: 'SLACK_POST', label: 'SLACK_POST', params_json: '{}' })
    const n = createNode({ kind: 'tool', toolName: 'GITHUB_CREATE_ISSUE', label: 'Create an issue' })
    expect(n).toMatchObject({ type: 'action.tool', data: { tool: 'GITHUB_CREATE_ISSUE', label: 'Create an issue' } })
  })
  it('an app event makes a Connector event with its preset fields', () => {
    const n = createNode({ kind: 'node', nodeType: 'trigger.connector', data: { provider: 'google', event_type: 'gmail.new_message' } })
    expect(n).toMatchObject({ type: 'trigger.connector', data: { provider: 'google', event_type: 'gmail.new_message', connection: '', filters: {} } })
  })
  it('a router gets its default route and fallback', () => {
    const n = createNode({ kind: 'node', nodeType: 'logic.router' })
    expect(n.data.routes[0].id).toBe('route_1')
    expect(n.data.fallback).toBe(true)
  })
  it('refuses an MCP tool without the agent it runs with', () => {
    expect(() => createNode({ kind: 'mcp-tool', serverId: FIXTURE_SERVER, serverName: 'Fixture MCP', toolName: 'fixture_read' })).toThrow(/agent/)
    const n = createNode({ kind: 'mcp-tool', serverId: FIXTURE_SERVER, serverName: 'Fixture MCP', toolName: 'fixture_read' }, { agent: { id: AGENT, name: 'A' } })
    expect(n).toMatchObject({ type: 'action.mcp_tool', data: { agent_id: AGENT, agent_name: 'A', server_id: FIXTURE_SERVER, tool_name: 'fixture_read', label: 'Fixture MCP: fixture_read' } })
    const named = createNode({ kind: 'mcp-tool', serverId: FIXTURE_SERVER, serverName: 'Fixture MCP', toolName: 'fixture_read', label: 'Read fixture' }, { agent: { id: AGENT, name: 'A' } })
    expect(named.data.label).toBe('Fixture MCP: Read fixture')
  })
  it('an MCP server as a whole is an agent step that names the server', () => {
    const n = createNode({ kind: 'mcp-server', serverId: FIXTURE_SERVER, serverName: 'Fixture MCP' })
    expect(n).toMatchObject({ type: 'agent.run', data: { notes: 'Use an agent that has the "Fixture MCP" MCP server attached.' } })
  })
})

describe('connectOps', () => {
  const added = (type, id) => ({ id, type, position: { x: 900, y: 0 }, data: {} })

  it('connects from an output and keeps its handle (F13: the quick-add edge had no sourceHandle)', () => {
    const ops = connectOps({ mode: 'from', source: { nodeId: 'check', handle: 'false' } }, added('logic.delay', 'wait'), edges)
    expect(ops[1]).toEqual({ op: 'add_edge', edge: { id: 'e_check_false_wait', source: 'check', target: 'wait', sourceHandle: 'false' } })
    const { state: next } = applyWorkflowOps(state(), ops)
    expect(next.edges.at(-1)).toMatchObject({ source: 'check', target: 'wait', sourceHandle: 'false' })
  })

  it('gives every new connection an id of its own, never one already taken', () => {
    const taken = [...edges, { id: 'e_log_wait', source: 'x', target: 'y' }]
    const ops = connectOps({ mode: 'from', source: { nodeId: 'log', handle: null } }, added('logic.delay', 'wait'), taken)
    expect(ops[1].edge.id).toBe('e_log_wait_2')
  })

  it('inserts a step into a connection: the old one goes, two new ones keep its handles', () => {
    const ops = connectOps({ mode: 'insert', edgeId: 'e_check_true_log' }, added('logic.delay', 'wait'), edges)
    expect(ops.map((o) => o.op)).toEqual(['remove_edge', 'add_node', 'add_edge', 'add_edge'])
    const { state: next } = applyWorkflowOps(state(), ops)
    expect(next.edges.find((e) => e.id === 'e_check_true_log')).toBeUndefined()
    expect(next.edges).toContainEqual({ id: 'e_check_true_wait', source: 'check', target: 'wait', sourceHandle: 'true' })
    expect(next.edges).toContainEqual({ id: 'e_wait_log', source: 'wait', target: 'log' })
  })

  it('a condition inserted into a connection leaves on its true output', () => {
    const ops = connectOps({ mode: 'insert', edgeId: 'e_start_check' }, added('logic.condition', 'gate'), edges)
    expect(ops.at(-1).edge).toMatchObject({ source: 'gate', target: 'check', sourceHandle: 'true' })
  })

  it('connects from a router route and keeps its id; a router inserted into a connection leaves on its first route', () => {
    const from = connectOps({ mode: 'from', source: { nodeId: 'r', handle: 'route_2' } }, added('logic.delay', 'wait'), [])
    expect(from[1].edge).toMatchObject({ source: 'r', target: 'wait', sourceHandle: 'route_2' })
    const router = { id: 'pick', type: 'logic.router', position: { x: 0, y: 0 }, data: { routes: [{ id: 'route_9', label: 'EU' }], fallback: true } }
    const ops = connectOps({ mode: 'insert', edgeId: 'e_start_check' }, router, edges)
    expect(ops.at(-1).edge).toMatchObject({ source: 'pick', target: 'check', sourceHandle: 'route_9' })
  })

  it('connects backwards into an input', () => {
    const ops = connectOps({ mode: 'into', target: { nodeId: 'log', handle: null } }, added('action.http', 'fetch'), edges)
    expect(ops[1].edge).toEqual({ id: 'e_fetch_log', source: 'fetch', target: 'log' })
  })

  it('refuses a trigger as a target, and a connection that is gone', () => {
    expect(() => connectOps({ mode: 'from', source: { nodeId: 'log' } }, added('trigger.webhook', 'hook'), edges)).toThrow(/trigger/)
    expect(() => connectOps({ mode: 'insert', edgeId: 'nope' }, added('logic.delay', 'wait'), edges)).toThrow(/gone/)
  })

  it("never joins a step to an AI Agent's port or an attached node's handle (ADM-1471)", () => {
    expect(() => connectOps({ mode: 'from', source: { nodeId: 'tool', handle: 'attach' } }, added('agent.run', 'next'), edges)).toThrow(/Connect the step to the AI Agent/)
    expect(() => connectOps({ mode: 'into', target: { nodeId: 'agent', handle: 'ai_tool' } }, added('action.http', 'fetch'), edges)).toThrow(/never run on their own/)
    const plugged = [{ id: 'p', source: 'tool', target: 'agent', sourceHandle: 'attach', targetHandle: 'ai_tool' }]
    expect(() => connectOps({ mode: 'insert', edgeId: 'p' }, added('logic.delay', 'wait'), plugged)).toThrow(/Model, Memory, Tool and Skill/)
  })

  it('a free step is only added', () => {
    expect(connectOps({ mode: 'free' }, added('logic.delay', 'wait'), edges)).toHaveLength(1)
  })
})

describe('placeFor', () => {
  it('puts a step after its source, below it for the false branch, and never on top of another step', () => {
    const after = placeFor({ mode: 'from', source: { nodeId: 'start', handle: null } }, nodes, edges)
    expect(after.x).toBeGreaterThan(0)
    const p = placeFor({ mode: 'from', source: { nodeId: 'check', handle: 'false' } }, nodes, edges)
    expect(p.y).toBeGreaterThan(0)
    const atDrop = placeFor({ mode: 'free', position: { x: 2000, y: 2000 } }, nodes, edges)
    expect(atDrop).toEqual({ x: 2000, y: 2000 })
  })
})

describe('recent items', () => {
  function memory() { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) } }
  it('keeps the latest first, without repeats', () => {
    const s = memory()
    for (let i = 0; i < RECENT_SIZE + 2; i++) pushRecent(`node:${i}`, s)
    pushRecent('node:3', s)
    const list = loadRecent(s)
    expect(list[0]).toBe('node:3')
    expect(list).toHaveLength(RECENT_SIZE)
    expect(new Set(list).size).toBe(list.length)
  })
  it('reads nothing from broken storage', () => {
    expect(loadRecent({ getItem: () => '{bad' })).toEqual([])
    expect(loadRecent({ getItem: () => { throw new Error('blocked') } })).toEqual([])
  })
})
