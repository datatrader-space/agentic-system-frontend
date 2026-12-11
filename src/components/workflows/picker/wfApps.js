// The apps picker's model (ADM-1413, plan §3, §9.2). Pure, so the sections, the search and what an item adds are
// tested without a DOM. WfPickerPanel draws what these return; wfPickerItems.js turns a chosen item into the node and
// the connections.
//
// An app comes from GET /api/workflow-apps/ (`readApps`). An ITEM is what the picker can add, in the shape
// wfPickerItems.createNode reads:
//   { id: 'node:<type>',               kind: 'node', nodeType, data? }          a built-in step (data = preset fields)
//   { id: 'tool:<tool>',               kind: 'tool', toolName }                 a connector or service action
//   { id: 'mcptool:<server>:<tool>',   kind: 'mcp-tool', serverId, serverName, toolName }   an MCP server action
//                                      (toolName = the action's full `tool`, MCP_<SLUG>_<RAW>: the name the executor
//                                      keys on; rawName = the server's own `tool_name`)
//   { id: 'mcpsrv:<server>',           kind: 'mcp-server', serverId, serverName }           an MCP server's agent step
//                                      (from an AI Agent's Tools +: the agent's MCP server Tool node, every tool)
//   { id: 'aitool:<tool type>',        kind: 'ai-tool', toolType }                          a knowledge base, a database
//                                      or an MCP server for an AI Agent's Tools + (aiAttach.RESOURCE_TOOLS)
// plus label, description, icon, and `disabled` with the `reason` shown in its place. Nothing here is ever cut short:
// every app, action and step that matches is returned.
import { WF_CATEGORIES, WF_CATEGORY_ORDER, wfCategory, wfDef, wfIcon, wfPaletteItems } from '@/config/wfNodeDefinitions'
import { frameRefusal } from '../wfFrame'
import { appColor, builtinIcon } from './wfAppColors'
import { needsInput } from '../wfPickerItems'
import { PRESET_TYPE, presetPickItems } from '../agentPresets'
import { resourceToolItems } from '../aiAttach'
import { isJira } from '../automius'
import { isGithub } from '../githubTrigger'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

// The left sidebar (owner, 2026-12-02: the builder's own tabs, down the left as the reference picker has them):
// Starred, All, then Apps (every app and tool, A to Z: Slack, Gmail, GitHub, the person's own services, the built-in
// tools and the MCP servers; each says Connected or Connect), AI, Actions, Logic, Media, Vision, Data (built-in steps
// by category), Tools (the built-in tools only) and MCP (the MCP servers only).
export const NAV_SECTIONS = Object.freeze([
  { id: 'starred', label: 'Starred', icon: 'lucide:star' },
  { id: 'all', label: 'All', icon: 'lucide:layout-grid' },
  { id: 'apps', label: 'Apps', icon: 'lucide:plug' },
  { id: 'ai', label: 'AI', icon: 'lucide:sparkles' },
  { id: 'action', label: 'Actions', icon: 'lucide:wrench', category: 'action' },
  { id: 'logic', label: 'Logic', icon: 'lucide:split', category: 'logic' },
  { id: 'media', label: 'Media', icon: 'lucide:film', category: 'media' },
  { id: 'vision', label: 'Vision', icon: 'lucide:eye', category: 'vision' },
  { id: 'data', label: 'Data', icon: 'lucide:database', category: 'data' },
  { id: 'tools', label: 'Tools', icon: 'lucide:hammer' },
  { id: 'mcp', label: 'MCP', icon: 'lucide:server' },
])

// The right strip (plan §3.1), in this order. A type the server does not offer is left out.
export const QUICK_STEP_TYPES = Object.freeze([
  'logic.router', 'logic.iterator', 'logic.array_aggregator', 'logic.text_aggregator', 'data.set_variable',
  'llm.call', 'action.http', 'action.webhook_response', 'logic.delay',
])

// The AI section (plan §3.4), enumerated.
export const AI_STEP_TYPES = Object.freeze(['llm.call', 'agent.run', 'media.generate', 'vision.model'])
// The AI tab names its two model steps as the builder does (ADM-1471): Model call (the LLM chain) and AI Agent (the
// registry's label for agent.run). Every other step keeps its registry label.
const AI_LABELS = { 'llm.call': 'Model call' }

