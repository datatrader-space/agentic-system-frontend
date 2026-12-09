<!--
  One connection on the canvas (plan §3.2): a 40 px hover target, and in the middle a + (insert a step here) and a
  delete button, both `nodrag nopan` so a click never pans the canvas. After a run a connection whose source
  succeeded is drawn in the success colour, with the item count when the source returned a list. A connection that
  goes backwards (its target left of its source) loops under the source instead of crossing the cards. An AI Agent's
  attachment (a Model, Memory or Tool node, ADM-1471) is dashed, runs straight up to its port, and has no + (only Detach).

  A connection's label (a Router route's words, ADM-1413) sits at its SOURCE end, just right of the output it leaves,
  not in the middle: connections from neighbouring routes to one step meet in the middle, so labels there overlap.
  Labels are in the canvas (they zoom with it); below 60 % zoom they are scaled back up to stay legible
  (`--wf-label-boost`, set by the canvas).

  A retry connection (ADM-1520, automius.js) goes BACK to an earlier step: always drawn as a dashed loop under the
  cards, labelled "Retry up to N times on failure", with Edit (opens the step it leaves, where its settings are) and
  Delete. One whose target is no longer before its source is drawn in the error colour, with the reason.

  Every wire is dotted and coloured by its kind (`kind-*`: standard indigo, success emerald, error/fallback rose, an AI
  Agent's Model/Memory/Tool violet with finer dots). In a run (`run-*`): idle wires are soft; a wire data is passing
  along brightens, its dots march toward the target and a glowing light walks along it; after the step ends it stays
  green (succeeded) or red (failed), a skipped one muted, until the next run.
-->
<template>
  <BaseEdge :id="id" :path="path[0]" :marker-end="markerEnd" :interaction-width="0" :class="edgeClass" />
  <!-- While data passes along the wire, a glowing light walks from its source to its target (n8n-style). Hidden for
       people who ask for reduced motion (workflow-builder.css); the steps' own status badges say the same in words. -->
  <circle v-if="flowing" class="wf-edge-orb" :class="`kind-${view.kind || 'standard'}`" r="4" aria-hidden="true">
    <animateMotion :path="path[0]" dur="1.1s" repeatCount="indefinite" rotate="auto" />
  </circle>
  <path
    class="wf-edge-hit"
    :d="path[0]"
    fill="none"
    stroke="transparent"
    stroke-width="40"
    @pointerenter="setHover(true)"
    @pointerleave="setHover(false)"
  />
  <EdgeLabelRenderer>
    <div
      v-if="label" class="wf-edge-src" :class="{ [`mark-${view.mark}`]: !!view.mark }"
      :style="{ transform: `translate(${props.sourceX + 12}px, ${props.sourceY}px) translateY(-50%)` }"
    ><span class="wf-edge-label" :title="label">{{ label }}</span></div>
    <div
      class="wf-edge-mid nodrag nopan"
      :class="{ 'is-open': controlsVisible, [`mark-${view.mark}`]: !!view.mark }"
      :style="{ transform: `translate(-50%, -50%) translate(${path[1]}px, ${path[2]}px)` }"
      @pointerenter="setHover(true)"
      @pointerleave="setHover(false)"
      @focusin="setHover(true)"
      @focusout="setHover(false)"
    >
      <span v-if="view.items != null" class="wf-edge-items">{{ view.items === 1 ? '1 item' : `${view.items} items` }}</span>
      <template v-if="view.mark && view.hunk != null">
        <span class="wf-edge-sign" :class="`is-${view.mark}`" aria-hidden="true">{{ view.mark === 'add' ? '+' : view.mark === 'remove' ? '−' : '~' }}</span>
        <button type="button" class="wf-hunk-btn is-accept" :aria-label="`Accept the proposed ${view.mark === 'remove' ? 'removal' : 'connection'} from ${from} to ${to}`" title="Accept" @click.stop="ctx.accept(view.hunk)"><Icon icon="lucide:check" aria-hidden="true" /></button>
        <button type="button" class="wf-hunk-btn is-reject" :aria-label="`Reject the proposed ${view.mark === 'remove' ? 'removal' : 'connection'} from ${from} to ${to}`" title="Reject" @click.stop="ctx.reject(view.hunk)"><Icon icon="lucide:x" aria-hidden="true" /></button>
      </template>
      <template v-else-if="view.retry">
        <span v-if="view.retry.problem" class="wf-edge-warn" role="img" :aria-label="view.retry.problem" :title="view.retry.problem"><Icon icon="lucide:triangle-alert" aria-hidden="true" /></span>
        <template v-if="!view.ghost && !view.readOnly">
          <button type="button" class="wf-edge-btn" :aria-label="`Edit the retry from ${from} back to ${to}`" title="Edit retry" @click.stop="ctx.open(props.source)"><Icon icon="lucide:settings-2" aria-hidden="true" /></button>
          <button type="button" class="wf-edge-btn is-danger" :aria-label="`Delete the retry from ${from} back to ${to}`" title="Delete retry" @click.stop="ctx.remove({ edgeIds: [id] })"><Icon icon="lucide:trash-2" aria-hidden="true" /></button>
        </template>
      </template>
      <template v-else-if="!view.ghost && !view.readOnly">
        <button v-if="!view.attach" type="button" class="wf-edge-btn" :aria-label="`Insert a step between ${from} and ${to}`" title="Insert a step here" @click.stop="ctx.pick({ mode: 'insert', edgeId: id })"><Icon icon="lucide:plus" aria-hidden="true" /></button>
        <button type="button" class="wf-edge-btn is-danger" :aria-label="view.attach ? `Detach ${from} from ${to}` : `Delete the connection from ${from} to ${to}`" :title="view.attach ? 'Detach' : 'Delete connection'" @click.stop="ctx.remove({ edgeIds: [id] })"><Icon icon="lucide:trash-2" aria-hidden="true" /></button>
      </template>
    </div>
  </EdgeLabelRenderer>
</template>

<script setup>
import { computed, inject, ref, onBeforeUnmount } from 'vue'
import { Icon } from '@iconify/vue'
import { BaseEdge, EdgeLabelRenderer, getBezierPath, getSmoothStepPath } from '@xyflow/vue'
import { WF_CANVAS } from './wfCanvasContext'
import { isBackwards, loopPath } from './wfLayout'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

defineOptions({ inheritAttrs: false })
const props = defineProps({
  id: { type: String, required: true },
  source: { type: String, required: true },
  target: { type: String, required: true },
  sourceX: { type: Number, required: true },
  sourceY: { type: Number, required: true },
  targetX: { type: Number, required: true },
  targetY: { type: Number, required: true },
  sourcePosition: { type: String, default: 'right' },
  targetPosition: { type: String, default: 'left' },
  markerEnd: { type: String, default: undefined },
  label: { type: [String, Object], default: '' },
  selected: { type: Boolean, default: false },
})

const ctx = inject(WF_CANVAS)
const view = computed(() => ctx.edgeView(props.id))
// The steps' titles name the buttons ("Insert a step between Fetch and Summarise"); their ids when untitled.
const from = computed(() => view.value.from || props.source)
const to = computed(() => view.value.to || props.target)

const path = computed(() => {
  const { sourceX: sx, sourceY: sy, targetX: tx, targetY: ty } = props
  // An AI Agent's attachment (ADM-1471) runs up from the attached card to the agent's port: never a loop.
  if (view.value.retry || (!view.value.attach && isBackwards(sx, tx))) return loopPath(sx, sy, tx, ty)
  // A long jump, or one to another row (an error or fallback branch), goes as a rounded step path along the gaps
  // between the rows instead of a curve straight across the cards between (owner 2026-12-09).
  if (!view.value.attach && (Math.abs(tx - sx) > LONG_JUMP || Math.abs(ty - sy) > OTHER_ROW)) {
    return getSmoothStepPath({ sourceX: sx, sourceY: sy, targetX: tx, targetY: ty, sourcePosition: props.sourcePosition,
      targetPosition: props.targetPosition, borderRadius: 16, offset: 24 })
  }
  return getBezierPath({ sourceX: sx, sourceY: sy, targetX: tx, targetY: ty, sourcePosition: props.sourcePosition, targetPosition: props.targetPosition })
})

const LONG_JUMP = 350
const OTHER_ROW = 120

const edgeClass = computed(() => ({
  'wf-edge': true,
  'is-ran': view.value.ran,
  'is-ghost': view.value.ghost,
  'is-attach': !!view.value.attach,
  'is-retry': !!view.value.retry,
  'is-retry-bad': !!view.value.retry?.problem,
  [`mark-${view.value.mark}`]: !!view.value.mark,
  // The wire's colour by its kind, and its part in the run shown (WfCanvas edgeViews).
  [`kind-${view.value.kind || 'standard'}`]: true,
  [`run-${view.value.run || 'idle'}`]: true,
  // Hovering a step or a wire lights its wires and dims the others (WfCanvas edgeViews).
  'is-lit': !!view.value.lit,
  'is-dim': !!view.value.dim,
}))
const flowing = computed(() => view.value.run === 'running' && !view.value.ghost)

const hovered = ref(false)
let timer = null
function setHover(on) {
  clearTimeout(timer)
  if (on) { hovered.value = true; ctx.hover?.('edge', props.id) }
  else timer = setTimeout(() => { hovered.value = false; ctx.hover?.('edge', null, props.id) }, 200)
}
onBeforeUnmount(() => clearTimeout(timer))
// A proposed connection shows only its +/-/~ sign until it is hovered, focused or selected: with its Accept and Reject
// always out, a proposal of many steps buried its own wiring under buttons (live 2026-12-04). Its steps keep their buttons.
const controlsVisible = computed(() => hovered.value || props.selected)
</script>
