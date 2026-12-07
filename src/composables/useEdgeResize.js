// Resizing a panel by one of its edges: drag the edge with the pointer, or focus it (role="separator") and use the
// arrow keys (Shift for bigger steps), Home for the smallest and End for the largest size. One copy for every panel
// edge in the Workflow Builder: the console's top edge and the AI panel's right edge.
//
//   const { start, onKey } = useEdgeResize({
//     size: () => height.value, set: (v) => { height.value = v }, min: 120, max: () => window.innerHeight * 0.7,
//     axis: 'y', grow: -1,               // the pointer moving UP grows the panel (a top edge); a right edge is axis 'x', grow 1
//     commit: () => save(height.value),  // optional: after a drag ends and after each key, e.g. to remember the size
//   })
//   <div role="separator" tabindex="0" @pointerdown="start" @keydown="onKey" />
import { getCurrentInstance, onBeforeUnmount } from 'vue'

export function useEdgeResize({ size, set, min, max, axis = 'y', grow = -1, step = 16, bigStep = 64, commit = null }) {
  const clamp = (v) => Math.round(Math.min(Math.max(min, maxOf()), Math.max(min, v)))
  function maxOf() { return typeof max === 'function' ? max() : max }
  const apply = (v) => set(clamp(v))
  const at = (e) => (axis === 'x' ? e.clientX : e.clientY)

  let drag = null
  function onMove(e) { if (drag) apply(drag.size + grow * (at(e) - drag.at)) }
  function stop() {
    if (!drag) return
    document.body.style.userSelect = drag.select
    drag = null
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
    commit?.()
  }
  function start(e) {
    if (e.button != null && e.button !== 0) return
    // While dragging, the text under the pointer is not selected.
    drag = { at: at(e), size: size(), select: document.body.style.userSelect }
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    e.preventDefault()
  }

  // The key that grows the panel is the one pointing the way the edge moves to grow it.
  const growKey = axis === 'x' ? (grow > 0 ? 'ArrowRight' : 'ArrowLeft') : (grow > 0 ? 'ArrowDown' : 'ArrowUp')
  const shrinkKey = axis === 'x' ? (grow > 0 ? 'ArrowLeft' : 'ArrowRight') : (grow > 0 ? 'ArrowUp' : 'ArrowDown')
  function onKey(e) {
    const by = e.shiftKey ? bigStep : step
    if (e.key === growKey) apply(size() + by)
    else if (e.key === shrinkKey) apply(size() - by)
    else if (e.key === 'Home') apply(min)
    else if (e.key === 'End') apply(maxOf())
    else return
    e.preventDefault()
    commit?.()
  }

  if (getCurrentInstance()) onBeforeUnmount(stop)
  return { start, onKey, stop, clamp }
}
