// @vitest-environment jsdom
// ADM-1413 (plan §9.1): a Router has one output per route in its data, labelled with the route, plus "fallback" while
// fallback is on; each free output has its own + that picks on that route. A step that ran once per item of an
// Iterator shows how many times (node_runs `iterations`).
import { describe, it, expect, vi } from 'vitest'
import { h } from 'vue'
import { mount } from '@vue/test-utils'

vi.mock('@vue-flow/core', () => ({
  Handle: { name: 'Handle', props: ['id', 'type', 'position', 'connectable'], render() { return h('span', { class: ['vf-handle', `vf-handle--${this.type}`], 'data-handle': this.id ?? '' }) } },
  Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
}))
vi.mock('@iconify/vue', () => ({ Icon: { name: 'Icon', props: ['icon'], render() { return h('i', { 'data-icon': this.icon }) } } }))
vi.mock('@vue-flow/node-toolbar', () => ({ NodeToolbar: { name: 'NodeToolbar', render() { return null } } }))

const { default: WfNode } = await import('./WfNode.vue')
const { WF_CANVAS } = await import('./wfCanvasContext')


function ctxWith(view = {}) {
  return {
    nodeView: () => ({ state: 'configured', issue: '', error: '', mark: null, hunk: null, ghost: false, readOnly: false, running: false, connected: new Set(), ...view }),
    edgeView: () => ({}), singleSelected: () => false,
    open: vi.fn(), pick: vi.fn(), testUntil: vi.fn(), rename: vi.fn(), duplicate: vi.fn(), remove: vi.fn(), toggleOff: vi.fn(), accept: vi.fn(), reject: vi.fn(),
  }
}
const card = (props, ctx = ctxWith()) => ({ w: mount(WfNode, { props: { id: 'r1', ...props }, global: { provide: { [WF_CANVAS]: ctx } } }), ctx })
const sources = (w) => w.findAll('.vf-handle--source').map((x) => x.attributes('data-handle'))
const routes = [{ id: 'route_1', label: 'Big orders' }, { id: 'route_2', label: '' }, { id: 'route_3', label: 'EU' }]

describe('a router on the canvas', () => {
  it('draws one output per route plus fallback, each labelled, and the card grows to fit them', () => {
    const { w } = card({ type: 'logic.router', data: { label: 'Route orders', routes, fallback: true } })
    expect(sources(w)).toEqual(['route_1', 'route_2', 'route_3', 'fallback'])
    expect(w.findAll('.wf-h-label').map((x) => x.text())).toEqual(['Big orders', 'Route 2', 'EU', 'Fallback'])
    expect(w.find('.wf-node').attributes('style')).toContain('height: 184px')   // 4 outputs x 44 px + 8
  })

  // ADM-1413 live check: three routes connected to one step drew their labels on the card AND on the connections,
  // on top of each other. A connected route's label is on its connection (WfEdge), only a free one's on the card.
  it('shows a route label on the card only while the route is free; a condition keeps its labels when connected', () => {
    const { w } = card({ type: 'logic.router', data: { label: 'Route orders', routes, fallback: true } }, ctxWith({ connected: new Set(['route_1', 'fallback']) }))
    expect(w.findAll('.wf-h-label').map((x) => x.text())).toEqual(['Route 2', 'EU'])
    const cond = card({ type: 'logic.condition', data: { expression: '1' } }, ctxWith({ connected: new Set(['true', 'false']) })).w
    expect(cond.findAll('.wf-h-label').map((x) => x.text())).toEqual(['true', 'false'])
  })

  it('keeps 44 px between neighbouring routes, so their lines and labels never meet', () => {
    const two = card({ type: 'logic.router', data: { routes: routes.slice(0, 2), fallback: false } }).w
    expect(two.find('.wf-node').attributes('style')).toContain('height: 96px')
  })

  it('each free route has its + that picks on that route; a connected one has none', async () => {
    const { w, ctx } = card({ type: 'logic.router', data: { label: 'Route orders', routes, fallback: false } }, ctxWith({ connected: new Set(['route_1']) }))
    expect(sources(w)).toEqual(['route_1', 'route_2', 'route_3'])
    expect(w.find('button[aria-label="Add a step on the Big orders branch of Route orders"]').exists()).toBe(false)
    await w.find('button[aria-label="Add a step on the EU branch of Route orders"]').trigger('click')
    expect(ctx.pick).toHaveBeenCalledWith({ mode: 'from', source: { nodeId: 'r1', handle: 'route_3' } })
  })

  it('a router with no routes and no fallback has the one plain output; a condition still has true / false', () => {
    expect(sources(card({ type: 'logic.router', data: { routes: [], fallback: false } }).w)).toEqual([''])
    const { w } = card({ type: 'logic.condition', data: { expression: '1' } })
    expect(sources(w)).toEqual(['true', 'false'])
    expect(w.findAll('.wf-h-label').map((x) => x.text())).toEqual(['true', 'false'])
  })
})

describe('iterations', () => {
  it('shows ×n when the step ran more than once in the shown run, nothing otherwise', () => {
    expect(card({ type: 'action.http', data: {} }, ctxWith({ iterations: 10 })).w.find('.wf-node__iter').text()).toBe('×10')
    expect(card({ type: 'action.http', data: {} }, ctxWith({ iterations: 1 })).w.find('.wf-node__iter').exists()).toBe(false)
    expect(card({ type: 'action.http', data: {} }).w.find('.wf-node__iter').exists()).toBe(false)
  })
})
