<!--
  One workflow step on the canvas (plan §3.2). n8n-style shapes (owner 2026-12-09): a step is an 84 px square with
  its icon inside and its title and ONE badge line BELOW it (`shape-box`; a trigger's left side is round, with a bolt
  before it); an AI Agent is a 230 x 84 card with its title inside and its Model, Memory, Tools and Skills ports along the bottom
  (`shape-agent`). A step's failure output is on its right side, under its other outputs, so it never meets the title.
  Every setting lives in the node window (WfNodeModal); the card shows no fields.

  The run state, the validation problem and the agent's proposal marks come from the canvas context (WF_CANVAS), never
  from the node's data (D1 rule 1). Colour is never the only signal: each state also has an icon and a word, read by
  assistive tech through the node's aria-label (set by WfCanvas from nodeAriaLabel).
-->
<template>
  <div
    class="wf-node"
    :class="[`is-${view.state}`, aiPorts ? 'shape-agent' : 'shape-box', { 'is-selected': selected, 'is-ghost': view.ghost, 'is-trigger': isTrigger, 'is-off': off, 'has-ai-ports': aiPorts, 'has-error-out': hasErrorOutput, [`mark-${view.mark}`]: !!view.mark }]"
    :style="cardStyle"
    @mouseenter="setHover(true)"
    @mouseleave="setHover(false)"
    @focusin="setHover(true)"
    @focusout="setHover(false)"
  >
    <Handle v-if="!isTrigger" type="target" :position="Position.Left" class="wf-h wf-h--in" :is-connectable="!view.ghost" />

    <span v-if="isTrigger" class="wf-node__bolt" aria-hidden="true"><Icon icon="lucide:zap" /></span>
    <span class="wf-node__tile" aria-hidden="true"><Icon :icon="icon" /></span>
    <span class="wf-node__body">
      <span class="wf-node__title" :title="title">{{ title }}</span>
      <span class="wf-node__badge" :class="{ 'is-setup': badge.needsSetup }" :title="off ? offTitle : badge.text">
        <span v-if="off" class="wf-node__off"><Icon icon="lucide:circle-slash" aria-hidden="true" />Off</span>
        <WfConnectionMark :type="type" :data="data" />
        <Icon v-if="badge.needsSetup" icon="lucide:circle-dashed" aria-hidden="true" />{{ badge.text }}
      </span>
    </span>

    <span
      v-if="showStatus"
      class="wf-node__status"
      :class="`is-${view.state}`"
      :title="view.error ? `${statusLabel}: ${view.error}` : (view.issue ? `${statusLabel}: ${view.issue}` : statusLabel)"
      aria-hidden="true"
    >
      <Icon :icon="statusIcon" />
    </span>
    <span v-if="iterations" class="wf-node__iter" :title="`Ran ${iterations} times in the last run, once per item`" aria-hidden="true">×{{ iterations.toLocaleString() }}</span>
    <span v-if="view.mark" class="wf-node__mark" :class="`is-${view.mark}`" aria-hidden="true">{{ MARK_SIGN[view.mark] }}</span>

    <!-- Outputs. An output with nothing connected shows a + that opens the picker and connects the new step. A deciding
         step (a condition's true / false, a Data table Exists step's exists / missing, a router's routes and its
         fallback, wfRouter.wfOutputHandles) has one output per branch, each labelled. -->
    <template v-if="branchHandles.length">
      <template v-for="h in branchHandles" :key="h.id">
        <Handle :id="h.id" type="source" :position="Position.Right" class="wf-h wf-h--out" :class="h.cls" :style="{ top: h.top }" :is-connectable="!view.ghost" />
        <span v-if="h.showLabel" class="wf-h-label" :class="h.labelCls" :style="{ top: h.top }" :title="h.label" aria-hidden="true">{{ h.label }}</span>
        <button
          v-if="canAdd && !view.connected.has(h.id)"
          type="button" class="wf-plus nodrag nopan" :class="h.plusCls" :style="{ top: h.top }"
          :aria-label="`Add a step on the ${h.label} branch of ${title}`" :title="`Add a step on the ${h.label} branch`"
          @click.stop="ctx.pick({ mode: 'from', source: { nodeId: id, handle: h.id } })"
        ><Icon icon="lucide:plus" aria-hidden="true" /></button>
      </template>
    </template>
    <template v-else>
      <Handle type="source" :position="Position.Right" class="wf-h wf-h--out" :style="mainOutStyle" :is-connectable="!view.ghost" />
      <button
        v-if="canAdd && !view.connected.has('')"
        type="button" class="wf-plus nodrag nopan" :style="mainOutStyle" :aria-label="`Add a step after ${title}`" title="Add the next step"
        @click.stop="ctx.pick({ mode: 'from', source: { nodeId: id, handle: null } })"
      ><Icon icon="lucide:plus" aria-hidden="true" /></button>
    </template>
    <template v-if="hasErrorOutput">
      <Handle id="error" type="source" :position="aiPorts ? Position.Bottom : Position.Right" class="wf-h wf-h--error" :style="errorStyle" :is-connectable="!view.ghost" />
      <span class="wf-h-label wf-h-label--error" :style="errorStyle" aria-hidden="true">on error</span>
      <button
        v-if="canAdd && !view.connected.has('error')"
        type="button" class="wf-plus wf-plus--error nodrag nopan" :style="errorStyle" :aria-label="`Add a step that runs when ${title} fails`"
        title="Add a step for failures" @click.stop="ctx.pick({ mode: 'from', source: { nodeId: id, handle: 'error' } })"
      ><Icon icon="lucide:plus" aria-hidden="true" /></button>
    </template>

    <!-- An AI Agent's Model, Memory, Tools and Skills ports (ADM-1471, WfAiPorts.vue). -->
    <WfAiPorts v-if="aiPorts" :node-id="id" :title="title" :ghost="view.ghost" :read-only="view.readOnly" />

    <!-- An agent proposal: accept or reject this change (plan §3.4). -->
    <span v-if="view.mark && view.hunk != null" class="wf-node__hunk nodrag nopan">
      <button type="button" class="wf-hunk-btn is-accept" :aria-label="`Accept the proposed ${MARK_WORD[view.mark]} of ${title}`" title="Accept" @click.stop="ctx.accept(view.hunk)"><Icon icon="lucide:check" aria-hidden="true" /></button>
      <button type="button" class="wf-hunk-btn is-reject" :aria-label="`Reject the proposed ${MARK_WORD[view.mark]} of ${title}`" title="Reject" @click.stop="ctx.reject(view.hunk)"><Icon icon="lucide:x" aria-hidden="true" /></button>
    </span>

    <!-- Hover toolbar (plan §3.2). Read only (a viewer or runner, ADM-1339): Open, and Test up to here for a runner. -->
    <NodeToolbar v-if="!view.ghost && !view.mark" :is-visible="toolbarVisible" :position="Position.Top" :offset="6">
      <div class="wf-node-toolbar" role="toolbar" :aria-label="`${title} actions`" @mouseenter="setHover(true)" @mouseleave="setHover(false)" @focusin="setHover(true)" @focusout="setHover(false)">
        <button type="button" class="wf-tb-btn nodrag nopan" :aria-label="`Open ${title}`" title="Open (Enter)" @click.stop="ctx.open(id)"><Icon icon="lucide:settings-2" aria-hidden="true" /></button>
        <button v-if="view.canRun !== false" type="button" class="wf-tb-btn nodrag nopan" :disabled="view.running" :aria-label="`Test up to ${title}`" title="Test up to here" @click.stop="ctx.testUntil(id)"><Icon icon="lucide:flask-conical" aria-hidden="true" /></button>
        <template v-if="!view.readOnly">
          <button type="button" class="wf-tb-btn nodrag nopan" :aria-label="`Rename ${title}`" title="Rename (F2)" @click.stop="ctx.rename(id)"><Icon icon="lucide:pencil" aria-hidden="true" /></button>
          <button
            v-if="canOff" type="button" class="wf-tb-btn nodrag nopan" :class="{ 'is-on': off }"
            :aria-label="`${off ? 'Turn step on' : 'Turn step off'}: ${title}`" :title="offButtonTitle" @click.stop="ctx.toggleOff(id)"
          ><Icon :icon="off ? 'lucide:circle-play' : 'lucide:circle-slash'" aria-hidden="true" /></button>
          <button type="button" class="wf-tb-btn nodrag nopan" :aria-label="`Duplicate ${title}`" title="Duplicate" @click.stop="ctx.duplicate(id)"><Icon icon="lucide:copy-plus" aria-hidden="true" /></button>
          <button type="button" class="wf-tb-btn is-danger nodrag nopan" :aria-label="`Delete ${title}`" title="Delete" @click.stop="ctx.remove({ nodeIds: [id] })"><Icon icon="lucide:trash-2" aria-hidden="true" /></button>
        </template>
      </div>
    </NodeToolbar>
  </div>
