// An AI Agent step's attached nodes (ADM-1471 part A, agentic-docs/WORKFLOW_AI_STEPS_PLAN.md "2. AI Agent"), n8n
// cluster style. Pure, so the graph rules are tested without a DOM.
//
// THE GRAPH. An attached node is a real node in graph.nodes, of type `ai.model`, `ai.memory`, `ai.tool` or `ai.skill`. It never
// runs: the server leaves it out of the run's order. It is attached by an ordinary edge
//   { id, source: <attached node>, target: <agent.run step>, sourceHandle: 'attach', targetHandle: 'ai_model' | 'ai_memory' | 'ai_tool' | 'ai_skill' }
// The agent card has four ports underneath (WfAiPorts.vue): Model (one node), Memory (one node), Tools (many) and Skills
// (many, ADM-1549). An
// attached card (WfAttachedNode.vue) has one handle, `attach`, on its top. An attachment is never data flow: it is
// left out of what a step reads from the steps before it (wfVarExpr.ancestorIds, stepInput.withInputPrefill) and is
// drawn dashed (WfEdge.vue).
//
// DATA (the server reads exactly these keys):
//   ai.model   { model_id: null | <id or model id> }   empty: a saved agent's own model, else the platform default
//   ai.memory  { mode: 'run' | 'conversation', key: '{{trigger.chat_id}}', turns: 20 }
//   ai.tool    { label, tool_type: 'action.tool' | 'action.mcp_tool' | 'action.subworkflow', tool, server_id, server_name,
//                tool_name, workflow_id, workflow_name, params (fixed values, a Tool step's shape), agent_decides
//                (the inputs the agent fills; ABSENT = every input without a fixed value) }. Its app is called with the
//                person's own connection in the workflow's workspace (part C: WfConnectionStatus, wfConnections.js).
//   ai.tool    a whole resource the agent may use, on the same Tools port (RESOURCE_TOOLS):
//              { tool_type: 'kb', label, kb_ids: [<id>], kb_names: [<name>] }   the person's knowledge bases, searched
//                only when the agent decides a question needs them; the server reads kb_ids (kb_names is for display)
//              { tool_type: 'database', label, connection_id: '<connection public id>', connection_name, engine,
//                tables: ['<table as the schema lists it, e.g. sales.orders; a MongoDB collection>'], allow_writes }
//                select / insert / update / upsert / delete on the ticked tables only (writes only with allow_writes),
//                never raw SQL, with the connection's own credentials
//              { tool_type: 'mcp_server', label, server_id, server_name, tools: 'all' | ['<the server's own tool name>'] }
//                'all': every tool the server has when the run starts
//   ai.skill   { skill_id: '<the skill's public id>', name: '<its name, for the canvas only>' }   ADM-1549: a built-in skill or
//              one of the person's own skills of the active workspace (WfSkillPicker, GET /workflow-graphs/ai-skills/).
//              An agent with Skill nodes holds exactly those skills in its turn (named in its prompt, loaded on use).
import { newEdgeId, newNodeId } from '@/utils/wfVarExpr'
import { wfDef } from '@/config/wfNodeDefinitions'
import { hasValue, inputsAsParameters, loadToolInputs, toolInputsState } from './settings/toolInputs'
import { paramValue, paramsOf, withParam } from './settings/toolParams'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

export const AGENT_TYPE = 'agent.run'
export const ATTACH_HANDLE = 'attach'

/** The four ports of an AI Agent card, left to right: id, the attached node type, its label and how many it takes. */
export const AI_PORTS = Object.freeze([
  Object.freeze({ id: 'ai_model', type: 'ai.model', label: 'Model', many: false }),
  Object.freeze({ id: 'ai_memory', type: 'ai.memory', label: 'Memory', many: false }),
  Object.freeze({ id: 'ai_tool', type: 'ai.tool', label: 'Tools', many: true }),
  Object.freeze({ id: 'ai_skill', type: 'ai.skill', label: 'Skills', many: true }),
])
/** The Skills port (ADM-1549): its + opens the skill picker (WfSkillPicker), not the apps picker. */
export const SKILL_PORT = 'ai_skill'
const PORT_OF_TYPE = Object.freeze(Object.fromEntries(AI_PORTS.map((p) => [p.type, p])))
const PORT_BY_ID = Object.freeze(Object.fromEntries(AI_PORTS.map((p) => [p.id, p])))

