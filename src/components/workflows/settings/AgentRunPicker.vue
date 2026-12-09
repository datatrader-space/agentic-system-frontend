<!--
  The agent of a "Run agent" step (ADM-1465), on the step window's Agent tab. As Make's "Run an agent" and Zapier's "Run
  Agent": the step runs a reusable agent, chosen here or made here ("New agent", WfNewAgentDialog), and the agent is
  changed only in the agent editor. Nothing of the agent is overridden per step.

  - The list: the person's agents in the active workspace (the workflow's agent list: GET /api/agents/picker/), each with
    its main model and number of tools. An agent with no model says so first ("No model. Open the editor to set one."):
    it can still be chosen, and Validate and Publish refuse it (`agent.no_model`, shown under the list).
  - The chosen agent: name, model and tools, "Open in agent editor" (a new tab) and "Used by N workflows" (the active
    workspace's workflows whose Run agent step uses it, GET /api/workflow-graphs/agent-usage/; this workflow counts
    once). When the window gets the focus back (the person was in the editor), the agent list and the count are read
    again, so a model or tools set there show at once.
  - A pointer to the Model call step for a single prompt.
  Choosing writes `agent_id` and `agent_name` into the window's draft (Save writes it).
-->
<template>
  <div class="arp">
    <fieldset class="arp-set" :aria-describedby="errors.length ? `${uid}-err` : undefined">
      <legend class="arp-label">Agent<span class="arp-star" aria-hidden="true">*</span><span class="arp-sr"> (required)</span></legend>
      <input
        v-if="agents.length > 6" v-model="filter" class="arp-in" type="search"
        placeholder="Search agents…" aria-label="Search agents" autocomplete="off"
      >
      <p v-if="savedMissing" class="arp-warn" role="status">
        This step's agent is not in your list for this workspace. Choose another agent, or ask its owner to share it.

      </p>
      <p v-if="!agents.length" class="arp-help">You have no agents in this workspace yet. Make one with New agent.</p>
      <p v-else-if="!shown.length" class="arp-help">No agent matches "{{ filter.trim() }}".</p>
      <ul v-else class="arp-list">
        <li v-for="a in shown" :key="a.id">
          <label class="arp-row" :class="{ 'is-on': isPicked(a) }">
            <input type="radio" :name="`${uid}-agent`" :value="String(a.id)" :checked="isPicked(a)" @change="pick(a)">
            <span class="arp-text">
              <span class="arp-name">{{ a.name }}</span>
              <span class="arp-meta">
                <span v-if="noModel(a)" class="arp-problem"><Icon icon="lucide:triangle-alert" aria-hidden="true" />No model. Open the editor to set one.</span>
                <span v-else-if="a.default_model_name">{{ a.default_model_name }}</span>
                <span v-if="toolsText(a)">{{ toolsText(a) }}</span>
              </span>
            </span>
          </label>
        </li>
      </ul>
      <ul v-if="errors.length" :id="`${uid}-err`" class="arp-errs" role="alert">
        <li v-for="e in errors" :key="e"><Icon icon="lucide:circle-alert" aria-hidden="true" />{{ e }}</li>
      </ul>
      <p v-if="editor.doc.agentsError.value" class="arp-warn" role="alert">{{ editor.doc.agentsError.value }}</p>
      <button type="button" class="arp-add" @click="newOpen = true">
        <Icon icon="lucide:plus" aria-hidden="true" />New agent
      </button>
    </fieldset>

    <section v-if="picked" class="arp-sum" :aria-labelledby="`${uid}-sum`">
      <h3 :id="`${uid}-sum`" class="arp-sum-name">{{ picked.name }}</h3>
      <p class="arp-sum-meta">
        <span v-if="noModel(picked)" class="arp-problem"><Icon icon="lucide:triangle-alert" aria-hidden="true" />No model. Open the editor to set one.</span>
        <span v-else-if="picked.default_model_name">{{ picked.default_model_name }}</span>
        <span v-if="toolsText(picked)">{{ toolsText(picked) }}</span>
      </p>
      <p class="arp-sum-links">
        <a class="arp-link" :href="editorHref" target="_blank" rel="noopener noreferrer">
          Open in agent editor<Icon icon="lucide:external-link" aria-hidden="true" /><span class="arp-sr"> (opens in a new tab)</span>
        </a>
        <span v-if="usedBy !== null" class="arp-used" data-test="arp-used">{{ usedBy === 1 ? 'Used by 1 workflow' : `Used by ${usedBy} workflows` }}</span>
      </p>
      <p class="arp-help">Changes to the agent (its model, instructions and tools) apply everywhere it is used.</p>
    </section>

    <p class="arp-help">Just need one prompt? Use the Model call step.</p>

    <WfNewAgentDialog v-model:open="newOpen" @created="adopt" />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import api from '@/services/api'
