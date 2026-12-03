// The ADM-1413 steps' pure rules (plan §5, shapes §9.1): routes, Iterator scope, variable names, denied headers, and the
// connection changes a save makes when a step's named outputs change (nodeEditor branchEdgeOps).
import { describe, expect, it } from 'vitest'
import {
  ROUTER_OPERATORS, addRoute, conditionText, conditionToFilters, convertedNote, enclosingIterator, headerDenied,
  isUnaryOperator, moveRoute, nextRouteId, removeRoute, routerRoutes, setVariables, updateFilter,
  upstreamIterators, varNameProblem,
} from './flowSteps'
import { branchEdgeOps, mergeDraft } from './nodeEditor'

describe('Router routes (§9.1)', () => {
  it('offers exactly the engine operators', () => {
    expect(ROUTER_OPERATORS.map((o) => o.value)).toEqual(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains', 'not_contains',
      'starts_with', 'ends_with', 'exists', 'not_exists', 'is_empty', 'not_empty', 'matches'])
    expect(['exists', 'not_exists', 'is_empty', 'not_empty'].every(isUnaryOperator)).toBe(true)
    expect(isUnaryOperator('eq')).toBe(false)
  })

  it('a new route has the next free id and the exact shape', () => {
    expect(addRoute([])).toEqual([{ id: 'route_1', label: '', match: 'all', filters: [{ left: '', op: 'eq', right: '' }] }])
    expect(nextRouteId([{ id: 'route_1' }, { id: 'route_4' }, { id: 'true' }])).toBe('route_5')
  })

  it('moves, removes and edits without touching the others; a saved route reads in the §9.1 shape', () => {
    const routes = routerRoutes({ routes: [{ id: 'route_1', match: 'any', filters: [{ left: 'a' }] }, { id: 'route_2', label: 'B' }] })
    expect(routes).toEqual([
      { id: 'route_1', label: '', match: 'any', filters: [{ left: 'a', op: 'eq', right: '' }] },
      { id: 'route_2', label: 'B', match: 'all', filters: [] },
    ])
    expect(moveRoute(routes, 1, -1).map((r) => r.id)).toEqual(['route_2', 'route_1'])
    expect(moveRoute(routes, 0, -1)).toBe(routes)
    expect(removeRoute(routes, 0).map((r) => r.id)).toEqual(['route_2'])
    expect(updateFilter(routes, 0, 0, { op: 'gt', right: '5' })[0].filters).toEqual([{ left: 'a', op: 'gt', right: '5' }])
    expect(routes[0].filters[0].op).toBe('eq')
  })
})

describe('Iterator scope', () => {
  const nodes = [
    { id: 'start', type: 'trigger.manual', data: {} },
    { id: 'it', type: 'logic.iterator', data: { array: '{{nodes.start.output.rows}}' } },
    { id: 'each', type: 'action.http', data: {} },
    { id: 'agg', type: 'logic.array_aggregator', data: { source: 'it' } },
    { id: 'after', type: 'action.http', data: {} },
    { id: 'side', type: 'logic.iterator', data: {} },
  ]
  const edges = [
    { id: 'e1', source: 'start', target: 'it' }, { id: 'e2', source: 'it', target: 'each' },
    { id: 'e3', source: 'each', target: 'agg' }, { id: 'e4', source: 'agg', target: 'after' },
  ]

  it('an aggregator may name only the Iterators upstream of it', () => {
    expect(upstreamIterators('agg', nodes, edges).map((n) => n.id)).toEqual(['it'])
    expect(upstreamIterators('start', nodes, edges)).toEqual([])
  })

  it('a step is in scope up to the aggregator of its Iterator (the aggregator included), not after it', () => {
    expect(enclosingIterator('each', nodes, edges)?.id).toBe('it')
    expect(enclosingIterator('agg', nodes, edges)?.id).toBe('it')
    expect(enclosingIterator('after', nodes, edges)).toBeNull()
    expect(enclosingIterator('start', nodes, edges)).toBeNull()
  })
})

describe('Set variable', () => {
  it('validates names with ^[A-Za-z_][A-Za-z0-9_]*$ and refuses a name set twice', () => {
    expect(varNameProblem('total')).toBeNull()
    expect(varNameProblem('_x9')).toBeNull()
    expect(varNameProblem('')).toBe('Give the variable a name.')
    expect(varNameProblem('9lives')).toContain('not starting with a digit')
    expect(varNameProblem('a-b')).toContain('letters, digits and _')
    expect(varNameProblem('total', ['total'])).toBe('"total" is set twice in this step.')
  })

  it('lists the variables an upstream Set variable step sets, valid names only', () => {
    const nodes = [{ id: 'sv', type: 'data.set_variable', data: { variables: [{ name: 'a', value: '1' }, { name: '1bad', value: '' }] } }]
    expect(setVariables(nodes, new Set(['sv']))).toEqual({ a: { nodeId: 'sv', value: '1' } })
    expect(setVariables(nodes, new Set())).toEqual({})
  })
})