// No action asks for approval in a workflow: every step runs on the workflow's own authorization, as in n8n, Make and
// Zapier (owner, 2026-12-03); a person who wants to decide adds an Approval step. So no row carries an approval note.
export const SWITCHED_OFF_REASON = 'Switched off on the Tools page'
export const CARD_ACTIONS = 3

const isTrigger = (type) => String(type || '').startsWith('trigger.')
const str = (v) => (typeof v === 'string' ? v : '')
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })

/** True when the + is the workflow's first step: the picker lists triggers (plan §3.5). */
export function isTriggerMode(ctx) { return !!ctx?.firstStep && !needsInput(ctx) }

/** The apps from the server, in the shape the picker reads. Rows it cannot read (no key or name) are skipped. */
export function readApps(list) {
  return (Array.isArray(list) ? list : []).filter((a) => a && str(a.key) && str(a.name)).map((a) => {
    const sections = (Array.isArray(a.sections) ? a.sections : []).map((s) => ({
      title: str(s?.title),
      actions: (Array.isArray(s?.actions) ? s.actions : []).filter((x) => x && (str(x.tool) || str(x.tool_name))).map((x) => ({
        tool: str(x.tool),
        label: str(x.label) || str(x.tool) || str(x.tool_name),
        description: str(x.description),
        // Switched off for the person on the Tools page (plan §9.2): listed, never added.
        enabled: x.enabled !== false,
        kind: x.kind === 'mcp' ? 'mcp' : 'tool',
        serverId: x.server_id ?? null,
        toolName: str(x.tool_name),
      })),
    })).filter((s) => s.actions.length)
    const app = {
      key: a.key,
      name: a.name,
      kind: a.kind || 'service',
      icon: str(a.icon) || 'lucide:box',
      logoUrl: str(a.logo_url) || null,
      connected: typeof a.connected === 'boolean' ? a.connected : null,
      connect: a.connect && typeof a.connect === 'object' ? a.connect : null,
      category: str(a.category),
      popularity: Number.isFinite(Number(a.popularity)) ? Number(a.popularity) : 0,
      events: (Array.isArray(a.events) ? a.events : []).filter((e) => e && str(e.event_type)),
      provider: str(a.provider),
      sections,
      actionCount: sections.reduce((n, s) => n + s.actions.length, 0),
    }
    // Its badge colour (wfAppColors.js): the brand's, the tool's, or a steady one from its name; a built-in app's mark
    // is the bundled one, so it draws without a fetch.
    app.color = appColor(app)
    app.icon = builtinIcon(app) || app.icon
    return app
  })
}

/** Every action of an app, in its sections' order. */
export function appActions(app) { return (app?.sections || []).flatMap((s) => s.actions) }

/** The pick item for an app's action. `frame`: the workflow starts on each camera frame (wfFrame.js). */
export function actionItem(app, action, { frame = false } = {}) {
  const mcp = action.kind === 'mcp'
  const item = mcp
    ? {
        id: `mcptool:${action.serverId}:${action.tool || action.toolName}`, kind: 'mcp-tool', serverId: action.serverId,
        serverName: app.name, toolName: action.tool || action.toolName, rawName: action.toolName,
      }
    : { id: `tool:${action.tool}`, kind: 'tool', toolName: action.tool }
  Object.assign(item, {
    label: action.label, description: action.description, icon: app.icon || wfIcon(mcp ? 'action.mcp_tool' : 'action.tool'),
    color: app.color, appKey: app.key, appName: app.name, star: action.tool || action.toolName,
  })
  const why = !action.enabled ? SWITCHED_OFF_REASON : (frame ? frameRefusal(mcp ? 'action.mcp_tool' : 'action.tool') : '')
  return why ? { ...item, disabled: true, reason: why } : item
}

/** The agent step for a whole MCP server (an agent with the server attached decides which tools to call). */
export function mcpServerItem(app, { frame = false } = {}) {
  const serverId = appActions(app).find((a) => a.kind === 'mcp')?.serverId
  if (app?.kind !== 'mcp' || serverId == null) return null
  const item = {
    id: `mcpsrv:${serverId}`, kind: 'mcp-server', serverId, serverName: app.name, label: `${app.name}: the whole server`,
    description: 'An agent decides which of its tools to call', icon: wfIcon('agent.run'),
  }
  const why = frame ? frameRefusal('agent.run') : ''
  return why ? { ...item, disabled: true, reason: why } : item
}

