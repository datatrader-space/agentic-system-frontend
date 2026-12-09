// ADM-1520 (Automius gaps): every call the Automius pieces of the Workflow Builder make, in ONE place, so a change of
// the backend contract (agentic-docs/AUTOMIUS_WORKFLOW_GAPS_PLAN.md in agentic-system-backend) is made here only.
// The calls load with the builder's own chunks, never in api.js (the first-load bundle has a 200 kB budget).
//
// The shared client adds the session cookie, Django's CSRF header and the active workspace (X-Workspace-ID): every
// answer is for the workspace on screen, and a workflow of a workspace the person cannot open is a 403.
import api from './api'

const graph = (id) => `/workflow-graphs/${encodeURIComponent(id)}`

export default {
  /**
   * Register a Jira trigger's dynamic webhook now, or refresh it (Jira ends one after 30 days). Answers the binding's
   * `jira_webhook` ({ state, ids, expires_at, error }). The plan registers in the queue after a save and refreshes
   * with a beat task (§1.2); this asks for it at once.
   */
  registerTrigger: (id, nodeId) => api.post(`${graph(id)}/triggers/${encodeURIComponent(nodeId)}/registration/`, {}),

  /** The workflow's dashboard (plan §8) for { since, until } (ISO times). */
  getWorkflowDashboard: (id, { since, until } = {}, config = {}) => api.get(`${graph(id)}/dashboard/`, {
    ...config, params: { ...(since ? { since } : {}), ...(until ? { until } : {}) }, noCache: true,
  }),
}
