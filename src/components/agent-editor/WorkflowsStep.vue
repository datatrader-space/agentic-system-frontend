<template>
  <!-- Editor Step — Workflows (ADM-1399). Assign published workflows the agent loads (USE_WORKFLOW) and runs
       (RUN_WORKFLOW) when a request matches one, like skills, by writing workflow_ids. Mirrors SkillsStep: id list +
       immediate PATCH. Assigning one counts as your approval to run it from your own chats. -->
  <div class="mx-auto w-full max-w-[1840px] px-6 pb-8 font-[Inter,system-ui,sans-serif] admin-subview">
    <div class="mb-4 flex items-start justify-between gap-3 flex-wrap">
      <div>
        <h2 class="text-[20px] font-bold tracking-tight text-[#0F172A] admin-section-title">Workflows</h2>
        <p class="mt-0.5 text-[13.5px] text-[#64748B]">
          Give this agent workflows it can run for you. It sees each workflow's name and description, loads the one a
          request needs and runs it, like a skill.
        </p>
      </div>
      <router-link to="/dashboard/workflow-builder"
                   class="shrink-0 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-[12px] font-semibold text-indigo-600 hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40">
        <Workflow :size="14" :stroke-width="2.2" class="inline -mt-0.5" aria-hidden="true" /> Open Workflow Builder
      </router-link>
    </div>

    <section class="mb-4 rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <div class="mb-3 flex items-center justify-between gap-3 flex-wrap">
        <div class="relative flex-1 min-w-[200px] max-w-md">
          <Search :size="15" :stroke-width="2" class="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#98A2B3]" aria-hidden="true" />
          <input aria-label="Search your workflows" v-model="filter" placeholder="Search your workflows…" name="workflow-search" autocomplete="off" type="search"
                 class="w-full rounded-lg border border-[#E5E7EB] bg-white py-2 pl-8 pr-3 text-[13px] focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20" />
        </div>
        <span class="text-[12px] font-semibold text-[#667085]" aria-live="polite">{{ selectedIds.length }} assigned</span>
      </div>

      <div v-if="loading" class="py-10 text-center text-[12.5px] text-[#98A2B3]">Loading your workflows…</div>
      <div v-else-if="loadError" class="py-10 text-center" role="alert">
        <p class="text-[13px] font-semibold text-[#475467]">Your workflows could not be loaded.</p>
        <button type="button" @click="loadWorkflows"
                class="mt-2 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#475467] hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40">Try again</button>
      </div>
      <div v-else-if="!filtered.length" class="py-10 text-center">
        <Workflow :size="26" :stroke-width="1.5" class="mx-auto text-[#CBD5E1]" aria-hidden="true" />
        <p class="mt-2 text-[13px] font-semibold text-[#475467]">{{ workflows.length ? 'No matches' : 'No workflows yet' }}</p>
        <p class="text-[12px] text-[#98A2B3]">{{ workflows.length ? '' : 'Build one in the Workflow Builder, publish it, then assign it here.' }}</p>
      </div>

      <ul v-else class="divide-y divide-[#F2F4F7]">
        <li v-for="w in paged" :key="w.id" class="flex items-center gap-3 py-2.5">
          <span class="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-600">
            <Workflow :size="15" :stroke-width="2" aria-hidden="true" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <span class="truncate text-[13px] font-medium text-[#0F172A]" :title="w.name">{{ w.name }}</span>
              <span v-if="!w.published"
                    class="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">draft</span>
              <span v-else-if="w.my_role && w.my_role !== 'owner'"
                    class="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">shared</span>
            </div>
            <div v-if="w.description" class="truncate text-[11px] text-[#98A2B3]" :title="w.description">{{ w.description }}</div>
            <div v-else-if="!w.published" class="truncate text-[11px] text-[#98A2B3]">Publish it to assign it.</div>
          </div>
          <button type="button" @click="toggle(w)" :disabled="saving || (!w.published && !isSelected(w.id))"
                  :aria-pressed="isSelected(w.id)" :aria-label="`${isSelected(w.id) ? 'Remove' : 'Assign'} ${w.name}`"
                  :class="['group rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40',
                           isSelected(w.id)
                             ? 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-red-200 hover:bg-red-50 hover:text-red-700'
                             : 'border border-indigo-200 bg-white text-indigo-600 hover:bg-indigo-50']">
            <template v-if="isSelected(w.id)">
              <span class="group-hover:hidden group-focus-visible:hidden">✓ Assigned</span>
              <span class="hidden group-hover:inline group-focus-visible:inline">Remove</span>
            </template>
            <template v-else>Assign</template>
          </button>
        </li>
      </ul>

      <div v-if="!loading && filtered.length && totalPages > 1"
           class="mt-2 flex items-center justify-end gap-2 text-[12px] text-[#667085]">
        <button @click="page > 1 && page--" :disabled="page <= 1" aria-label="Previous page"
                class="h-7 w-7 grid place-items-center rounded-lg border border-[#E5E7EB] text-[#475467] hover:bg-[#F8FAFC] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40">←</button>
        <span>Page {{ page }} of {{ totalPages }}</span>
        <button @click="page < totalPages && page++" :disabled="page >= totalPages" aria-label="Next page"
                class="h-7 w-7 grid place-items-center rounded-lg border border-[#E5E7EB] text-[#475467] hover:bg-[#F8FAFC] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40">→</button>
      </div>

      <p class="mt-3 border-t border-[#F2F4F7] pt-3 text-[11.5px] text-[#98A2B3]">
        The agent runs a workflow's published version, as the person chatting, who must be able to run it. Assigning
        one is your approval to run it from your own chats. Someone else chatting with this agent is asked before a
        workflow sends or spends anything. The Workflows switch in Autonomy &amp; Safety is separate: it lets the agent
        create and change workflows.
      </p>
    </section>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { Search, Workflow } from 'lucide-vue-next'
