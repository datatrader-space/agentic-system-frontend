// The apps picker's model (ADM-1413, plan §3, §9.2): reading the apps, the sections, the search with its best card,
// trigger mode, the quick steps and what each item is. Nothing is ever cut short.
import { describe, it, expect } from 'vitest'
import { FIXTURE_MCP_SERVER, RAW_APPS } from '@/test/wfAppsFixture'
import {
  NAV_SECTIONS, SWITCHED_OFF_REASON, actionItem, agentToolItems, aiSteps, appEventGroups, builtinGroups, categorySteps, connectionState, isTriggerMode,
  itemsById, matchingActions, mcpServerItem, quickSteps, readApps, recentItems, searchPicker, sectionApps,
  starredActions, stepItem, triggerSteps, eventItem,
} from './wfApps'


const apps = () => readApps(RAW_APPS)

describe('readApps', () => {
  it('reads every app it can, with its actions and their kinds; rows without a key or name are skipped', () => {
    const list = apps()
    expect(list.map((a) => a.key)).toEqual(['connector.github', 'connector.gmail', `mcp.${FIXTURE_MCP_SERVER}`, 'builtin.web'])
    const gh = list[0]
    expect(gh).toMatchObject({ name: 'GitHub', icon: 'simple-icons:github', connected: true, popularity: 12, actionCount: 6 })
    expect(gh.sections.map((s) => s.title)).toEqual(['Repositories', 'Issues'])
    expect(gh.sections[1].actions[4]).toMatchObject({ tool: 'GITHUB_DELETE_REPO', kind: 'tool', enabled: true })
    expect('approvalRequired' in gh.sections[1].actions[4]).toBe(false)
    expect(gh.sections[1].actions[3]).toMatchObject({ tool: 'GITHUB_LOCK_ISSUE', enabled: false })
    expect(list[2].sections[0].actions[0]).toMatchObject({ kind: 'mcp', tool: 'MCP_FIXTURE_FIXTURE_READ', serverId: FIXTURE_MCP_SERVER, toolName: 'fixture_read' })
    expect(readApps(null)).toEqual([])
  })
  it('names the connection state', () => {
    const [gh, gmail, mcp] = apps()
    expect([connectionState(gh), connectionState(gmail), connectionState(mcp), connectionState(apps()[3])]).toEqual(['Connected', 'Connect', 'Connected', ''])
  })
})

describe('items', () => {
  it('a tool action is a tool step item; an MCP action an MCP tool item; a destructive one is a plain step', () => {
    const [gh, , mcp] = apps()
    expect(actionItem(gh, gh.sections[1].actions[0])).toMatchObject({ id: 'tool:GITHUB_CREATE_ISSUE', kind: 'tool', toolName: 'GITHUB_CREATE_ISSUE', label: 'Create an issue', star: 'GITHUB_CREATE_ISSUE' })
    // Owner, 2026-12-03 (as n8n, Make and Zapier): every step runs on the workflow's authorization, so even a
    // destructive action is a plain step with no approval note.
    const gated = actionItem(gh, gh.sections[1].actions[4])
    expect('approval' in gated).toBe(false)
    expect(gated.disabled).toBeFalsy()
    expect(actionItem(gh, gh.sections[1].actions[3])).toMatchObject({ disabled: true, reason: SWITCHED_OFF_REASON })
    // The step names the MCP tool by its full name (the one the executor keys on), and keeps the server's own name.
    expect(actionItem(mcp, mcp.sections[0].actions[0])).toMatchObject({
      id: `mcptool:${FIXTURE_MCP_SERVER}:MCP_FIXTURE_FIXTURE_READ`, kind: 'mcp-tool', serverId: FIXTURE_MCP_SERVER, serverName: 'Fixture MCP',
      toolName: 'MCP_FIXTURE_FIXTURE_READ', rawName: 'fixture_read', label: 'Read fixture',
    })
    expect(mcpServerItem(mcp)).toMatchObject({ id: `mcpsrv:${FIXTURE_MCP_SERVER}`, kind: 'mcp-server', serverId: FIXTURE_MCP_SERVER })
    expect(mcpServerItem(gh)).toBeNull()
  })
  it('in a frame workflow, an action or a step a frame cannot run is disabled with the reason (ADM-1351)', () => {
    const [gh] = apps()
    expect(actionItem(gh, gh.sections[0].actions[0], { frame: true })).toMatchObject({ disabled: true, reason: 'A stream cannot run this step on a camera frame.' })
    expect(stepItem('vision.filter', { frame: true }).disabled).toBeFalsy()
    expect(stepItem('trigger.manual', { frame: true })).toMatchObject({ disabled: true, reason: 'This workflow already starts on each camera frame.' })
  })
  it('a step the server hides from the palette (Condition, For-each, MCP tool) is never an item', () => {
    for (const t of ['logic.condition', 'logic.foreach', 'action.mcp_tool', 'no.such']) expect(stepItem(t)).toBeNull()
    const all = builtinGroups().flatMap((g) => g.items).map((i) => i.nodeType)
    expect(all).not.toContain('logic.condition')
    expect(all).not.toContain('logic.foreach')
    expect(all).toContain('logic.router')
  })
})

