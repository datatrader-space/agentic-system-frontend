// @vitest-environment jsdom
// A connection: the middle + inserts a step, the delete button removes it, a run colours it (ADM-1333 plan §3.2).
import { describe, it, expect, vi } from 'vitest'
import { h } from 'vue'
import { mount } from '@vue/test-utils'

vi.mock('@xyflow/vue', () => ({
  BaseEdge: { name: 'BaseEdge', props: ['id', 'path', 'markerEnd', 'interactionWidth'], render() { return h('path', { class: 'base-edge', d: this.path }) } },
  EdgeLabelRenderer: { name: 'EdgeLabelRenderer', render() { return h('div', { class: 'labels' }, this.$slots.default?.()) } },
  getBezierPath: () => ['M 0 0 C 1 1 2 2 3 3', 50, 60],
  getSmoothStepPath: () => ['M 0 0 L 9 9', 70, 80],
}))
const { default: WfEdge } = await import('./WfEdge.vue')
const { WF_CANVAS } = await import('./wfCanvasContext')

function edge(view = {}, props = {}) {
  const ctx = {
    edgeView: () => ({ ghost: false, readOnly: false, ran: false, items: null, mark: null, hunk: null, ...view }),
    pick: vi.fn(), remove: vi.fn(), accept: vi.fn(), reject: vi.fn(),
  }
  const w = mount(WfEdge, {
    props: { id: 'e_a_b', source: 'a', target: 'b', sourceX: 0, sourceY: 0, targetX: 300, targetY: 0, ...props },
    global: { provide: { [WF_CANVAS]: ctx }, stubs: { Icon: true } },
  })
  return { w, ctx }
}

describe('WfEdge: a route label at the source end (ADM-1413)', () => {
  it('draws the label just right of the output it leaves, not in the middle with the buttons', () => {
    const { w } = edge({}, { label: 'Starts with B', sourceX: 200, sourceY: 144 })
    const src = w.get('.wf-edge-src')
    expect(src.text()).toBe('Starts with B')
    expect(src.attributes('style')).toContain('translate(212px, 144px)')
    expect(w.get('.wf-edge-mid').text()).not.toContain('Starts with B')
  })
  it('an edge with no label draws none', () => {
    expect(edge().w.find('.wf-edge-src').exists()).toBe(false)
  })
})