import WfNewAgentDialog from '../WfNewAgentDialog.vue'
import { useNodeEditor } from './nodeEditor'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const editor = useNodeEditor()
const uid = `arp-${useId()}`
const filter = ref('')
const newOpen = ref(false)

const agents = computed(() => editor.lists.value.agents || [])
const agentId = computed(() => editor.data.value.agent_id ?? null)
const picked = computed(() => (agentId.value == null || agentId.value === ''
  ? null : agents.value.find((a) => String(a.id) === String(agentId.value)) || null))
const savedMissing = computed(() => agentId.value != null && agentId.value !== '' && !picked.value && agents.value.length > 0)
const shown = computed(() => {
  const q = filter.value.trim().toLowerCase()
  if (!q) return agents.value
  return agents.value.filter((a) => String(a.name || '').toLowerCase().includes(q) || isPicked(a))
})
const errors = computed(() => (editor.issuesAt?.('data.agent_id') || []).map((i) => i.message))

// An agent with no main model cannot run (agent.no_model). A row from an older server without the model keys is not
// called modelless.
function noModel(a) {
  if (!a) return false
  if (!('default_model' in a) && !('default_model_name' in a)) return false
  return !a.default_model && !a.default_model_name
}
function toolsText(a) {
  const n = Number.isFinite(a?.tools_count) ? a.tools_count : (Array.isArray(a?.tools) ? a.tools.length : null)
  if (n === null) return ''
  return n === 1 ? '1 tool' : `${n} tools`
}
function isPicked(a) { return String(a.id) === String(agentId.value) }
function pick(a) { editor.patch({ agent_id: a.id, agent_name: a.name }, 'Agent') }

const editorHref = computed(() => (picked.value ? `/dashboard/agents/${encodeURIComponent(picked.value.id)}/editor` : ''))

// ── "Used by N workflows": the server's count of the workspace's saved workflows; this one counts once ──
const usage = shallowRef(null)            // { agent, workflows, this_workflow } for the chosen agent, or null
let usageSeq = 0
async function loadUsage() {
  const id = picked.value?.id
  const seq = ++usageSeq
  if (id == null) { usage.value = null; return }
  try {
    const { data } = await api.getWorkflowAgentUsage(id, editor.doc.meta?.id ?? null)
    if (seq === usageSeq) usage.value = data && String(data.agent) === String(id) ? data : null
  } catch {
    if (seq === usageSeq) usage.value = null      // the line is left out rather than showing a wrong number
  }
}
const usedBy = computed(() => {
  const u = usage.value
  if (!u || !picked.value || !Number.isFinite(u.workflows)) return null
  return u.workflows + (u.this_workflow ? 0 : 1)
})
watch(() => picked.value?.id, loadUsage, { immediate: true })

// ── back from the agent editor: read the agents and the count again ──
let refreshing = false
async function refresh() {
  if (refreshing || document.visibilityState === 'hidden') return
  refreshing = true
  try {
    await editor.doc.reloadAgents?.()
    await loadUsage()
  } finally {
    refreshing = false
  }
}
function onVisibility() { if (document.visibilityState === 'visible') refresh() }
onMounted(() => {
  window.addEventListener('focus', refresh)
  document.addEventListener('visibilitychange', onVisibility)
})
onBeforeUnmount(() => {
  window.removeEventListener('focus', refresh)
  document.removeEventListener('visibilitychange', onVisibility)
})