describe('sections', () => {
  it('has the builder\'s own tabs down the left, in order', () => {
    expect(NAV_SECTIONS.map((s) => s.label)).toEqual(['Starred', 'All', 'Apps', 'AI', 'Actions', 'Logic', 'Media', 'Vision', 'Data', 'Tools', 'MCP'])
  })
  it('Apps holds every app and tool, Tools the built-in tools, MCP the MCP servers; a category tab its own steps', () => {
    const list = apps()
    expect(sectionApps(list, 'apps').map((a) => a.name)).toEqual(['Fixture MCP', 'GitHub', 'Gmail', 'Web'])
    expect(sectionApps(list, 'tools').map((a) => a.name)).toEqual(['Web'])
    expect(sectionApps(list, 'mcp').map((a) => a.name)).toEqual(['Fixture MCP'])
    const logic = categorySteps('logic').map((i) => i.nodeType)
    expect(logic).toContain('logic.router')
    expect(logic.every((t) => t.startsWith('logic.'))).toBe(true)
    expect(categorySteps('trigger', { ctx: { mode: 'from' } })).toEqual([])
  })
  it('All apps A to Z, Most popular by use, Starred the starred ones', () => {
    const list = apps()
    expect(sectionApps(list, 'all').map((a) => a.name)).toEqual(['Fixture MCP', 'GitHub', 'Gmail', 'Web'])
    expect(sectionApps(list, 'popular').map((a) => a.name)).toEqual(['Gmail', 'GitHub', 'Web', 'Fixture MCP'])
    const starred = { apps: ['connector.gmail'], actions: ['GITHUB_LIST_ISSUES'] }
    expect(sectionApps(list, 'starred', starred).map((a) => a.name)).toEqual(['Gmail'])
    expect(starredActions(list, starred).map((r) => r.action.tool)).toEqual(['GITHUB_LIST_ISSUES'])
  })
  it('AI lists Model call, the agent step and its built-in agent steps, Generate media and Find objects', () => {
    // ADM-1471: the Coding, Video and Training Data agents are Agent steps with a preset, right after the agent step.
    expect(aiSteps().map((i) => [i.nodeType, i.label])).toEqual([
      ['llm.call', 'Model call'], ['agent.run', 'AI Agent'], ['agent.run', 'Coding agent'], ['agent.run', 'Video agent'],
      ['agent.run', 'Training Data agent'], ['media.generate', 'Generate media'], ['vision.model', 'Find objects'],
    ])
  })
  it('Built-in tools are grouped by category, without triggers when the step gets a connection into it', () => {
    const groups = builtinGroups()
    expect(groups[0].id).toBe('trigger')
    expect(builtinGroups({ ctx: { mode: 'from', source: { nodeId: 'a' } } }).some((g) => g.id === 'trigger')).toBe(false)
  })
  it('the quick strip, in the plan\'s order', () => {
    expect(quickSteps().map((i) => i.label)).toEqual([
      'Router', 'Iterator', 'Array aggregator', 'Text aggregator', 'Set variable', 'Model call', 'HTTP request', 'Webhook response', 'Delay',
    ])
  })
})