/** The pick item for a built-in step type, or null when the server does not offer it. */
export function stepItem(type, { frame = false, label = '' } = {}) {
  const def = wfDef(type)
  if (!def || def.paletteHidden) return null
  const item = {
    id: `node:${type}`, kind: 'node', nodeType: type, label: label || def.label, description: def.sub || '',
    icon: wfIcon(type), category: wfCategory(type),
  }
  const why = frame ? frameRefusal(type) : ''
  return why ? { ...item, disabled: true, reason: why } : item
}

/** The pick item for one of an app's events: a Connector event trigger with the app as provider (plan §3.5). */
export function eventItem(app, event) {
  if (!wfDef('trigger.connector')) return null
  const provider = str(event.provider) || app.provider
  return {
    id: `event:${app.key}:${event.event_type}`, kind: 'node', nodeType: 'trigger.connector',
    // A Jira or GitHub trigger takes a LIST of events (ADM-1520, ADM-1548: event_types), the picked one ticked first; a
    // GitHub one starts with AADML adding the webhook (the person names the repository).
    data: isGithub(provider) ? { provider, event_types: [event.event_type], registration: 'dynamic' }
      : isJira(provider) ? { provider, event_types: [event.event_type] } : { provider, event_type: event.event_type },
    label: str(event.label) || event.event_type, description: str(event.description) || `When ${app.name} sends this event`,
    icon: wfIcon('trigger.connector'), appKey: app.key,
  }
}

/** The quick steps of the right strip that the server offers. */
export function quickSteps({ frame = false } = {}) {
  return QUICK_STEP_TYPES.map((t) => stepItem(t, { frame })).filter(Boolean)
}

/** The AI section's steps (plan §3.4). */
export function aiSteps({ frame = false } = {}) {
  const items = AI_STEP_TYPES.map((t) => stepItem(t, { frame, label: AI_LABELS[t] })).filter(Boolean)
  // The built-in agent steps (ADM-1471) come right after the Agent step they are presets of, refused where it is.
  const agent = items.find((i) => i.nodeType === PRESET_TYPE)
  if (!agent) return items
  const presets = presetPickItems().map((p) => (agent.disabled ? { ...p, disabled: true, reason: agent.reason } : p))
  const at = items.indexOf(agent) + 1
  return [...items.slice(0, at), ...presets, ...items.slice(at)]
}

/** Every built-in step the picker may add here, grouped by category: [{ id, label, items }]. */
export function builtinGroups({ ctx = null, frame = false } = {}) {
  const noTriggers = needsInput(ctx)
  const items = wfPaletteItems().filter((p) => !(noTriggers && isTrigger(p.type))).map((p) => stepItem(p.type, { frame })).filter(Boolean)
  return WF_CATEGORY_ORDER.map((id) => ({ id, label: WF_CATEGORIES[id].label, items: items.filter((i) => i.category === id) }))
    .filter((g) => g.items.length)
}

/** One category's built-in steps (the Actions, Logic, Media, Vision and Data tabs). */
export function categorySteps(category, opts = {}) {
  return builtinGroups(opts).find((g) => g.id === category)?.items || []
}

/** The trigger steps, in the registry's order (plan §3.5). */
export function triggerSteps({ frame = false } = {}) {
  return wfPaletteItems().filter((p) => isTrigger(p.type)).map((p) => stepItem(p.type, { frame })).filter(Boolean)
}

/** Apps with events, each with its event items (none until the server sends `events`). */
export function appEventGroups(apps) {
  return apps.filter((a) => a.events.length).sort(byName)
    .map((app) => ({ app, items: app.events.map((e) => eventItem(app, e)).filter(Boolean) }))
    .filter((g) => g.items.length)
}

/** The apps of a nav section: All A to Z, Most popular by use (then A to Z), Starred the starred ones A to Z. */
export function sectionApps(apps, section, starred = { apps: [], actions: [] }) {
  if (section === 'all') return [...apps].sort(byName)
  if (section === 'popular') return [...apps].sort((a, b) => (b.popularity - a.popularity) || byName(a, b))
  if (section === 'apps') return [...apps].sort(byName)
  if (section === 'tools') return apps.filter((a) => a.kind === 'builtin').sort(byName)
  if (section === 'mcp') return apps.filter((a) => a.kind === 'mcp').sort(byName)
  if (section === 'starred') {
    const keys = new Set(starred.apps || [])
    return apps.filter((a) => keys.has(a.key)).sort(byName)
  }
  return []
}