/** The size of an attached card on the canvas (WfAttachedNode.vue draws it at this size). */
// A 68 px circle with its title below it (owner 2026-12-09); the row keeps room for the title (ATTACHED_SLOT wide).
export const ATTACHED_WIDTH = 68
export const ATTACHED_HEIGHT = 68
const ATTACHED_LABEL_ROOM = 40
export const ATTACHED_GAP = 72   // a 120 px title per circle, 20 px apart (live 2026-12-09: 52 let the titles touch)
const ROW_GAP = ATTACHED_GAP
// How far below the agent card's bottom the attached row starts: room for the port labels and their + buttons.
const ROW_DROP = 96

/** Whether a node type is an attached node (never a step of its own). */
export function isAttachedType(type) { return Object.prototype.hasOwnProperty.call(PORT_OF_TYPE, type) }
/** The port an attached node type plugs into ({ id, type, label, many }), or null. */
export const portOfType = (type) => PORT_OF_TYPE[type] || null
/** The port with this handle id, or null. */
export const portById = (id) => PORT_BY_ID[id] || null
/** Whether a node type shows the AI ports (an AI Agent step). */
export const hasAiPorts = (type) => type === AGENT_TYPE

/** Whether an edge is an attachment (never data flow), from its handles alone. */
export function isAttachEdge(edge) {
  if (!edge) return false
  return edge.sourceHandle === ATTACH_HANDLE || String(edge.targetHandle || '').startsWith('ai_')
}

/** The attachment edge of an attached node (its first), or null. */
export const attachEdgeOf = (nodeId, edges) => (edges || []).find((e) => e.source === nodeId && isAttachEdge(e)) || null

/** The AI Agent an attached node is attached to (its id), or null. */
export function agentOf(nodeId, edges) { return attachEdgeOf(nodeId, edges)?.target ?? null }

/**
 * The step a new step added AFTER `nodeId` follows (the toolbar's +, N or Ctrl/⌘+K with one node selected): the node
 * itself; for an attached node, which never runs and has no output, the AI Agent it is plugged into, so the new step
 * reads the agent's output. Null when there is no such node, or an attached node is on no agent.
 */
export function stepToFollow(nodeId, nodes, edges) {
  const node = (nodes || []).find((n) => n.id === nodeId)
  if (!node || !isAttachedType(node.type)) return node || null
  const agentId = agentOf(node.id, edges)
  return (nodes || []).find((n) => n.id === agentId) || null
}

/** Why a step connection to or from an attached node or an AI port is refused. */
export const NOT_A_STEP_CONNECTION = "An AI Agent's Model, Memory, Tool and Skill nodes plug into its ports and never run on their own, so a step is never connected to them. Connect the step to the AI Agent instead."

/** The nodes attached to an agent, by port: { ai_model: [nodes], ai_memory: [nodes], ai_tool: [nodes], ai_skill: [nodes] }. */
export function attachmentsOf(agentId, nodes, edges) {
  const out = Object.fromEntries(AI_PORTS.map((p) => [p.id, []]))
  const byId = new Map((nodes || []).map((n) => [n.id, n]))
  for (const e of edges || []) {
    if (e.target !== agentId || !isAttachEdge(e) || !out[e.targetHandle]) continue
    const n = byId.get(e.source)
    if (n && !out[e.targetHandle].includes(n)) out[e.targetHandle].push(n)
  }
  return out
}

/** Whether a port of an agent takes another node (Model and Memory take one; Tools and Skills any number). */
export function portIsFree(agentId, portId, nodes, edges) {
  const port = portById(portId)
  if (!port) return false
  return port.many || !(attachmentsOf(agentId, nodes, edges)[portId] || []).length
}

/**
 * How a connection being drawn is judged when it touches an AI port or an attached node: true or false, or null when it
 * is an ordinary step connection (the canvas's own rules decide). An attached node plugs only into the matching port of
 * an AI Agent (Model into Model ...), a one-node port takes one, and an attached node is on one agent at a time.
 */