describe('WfEdge', () => {
  it('has a 40 px hover target', () => {
    expect(edge().w.find('.wf-edge-hit').attributes('stroke-width')).toBe('40')
  })

  it('the middle + inserts a step into this connection', async () => {
    const { w, ctx } = edge()
    const plus = w.find('[aria-label="Insert a step between a and b"]')
    expect(plus.classes()).toContain('wf-edge-btn')
    expect(w.find('.wf-edge-mid').classes()).toEqual(expect.arrayContaining(['nodrag', 'nopan']))
    await plus.trigger('click')
    expect(ctx.pick).toHaveBeenCalledWith({ mode: 'insert', edgeId: 'e_a_b' })
  })

  it('delete goes through the canvas (one delete path, D1 rule 7)', async () => {
    const { w, ctx } = edge()
    await w.find('[aria-label="Delete the connection from a to b"]').trigger('click')
    expect(ctx.remove).toHaveBeenCalledWith({ edgeIds: ['e_a_b'] })
  })

  it('shows its buttons on hover', async () => {
    const { w } = edge()
    expect(w.find('.wf-edge-mid').classes()).not.toContain('is-open')
    await w.find('.wf-edge-hit').trigger('pointerenter')
    expect(w.find('.wf-edge-mid').classes()).toContain('is-open')
  })

  it('is drawn in the success colour after a run, with the item count', () => {
    const { w } = edge({ ran: true, items: 3 })
    expect(w.find('.base-edge').classes()).toContain('is-ran')
    expect(w.find('.wf-edge-items').text()).toBe('3 items')
  })

  it('is a dotted wire coloured by its kind, and a light walks along it only while data passes', () => {
    const idle = edge({ kind: 'success', run: 'idle' }).w
    expect(idle.find('.base-edge').classes()).toEqual(expect.arrayContaining(['kind-success', 'run-idle']))
    expect(idle.find('.wf-edge-orb').exists()).toBe(false)
    const running = edge({ kind: 'error', run: 'running' }).w
    expect(running.find('.base-edge').classes()).toContain('run-running')
    const orb = running.find('.wf-edge-orb')
    expect(orb.exists()).toBe(true)
    expect(orb.classes()).toContain('kind-error')
    expect(orb.find('animateMotion').attributes('path')).toBe(running.find('.base-edge').attributes('d'))
    expect(edge({ kind: 'standard', run: 'running', ghost: true, mark: 'add' }).w.find('.wf-edge-orb').exists()).toBe(false)
  })

  it('a long jump or a wire to another row goes as a rounded step path, a short one stays a curve', () => {
    expect(edge({}, { sourceX: 0, sourceY: 0, targetX: 600, targetY: 0 }).w.find('.base-edge').attributes('d')).toBe('M 0 0 L 9 9')
    expect(edge({}, { sourceX: 0, sourceY: 0, targetX: 200, targetY: 300 }).w.find('.base-edge').attributes('d')).toBe('M 0 0 L 9 9')
    expect(edge({}, { sourceX: 0, sourceY: 0, targetX: 200, targetY: 20 }).w.find('.base-edge').attributes('d')).toBe('M 0 0 C 1 1 2 2 3 3')
  })

  it('hovering lights its wires and dims the others', () => {
    expect(edge({ lit: true }).w.find('.base-edge').classes()).toContain('is-lit')
    expect(edge({ dim: true }).w.find('.base-edge').classes()).toContain('is-dim')
  })

  it('a backwards connection loops under its source', () => {
    const { w } = edge({}, { sourceX: 500, targetX: 100, sourceY: 10, targetY: 10 })
    expect(w.find('.base-edge').attributes('d')).toMatch(/^M 500 10 C 564 10/)
  })

  it('a proposed connection offers Accept and Reject instead of + and delete', async () => {
    const { w, ctx } = edge({ ghost: true, mark: 'add', hunk: 2 })
    expect(w.find('.wf-edge-btn').exists()).toBe(false)
    await w.find('.wf-hunk-btn.is-accept').trigger('click')
    expect(ctx.accept).toHaveBeenCalledWith(2)
  })
})

describe('WfEdge: an AI Agent attachment (ADM-1471)', () => {
  it('is dashed, never a loop, and offers only Detach (no step can be inserted into it)', async () => {
    const { w, ctx } = edge({ attach: true }, { sourceX: 500, sourceY: 400, targetX: 100, targetY: 64, sourcePosition: 'top', targetPosition: 'bottom' })
    expect(w.find('.base-edge').classes()).toContain('is-attach')
    expect(w.find('.base-edge').attributes('d')).toBe('M 0 0 C 1 1 2 2 3 3')   // the bezier, not the backwards loop
    expect(w.find('[aria-label^="Insert a step"]').exists()).toBe(false)
    const detach = w.find('[aria-label="Detach a from b"]')
    await detach.trigger('click')
    expect(ctx.remove).toHaveBeenCalledWith({ edgeIds: ['e_a_b'] })
  })
})

describe('WfEdge: a retry connection (ADM-1520)', () => {
  it('is drawn as a dashed loop with Edit (opens the step it leaves) and Delete, never an insert +', async () => {
    const { w, ctx } = edge({ retry: { problem: '' }, from: 'QA', to: 'Develop' }, { source: 'qa', target: 'dev', sourceX: 400, targetX: 100 })
    ctx.open = vi.fn()
    expect(w.get('.base-edge').classes()).toContain('is-retry')
    expect(w.find('[aria-label^="Insert a step"]').exists()).toBe(false)
    await w.get('[aria-label="Edit the retry from QA back to Develop"]').trigger('click')
    expect(ctx.open).toHaveBeenCalledWith('qa')
    await w.get('[aria-label="Delete the retry from QA back to Develop"]').trigger('click')
    expect(ctx.remove).toHaveBeenCalledWith({ edgeIds: ['e_a_b'] })
  })
  it('a retry with a problem shows it, in words', () => {
    const { w } = edge({ retry: { problem: 'That step does not any more.' } })
    expect(w.get('.wf-edge-warn').attributes('aria-label')).toBe('That step does not any more.')
  })
})