</template>

<script setup>
import { computed, inject, ref, onBeforeUnmount, watch } from 'vue'
import { Icon } from '@iconify/vue'
import { Handle, NodeToolbar, Position } from '@xyflow/vue'
import { WF_CATEGORIES, wfCategory } from '@/config/wfNodeDefinitions'
import { ROUTER_TYPE, wfOutputHandles } from '@/utils/wfRouter'
import { NODE_STATUS_LABELS, NODE_STATUS_ICONS } from '@/utils/wfNodeView'
import { nodeBadge, nodeIcon, nodeTitle, hasReliability, nodeIsOff, canTurnOff, offButtonTitle as offTitleFor, OFF_EXPLAINED, toolModel } from './wfNodeData'
import { choiceLabel, loadToolInputs, toolInputsState } from './settings/toolInputs'
import { WF_CANVAS } from './wfCanvasContext'
import WfConnectionMark from './WfConnectionMark.vue'
import WfAiPorts from './WfAiPorts.vue'
import { hasAiPorts } from './aiAttach'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

defineOptions({ inheritAttrs: false })
const props = defineProps({
  id: { type: String, required: true },
  type: { type: String, required: true },
  data: { type: Object, default: () => ({}) },
  selected: { type: Boolean, default: false },
})

// Two branches sit at 30% and 70% of the card's height (a condition's true / false, exists / missing, a camera
// workflow's pass / wait and inside / outside). More are
// spread evenly, and the card grows so each keeps 28 px. A Router's routes keep 44 px each (ADM-1413): the label of a
// connected route is drawn at the start of its connection, so neighbouring routes' lines and labels never meet.
const BRANCH_TOPS = ['30%', '70%']
const BRANCH_PITCH = 28
const ROUTE_PITCH = 44
const NAMED = new Set(['true', 'false', 'exists', 'missing', 'fallback', 'pass', 'wait', 'inside', 'outside'])
const MARK_SIGN = { add: '+', change: '~', remove: '−' }
const MARK_WORD = { add: 'addition', change: 'change', remove: 'removal' }