export function attachConnectionValid(c, nodes, edges) {
  const byId = new Map((nodes || []).map((n) => [n.id, n]))
  const source = byId.get(c?.source)
  const target = byId.get(c?.target)
  const touchesPort = c?.sourceHandle === ATTACH_HANDLE || String(c?.targetHandle || '').startsWith('ai_')
  const touchesAttached = isAttachedType(source?.type) || isAttachedType(target?.type)
  if (!touchesPort && !touchesAttached) return null
  if (!source || !target || !isAttachedType(source.type) || !hasAiPorts(target.type)) return false
  const port = portOfType(source.type)
  if ((c.targetHandle || null) !== port.id || (c.sourceHandle || ATTACH_HANDLE) !== ATTACH_HANDLE) return false
  if (attachEdgeOf(source.id, edges)) return false
  return portIsFree(target.id, port.id, nodes, edges)
}

/** The attachment edge from an attached node to its agent's port. */
export function attachEdge(nodeId, agentId, portId, edges) {
  return {
    id: newEdgeId(nodeId, agentId, (edges || []).map((e) => e.id), ATTACH_HANDLE),
    source: nodeId, target: agentId, sourceHandle: ATTACH_HANDLE, targetHandle: portId,
  }
}

/** Where a new attached node goes: in the row under its agent, after the nodes already there. */
export function attachPosition(agent, portId, nodes, edges) {
  const att = attachmentsOf(agent.id, nodes, edges)
  const there = AI_PORTS.flatMap((p) => att[p.id] || []).filter((n) => n.position)
  if (there.length) {
    // After the last one already in the row, on the row's own line.
    const last = there.reduce((a, b) => (b.position.x > a.position.x ? b : a))
    return { x: Math.round(last.position.x + ATTACHED_WIDTH + ROW_GAP), y: Math.round(last.position.y) }
  }
  return { x: Math.round(agent.position?.x || 0), y: Math.round((agent.position?.y || 0) + 84 + ROW_DROP) }
}

/** The default data of a new Model or Memory node (the registry's defaults first, then these). */
export function attachedDefaults(type, registryDefaults = {}) {
  const base = registryDefaults && typeof registryDefaults === 'object' ? JSON.parse(JSON.stringify(registryDefaults)) : {}
  if (type === 'ai.model') return { model_id: null, ...base }
  if (type === 'ai.memory') return { mode: 'conversation', key: '{{trigger.chat_id}}', turns: 20, ...base }
  if (type === 'ai.tool') return { tool_type: 'action.tool', params: {}, ...base }
  if (type === 'ai.skill') return { skill_id: null, name: '', ...base }
  return base
}

/**
 * The operations that add an attached node of `type` under `agent` and plug it into its port (one history entry):
 * { node, ops }. Throws when the port takes no more.
 */
export function attachOps(agent, type, data, { nodes = [], edges = [] } = {}) {
  const port = portOfType(type)
  if (!port || !agent || !hasAiPorts(agent.type)) throw new Error('Only an AI Agent step takes a model, a memory, tools or skills.')
  if (!portIsFree(agent.id, port.id, nodes, edges)) throw new Error(`This agent already has a ${port.label.toLowerCase()}. Open it to change it.`)
  const node = {
    id: newNodeId(type, (nodes || []).map((n) => n.id)), type,
    position: attachPosition(agent, port.id, nodes, edges), data: { ...(data || {}) },
  }
  const edge = attachEdge(node.id, agent.id, port.id, edges)
  return { node, ops: [{ op: 'add_node', node }, { op: 'add_edge', edge }] }
}

// ── a Skill node from what the skill picker offers (ADM-1549) ──

/** The data of a Skill node for a picker row ({ id, name }): the skill's public id, and its name for the canvas. */
export function skillData(skill) {
  if (!skill?.id) throw new Error('Choose a skill.')
  return { skill_id: String(skill.id), name: String(skill.name || '') }
}

