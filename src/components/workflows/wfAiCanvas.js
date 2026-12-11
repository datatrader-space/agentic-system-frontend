// What the canvas tells an AI Agent's ports and its attached nodes (ADM-1471 part A, aiAttach.js). WfCanvas spreads this
// into the context its cards read (WF_CANVAS), so the canvas itself keeps one line for it.
//
//   attachments(agentId)     the nodes on each port: { ai_model: [nodes], ai_memory: [nodes], ai_tool: [nodes], ai_skill: [nodes] }
//   portFree(agentId, port)  whether a port takes another node (Model and Memory one, Tools and Skills many)
//   attachedTo(id)           the agent an attached node is plugged into, or null
//   attachedIssues(id)       what the builder sees wrong with an attached node, before the server: [messages]
//   attach(agentId, port)    the + under a port: a Model or Memory node is added (one history entry) and opened; the
//                            Tools + opens the apps picker in 'attach' mode (WorkflowBuilder adds the chosen action);
//                            the Skills + opens the same popover on the skill picker (WfSkillPicker, ADM-1549)
import { wfDef } from '@/config/wfNodeDefinitions'
import { notify } from '@/composables/useNotify'
import { agentOf, attachOps, attachedDefaults, attachedIssues, attachmentsOf, portById, portIsFree, toolRef } from './aiAttach'
import { loadToolInputs, toolInputsState } from './settings/toolInputs'

/** A Tool node's loaded inputs (loading them on first ask), or null while they are not. */
function inputsOf(data) {
  const { tool, serverId } = toolRef(data)
  if (!tool) return null
  const state = toolInputsState(tool, serverId)
  if (!state.items && !state.loading && !state.error) loadToolInputs(tool, { serverId })
  return state.items
}

export function aiCanvasContext({ nodes, edges, readOnly, history, emit }) {
  return {
    attachments: (agentId) => attachmentsOf(agentId, nodes(), edges()),
    portFree: (agentId, portId) => portIsFree(agentId, portId, nodes(), edges()),
    attachedTo: (id) => agentOf(id, edges()),
    attachedIssues: (id) => attachedIssues(nodes().filter((n) => n.id === id), edges(), inputsOf).map((i) => i.message),
    attach(agentId, portId) {
      if (readOnly()) return
      const port = portById(portId)
      const agent = nodes().find((n) => n.id === agentId)
      if (!port || !agent) return
      if (port.many) {
        emit('pick', { mode: 'attach', target: { nodeId: agentId, port: portId } })
        return
      }
      try {
        const { node, ops } = attachOps(agent, port.type, attachedDefaults(port.type, wfDef(port.type)?.defaults), { nodes: nodes(), edges: edges() })
        history.run(`Add ${port.label.toLowerCase()}`, ops)
        emit('announce', `Added a ${port.label.toLowerCase()} to the agent.`)
        emit('open', node.id)
      } catch (e) {
        notify.error(e.message)
      }
    },
  }
}