// ── a new agent: into the list and chosen on the step (the dialog returns the focus to New agent) ──
async function adopt(agent) {
  if (!agent?.id) return
  await editor.doc.reloadAgents?.()
  if (!agents.value.some((a) => String(a.id) === String(agent.id))) {
    // The list could not be read again: add the new agent as the server returned it.
    editor.doc.agents.value = [{ ...agent, tools_count: agent.tools_count ?? 0 }, ...agents.value]
  }
  pick(agent)
}
</script>

<style scoped>
.arp { display: grid; gap: 12px; }
.arp-set { display: grid; gap: 8px; min-width: 0; margin: 0; padding: 0; border: 0; }
.arp-label { padding: 0; font-size: 12px; font-weight: 600; color: var(--wf-ink-soft); }
.arp-star { margin-left: 2px; color: var(--wf-danger-ink); }
.arp-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; }
.arp-in {
  width: 100%; min-height: 34px; padding: 6px 8px; border: 1px solid var(--wf-line-2); border-radius: 6px;
  background-color: var(--wf-surface); color: var(--wf-ink); font: inherit; font-size: 13px;
}
.arp-in:focus-visible { outline: 2px solid var(--wf-focus); outline-offset: 1px; }
.arp-list {
  display: grid; gap: 2px; margin: 0; padding: 4px; list-style: none; max-height: 260px; overflow-y: auto;
  border: 1px solid var(--wf-line); border-radius: 8px;
}
.arp-row { display: flex; align-items: flex-start; gap: 8px; min-height: 40px; padding: 6px 8px; border-radius: 6px; cursor: pointer; }
.arp-row:hover { background: var(--wf-hover); }
.arp-row.is-on { background: var(--wf-accent-soft); }
.arp-row input { margin-top: 3px; accent-color: var(--wf-accent); }
.arp-row input:focus-visible { outline: 2px solid var(--wf-focus); outline-offset: 1px; }
.arp-text { display: grid; gap: 2px; min-width: 0; }
.arp-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: var(--wf-ink); }
.arp-meta, .arp-sum-meta { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 12px; color: var(--wf-muted); }
.arp-problem { display: inline-flex; align-items: center; gap: 4px; color: var(--wf-warn-ink); font-weight: 600; }
.arp-problem :deep(svg), .arp-add :deep(svg), .arp-errs :deep(svg), .arp-link :deep(svg) { flex: none; width: 13px; height: 13px; }
.arp-warn { margin: 0; font-size: 12px; color: var(--wf-warn-ink); }
.arp-help { margin: 0; font-size: 12px; color: var(--wf-muted); }
.arp-errs { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; font-size: 12px; color: var(--wf-danger-ink); }
.arp-errs li { display: flex; align-items: flex-start; gap: 5px; }
.arp-add {
  justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 5px 10px;
  border: 1px dashed var(--wf-line-2); border-radius: 6px; background: none; color: var(--wf-accent-ink); font: inherit; font-size: 12px; cursor: pointer;
}
.arp-add:hover { background: var(--wf-accent-soft); border-color: var(--wf-accent-line); }
.arp-add:focus-visible, .arp-link:focus-visible { outline: 2px solid var(--wf-focus); outline-offset: 1px; }
.arp-sum { display: grid; gap: 6px; padding: 10px 12px; border: 1px solid var(--wf-line); border-radius: 8px; background: var(--wf-surface-soft); }
.arp-sum-name { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; color: var(--wf-ink); }
.arp-sum-meta, .arp-sum-links { margin: 0; }
.arp-sum-links { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; font-size: 12px; }
.arp-link { display: inline-flex; align-items: center; gap: 4px; color: var(--wf-accent-ink); font-weight: 600; text-decoration: none; }
.arp-link:hover { text-decoration: underline; }
.arp-used { color: var(--wf-ink-soft); }
@media (pointer: coarse) { .arp-in, .arp-add, .arp-row { min-height: 44px; } }
</style>