import api from '../../services/api'
import { notify } from '@/composables/useNotify'

// The agent draft this step edits, the parent's own object (v-model:agent): the step changes its fields.
const agent = defineModel('agent', { type: Object, required: true })
// `saved` carries exactly what this step's own PATCH changed, so the editor records it as confirmed server state.
const emit = defineEmits(['saved'])
const agentId = computed(() => agent.value.id)

const workflows = ref([])
const loading = ref(false)
const loadError = ref(false)
const filter = ref('')
const saving = ref(false)
const page = ref(1)
const PAGE = 6
// Roles that may run a workflow (the server checks this again on save and on every run).
const RUN_ROLES = new Set(['owner', 'editor', 'runner'])

function pickArray(d) { return Array.isArray(d) ? d : (d?.results ?? []) }

function ensureIds() {
  if (!Array.isArray(agent.value.workflow_ids)) {
    agent.value.workflow_ids = Array.isArray(agent.value.workflows) ? agent.value.workflows.map(w => w.id) : []
  }
}
const selectedIds = computed(() => (Array.isArray(agent.value.workflow_ids) ? agent.value.workflow_ids : []))
function isSelected(id) { return selectedIds.value.includes(id) }

const filtered = computed(() => {
  const q = filter.value.trim().toLowerCase()
  if (!q) return workflows.value
  return workflows.value.filter(w =>
    (w.name || '').toLowerCase().includes(q) || (w.description || '').toLowerCase().includes(q))
})
const totalPages = computed(() => Math.max(1, Math.ceil(filtered.value.length / PAGE)))
const paged = computed(() => filtered.value.slice((page.value - 1) * PAGE, page.value * PAGE))
watch(filtered, () => { if (page.value > totalPages.value) page.value = totalPages.value })

async function loadWorkflows() {
  loading.value = true
  loadError.value = false
  try {
    // Without paging params the endpoint returns every workflow the person can see.
    const { data } = await api.getWorkflowGraphs()
    const rows = pickArray(data).filter(w => w.is_active !== false && RUN_ROLES.has(w.my_role || 'owner'))
    // An assigned workflow that is no longer in the list (archived, share taken away) still shows, so it can be removed.
    const listed = new Set(rows.map(w => w.id))
    const assigned = (agent.value.workflows || []).filter(w => !listed.has(w.id))
    workflows.value = [...assigned, ...rows]
  } catch (e) {
    loadError.value = true
  } finally {
    loading.value = false
  }
}

async function saveIds(next) {
  if (!agentId.value) { notify.info('Save your agent first, then assign workflows.'); return false }
  const { data } = await api.patch(`/agents/${agentId.value}/`, { workflow_ids: next })
  agent.value.workflow_ids = next
  agent.value.workflows = Array.isArray(data?.workflows) ? data.workflows : agent.value.workflows
  emit('saved', { workflow_ids: agent.value.workflow_ids, workflows: agent.value.workflows })
  return true
}

function refusal(e) {
  const body = e?.response?.data
  const said = body?.workflow_ids
  return Array.isArray(said) ? String(said[0]) : (typeof said === 'string' ? said : '')
}

async function toggle(w) {
  ensureIds()
  const wasSelected = isSelected(w.id)
  const next = wasSelected ? selectedIds.value.filter(x => x !== w.id) : [...selectedIds.value, w.id]
  saving.value = true
  try {
    if (await saveIds(next)) notify.success(wasSelected ? `Removed ${w.name}` : `Assigned ${w.name}`)
  } catch (e) {
    notify.error(refusal(e) || 'Could not update the workflows.')
  } finally {
    saving.value = false
  }
}

onMounted(() => { ensureIds(); loadWorkflows() })
watch(agentId, () => ensureIds())
</script>
