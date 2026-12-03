// The pure rules of the ADM-1413 steps (plan §5 and the exact data shapes of §9.1): the Router's routes, the
// Iterator's scope and its aggregators' Source, Set variable's names and Webhook response's headers. No Vue, so the
// editors and the mapping panel share one tested copy.
import { ancestorIds } from '@/utils/wfVarExpr'

// ── Router (logic.router) ──────────────────────────────────────────────────────────────────────────────────
// The operators the engine reads (§9.1), each with the words the editor shows. A `unary` one has no right value.
export const ROUTER_OPERATORS = Object.freeze([
  { value: 'eq', label: 'equals' },
  { value: 'ne', label: 'does not equal' },
  { value: 'gt', label: 'is greater than' },
  { value: 'gte', label: 'is greater than or equal to' },
  { value: 'lt', label: 'is less than' },
  { value: 'lte', label: 'is less than or equal to' },
  { value: 'contains', label: 'contains' },
  { value: 'not_contains', label: 'does not contain' },
  { value: 'starts_with', label: 'starts with' },
  { value: 'ends_with', label: 'ends with' },
  { value: 'exists', label: 'exists', unary: true },
  { value: 'not_exists', label: 'does not exist', unary: true },
  { value: 'is_empty', label: 'is empty', unary: true },
  { value: 'not_empty', label: 'is not empty', unary: true },
  { value: 'matches', label: 'matches pattern' },
])
export const isUnaryOperator = (op) => !!ROUTER_OPERATORS.find((o) => o.value === op)?.unary

export const newFilter = () => ({ left: '', op: 'eq', right: '' })

/** The routes as saved, each in the exact §9.1 shape (a route missing a key reads as its default). A route converted
 *  from a retired Condition (ADM-1413 §5.4) keeps its `condition`: the engine evaluates it, as the Condition did, in
 *  place of filters, so dropping it on an edit would turn the route into one that always runs. */
export function routerRoutes(data) {
  const routes = Array.isArray(data?.routes) ? data.routes : []
  return routes.filter((r) => r && typeof r === 'object').map((r) => ({
    id: String(r.id || ''),
    label: r.label ?? '',
    match: r.match === 'any' ? 'any' : 'all',
    filters: (Array.isArray(r.filters) ? r.filters : []).map((f) => ({ left: f?.left ?? '', op: f?.op || 'eq', right: f?.right ?? '' })),
    ...(r.condition && typeof r.condition === 'object' ? { condition: r.condition } : {}),
  }))
}

const _conditionRows = (c) => (Array.isArray(c?.conditions) ? c.conditions.filter((x) => x && typeof x === 'object') : [])

/** A converted Condition's test in words, as it runs: its rows joined by AND / OR, or its expression. */
export function conditionText(condition) {
  const rows = _conditionRows(condition)
  if (rows.length) {
    const join = String(condition.join || 'AND').toUpperCase() === 'OR' ? ' OR ' : ' AND '
    return rows.map((x) => [x.field, x.operator, x.value].map((p) => String(p ?? '').trim()).filter(Boolean).join(' ')).join(join)
  }
  return String(condition?.expression ?? '').trim()
}

// A Condition row's operator → the Router's (the engine compares both through the same comparator).
const _CONDITION_OPS = Object.freeze({
  '=': 'eq', '==': 'eq', '!=': 'ne', '<>': 'ne', '>': 'gt', '>=': 'gte', '<': 'lt', '<=': 'lte',
  contains: 'contains', startswith: 'starts_with', endswith: 'ends_with', matches: 'matches',
})

/** The routes with route `index` changed from its kept Condition to filters, the person's choice. Rows whose operators
 *  all have a Router operator start as those filters (OR becomes Any); otherwise (an expression, `in`, a bare value)
 *  the route starts with one empty filter. */
export function conditionToFilters(routes, index) {
  const c = routes[index]?.condition
  const rows = _conditionRows(c)
  const mapped = rows.map((x) => ({ left: String(x.field ?? ''), op: _CONDITION_OPS[String(x.operator ?? '').trim()], right: String(x.value ?? '') }))
  const exact = rows.length > 0 && mapped.every((f) => f.op)
  return routes.map((r, i) => {
    if (i !== index) return r
    const { condition, ...rest } = r // eslint-disable-line no-unused-vars
    return { ...rest, match: exact && String(c.join || 'AND').toUpperCase() === 'OR' ? 'any' : 'all', filters: exact ? mapped : [newFilter()] }
  })
}