describe('Webhook response headers', () => {
  it('flags exactly the denied headers, in any case', () => {
    for (const h of ['Set-Cookie', 'connection', 'Keep-Alive', 'transfer-encoding', 'Upgrade', 'Proxy-Authorization', 'TE', 'trailer', 'Host', 'Content-Length']) {
      expect(headerDenied(h)).toBe(true)
    }
    for (const h of ['X-Request-Id', 'Content-Type', 'Cache-Control', '']) expect(headerDenied(h)).toBe(false)
  })
})

describe('the draft and the connection changes a save makes', () => {
  it('a draft key set to undefined removes it', () => {
    expect(mergeDraft({ a: 1, b: 2 }, { b: undefined, c: 3 })).toEqual({ a: 1, c: 3 })
  })

  it('a removed Router route removes its connection; a kept one and the fallback stay', () => {
    const node = { id: 'r', type: 'logic.router' }
    const before = { routes: [{ id: 'route_1' }, { id: 'route_2' }], fallback: true }
    const after = { routes: [{ id: 'route_2' }], fallback: true }
    const edges = [
      { id: 'a', source: 'r', target: 'x', sourceHandle: 'route_1' },
      { id: 'b', source: 'r', target: 'y', sourceHandle: 'route_2' },
      { id: 'c', source: 'r', target: 'z', sourceHandle: 'fallback' },
    ]
    expect(branchEdgeOps(node, before, after, edges)).toEqual([{ op: 'remove_edge', id: 'a' }])
    expect(branchEdgeOps(node, before, { ...after, fallback: false }, edges)).toEqual([{ op: 'remove_edge', id: 'a' }, { op: 'remove_edge', id: 'c' }])
  })
})

describe('a Router converted from a retired Condition (§5.4)', () => {
  const kept = { conditions: [{ field: '{{trigger.n}}', operator: '>', value: '5' }, { field: '{{trigger.who}}', operator: '=', value: 'ok' }], join: 'OR' }
  const data = { routes: [{ id: 'true', label: '', match: 'all', filters: [], condition: kept }], fallback: true, fallback_id: 'false' }

  it('keeps the condition through an edit, so the route never turns into one that always runs', () => {
    const routes = routerRoutes(data)
    expect(routes[0].condition).toEqual(kept)
    expect(moveRoute(addRoute(routes), 1, -1)[1].condition).toEqual(kept)
    expect(routerRoutes({ routes: [{ id: 'route_1' }] })[0]).not.toHaveProperty('condition')
  })

  it('says the test as it runs: rows joined by their join, or the expression', () => {
    expect(conditionText(kept)).toBe('{{trigger.n}} > 5 OR {{trigger.who}} = ok')
    expect(conditionText({ expression: ' {{trigger.n}} > 5 ' })).toBe('{{trigger.n}} > 5')
  })

  it('switches to filters only when asked: rows with a Router operator become its filters, anything else starts empty', () => {
    const next = conditionToFilters(routerRoutes(data), 0)[0]
    expect(next).not.toHaveProperty('condition')
    expect(next.match).toBe('any')
    expect(next.filters).toEqual([{ left: '{{trigger.n}}', op: 'gt', right: '5' }, { left: '{{trigger.who}}', op: 'eq', right: 'ok' }])
    const expr = conditionToFilters(routerRoutes({ routes: [{ id: 'true', condition: { expression: 'x in y' } }] }), 0)[0]
    expect(expr.filters).toEqual([{ left: '', op: 'eq', right: '' }])
    expect(expr.match).toBe('all')
  })

  it('names what was converted in the builder note, and is empty when nothing was', () => {
    expect(convertedNote([])).toBe('')
    expect(convertedNote(undefined)).toBe('')
    expect(convertedNote([{ id: 'c', from: 'logic.condition' }])).toBe(
      '1 old step was opened in the new form: each Condition is now a Router. They run exactly as before. Save to keep the new form.')
    expect(convertedNote([{ id: 'c', from: 'logic.condition' }, { id: 'f', from: 'logic.foreach' }])).toContain('2 old steps were')
  })
})