/** The skill ids already joined to an agent (lower case), so the picker marks them and nothing is added twice. */
export function attachedSkillIds(agentId, nodes, edges) {
  return new Set((attachmentsOf(agentId, nodes, edges)[SKILL_PORT] || [])
    .map((n) => String(n.data?.skill_id || '').toLowerCase()).filter(Boolean))
}

/** The operations that add a Skill node for `skill` under `agent` (its Skills +): { node, ops }. Throws for a skill it has. */
export function attachSkillOps(skill, agent, { nodes = [], edges = [] } = {}) {
  const data = skillData(skill)
  if (agent && attachedSkillIds(agent.id, nodes, edges).has(data.skill_id.toLowerCase())) {
    throw new Error(`This agent already has the skill ${data.name || 'you chose'}.`)
  }
  return attachOps(agent, 'ai.skill', data, { nodes, edges })
}

// ── a Tool node from what the apps picker offers ──

// ── a whole resource as a tool: a knowledge base, a database, an MCP server ──

/** The resources an agent may be given on its Tools port, in the order the apps picker offers them. */
export const RESOURCE_TOOLS = Object.freeze([
  Object.freeze({ toolType: 'kb', label: 'Knowledge base', icon: 'lucide:book-open', description: 'Searches the knowledge bases you choose when a question needs them' }),
  Object.freeze({ toolType: 'database', label: 'Database', icon: 'lucide:database', description: 'Reads the tables you choose, and writes them only if you allow it' }),
  Object.freeze({ toolType: 'mcp_server', label: 'MCP server', icon: 'lucide:server', description: 'Calls every tool of a server, or only the ones you choose' }),
])
const RESOURCE_BY_TYPE = Object.freeze(Object.fromEntries(RESOURCE_TOOLS.map((r) => [r.toolType, r])))
/** Whether a Tool node's `tool_type` is a whole resource (no one tool, no inputs). */
export const isResourceTool = (toolType) => Object.prototype.hasOwnProperty.call(RESOURCE_BY_TYPE, toolType)
/** The picker items for the resources (kind 'ai-tool'). */
export const resourceToolItems = () => RESOURCE_TOOLS.map((r) => ({
  id: `aitool:${r.toolType}`, kind: 'ai-tool', toolType: r.toolType, label: r.label, description: r.description, icon: r.icon,
}))

/** The data of a new resource Tool node: nothing chosen yet. */
export function resourceToolData(toolType) {
  if (toolType === 'kb') return { tool_type: 'kb', label: 'Knowledge base', kb_ids: [], kb_names: [] }
  if (toolType === 'database') {
    return { tool_type: 'database', label: 'Database', connection_id: null, connection_name: '', engine: '', tables: [], allow_writes: false }
  }
  if (toolType === 'mcp_server') return { tool_type: 'mcp_server', label: 'MCP server', server_id: null, server_name: '', tools: 'all' }
  throw new Error(NOT_A_TOOL)
}

