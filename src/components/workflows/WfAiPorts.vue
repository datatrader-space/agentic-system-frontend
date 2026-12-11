<!--
  The four ports under an AI Agent card (ADM-1471 part A, aiAttach.js), n8n cluster style: Model, Memory, Tools and
  Skills (ADM-1549), each a small diamond with its word under it. A port that takes another node has a + under it: Model
  and Memory add their node at once and open it; Tools opens the apps picker, and the chosen action becomes the agent's
  Tool node; Skills opens the skill picker (WfSkillPicker), and the chosen skill becomes a Skill node. Model and Memory
  take one node each, Tools and Skills any number. Drawn inside WfNode (the Handles need the node's own context).

    <WfAiPorts :node-id="id" :title="title" :ghost="view.ghost" :read-only="view.readOnly" />
-->
<template>
  <template v-for="p in ports" :key="p.id">
    <Handle
      :id="p.id" type="target" :position="Position.Bottom" class="wf-h wf-h--ai" :style="{ left: p.left }"
      :is-connectable="!ghost && !readOnly && p.free"
    />
    <span class="wf-ai-port-label" :style="{ left: p.left }" aria-hidden="true">{{ p.label }}</span>
    <button
      v-if="canAdd && p.free" type="button" class="wf-plus wf-plus--ai nodrag nopan" :style="{ left: p.left }"
      :aria-label="`Add ${p.noun} to ${title}`" :title="`Add ${p.noun}`" :data-port="p.id"
      @click.stop="ctx.attach(nodeId, p.id)"
    ><Icon icon="lucide:plus" aria-hidden="true" /></button>
  </template>
</template>

<script setup>
import { computed, inject } from 'vue'
import { Icon } from '@iconify/vue'
import { Handle, Position } from '@xyflow/vue'
import { AI_PORTS } from './aiAttach'
import { WF_CANVAS } from './wfCanvasContext'
import './wf-ai.css'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  nodeId: { type: String, required: true },
  title: { type: String, default: '' },
  ghost: { type: Boolean, default: false },
  readOnly: { type: Boolean, default: false },
})

// Where each port sits along the card's bottom edge; the "on error" output is moved to the right (wf-ai.css).
const LEFT = { ai_model: '10%', ai_memory: '30%', ai_tool: '50%', ai_skill: '70%' }
const NOUN = { ai_model: 'a model', ai_memory: 'a memory', ai_tool: 'a tool', ai_skill: 'a skill' }

const ctx = inject(WF_CANVAS)
const canAdd = computed(() => !props.ghost && !props.readOnly)
const ports = computed(() => AI_PORTS.map((p) => ({
  ...p, left: LEFT[p.id], noun: NOUN[p.id],
  free: typeof ctx.portFree === 'function' ? ctx.portFree(props.nodeId, p.id) : p.many,
})))
</script>