const ctx = inject(WF_CANVAS)
const view = computed(() => ctx.nodeView(props.id))
const category = computed(() => WF_CATEGORIES[wfCategory(props.type)])
const icon = computed(() => nodeIcon(props.type, props.data))
const title = computed(() => nodeTitle(props.type, props.data))
// A Tool step with a chosen model names it by the label its inputs give it (ADM-1470), read once per tool.
const chosenModel = computed(() => (props.type === 'action.tool' ? toolModel(props.data) : ''))
watch(chosenModel, (m) => { if (m) loadToolInputs(props.data.tool) }, { immediate: true })
const modelLabel = (tool, model) => choiceLabel(toolInputsState(tool).items, 'model', model)
const badge = computed(() => nodeBadge(props.type, props.data, { modelLabel }))
const isTrigger = computed(() => props.type.startsWith('trigger.'))
// A box step's failure output takes the last slot on its right side (the title is below the box); an AI Agent's stays
// on its bottom edge, right of its ports.
const errorOnRight = computed(() => hasErrorOutput.value && !aiPorts.value)
const branchHandles = computed(() => {
  const hs = wfOutputHandles(props.type, props.data)
  const router = props.type === ROUTER_TYPE
  const slots = hs.length + (errorOnRight.value ? 1 : 0)
  return hs.map((h, i) => {
    // A route's own id ("route_2") is not a class the stylesheet knows: routes share one look; fallback has its own.
    const look = NAMED.has(h.id) ? h.id : 'route'
    return {
      ...h,
      top: hs.length === 2 && !router && !errorOnRight.value ? BRANCH_TOPS[i] : `${Math.round(((i + 1) * 100) / (slots + 1))}%`,
      cls: `wf-h--${look}`, labelCls: [`wf-h-label--${look}`, { 'is-route': router }], plusCls: [`wf-plus--${look}`, { 'is-route': router }],
      // A Router's connection carries its route's words (WfEdge), so the card shows a route's label only while it is
      // free; a condition's or Exists step's connection carries none, so its label always stays on the card.
      showLabel: !router || !view.value.connected.has(h.id),
    }
  })
})
const cardStyle = computed(() => {
  const style = { '--wf-node-cat': `var(${category.value.token})`, '--wf-node-cat-soft': `var(${category.value.token}-soft)` }
  const n = branchHandles.value.length + (errorOnRight.value && branchHandles.value.length ? 1 : 0)
  const pitch = props.type === ROUTER_TYPE ? ROUTE_PITCH : BRANCH_PITCH
  if (n > 2 || (props.type === ROUTER_TYPE && n > 1)) style.height = `${Math.max(84, n * pitch + 8)}px`
  return style
})
// The one output and the failure output share the right side: the output above, the failure output below.
const mainOutStyle = computed(() => (errorOnRight.value ? { top: '36%' } : {}))
const errorStyle = computed(() => {
  if (!errorOnRight.value) return {}
  const n = branchHandles.value.length
  return { top: n ? `${Math.round((n + 1) * 100 / (n + 2))}%` : '74%' }
})
// How many times the step ran in the shown run, once per item of an Iterator (node_runs `iterations`, plan §9.1).
const iterations = computed(() => (Number.isInteger(view.value.iterations) && view.value.iterations > 1 ? view.value.iterations : 0))
const hasErrorOutput = computed(() => hasReliability(props.type))
const aiPorts = computed(() => hasAiPorts(props.type))
// Turned off (ADM-1343): the run skips the step and passes on its input. Shown by a word and an icon, not by fading alone.
const off = computed(() => nodeIsOff(props.data))
const canOff = computed(() => canTurnOff(props.type))
const offTitle = computed(() => `Turned off. ${OFF_EXPLAINED[props.type] || OFF_EXPLAINED.default}`)
const offButtonTitle = computed(() => offTitleFor(props.type, off.value))
const canAdd = computed(() => !view.value.ghost && !view.value.readOnly)
const statusLabel = computed(() => NODE_STATUS_LABELS[view.value.state] || view.value.state)
const statusIcon = computed(() => NODE_STATUS_ICONS[view.value.state] || 'lucide:circle')
// Idle and ready are told by the badge line; every run state and "invalid" gets the corner badge.
const showStatus = computed(() => !['idle', 'configured'].includes(view.value.state))

const hovered = ref(false)
let hideTimer = null
function setHover(on) {
  clearTimeout(hideTimer)
  if (on) { hovered.value = true; ctx.hover?.('node', props.id) }
  else hideTimer = setTimeout(() => { hovered.value = false; ctx.hover?.('node', null, props.id) }, 160)
}
onBeforeUnmount(() => clearTimeout(hideTimer))
const toolbarVisible = computed(() => hovered.value || (props.selected && ctx.singleSelected(props.id)))
</script>
