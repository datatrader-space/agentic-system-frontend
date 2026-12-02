// A step's named outputs on the canvas (ADM-1413, plan §9.1): a router's routes and fallback from its own data, every
// other deciding step from the registry (wfBranchHandles).
import { describe, it, expect } from 'vitest'
import { edgeRouteLabel, firstOutputHandle, routeLabel, wfOutputHandles } from './wfRouter'


const router = (routes, fallback = true) => ({ type: 'logic.router', data: { routes, fallback } })

describe('wfOutputHandles', () => {
  it('a router has one output per route, labelled with the route, then fallback', () => {
    const n = router([{ id: 'route_1', label: 'Big orders' }, { id: 'route_2', label: '  ' }])
    expect(wfOutputHandles(n.type, n.data)).toEqual([
      { id: 'route_1', label: 'Big orders' }, { id: 'route_2', label: 'Route 2' }, { id: 'fallback', label: 'Fallback' },
    ])
  })

  it('no fallback output while fallback is off; a route without an id, a repeated id or one named fallback is skipped', () => {
    const n = router([{ id: 'route_1' }, { label: 'no id' }, { id: 'route_1' }, { id: 'fallback' }], false)
    expect(wfOutputHandles(n.type, n.data)).toEqual([{ id: 'route_1', label: 'Route 1' }])
    expect(wfOutputHandles('logic.router', {})).toEqual([])
  })

  it('a condition keeps true / false (a converted condition routes by those ids), a Data table its Exists branches', () => {
    expect(wfOutputHandles('logic.condition', {})).toEqual([{ id: 'true', label: 'true' }, { id: 'false', label: 'false' }])
    expect(wfOutputHandles('data.table', { operation: 'exists' }).map((h) => h.id)).toEqual(['exists', 'missing'])
    expect(wfOutputHandles('data.table', { operation: 'insert' })).toEqual([])
    expect(wfOutputHandles('action.http', {})).toEqual([])
  })

  it('the first output, and the label a connection out of a route carries', () => {
    const n = router([{ id: 'route_7', label: 'EU' }])
    expect(firstOutputHandle(n.type, n.data)).toBe('route_7')
    expect(firstOutputHandle('action.http', {})).toBeNull()
    expect(edgeRouteLabel(n, 'route_7')).toBe('EU')
    expect(edgeRouteLabel(n, 'fallback')).toBe('Fallback')
    expect(edgeRouteLabel(n, 'gone')).toBe('')
    expect(edgeRouteLabel({ type: 'logic.condition', data: {} }, 'true')).toBe('')
    expect(edgeRouteLabel(null, 'x')).toBe('')
    expect(routeLabel({ label: 'x' }, 0)).toBe('x')
  })
})
