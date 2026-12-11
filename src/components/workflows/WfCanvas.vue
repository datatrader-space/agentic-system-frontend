<!--
  The workflow canvas (plan §3.1, §3.2, D1), on @xyflow/vue 2.x (ADM-1336). The canvas only DRAWS the document: the
  nodes and edges bound with v-model are rebuilt from useWorkflowDoc on every change (keeping each node's selection,
  and its place while it is being dragged), and every edit goes back through useWorkflowHistory, so every change can
  be undone. Nothing is deleted by the canvas itself: `onBeforeDelete` sends any deletion to the builder's confirm and
  history and refuses it here. Run state comes only from useWorkflowRun.

  Large graphs render only what is visible (F18). Connections are strict (2.x's default: source to target) and carry
  ids of our own. The agent's proposed steps are drawn as "ghosts" next to the document's own: not draggable, not
  editable, each with Accept and Reject.

  NOTES (ADM-1413 plan §10.1) are drawn as their own node type (WfNote, ids `note:<uuid>`): they pan, zoom and drag
  with the steps but are never a step. Every note change is a history operation (add_note / update_note /
  remove_note), and a selection, Delete or a keyboard step never treats a note as a step.
-->
<template>
  <div ref="wrap" class="wfb-canvas" :style="{ '--wf-label-boost': labelBoost }" @focusin="onFocusIn">
    <VueFlow
      v-model:nodes="nodes"
      v-model:edges="edges"
      class="wfb-flow"
      :node-types="nodeTypes"
      :edge-types="edgeTypes"
      :snap-to-grid="true"
      :snap-grid="[GRID, GRID]"
      :only-render-visible-elements="true"
      :delete-key-code="null"
      :disable-keyboard-a11y="true"
      :zoom-on-double-click="false"
      :min-zoom="0.2"
      :max-zoom="2"
      :nodes-focusable="true"
      :edges-focusable="true"
      :edges-reconnectable="false"
      :is-valid-connection="isValidConnection"
      :on-before-delete="onBeforeDelete"
      :aria-label-config="ARIA_LABELS"
      @connect="onConnect"
      @connect-end="onConnectEnd"
      @node-drag-start="onDragStart"
      @node-drag-stop="onDragStop"
      @node-double-click="onNodeDoubleClick"
      @move-start="showMinimap"
      @move="showMinimap"
      @move-end="onMoveEnd"
      @nodes-initialized="onNodesInitialized"
    >
      <Background variant="dots" :gap="GRID" :size="1.4" />
      <MiniMap
        class="wfb-minimap"
        :class="{ 'is-visible': minimapVisible }"
        position="bottom-left"
        :pannable="true"
        :zoomable="true"
        :node-class-name="minimapClass"
        :node-border-radius="4"
        aria-label="Workflow overview map"
        @mouseenter="holdMinimap(true)"
        @mouseleave="holdMinimap(false)"
      />
    </VueFlow>
    <p :id="helpId" class="wf-sr">Press Enter to open a step, Delete to remove the selection, and the arrow keys to go to the neighbouring step.</p>
  </div>
</template>

<script setup>
import { computed, markRaw, nextTick, onBeforeUnmount, provide, ref, unref, useId, watch } from 'vue'
import { Background, MiniMap, VueFlow, setupVueFlow } from '@xyflow/vue'
import '@xyflow/vue/style.css'
import WfNode from './WfNode.vue'
import WfNote from './WfNote.vue'
import WfEdge from './WfEdge.vue'
import { edgeKind, edgeRun } from './wfEdgeState'
import WfAttachedNode from './WfAttachedNode.vue'
import { AI_PORTS, ATTACH_HANDLE, attachConnectionValid, isAttachEdge, portById } from './aiAttach'
import { aiCanvasContext } from './wfAiCanvas'
import { isRetryEdge, retryEdgeProblem, retryLabel } from './automius'
import { WF_CANVAS } from './wfCanvasContext'
import { GRID, tidyOps } from './wfLayout'
import { nodeTitle } from './wfNodeData'
import { withInputPrefill } from './settings/stepInput'
import { WF_TYPES, wfCategory } from '@/config/wfNodeDefinitions'
import { nodeStatusState, nodeAriaLabel } from '@/utils/wfNodeView'
import { ancestorIds, newEdgeId } from '@/utils/wfVarExpr'
import { edgeRouteLabel } from '@/utils/wfRouter'
import * as wf from '@/utils/wfFlow'
import { notify } from '@/composables/useNotify'

const props = defineProps({
  doc: { type: Object, required: true },
  history: { type: Object, required: true },
  run: { type: Object, required: true },
  proposal: { type: Object, default: null },
  // While the page is loading or failed to load, nothing on the canvas may be edited.
  readOnly: { type: Boolean, default: false },
  // False for a viewer (ADM-1339): no "Test up to here" on a step. The server refuses a viewer's run anyway.
  canRun: { type: Boolean, default: true },
})
const emit = defineEmits(['open', 'pick', 'test-until', 'rename', 'duplicate', 'remove', 'toggle-off', 'announce'])

const uid = useId()
const helpId = `wfb-node-help-${uid}`
// This component renders the <VueFlow>: setupVueFlow() makes its store and gives this setup the instance (actions,
// computed getters, event hooks); the <VueFlow> below uses the same store.
const flow = setupVueFlow({ id: `wfb-${uid}` })
const wrap = ref(null)

// A connection dot is not a control of its own (it is dragged with the pointer; the keyboard connects through the step
// window): 2.x's default aria-label "Handle" on a role-less <div> is a prohibited ARIA attribute (axe, serious), so it
// is left out, as in 1.x. Each step card carries its own label.
const ARIA_LABELS = { 'handle.ariaLabel': undefined }
const NOTE_TYPE = 'wf-note'
const NOTE_PREFIX = 'note:'
const isNoteId = (id) => String(id || '').startsWith(NOTE_PREFIX)
// An AI Agent's attached nodes (Model, Memory, Tool: ADM-1471, aiAttach.js) are drawn as small attached cards.
const ATTACHED_CARDS = Object.fromEntries(AI_PORTS.map((p) => [p.type, markRaw(WfAttachedNode)]))
const nodeTypes = { ...Object.fromEntries(WF_TYPES.map((t) => [t, markRaw(WfNode)])), ...ATTACHED_CARDS, [NOTE_TYPE]: markRaw(WfNote) }
const edgeTypes = { wf: markRaw(WfEdge) }

// ── what is drawn ──
const docNodes = computed(() => props.doc.nodes.value)
const docEdges = computed(() => props.doc.edges.value)
const docNotes = computed(() => unref(props.doc.notes) || [])
const ghostNodes = computed(() => unref(props.proposal?.ghostNodes) || [])
const ghostEdges = computed(() => unref(props.proposal?.ghostEdges) || [])
const nodeMarks = computed(() => unref(props.proposal?.nodeMarks) || {})
const edgeMarks = computed(() => unref(props.proposal?.edgeMarks) || {})
// The pending change about each node or edge: `hunks[i].target` names it (useWorkflowProposal). A connection that
// goes away with a removed step has a mark but no change of its own: it is accepted with the step.
const hunkById = computed(() => {
  const out = {}
  for (const h of unref(props.proposal?.hunks) || []) {
    if (h?.state === 'pending' && h.target?.id != null && out[h.target.id] == null) out[h.target.id] = h.index
  }
  return out
})
const ghostNodeIds = computed(() => new Set(ghostNodes.value.map((n) => n.id)))
const ghostEdgeIds = computed(() => new Set(ghostEdges.value.map((e) => e.id)))
const states = computed(() => props.run.nodeStates.value || {})
// How many times each step ran in the shown run, once per item of an Iterator (node_runs `iterations`, plan §9.1).
const iterationsById = computed(() => {
  const out = {}
  for (const nr of unref(props.run.shownRun)?.node_runs || []) {
    if (nr?.node_id && Number.isInteger(nr.iterations)) out[nr.node_id] = nr.iterations
  }
  return out
})

const nodeViews = computed(() => {
  const issues = props.doc.issues.value || {}
  const connected = {}
  for (const e of docEdges.value) (connected[e.source] ||= new Set()).add(e.sourceHandle || '')
  const running = !!props.run.running.value
  const out = {}
  const all = [...docNodes.value.map((n) => [n, false]), ...ghostNodes.value.map((n) => [n, true])]
  for (const [n, ghost] of all) {
    const s = ghost ? null : states.value[n.id]
    out[n.id] = {
      state: nodeStatusState(n.type, n.data, { status: s?.status || null, invalid: !ghost && !!issues[n.id] }),
      issue: ghost ? '' : (issues[n.id] || ''),
      error: s?.error || '',
      mark: nodeMarks.value[n.id] || (ghost ? 'add' : null),
      hunk: hunkById.value[n.id] ?? null,
      ghost,
      readOnly: props.readOnly,
      canRun: props.canRun,
      running,
      connected: connected[n.id] || new Set(),
      iterations: ghost ? null : (iterationsById.value[n.id] ?? null),
    }
  }
  return out
})
const EMPTY_VIEW = { state: 'configured', issue: '', error: '', mark: null, hunk: null, ghost: false, readOnly: true, running: false, connected: new Set() }

function itemsOf(output) {
  if (Array.isArray(output)) return output.length
  if (Array.isArray(output?.items)) return output.items.length
  if (Array.isArray(output?.result)) return output.result.length
  return null
}
// What the pointer is over (a step or a wire): its wires are lit and every other wire dimmed, so a path is easy to
// follow in a big workflow (owner 2026-12-09).
const hoverTarget = ref(null)
function hover(kind, id, leaving = null) {
  if (id) hoverTarget.value = { kind, id }
  else if (!leaving || (hoverTarget.value?.kind === kind && hoverTarget.value?.id === leaving)) hoverTarget.value = null
}
// While a frame workflow's test runs (the Run panel, ADM-1517), each frame passes along every wire it went through:
// those wires flow, as a running step's wires do in a run.
function flowingWhileLive(state) { return unref(props.run.frameLive) && state === 'succeeded' ? 'running' : state }
const edgeViews = computed(() => {
  const out = {}
  const h = hoverTarget.value
  for (const e of [...docEdges.value, ...ghostEdges.value]) {
    const ghost = ghostEdgeIds.value.has(e.id)
    const src = states.value[e.source]
    const ran = !ghost && src?.status === 'succeeded' && !!states.value[e.target]?.status
    out[e.id] = {
      ghost, readOnly: props.readOnly, ran, from: titleOf(e.source), to: titleOf(e.target), attach: isAttachEdge(e),
      kind: edgeKind(e), run: ghost ? 'idle' : flowingWhileLive(edgeRun(states.value, e, isAttachEdge(e))),
      lit: !!h && (h.kind === 'edge' ? h.id === e.id : e.source === h.id || e.target === h.id),
      dim: !!h && !(h.kind === 'edge' ? h.id === e.id : e.source === h.id || e.target === h.id),
      // A retry connection (ADM-1520): back to an earlier step, with what is wrong with it ('' when nothing).
      retry: isRetryEdge(e) ? { problem: ghost ? '' : retryEdgeProblem(e, { nodes: docNodes.value, edges: docEdges.value }) } : null,
      items: ran ? itemsOf(src.output) : null,
      mark: edgeMarks.value[e.id] || (ghost ? 'add' : null),
      hunk: hunkById.value[e.id] ?? null,
    }
  }
  return out
})

const nodeOf = (id) => docNodes.value.find((x) => x.id === id) || ghostNodes.value.find((x) => x.id === id)
const titleOf = (id) => {
  const n = nodeOf(id)
  return n ? nodeTitle(n.type, n.data) : id
}
// A connection out of a router's route carries the route's label (ADM-1413); every other one its own label, if any.
const edgeLabel = (e) => (isRetryEdge(e) ? retryLabel(e) : e.label || edgeRouteLabel(nodeOf(e.source), e.sourceHandle))
const edgeAria = (e) => (isRetryEdge(e)
  ? `${retryLabel(e)}: from ${titleOf(e.source)} back to ${titleOf(e.target)}`
  : `Connection from ${titleOf(e.source)}${e.sourceHandle ? ` (${edgeRouteLabel(nodeOf(e.source), e.sourceHandle) || e.sourceHandle})` : ''} to ${titleOf(e.target)}`)
const ranTimes = (id) => (iterationsById.value[id] > 1 ? `, ran ${iterationsById.value[id]} times` : '')

const flowNodes = computed(() => [
  ...docNodes.value.map((n) => ({
    id: n.id, type: n.type, position: { ...n.position }, data: n.data,
    draggable: !props.readOnly, connectable: !props.readOnly,
    ariaLabel: `${nodeAriaLabel(n.type, n.data, nodeViews.value[n.id].state)}${ranTimes(n.id)}`,
    domAttributes: { 'aria-describedby': helpId },
  })),
  ...ghostNodes.value.map((n) => ({
    id: n.id, type: n.type, position: { ...n.position }, data: n.data,
    draggable: false, selectable: false, connectable: false, focusable: false, class: 'is-ghost-node',
    ariaLabel: `Proposed ${nodeAriaLabel(n.type, n.data, 'configured')}`,
  })),
  ...docNotes.value.map((n) => ({
    id: `${NOTE_PREFIX}${n.id}`, type: NOTE_TYPE, position: { x: n.x, y: n.y },
    data: { noteId: n.id, text: n.text, color: n.color, readOnly: props.readOnly },
    draggable: !props.readOnly, selectable: false, connectable: false, focusable: false, class: 'is-note',
    ariaLabel: 'Note',
  })),
])
const flowEdges = computed(() => [
  ...docEdges.value.map((e) => ({
    id: e.id, source: e.source, target: e.target, type: 'wf',
    sourceHandle: e.sourceHandle || null, targetHandle: e.targetHandle || null, label: edgeLabel(e),
    ariaLabel: edgeAria(e),
  })),
  ...ghostEdges.value.map((e) => ({
    id: e.id, source: e.source, target: e.target, type: 'wf',
    sourceHandle: e.sourceHandle || null, targetHandle: e.targetHandle || null, label: edgeLabel(e),
    selectable: false, focusable: false, ariaLabel: `Proposed connection from ${titleOf(e.source)} to ${titleOf(e.target)}`,
  })),
])
// What <VueFlow> draws (v-model): rebuilt from the document on every change. The canvas's own state of a node is kept
// across a rebuild: its selection, its measured size, and its place while it is being dragged (a run's status can
// change the document's view of a node mid-drag; the drag ends in one history entry, onDragStop).
const nodes = ref([])
const edges = ref([])
watch([flowNodes, flowEdges], ([nextNodes, nextEdges]) => {
  const was = new Map(nodes.value.map((n) => [n.id, n]))
  nodes.value = nextNodes.map((n) => {
    const p = was.get(n.id)
    if (!p) return n
    return { ...n, selected: p.selected, measured: p.measured, ...(p.dragging ? { position: p.position, dragging: true } : {}) }
  })
  const selectedEdges = new Set(edges.value.filter((e) => e.selected).map((e) => e.id))
  edges.value = nextEdges.map((e) => (selectedEdges.has(e.id) ? { ...e, selected: true } : e))
}, { immediate: true })

// ── the context the cards read ──
const ai = aiCanvasContext({ nodes: () => docNodes.value, edges: () => docEdges.value, readOnly: () => props.readOnly, history: props.history, emit })
provide(WF_CANVAS, {
  nodeView: (id) => nodeViews.value[id] || EMPTY_VIEW,
  hover,
  edgeView: (id) => edgeViews.value[id] || { ghost: false, readOnly: true, ran: false, items: null, mark: null, hunk: null, kind: 'standard', run: 'idle' },
  singleSelected: (id) => {
    const sel = nodes.value.filter((n) => n.selected)
    return sel.length === 1 && sel[0].id === id
  },
  open: (id) => emit('open', id),
  pick: (ctx) => { if (!props.readOnly) emit('pick', ctx) },
  testUntil: (id) => { if (props.canRun) emit('test-until', id) },
  rename: (id) => emit('rename', id),
  duplicate: (id) => emit('duplicate', id),
  remove: (target) => { if (!props.readOnly) emit('remove', target) },
  toggleOff: (id) => { if (!props.readOnly) emit('toggle-off', [id]) },
  accept: (i) => props.proposal?.accept(i),
  reject: (i) => props.proposal?.reject(i),
  noteChange: (id, patch, label = 'Edit note') => { if (!props.readOnly) runNote(label, [{ op: 'update_note', id, patch }]) },
  noteRemove: (id) => { if (!props.readOnly && runNote('Delete note', [{ op: 'remove_note', id }])) emit('announce', 'Note deleted.') },
  ...ai,
})
function runNote(label, ops) {
  try {
    props.history.run(label, ops)
    return true
  } catch (e) {
    notify.error(e.message)
    return false
  }
}

// ── connecting ──
// Vue Flow asks this for a connection being drawn AND for every edge it is given (setEdges). An edge it is given is
// already in the document (or proposed) and is drawn as it is; only a new connection is judged.
function isValidConnection(c) {
  if (c.id && (docEdges.value.some((e) => e.id === c.id) || ghostEdgeIds.value.has(c.id))) return true
  if (props.readOnly || !c.source || !c.target || c.source === c.target) return false
  if (ghostNodeIds.value.has(c.source) || ghostNodeIds.value.has(c.target)) return false
  const handle = c.sourceHandle || null
  if (docEdges.value.some((e) => e.source === c.source && e.target === c.target && (e.sourceHandle || null) === handle)) return false
  // An AI Agent's port takes only its own kind of attached node (aiAttach.js); a step connection never lands on one.
  const attach = attachConnectionValid(c, docNodes.value, docEdges.value)
  if (attach !== null) return attach
  // No loops: the engine runs a graph without cycles, so a connection back to an ancestor is refused here.
  return !ancestorIds(c.source, docEdges.value).has(c.target)
}

// ── deleting: never by the canvas itself ──
// A deletion @xyflow/vue would start goes to the builder (which asks, then records it in the history, so it can be
// undone) and is refused here; the step leaves the canvas when it leaves the document.
function onBeforeDelete({ nodes: asked = [], edges: askedEdges = [] }) {
  const nodeIds = asked.map((n) => n.id).filter((id) => !ghostNodeIds.value.has(id) && !isNoteId(id))
  const edgeIds = askedEdges.map((e) => e.id).filter((id) => !ghostEdgeIds.value.has(id))
  if (!props.readOnly && (nodeIds.length || edgeIds.length)) emit('remove', { nodeIds, edgeIds })
  return false
}

function onConnect(c) {
  if (!isValidConnection(c)) return
  const edge = { id: newEdgeId(c.source, c.target, docEdges.value.map((e) => e.id), c.sourceHandle || null), source: c.source, target: c.target }
  if (c.sourceHandle) edge.sourceHandle = c.sourceHandle
  if (c.targetHandle) edge.targetHandle = c.targetHandle
  try {
    // A Model call or Run agent step connected after another reads that step's output (ADM-1470, stepInput.js).
    props.history.run('Connect', withInputPrefill([{ op: 'add_edge', edge }], docNodes.value))
    emit('announce', `Connected ${titleOf(c.source)} to ${titleOf(c.target)}.`)
  } catch (e) {
    notify.error(e.message)
  }
}
// A connection dropped on the empty canvas opens the picker there and connects the new step (plan §3.1). 2.x hands
// the final connection state: where it started (`fromHandle`) and the handle it ended on (`toHandle`, null on the pane).
function onConnectEnd({ event, connectionState } = {}) {
  const from = connectionState?.fromHandle
  if (!from || connectionState.toHandle || props.readOnly || !event) return
  const target = event.target instanceof Element ? event.target : null
  if (!target || !target.closest('.vue-flow__pane') || target.closest('.vue-flow__node, .vue-flow__handle')) return
  const pt = event.changedTouches?.[0] || event
  const p = flow.screenToFlowPosition({ x: pt.clientX, y: pt.clientY })
  // The picker opens beside the point the connection was dropped on.
  const anchor = { left: pt.clientX, top: pt.clientY, width: 0, height: 0 }
  const handle = from.id || null
  // An AI Agent's port dropped on the canvas does what its + does; an attached node's handle plugs only into a port, so
  // it adds no step (ADM-1471: a step is never connected to or from an attached node).
  if (portById(handle)) { ai.attach(from.nodeId, handle); return }
  if (handle === ATTACH_HANDLE) return
  if (from.type === 'source') {
    emit('pick', { mode: 'from', source: { nodeId: from.nodeId, handle }, position: { x: p.x, y: p.y - 32 }, anchor })
  } else {
    emit('pick', { mode: 'into', target: { nodeId: from.nodeId, handle }, position: { x: p.x - 200, y: p.y - 32 }, anchor })
  }
}

// ── moving: one undo step per drag ──
function onDragStart() { props.history.begin('Move') }
function onDragStop({ nodes }) {
  try {
    const ops = []
    for (const n of nodes || []) {
      if (isNoteId(n.id)) {
        const note = docNotes.value.find((x) => `${NOTE_PREFIX}${x.id}` === n.id)
        const x = Math.round(n.position.x)
        const y = Math.round(n.position.y)
        if (note && (note.x !== x || note.y !== y)) ops.push({ op: 'update_note', id: note.id, patch: { x, y } })
        continue
      }
      const was = docNodes.value.find((x) => x.id === n.id)
      if (!was) continue
      const position = { x: Math.round(n.position.x), y: Math.round(n.position.y) }
      if (was.position.x !== position.x || was.position.y !== position.y) ops.push({ op: 'move_node', id: n.id, position })
    }
    if (ops.length) {
      props.history.run('Move', ops)
      emit('announce', ops.length === 1 ? `Moved ${ops[0].op === 'update_note' ? 'the note' : titleOf(ops[0].id)}.` : `Moved ${ops.length} items.`)
    }
  } finally {
    props.history.end()
  }
}
function onNodeDoubleClick({ node }) { if (!ghostNodeIds.value.has(node.id)) emit('open', node.id) }

// ── viewport and minimap ──
// Connection labels zoom with the canvas; below 60 % they are scaled back up so they stay legible (never above 1:1 of
// the screen size at 60 %).
const labelBoost = computed(() => {
  const z = Number(unref(flow.viewport)?.zoom) || 1
  return z < 0.6 ? String(Math.round((0.6 / z) * 100) / 100) : '1'
})
const minimapVisible = ref(false)
let minimapTimer = null
let minimapHeld = false
// Shown while the canvas moves; it fades 1 s after the last movement (every move event restarts the second).
function showMinimap() {
  minimapVisible.value = true
  hideMinimapSoon()
}
function hideMinimapSoon() {
  clearTimeout(minimapTimer)
  minimapTimer = setTimeout(() => { if (!minimapHeld) minimapVisible.value = false }, 1000)
}
function holdMinimap(on) {
  minimapHeld = on
  if (on) showMinimap()
  else hideMinimapSoon()
}
function onMoveEnd({ viewport } = {}) {
  const v = viewport || flow.viewport.value
  props.doc.setViewport({ x: v.x, y: v.y, zoom: v.zoom })
  hideMinimapSoon()
}
onBeforeUnmount(() => clearTimeout(minimapTimer))
const minimapClass = (node) => (node.type === NOTE_TYPE ? 'wf-mm wf-mm--note' : `wf-mm wf-mm--${wfCategory(node.type)}`)

// The first view of a loaded workflow: its saved viewport on a wide screen, else the whole graph in view.
let initialViewPending = true
const stopResetWatch = props.doc.onReset(() => { initialViewPending = true })
onBeforeUnmount(stopResetWatch)
function onNodesInitialized() {
  if (!initialViewPending) return
  initialViewPending = false
  const saved = props.doc.viewport.value
  if (saved && window.innerWidth >= 1000) flow.setViewport({ x: saved.x, y: saved.y, zoom: saved.zoom })
  else wf.openView(flow, nodes.value, wrap.value)
}

// ── focus, selection, announcements ──
const nodeEl = (id) => wrap.value?.querySelector(`.vue-flow__node[data-id="${CSS.escape(id)}"]`)
function onFocusIn(event) {
  const el = event.target instanceof Element ? event.target.closest('.vue-flow__node') : null
  if (el?.dataset.id) emit('announce', el.getAttribute('aria-label') || '')
}
watch(() => nodes.value.filter((n) => n.selected).map((n) => n.id).join(','), (ids) => {
  if (!ids) return
  const list = ids.split(',')
  emit('announce', list.length === 1 ? `Selected ${titleOf(list[0])}.` : `${list.length} steps selected.`)
})

/** The id of the node or edge the focus is on, from a DOM element. */
function focusedItem(el) {
  if (!(el instanceof Element) || !wrap.value?.contains(el)) return null
  const node = el.closest('.vue-flow__node')
  if (node?.dataset.id) return isNoteId(node.dataset.id) ? { kind: 'note', id: node.dataset.id.slice(NOTE_PREFIX.length) } : { kind: 'node', id: node.dataset.id }
  const edge = el.closest('.vue-flow__edge')
  if (edge?.dataset.id) return { kind: 'edge', id: edge.dataset.id }
  return { kind: 'pane', id: null }
}

async function focusNode(id) {
  const n = nodes.value.find((x) => x.id === id)
  if (!n) return false
  if (!nodeEl(id)) {
    await wf.centerOn(flow, n)
    await nextTick()
  }
  const el = nodeEl(id)
  if (!el) return false
  el.focus()
  return true
}

/** Add a note at the middle of what is in view (one history entry). Returns the note's id, or null. */
function addNote(id) {
  if (props.readOnly) return null
  let c
  try { c = wf.centerOf(flow, wrap.value) } catch { c = { x: 0, y: 0 } }
  const note = { id, text: '', x: Math.round(c.x - 110), y: Math.round(c.y - 50), color: 'yellow' }
  if (!runNote('Add note', [{ op: 'add_note', note }])) return null
  nextTick(() => wrap.value?.querySelector(`.vue-flow__node[data-id="${CSS.escape(`${NOTE_PREFIX}${id}`)}"] textarea`)?.focus())
  return id
}

const sizeOf = (id) => wf.nodeSize(flow.getInternalNode(id))
function tidy() {
  const ops = tidyOps(docNodes.value, docEdges.value, (n) => sizeOf(n.id), { notes: docNotes.value })
  if (!ops.length) return 0
  props.history.run('Tidy up', ops)
  nextTick(() => flow.fitView(wf.FIT_VIEW))
  return ops.length
}

/**
 * Bring the pending proposal into view: its proposed steps and the steps it changes, clear of `panel` (the AI builder
 * panel drawn over the canvas's left side). False when the proposal shows nothing on the canvas.
 */
async function showProposal({ panel = null } = {}) {
  const ids = [...ghostNodes.value.map((n) => n.id), ...Object.keys(nodeMarks.value)]
  if (!ids.length || !wrap.value) return false
  await nextTick()   // the proposed steps reach the canvas; fitView waits until they are measured
  const box = wrap.value.getBoundingClientRect()
  const covered = panel instanceof Element ? wf.coveredLeft(box, panel.getBoundingClientRect()) : 0
  await flow.fitView(wf.fitBeside(ids, covered, box.width))
  return true
}

defineExpose({
  flow,
  showProposal,
  fit: () => flow.fitView(wf.FIT_VIEW),
  zoomIn: () => flow.zoomIn({ duration: 150 }),
  zoomOut: () => flow.zoomOut({ duration: 150 }),
  resetZoom: () => flow.zoomTo(1, { duration: 150 }),
  tidy,
  selectAll: () => flow.addSelectedNodes(nodes.value.filter((n) => n.selectable !== false)),
  clearSelection: () => flow.resetSelectedElements(),
  select: (ids) => wf.selectNodes(flow, nodes.value, ids),
  // The document's own selected ids (never a proposed ghost).
  selectedIds: () => {
    const { nodeIds, edgeIds } = wf.selectedIds(flow)
    return { nodeIds: nodeIds.filter((id) => !ghostNodeIds.value.has(id) && !isNoteId(id)), edgeIds: edgeIds.filter((id) => !ghostEdgeIds.value.has(id)) }
  },
  visibleCenter: () => wf.centerOf(flow, wrap.value),
  sizeOf,
  focusNode,
  focusedItem,
  addNote,
  contains: (el) => !!wrap.value && wrap.value.contains(el),
})
</script>
