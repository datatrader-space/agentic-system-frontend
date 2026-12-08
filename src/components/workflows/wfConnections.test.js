// @vitest-environment jsdom
// Each app step's connection (ADM-1471 C): the step's ref, the statuses read per workflow, the check before a run or a
// publish, a refusal that still holds, and Connect (the app's own sign-in in a popup, then every status read again).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick } from 'vue'

const api = vi.hoisted(() => ({
  getWorkflowConnections: vi.fn(),
  startOAuth: vi.fn(),
  getOAuthStatus: vi.fn(),
  mcpOauthInitiate: vi.fn(),
  mcpOauthStatus: vi.fn(),
}))
vi.mock('@/services/api', () => ({ default: api, clearApiCache: () => {} }))
const runOAuthPopup = vi.hoisted(() => vi.fn())
vi.mock('@/composables/useOAuthPopup', () => ({ runOAuthPopup }))

const C = await import('./wfConnections')
// The workflows, the Jira service and the Shop MCP server are named by their UUIDs (ADM-1452).
const GRAPH = '00000000-0000-4000-8000-000000000042'
const OTHER_GRAPH = '00000000-0000-4000-8000-000000000043'
const JIRA_SERVICE = '00000000-0000-4000-8000-000000000007'
const SHOP_SERVER = '00000000-0000-4000-8000-000000000005'
const KB = '00000000-0000-4000-8000-000000000001'

const JIRA = { key: `remote.${JIRA_SERVICE}`, name: 'Jira', kind: 'service' }
const notConnected = { app: JIRA, state: 'not_connected', connected: false, account: null, connect: { service_id: JIRA_SERVICE, auth: 'oauth' }, message: 'Jira is not connected. Connect it to use it in this workflow.' }
const connected = { app: JIRA, state: 'connected', connected: true, account: 'Sajid', connect: { service_id: JIRA_SERVICE, auth: 'oauth' }, message: 'Jira: connected as Sajid.' }
const none = { app: { key: 'builtin.text', name: 'Text', kind: 'builtin' }, state: 'none', connected: null, connect: null, message: '' }
let server

beforeEach(() => {
  server = { JIRA_GET_ISSUE: notConnected, TEXT_COUNT: none, [`mcp.${SHOP_SERVER}`]: { ...notConnected, app: { key: `mcp.${SHOP_SERVER}`, name: 'Shop', kind: 'mcp' }, state: 'reconnect', message: 'Reconnect Shop: its sign-in expired or was revoked, so its steps cannot run.' } }
  api.getWorkflowConnections.mockImplementation(async (graph, refs) => ({ data: { refs: Object.fromEntries(refs.filter((r) => server[r]).map((r) => [r, server[r]])) } }))
  runOAuthPopup.mockImplementation(async (getUrl, opts) => {
    await getUrl()
    return (await opts.verify()) ? { ok: true } : { ok: false, status: 'cancelled' }
  })
  api.startOAuth.mockResolvedValue({ data: { redirect_url: 'https://jira.example.test/authorize' } })
  api.getOAuthStatus.mockResolvedValue({ data: { connected: true } })
  C.setConnectionsGraph(GRAPH)
})
afterEach(() => { C.resetConnectionStatuses(); vi.clearAllMocks() })

const tool = (id, t, extra = {}) => ({ id, type: 'action.tool', data: { tool: t, label: id, ...extra } })
const mcp = (id, server_id) => ({ id, type: 'action.mcp_tool', data: { server_id, tool_name: 'list_orders', label: id } })

describe('the step ref', () => {
  it('a Tool step is its tool in upper case, an MCP step is mcp.<server>, any other step has none', () => {
    expect(C.stepConnectionRef('action.tool', { tool: 'jira_get_issue' })).toBe('JIRA_GET_ISSUE')
    expect(C.stepConnectionRef('action.mcp_tool', { server_id: SHOP_SERVER, tool_name: 'x' })).toBe(`mcp.${SHOP_SERVER}`)
    expect(C.stepConnectionRef('action.mcp_tool', { tool_name: 'x' })).toBe(null)
    expect(C.stepConnectionRef('action.tool', { tool: '' })).toBe(null)
    expect(C.stepConnectionRef('llm.call', { tool: 'X' })).toBe(null)
  })
})