/** A route id not taken yet: route_<n>, one more than the highest number in use. */
export function nextRouteId(routes) {
  let max = 0
  for (const r of routes || []) {
    const m = /^route_(\d+)$/.exec(r?.id || '')
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `route_${max + 1}`
}

export function addRoute(routes) {
  return [...routes, { id: nextRouteId(routes), label: '', match: 'all', filters: [newFilter()] }]
}
export function removeRoute(routes, index) { return routes.filter((_, i) => i !== index) }
/** The routes with route `index` moved by `by` (-1 up, +1 down); unchanged at an end. Every matching route runs in order. */
export function moveRoute(routes, index, by) {
  const to = index + by
  if (to < 0 || to >= routes.length) return routes
  const next = [...routes]
  const [r] = next.splice(index, 1)
  next.splice(to, 0, r)
  return next
}
export function updateRoute(routes, index, values) { return routes.map((r, i) => (i === index ? { ...r, ...values } : r)) }
export function updateFilter(routes, ri, fi, values) {
  return updateRoute(routes, ri, { filters: routes[ri].filters.map((f, i) => (i === fi ? { ...f, ...values } : f)) })
}

// ── Iterator scope (logic.iterator, logic.array_aggregator, logic.text_aggregator) ──────────────────────────
export const AGGREGATOR_TYPES = Object.freeze(['logic.array_aggregator', 'logic.text_aggregator'])

/** The Iterator steps upstream of `nodeId`, in document order: an aggregator's Source may name only these. */
export function upstreamIterators(nodeId, nodes, edges) {
  const up = ancestorIds(nodeId, edges)
  return (nodes || []).filter((n) => n.type === 'logic.iterator' && up.has(n.id))
}

/**
 * The Iterator whose scope `nodeId` runs in (plan §5.2), or null: an upstream Iterator none of whose aggregators
 * runs before this step. An aggregator of the Iterator is itself in scope (its fields are read per item). With several,
 * the nearest one (the one with the most ancestors) is the scope.
 */
export function enclosingIterator(nodeId, nodes, edges) {
  const up = ancestorIds(nodeId, edges)
  const inScope = upstreamIterators(nodeId, nodes, edges).filter((it) => !(nodes || []).some((n) => (
    AGGREGATOR_TYPES.includes(n.type) && n.data?.source === it.id && n.id !== nodeId && up.has(n.id))))
  if (!inScope.length) return null
  return inScope.reduce((best, it) => (ancestorIds(it.id, edges).size > ancestorIds(best.id, edges).size ? it : best))
}

// ── Set variable (data.set_variable) ───────────────────────────────────────────────────────────────────────
export const VAR_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/

/** Why a variable name cannot be saved, or null. `others` are the other rows' names. */
export function varNameProblem(name, others = []) {
  const n = String(name ?? '')
  if (!n) return 'Give the variable a name.'
  if (!VAR_NAME_RE.test(n)) return 'Use letters, digits and _, not starting with a digit.'
  if (others.includes(n)) return `"${n}" is set twice in this step.`
  return null
}

/** The variables `nodes` set ({ name: value template }) for the steps `ids` (ancestors), in document order. */
export function setVariables(nodes, ids) {
  const out = {}
  for (const n of nodes || []) {
    if (n.type !== 'data.set_variable' || !ids.has(n.id)) continue
    for (const row of Array.isArray(n.data?.variables) ? n.data.variables : []) {
      if (row && VAR_NAME_RE.test(String(row.name || ''))) out[row.name] = { nodeId: n.id, value: row.value ?? '' }
    }
  }
  return out
}

// ── Webhook response (action.webhook_response) ─────────────────────────────────────────────────────────────
// The headers the server refuses (§9.1): set-cookie, the hop-by-hop ones, proxy-*, host and content-length.
const DENIED = new Set(['set-cookie', 'connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'host', 'content-length'])
export function headerDenied(name) {
  const n = String(name || '').trim().toLowerCase()
  return !!n && (DENIED.has(n) || n.startsWith('proxy-'))
}
export const WEBHOOK_BODY_LIMIT = 1024 * 1024

// ── Retired steps opened in their new form (§5.4) ──────────────────────────────────────────────────────────
const _NEW_FORM = Object.freeze({
  'logic.condition': 'each Condition is now a Router',
  'logic.foreach': 'each For-each is now an Iterator, its step and an Array aggregator',
})

/** The builder's note for a draft that opened with retired steps converted (`converted_steps`: [{ id, from }]);
 *  empty when there were none. */
export function convertedNote(converted) {
  const list = Array.isArray(converted) ? converted.filter((c) => c && _NEW_FORM[c.from]) : []
  if (!list.length) return ''
  const kinds = [...new Set(list.map((c) => c.from))].map((t) => _NEW_FORM[t])
  const steps = list.length === 1 ? '1 old step was' : `${list.length} old steps were`
  return `${steps} opened in the new form: ${kinds.join('; ')}. They run exactly as before. Save to keep the new form.`
}