/** An attached node's icon: a resource Tool node's own, else null (the type's icon). */
export function attachedIcon(type, data) {
  return type === 'ai.tool' ? RESOURCE_BY_TYPE[data?.tool_type]?.icon || null : null
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
const listOf = (v) => (Array.isArray(v) ? v : [])

/** What a resource Tool node still needs, as [{ path, message }] (empty when it is set up). */
function resourceMissing(d) {
  if (d.tool_type === 'kb') {
    return listOf(d.kb_ids).length ? [] : [{ path: 'data.kb_ids', message: 'Choose at least one knowledge base the agent may search.' }]
  }
  if (d.tool_type === 'database') {
    if (!d.connection_id) return [{ path: 'data.connection_id', message: 'Choose the database connection the agent uses.' }]
    return listOf(d.tables).length ? [] : [{ path: 'data.tables', message: 'Tick at least one table the agent may use.' }]
  }
  if (d.tool_type === 'mcp_server') {
    if (d.server_id === null || d.server_id === undefined || d.server_id === '') return [{ path: 'data.server_id', message: 'Choose the MCP server the agent may call.' }]
    return Array.isArray(d.tools) && !d.tools.length ? [{ path: 'data.tools', message: 'Tick at least one tool, or give the agent all of the server\'s tools.' }] : []
  }
  return []
}

/** The badge line of a resource Tool node: { text, needsSetup }. */
function resourceBadge(d) {
  const needsSetup = resourceMissing(d).length > 0
  if (d.tool_type === 'kb') {
    const ids = listOf(d.kb_ids)
    if (!ids.length) return { text: 'Needs setup', needsSetup }
    const names = listOf(d.kb_names).filter(Boolean)
    return { text: names.length === ids.length ? names.join(', ') : plural(ids.length, 'knowledge base', 'knowledge bases'), needsSetup }
  }
  if (d.tool_type === 'database') {
    if (!d.connection_id) return { text: 'Needs setup', needsSetup }
    const text = `${d.connection_name || 'Database'} · ${plural(listOf(d.tables).length, 'table', 'tables')}`
    return { text: d.allow_writes ? `${text} · writes` : text, needsSetup }
  }
  if (d.server_id === null || d.server_id === undefined || d.server_id === '') return { text: 'Needs setup', needsSetup }
  const tools = d.tools === 'all' || !Array.isArray(d.tools) ? 'all tools' : plural(d.tools.length, 'tool', 'tools')
  return { text: `${d.server_name || 'MCP server'} · ${tools}`, needsSetup }
}

/**
 * Whether a picker item can be an agent's tool: an app's action, an MCP tool, a sub-workflow, a resource (a knowledge
 * base, a database, an MCP server) or an MCP server's "whole server" row.
 */
export function isToolItem(item) {
  if (!item) return false
  if (item.kind === 'tool' || item.kind === 'mcp-tool' || item.kind === 'mcp-server') return true
  if (item.kind === 'ai-tool') return isResourceTool(item.toolType)
  return item.kind === 'node' && item.nodeType === 'action.subworkflow'
}
export const NOT_A_TOOL = 'An agent\'s tool is an app\'s action, an MCP tool, a sub-workflow, a knowledge base, a database or an MCP server. Choose one of those.'

/**
 * The data of a Tool node for a picker item (wfApps.actionItem / a step item). `inputs` (the tool's inputs, when they are
 * already loaded) make every input the agent's: agent_decides lists them all. Without them agent_decides is left out,
 * which means the same thing (every input without a fixed value is the agent's).
 */
export function toolDataFromItem(item, { inputs = null, defaults = {} } = {}) {
  if (!isToolItem(item)) throw new Error(NOT_A_TOOL)
  if (item.kind === 'ai-tool') return resourceToolData(item.toolType)
  if (item.kind === 'mcp-server') {
    return { ...resourceToolData('mcp_server'), server_id: item.serverId, server_name: item.serverName || '', label: item.serverName || 'MCP server' }
  }
  const base = attachedDefaults('ai.tool', defaults)
  let data
  if (item.kind === 'tool') {
    data = { ...base, tool_type: 'action.tool', tool: item.toolName, label: item.label || item.toolName }
  } else if (item.kind === 'mcp-tool') {
    data = {
      ...base, tool_type: 'action.mcp_tool', server_id: item.serverId, server_name: item.serverName || '',
      tool_name: item.toolName, label: `${item.serverName ? `${item.serverName}: ` : ''}${item.label || item.toolName}`,
    }
  } else {
    data = { ...base, tool_type: 'action.subworkflow', workflow_id: null, workflow_name: '', label: item.label || 'Sub-workflow' }
  }
  if (data.tool_type !== 'action.subworkflow' && Array.isArray(inputs)) data.agent_decides = inputs.filter((i) => i?.name).map((i) => String(i.name))
  return data
}

/**
 * The operations that add a Tool node for a picker item under `agent` (the AI Agent's Tools +, ctx.mode 'attach'):
 * { node, ops }. Every input of the tool is the agent's (agent_decides lists them when they are loaded already); the
 * tool's inputs are read for its settings.
 */
export function attachToolOps(item, agent, { nodes = [], edges = [] } = {}) {
  const probe = toolDataFromItem(item, { defaults: wfDef('ai.tool')?.defaults })
  const ref = toolRef(probe)
  const inputs = ref.tool ? toolInputsState(ref.tool, ref.serverId).items : null
  if (ref.tool && !inputs) loadToolInputs(ref.tool, { serverId: ref.serverId })
  const data = toolDataFromItem(item, { inputs, defaults: wfDef('ai.tool')?.defaults })
  return attachOps(agent, 'ai.tool', data, { nodes, edges })
}

/** The tool a Tool node names, as the inputs endpoint takes it: { tool, serverId } ('' when none). */
export function toolRef(data) {
  const d = data || {}
  if (d.tool_type === 'action.subworkflow' || isResourceTool(d.tool_type)) return { tool: '', serverId: null }
  if (d.tool_type === 'action.mcp_tool') return { tool: String(d.tool_name || '').trim(), serverId: d.server_id ?? null }
  return { tool: String(d.tool || '').trim(), serverId: null }
}

/** The one line an attached card shows under its title: { text, needsSetup }. */
export function attachedBadge(type, data) {
  const d = data || {}
  if (type === 'ai.model') return { text: d.model_id ? String(d.model_id) : 'Default model', needsSetup: false }
  if (type === 'ai.memory') {
    if (d.mode === 'run') return { text: 'This run', needsSetup: false }
    const n = Number(d.turns)
    return { text: Number.isInteger(n) && n > 0 ? `Last ${n} turns` : 'Conversation', needsSetup: !String(d.key ?? '').trim() }
  }
  if (type === 'ai.skill') return d.skill_id ? { text: 'Skill', needsSetup: false } : { text: 'Needs setup', needsSetup: true }
  if (type === 'ai.tool') {
    if (isResourceTool(d.tool_type)) return resourceBadge(d)
    if (d.tool_type === 'action.subworkflow') return d.workflow_id ? { text: d.workflow_name || 'Sub-workflow', needsSetup: false } : { text: 'Needs setup', needsSetup: true }
    const { tool } = toolRef(d)
    return tool ? { text: d.tool_type === 'action.mcp_tool' ? (d.server_name || 'MCP') : tool, needsSetup: false } : { text: 'Needs setup', needsSetup: true }
  }
  return { text: '', needsSetup: false }
}

// ── "Let the agent decide" ──

// The inputs of a tool called by an agent: an input that is required only where no agent supplies it (a video model,
// `required_when: "no_agent"`) is never required here, because an agent is there.
export const toolParameters = (inputs) => inputsAsParameters(inputs, { agent: true })

/** The inputs the agent fills: the explicit list, or (absent) every input without a fixed value. */
export function agentDecides(inputs, data) {
  const d = data || {}
  if (Array.isArray(d.agent_decides)) return new Set(d.agent_decides.map(String))
  const params = paramsOf(d)
  return new Set(toolParameters(inputs).filter((p) => !hasValue(paramValue(params, p))).map((p) => p.name))
}

/**
 * The change that sets whether the agent decides `parameter`: the explicit agent_decides list, and the params with the
 * parameter's fixed value removed when the agent takes it over (its value would never be sent). Turning it off keeps
 * the params as they are: the person gives the value next.
 */
export function agentDecidesPatch(inputs, data, parameter, on) {
  const names = agentDecides(inputs, data)
  if (on) names.add(parameter.name)
  else names.delete(parameter.name)
  const order = toolParameters(inputs).map((p) => p.name)
  const list = [...names].sort((a, b) => (order.indexOf(a) + 1 || 1e9) - (order.indexOf(b) + 1 || 1e9))
  const patch = { agent_decides: list }
  if (on && paramValue(paramsOf(data), parameter) !== undefined) patch.params = withParam(paramsOf(data), parameter, undefined)
  if (on || patch.params) patch.params_json = undefined
  return patch
}

/** The required inputs a Tool node fixes but leaves without a value: [{ input, field, wrapper }]. */
export function missingFixed(inputs, data) {
  const decides = agentDecides(inputs, data)
  const params = paramsOf(data)
  return toolParameters(inputs)
    .filter((p) => p.required && !decides.has(p.name) && !hasValue(paramValue(params, p)))
    .map((p) => ({ input: p.name, field: p.field, wrapper: p.wrapper }))
}

// ── what the builder can tell before the server ──

/**
 * The problems of the attached nodes the builder sees on its own, as the server words them:
 * [{ node_id, path, code, message }] for an attached node with no agent (attach.not_connected), a Tool node with no
 * tool, and a resource Tool node with nothing chosen (config.missing). `inputsOf(data)` returns a Tool node's loaded
 * inputs (or null): a required fixed input left empty is tool.missing_input.
 */
export function attachedIssues(nodes, edges, inputsOf = () => null) {
  const out = []
  for (const n of nodes || []) {
    if (!isAttachedType(n.type)) continue
    const port = portOfType(n.type)
    if (!attachEdgeOf(n.id, edges)) {
      out.push({ node_id: n.id, path: '', code: 'attach.not_connected', message: `Connect this node to an AI Agent's ${port.label} port.` })
    }
    if (n.type === 'ai.skill' && !String(n.data?.skill_id || '').trim()) {
      out.push({ node_id: n.id, path: 'data.skill_id', code: 'config.missing', message: 'Choose the skill the agent may use.' })
    }
    if (n.type !== 'ai.tool') continue
    const d = n.data || {}
    if (isResourceTool(d.tool_type)) {
      for (const m of resourceMissing(d)) out.push({ node_id: n.id, path: m.path, code: 'config.missing', message: m.message })
      continue
    }
    if (d.tool_type === 'action.subworkflow') {
      if (!d.workflow_id) out.push({ node_id: n.id, path: 'data.workflow_id', code: 'config.missing', message: 'Choose the workflow this tool runs.' })
      continue
    }
    if (!toolRef(d).tool) {
      out.push({ node_id: n.id, path: 'data.tool', code: 'config.missing', message: 'Choose the tool the agent may call.' })
      continue
    }
    const inputs = inputsOf(d)
    if (!Array.isArray(inputs)) continue
    for (const m of missingFixed(inputs, d)) {
      out.push({
        node_id: n.id, path: `data.params.${m.input}`, code: 'tool.missing_input', input: m.input,
        message: `"${m.field || m.input}" is required: give it a value, or let the agent decide it.`,
      })
    }
  }
  return out
}

// ── tidy up ──

/**
 * Where tidy up puts attached nodes: a row under their agent, Model, Memory, Tools, then Skills left to right, centred under
 * the agent. `placed` is { id: { x, y } } of the steps already laid out; `sizes` { id: { width, height } }.
 * Returns { id: { x, y } } for every attached node that is attached; an unattached one is left where it is.
 */
export function attachedPlaces(nodes, edges, placed, sizes) {
  const out = {}
  for (const agent of nodes || []) {
    if (!hasAiPorts(agent.type) || !placed[agent.id]) continue
    const att = attachmentsOf(agent.id, nodes, edges)
    const row = AI_PORTS.flatMap((p) => att[p.id] || []).filter((n) => !out[n.id])
    if (!row.length) continue
    const size = (id) => sizes?.[id] || { width: ATTACHED_WIDTH, height: ATTACHED_HEIGHT }
    const width = row.reduce((w, n) => w + size(n.id).width, 0) + ROW_GAP * (row.length - 1)
    const a = placed[agent.id]
    const as = sizes?.[agent.id] || { width: 230, height: 84 }
    let x = a.x + as.width / 2 - width / 2
    const y = a.y + as.height + ROW_DROP
    for (const n of row) {
      out[n.id] = { x, y }
      x += size(n.id).width + ROW_GAP
    }
  }
  return out
}

/** The room an agent's attached row needs under it: { width, height } (zero when it has none). */
export function attachedRoom(agentId, nodes, edges, sizes) {
  const att = attachmentsOf(agentId, nodes, edges)
  const row = AI_PORTS.flatMap((p) => att[p.id] || [])
  if (!row.length) return { width: 0, height: 0 }
  const size = (id) => sizes?.[id] || { width: ATTACHED_WIDTH, height: ATTACHED_HEIGHT }
  return {
    width: row.reduce((w, n) => w + size(n.id).width, 0) + ROW_GAP * (row.length - 1),
    height: ROW_DROP + Math.max(...row.map((n) => size(n.id).height)) + ATTACHED_LABEL_ROOM,
  }
}
