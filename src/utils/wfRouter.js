// The named outputs of a step on the canvas (ADM-1413, plan §9.1), with the words drawn beside each.
//
// A Router (`logic.router`) has one output per route in `data.routes` (its `id`, labelled with the route's label),
// plus `fallback` while `data.fallback` is true. The registry sends `"branches": "routes"` for it: the ids are the
// node's own data, never a fixed list. Every other deciding step keeps its branches from wfBranchHandles (a
// condition's true / false, a Data table Exists step's exists / missing).
import { wfBranchHandles } from '@/config/wfNodeDefinitions'

export const ROUTER_TYPE = 'logic.router'
export const FALLBACK_HANDLE = 'fallback'

/** The route's label as the person reads it: its own label, else "Route <n>". */
export function routeLabel(route, index) {
  const text = typeof route?.label === 'string' ? route.label.trim() : ''
  return text || `Route ${index + 1}`
}

/** [{ id, label }] for every named output of a step ([] for a step with one plain output). */
export function wfOutputHandles(type, data) {
  // The output ids come from wfBranchHandles (one rule: routerHandles for a Router); this only adds the words.
  const ids = wfBranchHandles(type, data)
  if (type !== ROUTER_TYPE) return ids.map((id) => ({ id, label: id }))
  const routes = Array.isArray(data?.routes) ? data.routes : []
  const seen = new Set()
  const out = []
  for (const id of ids) {
    if (seen.has(id)) continue
    seen.add(id)
    if (id === FALLBACK_HANDLE) { out.push({ id, label: 'Fallback' }); continue }
    const i = routes.findIndex((r) => r?.id === id)
    out.push({ id, label: routeLabel(routes[i], i) })
  }
  return out
}

/** The first named output (a step added after a deciding step connects there), or null. */
export function firstOutputHandle(type, data) {
  return wfOutputHandles(type, data)[0]?.id || null
}

/** The words a connection out of `node` on `handle` carries on the canvas: a router route's label, else ''. */
export function edgeRouteLabel(node, handle) {
  if (!node || node.type !== ROUTER_TYPE || !handle) return ''
  return wfOutputHandles(node.type, node.data).find((h) => h.id === handle)?.label || ''
}
