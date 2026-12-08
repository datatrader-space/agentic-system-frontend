// useWorkflowCatalog (ADM-1333, F11): the whole list, a clear error per source, and a retry after an error.
import { describe, it, expect, vi } from 'vitest'

vi.mock('@/services/api', () => ({ default: {} }))
import { useWorkflowCatalog } from './useWorkflowCatalog'

const tools = (n) => Array.from({ length: n }, (_, i) => ({ name: `TOOL_${i}`, category: i % 2 ? 'web' : 'data' }))
const MCP = { enabled: true, servers: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Docs', tools: [{ name: 'search' }] }] }

const APPS = { apps: [{ key: 'connector.github', name: 'GitHub', kind: 'connector', sections: [] }], starred: { apps: ['connector.github'], actions: [] } }

function makeApi({ toolsResult, mcpResult, appsResult } = {}) {
  return {
    getTools: vi.fn(toolsResult || (() => Promise.resolve({ data: { tools: tools(180), total_count: 180 } }))),
    getWorkflowMcpCatalog: vi.fn(mcpResult || (() => Promise.resolve({ data: MCP }))),
    getWorkflowApps: vi.fn(appsResult || (() => Promise.resolve({ data: APPS }))),
    starWorkflowApp: vi.fn((app, tool) => Promise.resolve({ data: { apps: ['connector.github'], actions: tool ? [tool] : [] } })),
    unstarWorkflowApp: vi.fn(() => Promise.resolve({ data: { starred: { apps: [], actions: [] } } })),
  }
}

describe('useWorkflowCatalog', () => {
  it('keeps every tool (no cut at 50) and the MCP servers', async () => {
    const api = makeApi()
    const c = useWorkflowCatalog({ api })
    expect(await c.load()).toBe(true)
    expect(c.tools.value).toHaveLength(180)
    expect(c.toolNames.value[179]).toBe('TOOL_179')
    expect(c.mcp.value).toEqual(MCP)
    expect(c.apps.value).toEqual(APPS.apps)
    expect(c.starred.value).toEqual({ apps: ['connector.github'], actions: [] })
    expect(c.loaded.value).toBe(true)
    expect(c.error.value).toBe('')
  })

  it('loads once: a second load() asks nothing', async () => {
    const api = makeApi()
    const c = useWorkflowCatalog({ api })
    await c.load()
    await c.load()
    expect(api.getTools).toHaveBeenCalledTimes(1)
    expect(api.getWorkflowMcpCatalog).toHaveBeenCalledTimes(1)
  })

  it('two loads at once share one request', async () => {
    const api = makeApi()
    const c = useWorkflowCatalog({ api })
    await Promise.all([c.load(), c.load()])
    expect(api.getTools).toHaveBeenCalledTimes(1)
  })

  it('a failed source is an error, not an empty "loaded" catalog, and the next load retries only it', async () => {
    const api = makeApi({ toolsResult: () => Promise.reject({ response: { status: 500, data: { error: 'Failed to list tools' } } }) })
    const c = useWorkflowCatalog({ api })
    expect(await c.load()).toBe(false)
    expect(c.loaded.value).toBe(false)
    expect(c.toolsError.value).toBe('Could not load the tools (Failed to list tools).')
    expect(c.mcp.value.servers).toHaveLength(1)        // the MCP list still loaded
    api.getTools.mockImplementation(() => Promise.resolve({ data: { tools: tools(3), total_count: 3 } }))
    expect(await c.load()).toBe(true)
    expect(c.toolsError.value).toBe('')
    expect(api.getWorkflowMcpCatalog).toHaveBeenCalledTimes(1)
    expect(api.getTools).toHaveBeenCalledTimes(2)
  })

  it('a list shorter than its total is reported as incomplete, not shown as whole', async () => {
    const api = makeApi({ toolsResult: () => Promise.resolve({ data: { tools: tools(50), total_count: 812 } }) })
    const c = useWorkflowCatalog({ api })
    await c.load()
    expect(c.toolsError.value).toBe('The tool list came back incomplete (50 of 812). Try again.')
    expect(c.tools.value).toEqual([])
  })

  it('an answer it cannot read is an error with a reason', async () => {
    const api = makeApi({ mcpResult: () => Promise.resolve({ data: { enabled: true } }), toolsResult: () => Promise.resolve({ data: {} }) })
    const c = useWorkflowCatalog({ api })
    await c.load()
    expect(c.toolsError.value).toMatch(/Could not read the tool list/)
    expect(c.mcpError.value).toMatch(/Could not read the MCP server list/)
  })

  it('reload() reads every list again', async () => {
    const api = makeApi()
    const c = useWorkflowCatalog({ api })
    await c.load()
    await c.reload()
    expect(api.getTools).toHaveBeenCalledTimes(2)
    expect(api.getWorkflowMcpCatalog).toHaveBeenCalledTimes(2)
    expect(api.getWorkflowApps).toHaveBeenCalledTimes(2)
  })

  it('a failed app list says why, keeps the tools, and the next load asks only for the apps (ADM-1413)', async () => {
    const api = makeApi({ appsResult: () => Promise.reject({ response: { status: 503 } }) })
    const c = useWorkflowCatalog({ api })
    expect(await c.load()).toBe(false)
    expect(c.appsError.value).toBe('Could not load the apps (error 503).')
    expect(c.error.value).toContain('Could not load the apps (error 503).')
    expect(c.tools.value).toHaveLength(180)
    api.getWorkflowApps.mockImplementation(() => Promise.resolve({ data: APPS }))
    expect(await c.load()).toBe(true)
    expect(api.getTools).toHaveBeenCalledTimes(1)
    expect(api.getWorkflowApps).toHaveBeenCalledTimes(2)
    const bad = makeApi({ appsResult: () => Promise.resolve({ data: { apps: 'x' } }) })
    const c2 = useWorkflowCatalog({ api: bad })
    await c2.load()
    expect(c2.appsError.value).toMatch(/Could not read the app list/)
  })

  it('stars and unstars an app or an action through the server, and puts a refused star back', async () => {
    const api = makeApi()
    const c = useWorkflowCatalog({ api })
    await c.load()
    await c.setStar('connector.github', 'GITHUB_CREATE_ISSUE', true)
    expect(api.starWorkflowApp).toHaveBeenCalledWith('connector.github', 'GITHUB_CREATE_ISSUE')
    expect(c.starred.value.actions).toEqual(['GITHUB_CREATE_ISSUE'])
    await c.setStar('connector.github', '', false)
    expect(api.unstarWorkflowApp).toHaveBeenCalledWith('connector.github', '')
    expect(c.starred.value).toEqual({ apps: [], actions: [] })
    api.starWorkflowApp.mockImplementation(() => Promise.reject({ response: { status: 400, data: { detail: 'Unknown app.' } } }))
    await expect(c.setStar('connector.nope', '', true)).rejects.toThrow('Unknown app.')
    expect(c.starred.value).toEqual({ apps: [], actions: [] })
  })
})