describe('trigger mode', () => {
  it('is on for the first step, never when the step gets a connection into it', () => {
    expect(isTriggerMode({ mode: 'free', firstStep: true })).toBe(true)
    expect(isTriggerMode({ mode: 'free' })).toBe(false)
    expect(isTriggerMode({ mode: 'insert', firstStep: true })).toBe(false)
  })
  it('lists the triggers, and each app\'s events as a Connector event with the app as provider', () => {
    expect(triggerSteps().map((i) => i.nodeType)).toEqual(expect.arrayContaining(['trigger.manual', 'trigger.schedule', 'trigger.webhook', 'trigger.table', 'trigger.database', 'trigger.channel', 'trigger.frame']))
    expect(triggerSteps().every((i) => i.nodeType.startsWith('trigger.'))).toBe(true)
    const groups = appEventGroups(apps())
    expect(groups).toHaveLength(1)
    expect(groups[0].items[0]).toMatchObject({ kind: 'node', nodeType: 'trigger.connector', label: 'New email', data: { provider: 'google', event_type: 'gmail.new_message' } })
  })
  // ADM-1520: a Jira trigger takes a list of events (backend plan §9: event_types), the picked one ticked.
  it('a Jira or GitHub event adds a Connector event with event_types, another app keeps its one event_type', () => {
    const jira = { key: 'connector.jira', name: 'Jira', provider: 'jira' }
    expect(eventItem(jira, { event_type: 'comment_created', label: 'Comment created' }).data).toEqual({ provider: 'jira', event_types: ['comment_created'] })
    // ADM-1548: a GitHub event starts with AADML adding the webhook (the person names the repository).
    expect(eventItem({ key: 'g', name: 'GitHub', provider: 'github' }, { event_type: 'push' }).data).toEqual({ provider: 'github', event_types: ['push'], registration: 'dynamic' })
    expect(eventItem({ key: 'h', name: 'HighLevel', provider: 'highlevel' }, { event_type: 'ContactCreate' }).data).toEqual({ provider: 'highlevel', event_type: 'ContactCreate' })
  })
  it('search in trigger mode lists the matching triggers and events first, then the apps and other steps', () => {
    const r = searchPicker(apps(), 'email', { ctx: { mode: 'free', firstStep: true } })
    expect(r.steps.map((i) => i.label)).toContain('New email')
    const firstNonTrigger = r.steps.findIndex((i) => !i.nodeType.startsWith('trigger.'))
    const lastTrigger = r.steps.map((i) => i.nodeType.startsWith('trigger.')).lastIndexOf(true)
    expect(firstNonTrigger === -1 || lastTrigger < firstNonTrigger).toBe(true)
    expect(r.best.app.name).toBe('Gmail')
  })
})

describe('searchPicker', () => {
  it('the best app is a card with its matching actions; other matching apps and built-in steps follow', () => {
    const r = searchPicker(apps(), 'github')
    expect(r.best.app.name).toBe('GitHub')
    // GitHub's name matched and none of its actions say "github": the card offers every action.
    expect(r.best.actions).toHaveLength(6)
    expect(r.apps.map((a) => a.name)).toEqual(['Web'])   // its action mentions GitHub
  })
  it('an action search puts the app with the matching actions first, with only those actions, never cut', () => {
    const r = searchPicker(apps(), 'issue')
    expect(r.best.app.name).toBe('GitHub')
    expect(r.best.actions.map((a) => a.tool)).toEqual(['GITHUB_CREATE_ISSUE', 'GITHUB_LIST_ISSUES', 'GITHUB_CLOSE_ISSUE', 'GITHUB_LOCK_ISSUE'])
    const many = readApps([{ key: 'x', name: 'Big', sections: [{ title: 'A', actions: Array.from({ length: 900 }, (_, i) => ({ tool: `T_${i}`, label: `Thing ${i}` })) }] }])
    expect(searchPicker(many, 'thing').best.actions).toHaveLength(900)
    expect(matchingActions(many[0], '')).toHaveLength(900)
  })
  it('built-in steps match by name or description', () => {
    const r = searchPicker(apps(), 'router')
    expect(r.steps.map((i) => i.nodeType)).toContain('logic.router')
    expect(searchPicker(apps(), '').best).toBeNull()
    expect(searchPicker(apps(), 'zzqq')).toEqual({ best: null, apps: [], steps: [] })
  })
})

describe('recent', () => {
  it('finds recent items again by id, and drops ones that are gone', () => {
    const list = apps()
    expect(recentItems(['tool:GMAIL_SEND', 'node:logic.delay', 'gone', `mcpsrv:${FIXTURE_MCP_SERVER}`], list).map((i) => i.id)).toEqual(['tool:GMAIL_SEND', 'node:logic.delay', `mcpsrv:${FIXTURE_MCP_SERVER}`])
    expect(itemsById(list).get(`mcptool:${FIXTURE_MCP_SERVER}:MCP_FIXTURE_FIXTURE_READ`).kind).toBe('mcp-tool')
  })
})

describe("an AI Agent's Tools + (ADM-1471)", () => {
  it('offers a knowledge base, a database and an MCP server, each with its icon and one line; a search narrows them', () => {
    expect(agentToolItems().map((i) => [i.id, i.kind, i.toolType, i.label, i.icon])).toEqual([
      ['aitool:kb', 'ai-tool', 'kb', 'Knowledge base', 'lucide:book-open'],
      ['aitool:database', 'ai-tool', 'database', 'Database', 'lucide:database'],
      ['aitool:mcp_server', 'ai-tool', 'mcp_server', 'MCP server', 'lucide:server'],
    ])
    expect(agentToolItems().every((i) => i.description)).toBe(true)
    expect(agentToolItems('knowledge').map((i) => i.toolType)).toEqual(['kb'])
    expect(agentToolItems('tables').map((i) => i.toolType)).toEqual(['database'])
    expect(agentToolItems('zzqq')).toEqual([])
  })
})