/** The starred actions with their apps: [{ app, action }], A to Z by app then in the app's order. */
export function starredActions(apps, starred = { apps: [], actions: [] }) {
  const tools = new Set(starred.actions || [])
  if (!tools.size) return []
  return [...apps].sort(byName).flatMap((app) => appActions(app).filter((a) => tools.has(a.tool || a.toolName)).map((action) => ({ app, action })))
}

// ── search ──
const wordsOf = (q) => String(q || '').toLowerCase().split(/\s+/).filter(Boolean)
const hit = (text, words) => { const t = text.toLowerCase(); return words.every((w) => t.includes(w)) }
const actionText = (a) => `${a.label} ${a.description} ${a.tool} ${a.toolName}`
const itemText = (i) => `${i.label} ${i.description || ''} ${i.nodeType || ''}`

/** The actions of an app that match `q` (every action when `q` is empty). */
export function matchingActions(app, q) {
  const words = wordsOf(q)
  const all = appActions(app)
  return words.length ? all.filter((a) => hit(actionText(a), words)) : all
}

/**
 * Search apps, their actions and the built-in steps (plan §3.2). Returns
 *   { best: { app, actions } | null, apps: [app], steps: [item] }
 * `best` is the best-matching app, with its matching actions (all of them when only its name matched); `apps` are the
 * other matching apps; `steps` the matching built-in steps. In trigger mode, triggers and app events instead.
 */
export function searchPicker(apps, q, { ctx = null, frame = false } = {}) {
  const words = wordsOf(q)
  if (!words.length) return { best: null, apps: [], steps: [] }
  const query = words.join(' ')
  // The first step: the matching triggers and app events lead, then every matching app and step (a workflow may also
  // start with a step and get its trigger later).
  const events = needsInput(ctx) ? [] : appEventGroups(apps).flatMap((g) => g.items.filter((i) => hit(`${itemText(i)} ${g.app.name}`, words)))
  const ranked = []
  for (const app of apps) {
    const name = app.name.toLowerCase()
    const nameHit = hit(`${app.name} ${app.category}`, words)
    const actions = matchingActions(app, query)
    if (!nameHit && !actions.length) continue
    let score = actions.length
    if (name === query) score += 100000
    else if (name.startsWith(query)) score += 50000
    else if (hit(app.name, words)) score += 20000
    else if (nameHit) score += 10000
    ranked.push({ app, score, actions: actions.length ? actions : appActions(app) })
  }
  ranked.sort((a, b) => (b.score - a.score) || byName(a.app, b.app))
  const [first, ...rest] = ranked
  const found = builtinGroups({ ctx, frame }).flatMap((g) => g.items).filter((i) => hit(itemText(i), words))
  const steps = isTriggerMode(ctx)
    ? [...found.filter((i) => isTrigger(i.nodeType)), ...events, ...found.filter((i) => !isTrigger(i.nodeType))]
    : [...found, ...events]
  return {
    best: first ? { app: first.app, actions: first.actions } : null,
    apps: rest.map((r) => r.app),
    steps,
  }
}

/** What an AI Agent's Tools + offers besides apps (ADM-1471): a knowledge base, a database, an MCP server; those matching `q`. */
export function agentToolItems(q = '') {
  const words = wordsOf(q)
  const all = resourceToolItems()
  return words.length ? all.filter((i) => hit(itemText(i), words)) : all
}

/** Every item the picker can add, by id (for Recent). */
export function itemsById(apps, { ctx = null, frame = false } = {}) {
  const out = new Map()
  for (const g of builtinGroups({ ctx, frame })) for (const i of g.items) out.set(i.id, i)
  for (const app of apps) {
    for (const a of appActions(app)) { const i = actionItem(app, a, { frame }); out.set(i.id, i) }
    const srv = mcpServerItem(app, { frame })
    if (srv) out.set(srv.id, srv)
  }
  return out
}

/** The recent items (ids from loadRecent) that still exist and fit here, newest first. */
export function recentItems(ids, apps, opts = {}) {
  const all = itemsById(apps, opts)
  return (ids || []).map((id) => all.get(id)).filter(Boolean)
}

/** The app's connection words: "Connected", "Connect" (it can be connected) or '' (nothing to connect). */
export function connectionState(app) {
  if (app?.connected === true) return 'Connected'
  if (app?.connected === false) return 'Connect'
  return ''
}
