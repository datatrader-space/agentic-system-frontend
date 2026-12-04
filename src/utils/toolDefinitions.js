// The tools a person may assign to an agent: the agent editor's catalog (GET /api/tools/definitions/, the built-ins and
// the person's own), read whole, and the text its search matches. Shared by the agent editor's Knowledge & Tools step
// and the Workflow Builder's "New agent" dialog (ADM-1465), so both list and search the same tools.

/** Every tool definition: the endpoint is paginated, so `next` is followed to the end. */
export async function loadToolDefinitions(api) {
  let all = []
  let next = '/tools/definitions/'
  let guard = 0
  while (next && guard++ < 60) {
    const r = await api.get(next)
    const d = r.data
    if (Array.isArray(d)) { all = all.concat(d); break }
    all = all.concat(d.results || [])
    if (d.next) { const u = new URL(d.next, window.location.origin); next = u.pathname.replace(/^\/api/, '') + u.search }
    else next = null
  }
  return all
}

/** The lower-case text a tool search matches: its names, description, category and permission. */
export function toolSearchText(t) {
  return [t.display_name, t.name, t.description, t.category, t.category_label, t.permission].filter(Boolean).join(' ').toLowerCase()
}
