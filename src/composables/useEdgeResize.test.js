// @vitest-environment jsdom
// Resizing a panel by one of its edges (the Workflow Builder's console and AI panel): drag with the pointer, or the
// arrow keys on the focused edge (Shift for bigger steps), Home and End; always within the panel's bounds.
import { describe, it, expect, vi } from 'vitest'
import { useEdgeResize } from './useEdgeResize'

function make(opts) {
  let size = opts.start
  const commit = vi.fn()
  const r = useEdgeResize({ size: () => size, set: (v) => { size = v }, commit, ...opts })
  return { r, commit, get: () => size }
}
const key = (k, shiftKey = false) => ({ key: k, shiftKey, preventDefault: vi.fn() })
const move = (type, props) => window.dispatchEvent(Object.assign(new Event(type), props))

describe('useEdgeResize', () => {
  it('a right edge grows with ArrowRight and the pointer moving right, within min and max, and commits', () => {
    const { r, commit, get } = make({ start: 400, min: 300, max: () => 600, axis: 'x', grow: 1 })
    r.onKey(key('ArrowRight'))
    expect(get()).toBe(416)
    r.onKey(key('ArrowLeft', true))
    expect(get()).toBe(352)
    r.onKey(key('End'))
    expect(get()).toBe(600)
    r.onKey(key('Home'))
    expect(get()).toBe(300)
    expect(commit).toHaveBeenCalledTimes(4)
    const other = key('a')
    r.onKey(other)
    expect(other.preventDefault).not.toHaveBeenCalled()

    r.start({ clientX: 100, button: 0, preventDefault: vi.fn() })
    expect(document.body.style.userSelect).toBe('none')          // no text is selected while dragging
    move('pointermove', { clientX: 180 })
    expect(get()).toBe(380)
    move('pointermove', { clientX: 900 })
    expect(get()).toBe(600)
    move('pointerup', {})
    expect(document.body.style.userSelect).toBe('')
    expect(commit).toHaveBeenCalledTimes(5)
    move('pointermove', { clientX: 100 })
    expect(get()).toBe(600)                                       // the drag ended
  })

  it('a top edge grows with ArrowUp and the pointer moving up', () => {
    const { r, get } = make({ start: 240, min: 120, max: 500, axis: 'y', grow: -1 })
    r.onKey(key('ArrowUp'))
    expect(get()).toBe(256)
    r.onKey(key('ArrowDown'))
    expect(get()).toBe(240)
    r.start({ clientY: 400, button: 0, preventDefault: vi.fn() })
    move('pointermove', { clientY: 300 })
    expect(get()).toBe(340)
    move('pointerup', {})
  })

  it('ignores a drag started with another mouse button', () => {
    const { r, get } = make({ start: 400, min: 300, max: 600, axis: 'x', grow: 1 })
    r.start({ clientX: 100, button: 2, preventDefault: vi.fn() })
    move('pointermove', { clientX: 200 })
    expect(get()).toBe(400)
  })
})