describe('reading the statuses', () => {
  it('reads each ref once for the workflow, again only when forced, and forgets them for another workflow', async () => {
    await C.loadConnections(['JIRA_GET_ISSUE', 'TEXT_COUNT', 'JIRA_GET_ISSUE'])
    expect(api.getWorkflowConnections).toHaveBeenCalledWith(GRAPH, ['JIRA_GET_ISSUE', 'TEXT_COUNT'])
    expect(C.connectionOf('JIRA_GET_ISSUE').state).toBe('not_connected')
    expect(C.needsConnect(C.connectionOf('JIRA_GET_ISSUE'))).toBe(true)
    expect(C.needsConnect(C.connectionOf('TEXT_COUNT'))).toBe(false)
    await C.loadConnections(['JIRA_GET_ISSUE'])
    expect(api.getWorkflowConnections).toHaveBeenCalledTimes(1)
    server.JIRA_GET_ISSUE = connected
    await C.refreshConnections()
    expect(C.connectionOf('JIRA_GET_ISSUE').account).toBe('Sajid')
    C.setConnectionsGraph(OTHER_GRAPH)
    expect(C.connectionOf('JIRA_GET_ISSUE')).toBe(null)
  })

  it('a failed read is said and leaves the ref unread; with no workflow nothing is asked', async () => {
    api.getWorkflowConnections.mockRejectedValueOnce(Object.assign(new Error('x'), { response: { status: 500 } }))
    await C.loadConnections(['JIRA_GET_ISSUE'])
    expect(C.connectionOf('JIRA_GET_ISSUE')).toBe(null)
    expect(C.connectionsError()).toMatch(/could not be read/)
    C.resetConnectionStatuses()
    await C.loadConnections(['JIRA_GET_ISSUE'])
    expect(api.getWorkflowConnections).toHaveBeenCalledTimes(1)
  })

  it('useStepConnections reads every app step of the workflow, and a step added later', async () => {
    const nodes = { value: [tool('a', 'JIRA_GET_ISSUE'), { id: 'm', type: 'llm.call', data: {} }] }
    const { ref } = await import('vue')
    const live = ref(nodes.value)
    const scope = effectScope()
    scope.run(() => C.useStepConnections(GRAPH, () => live.value))
    await vi.waitFor(() => expect(C.connectionOf('JIRA_GET_ISSUE')).not.toBe(null))
    live.value = [...live.value, mcp('s', SHOP_SERVER)]
    await nextTick()
    await vi.waitFor(() => expect(C.connectionOf(`mcp.${SHOP_SERVER}`)?.state).toBe('reconnect'))
    scope.stop()
  })
})

describe('before a run or a publish', () => {
  it('names each app step not connected (or to reconnect), in the server refusal shape; a step turned off does not run', async () => {
    const nodes = [tool('j', 'JIRA_GET_ISSUE'), tool('t', 'TEXT_COUNT'), mcp('s', SHOP_SERVER), tool('off', 'JIRA_GET_ISSUE', { disabled: true })]
    const found = await C.precheckConnections({ nodes })
    expect(found.map((e) => [e.node_id, e.code])).toEqual([['j', C.NOT_CONNECTED], ['s', C.RECONNECT]])
    expect(found[0]).toMatchObject({ path: 'nodes.j.data.tool', service_id: JIRA_SERVICE, app: `remote.${JIRA_SERVICE}`, app_name: 'Jira', auth: 'oauth' })
    expect(found[1].path).toBe('nodes.s.data.server_id')
    expect(await C.precheckConnections({ nodes, scope: new Set(['t']) })).toEqual([])
  })

  it('a refusal holds until the app is connected or the step no longer uses it', async () => {
    const e = { node_id: 'j', code: C.NOT_CONNECTED, app: `remote.${JIRA_SERVICE}` }
    const nodes = [tool('j', 'JIRA_GET_ISSUE')]
    expect(C.connectionStillMissing(e, nodes)).toBe(true)           // not read yet: the server's word stands
    await C.loadConnections(['JIRA_GET_ISSUE'])
    expect(C.connectionStillMissing(e, nodes)).toBe(true)
    server.JIRA_GET_ISSUE = connected
    await C.refreshConnections()
    expect(C.connectionStillMissing(e, nodes)).toBe(false)
    expect(C.connectionStillMissing(e, [])).toBe(false)
  })
})

describe('Connect', () => {
  it("starts the app's own service sign-in with its service id, then reads every status again", async () => {
    await C.loadConnections(['JIRA_GET_ISSUE', 'TEXT_COUNT'])
    server.JIRA_GET_ISSUE = connected
    const result = await C.connectFromStatus(C.connectionOf('JIRA_GET_ISSUE'))
    expect(result).toEqual({ ok: true })
    expect(api.startOAuth).toHaveBeenCalledWith(JIRA_SERVICE)
    expect(api.getOAuthStatus).toHaveBeenCalledWith(JIRA_SERVICE)
    expect(api.mcpOauthInitiate).not.toHaveBeenCalled()
    expect(api.getWorkflowConnections).toHaveBeenLastCalledWith(GRAPH, ['JIRA_GET_ISSUE', 'TEXT_COUNT'])
    expect(C.connectionOf('JIRA_GET_ISSUE').state).toBe('connected')
  })

  it('a cancelled sign-in reads nothing again', async () => {
    await C.loadConnections(['JIRA_GET_ISSUE'])
    api.getOAuthStatus.mockResolvedValue({ data: { connected: false } })
    expect(await C.connectFromStatus(C.connectionOf('JIRA_GET_ISSUE'))).toEqual({ ok: false, cancelled: true })
    expect(api.getWorkflowConnections).toHaveBeenCalledTimes(1)
  })
})

