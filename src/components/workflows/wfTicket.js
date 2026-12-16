// ADM-1581: a workflow that starts on a Jira, GitHub or Linear ticket runs on a ticket the person picks. Pure, so
// every rule is tested without a DOM. The server's contract is agentic-system-backend
// agent/services/workflow_graph/ticket_runs.py (needs_ticket, ticket_trigger) and the view
// GET /workflow-graphs/<id>/tickets/ ({ provider, trigger_node_id, tickets: [{ key, title, status, labels, url,
// updated }], next_cursor }).

const str = (v) => (typeof v === 'string' ? v : (v == null ? '' : String(v)))

export const TICKET_PROVIDERS = Object.freeze(['jira', 'github', 'linear'])
export const PROVIDER_NAME = Object.freeze({ jira: 'Jira', github: 'GitHub', linear: 'Linear' })

/** { nodeId, provider } of the workflow's ticket trigger, or null. As the server decides (needs_ticket): the
 *  workflow has exactly one trigger, and it is a trigger.connector on Jira, GitHub or Linear. */
export function ticketTrigger(nodes) {
  const triggers = (nodes || []).filter((n) => str(n?.type).startsWith('trigger.'))
  if (triggers.length !== 1) return null
  const [t] = triggers
  const provider = str(t?.data?.provider).trim().toLowerCase()
  if (t.type !== 'trigger.connector' || !TICKET_PROVIDERS.includes(provider)) return null
  return { nodeId: str(t.id), provider }
}

/** What the person calls a ticket on that service. */
export const ticketWord = (provider) => (provider === 'github' ? 'issue' : 'ticket')

/** The search box's hint: what can be typed for that service. */
export function searchHint(provider) {
  if (provider === 'jira') return 'Search by words, or type a key such as AUT-25'
  if (provider === 'linear') return 'Search by words, or type an identifier such as ENG-12'
  if (provider === 'github') return 'Search by words, or type an issue number such as 42'
  return 'Search'
}

/** The text typed, trimmed, when it can be a ticket's key (one word, no spaces), else ''. */
export function typedKey(q) {
  const s = str(q).trim()
  return s && !/\s/.test(s) && s.length <= 120 ? s : ''
}

/** The tickets of a new page added to those shown, each key once. */
export function mergeTickets(shown, page) {
  const out = [...(shown || [])]
  const seen = new Set(out.map((t) => t.key))
  for (const t of page || []) {
    if (t?.key && !seen.has(t.key)) { seen.add(t.key); out.push(t) }
  }
  return out
}

/** The server's sentence of a failed list request, else a plain one. */
export function listError(e, provider) {
  const d = e?.response?.data || {}
  if (typeof d.error === 'string' && d.error) return d.error
  const name = PROVIDER_NAME[provider] || 'the service'
  return e?.response?.status ? `The ${ticketWord(provider)}s could not be read from ${name} (error ${e.response.status}).`
    : `The ${ticketWord(provider)}s could not be read from ${name}. Check your connection and try again.`
}
