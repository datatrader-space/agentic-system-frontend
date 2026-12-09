<!--
  An AI Agent's attached node on the canvas (ADM-1471 part A, aiAttach.js): a Model, a Memory or a Tool. A small pill
  with one handle on its top, plugged into the agent's matching port by a dashed line. It never runs, so it never shows
  a run state; it shows a problem mark instead when it is not plugged into an agent, a Tool names no tool (a knowledge
  base, database or MCP server Tool: nothing chosen), or a Tool leaves an input it fixes empty (the builder's own checks, wfAiCanvas.attachedIssues), or when the server's validation
  named it. Every setting is in the node window, like a step's. The hover toolbar: Open, Rename, Delete.
-->
<template>
  <div
    class="wf-att"
    :class="{ 'is-selected': selected, 'is-ghost': view.ghost, 'is-invalid': !!problem && !view.ghost }"
    :style="tileStyle"
    :title="problem || undefined"
    @mouseenter="setHover(true)"
    @mouseleave="setHover(false)"
    @focusin="setHover(true)"
    @focusout="setHover(false)"
  >
    <Handle id="attach" type="source" :position="Position.Top" class="wf-h wf-h--attach" :is-connectable="!view.ghost && !view.readOnly && !attached" />
    <span class="wf-att__tile" aria-hidden="true"><Icon :icon="icon" /></span>
    <span class="wf-att__body">
      <span class="wf-att__title" :title="title"><WfConnectionMark :type="type" :data="data" />{{ title }}</span>
      <span class="wf-att__badge" :class="{ 'is-setup': badge.needsSetup }" :title="badge.text">
        <Icon v-if="badge.needsSetup" icon="lucide:circle-dashed" aria-hidden="true" />{{ badge.text }}
      </span>
    </span>
    <span v-if="problem && !view.ghost" class="wf-att__problem" aria-hidden="true"><Icon icon="lucide:circle-alert" /></span>
    <span class="wf-sr">{{ problem ? `Problem: ${problem}` : '' }}</span>

    <NodeToolbar v-if="!view.ghost && !view.mark" :is-visible="toolbarVisible" :position="Position.Top" :offset="10">
      <div class="wf-node-toolbar" role="toolbar" :aria-label="`${title} actions`" @mouseenter="setHover(true)" @mouseleave="setHover(false)" @focusin="setHover(true)" @focusout="setHover(false)">
        <button type="button" class="wf-tb-btn nodrag nopan" :aria-label="`Open ${title}`" title="Open (Enter)" @click.stop="ctx.open(id)"><Icon icon="lucide:settings-2" aria-hidden="true" /></button>
        <template v-if="!view.readOnly">
          <button type="button" class="wf-tb-btn nodrag nopan" :aria-label="`Rename ${title}`" title="Rename (F2)" @click.stop="ctx.rename(id)"><Icon icon="lucide:pencil" aria-hidden="true" /></button>
          <button type="button" class="wf-tb-btn is-danger nodrag nopan" :aria-label="`Delete ${title}`" title="Delete" @click.stop="ctx.remove({ nodeIds: [id] })"><Icon icon="lucide:trash-2" aria-hidden="true" /></button>
        </template>
      </div>
    </NodeToolbar>
  </div>
</template>

<script setup>
import { computed, inject, onBeforeUnmount, ref } from 'vue'
import { Icon } from '@iconify/vue'
import { Handle, NodeToolbar, Position } from '@xyflow/vue'
import { WF_CATEGORIES, wfCategory } from '@/config/wfNodeDefinitions'
import { nodeIcon, nodeTitle } from './wfNodeData'
import { attachedBadge } from './aiAttach'
import { WF_CANVAS } from './wfCanvasContext'
import WfConnectionMark from './WfConnectionMark.vue'
import './wf-ai.css'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

defineOptions({ inheritAttrs: false })
const props = defineProps({
  id: { type: String, required: true },
  type: { type: String, required: true },
  data: { type: Object, default: () => ({}) },
  selected: { type: Boolean, default: false },
})

const ctx = inject(WF_CANVAS)
const view = computed(() => ctx.nodeView(props.id))
const icon = computed(() => nodeIcon(props.type, props.data))
const title = computed(() => nodeTitle(props.type, props.data))
const badge = computed(() => attachedBadge(props.type, props.data))
const tileStyle = computed(() => {
  const token = WF_CATEGORIES[wfCategory(props.type)]?.token || '--wf-cat-agent'
  return { '--wf-node-cat': `var(${token})`, '--wf-node-cat-soft': `var(${token}-soft)` }
})
const attached = computed(() => !!ctx.attachedTo?.(props.id))
// The server's finding first (a refused save or Validate), else what the builder sees itself.
const problem = computed(() => view.value.issue || (ctx.attachedIssues?.(props.id) || [])[0] || '')

const hovered = ref(false)
let hideTimer = null
function setHover(on) {
  clearTimeout(hideTimer)
  if (on) hovered.value = true
  else hideTimer = setTimeout(() => { hovered.value = false }, 160)
}
onBeforeUnmount(() => clearTimeout(hideTimer))
const toolbarVisible = computed(() => hovered.value || (props.selected && ctx.singleSelected(props.id)))
</script>