describe("an AI Agent's Tool node (ADM-1471 A)", () => {
  const attachedTool = (id, data) => ({ id, type: 'ai.tool', data: { label: id, ...data } })

  it('its ref follows its tool_type; a workflow joined as a tool has no app', () => {
    expect(C.stepConnectionRef('ai.tool', { tool_type: 'action.tool', tool: 'jira_get_issue' })).toBe('JIRA_GET_ISSUE')
    expect(C.stepConnectionRef('ai.tool', { tool: 'JIRA_GET_ISSUE' })).toBe('JIRA_GET_ISSUE')        // absent: an app action
    expect(C.stepConnectionRef('ai.tool', { tool_type: 'action.mcp_tool', server_id: SHOP_SERVER, tool_name: 'x' })).toBe(`mcp.${SHOP_SERVER}`)
    expect(C.stepConnectionRef('ai.tool', { tool_type: 'action.subworkflow', workflow_id: 'w' })).toBeNull()
  })

  it('a whole MCP server is mcp.<server>, a database database.<connection>, a knowledge base has no app', () => {
    expect(C.stepConnectionRef('ai.tool', { tool_type: 'mcp_server', server_id: SHOP_SERVER, tools: 'all' })).toBe(`mcp.${SHOP_SERVER}`)
    expect(C.stepConnectionRef('ai.tool', { tool_type: 'mcp_server', server_id: null, tools: 'all' })).toBeNull()
    expect(C.stepConnectionRef('ai.tool', { tool_type: 'database', connection_id: '0b6f-uuid', tables: [] })).toBe('database.0b6f-uuid')
    expect(C.stepConnectionRef('ai.tool', { tool_type: 'database', connection_id: null })).toBeNull()
    expect(C.stepConnectionRef('ai.tool', { tool_type: 'kb', kb_ids: [KB] })).toBeNull()
  })

  it('a whole MCP server not connected is found at data.server_id; a database is left to the server', async () => {
    server['database.c1'] = { app: { key: 'database.c1', name: 'Orders DB', kind: 'database' }, state: 'not_connected', connected: false, connect: { service: 'database', service_id: null, auth: 'key' }, message: 'Orders DB is not a connection you can use.' }
    const nodes = [attachedTool('srv', { tool_type: 'mcp_server', server_id: SHOP_SERVER, tools: 'all' }),
      attachedTool('db', { tool_type: 'database', connection_id: 'c1', tables: ['users'] })]
    const found = await C.precheckConnections({ nodes })
    expect(found.map((f) => [f.node_id, f.code, f.path, f.app])).toEqual([['srv', C.RECONNECT, 'nodes.srv.data.server_id', `mcp.${SHOP_SERVER}`]])
    expect(C.refOfFinding(found[0], nodes)).toBe(`mcp.${SHOP_SERVER}`)
    expect(C.connectionStillMissing(found[0], nodes)).toBe(true)
    // the database's status is still read, for its settings and card
    await C.loadConnections(['database.c1'])
    expect(C.connectionOf('database.c1').app.kind).toBe('database')
  })

  it('is checked before a run when its agent is in scope, with the path the server names, and holds until connected', async () => {
    const nodes = [attachedTool('jira', { tool_type: 'action.tool', tool: 'JIRA_GET_ISSUE' }),
      attachedTool('shop', { tool_type: 'action.mcp_tool', server_id: SHOP_SERVER, tool_name: 'list_orders' })]
    const agentOf = (id) => ({ jira: 'agent', shop: 'other' })[id]
    const found = await C.precheckConnections({ nodes, scope: new Set(['start', 'agent']), agentOf })
    expect(found.map((f) => [f.node_id, f.code, f.path])).toEqual([['jira', C.NOT_CONNECTED, 'nodes.jira.data.tool']])
    const all = await C.precheckConnections({ nodes })
    expect(all.map((f) => [f.node_id, f.code, f.path])).toEqual([
      ['jira', C.NOT_CONNECTED, 'nodes.jira.data.tool'], ['shop', C.RECONNECT, 'nodes.shop.data.server_id']])
    expect(C.connectionStillMissing(found[0], nodes)).toBe(true)
    server.JIRA_GET_ISSUE = connected
    await C.refreshConnections()
    expect(C.connectionStillMissing(found[0], nodes)).toBe(false)
  })
})
