<template>
  <div class="mx-auto w-full max-w-[1840px] px-6 pb-8 font-[Inter,system-ui,sans-serif] admin-subview">
    <header v-if="isNew" class="mb-6 text-center">
      <h2 class="text-[28px] font-bold tracking-tight text-[#0F172A] admin-section-title">Let's build your agent</h2>
      <p class="mt-2 text-[15px] text-[#64748B]">Choose a starting point and confirm the basics for this agent.</p>
    </header>
    <header v-else class="mx-auto mb-5 max-w-[1120px]">
      <h2 class="text-[20px] font-bold tracking-tight text-[#0F172A] admin-section-title">Agent Identity</h2>
      <p class="mt-0.5 text-[13.5px] text-[#64748B]">Your agent's name, purpose, and where it lives.</p>
    </header>

    <section v-if="isNew" class="mx-auto mb-5 max-w-[1120px]">
      <p class="mb-3 text-[13px] font-semibold text-[#0F172A]">Choose a starting point</p>
      <div class="grid grid-cols-1 gap-3 md:grid-cols-4">
        <button
          v-for="template in visibleTemplates"
          :key="template.key"
          type="button"
          class="relative min-h-[144px] rounded-xl border bg-white p-4 text-left shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition hover:border-[#2563EB]"
          :class="selectedTemplate === template.key ? 'border-[#2563EB] ring-1 ring-[#2563EB]' : 'border-[#E5E7EB]'"
          @click="selectTemplate(template)"
        >
          <span class="grid h-12 w-12 place-items-center rounded-xl" :class="template.tint">
            <component :is="template.icon" :size="25" :stroke-width="2" />
          </span>
          <span class="mt-5 block text-[15px] font-semibold text-[#0F172A]">{{ template.title }}</span>
          <span class="mt-2 block text-[13px] leading-5 text-[#475569]">{{ template.desc }}</span>
          <span class="absolute right-5 top-5 grid h-5 w-5 place-items-center rounded-full border"
                :class="selectedTemplate === template.key ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-[#CBD5E1] bg-white text-transparent'">
            <Check :size="13" :stroke-width="3" />
          </span>
        </button>
      </div>
      <!-- The grid shows "blank" plus the first three templates; the rest are behind this toggle. -->
      <div v-if="templates.length > 4" class="mt-3 flex justify-center">
        <button type="button" class="text-[13px] font-semibold text-[#2563EB] hover:text-[#1D4ED8]"
                @click="showMoreTemplates = !showMoreTemplates">
          {{ showMoreTemplates ? 'Show fewer' : 'Show all templates' }}
        </button>
      </div>
      <div class="mt-4 flex justify-center">
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-[10px] border border-[#C7D7F7] bg-white px-4 py-2.5 text-[13px] font-semibold text-[#2563EB] shadow-[0_1px_2px_rgba(16,24,40,0.04)] hover:border-[#2563EB] hover:bg-[#EFF4FF]"
          @click="router.push({ name: shell.isAdmin.value ? 'admin-builtin-agents' : 'builtin-agent-library' })"
        >
          View all built-in agents to clone
          <ArrowRight :size="15" :stroke-width="2" />
        </button>
      </div>
    </section>

    <section class="mx-auto max-w-[1120px] rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <h3 class="mb-4 text-base font-semibold text-[#0F172A] admin-section-title">Agent basics</h3>

      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label class="mb-1.5 block text-[13px] font-semibold text-[#344054]">Agent name</label>
          <input aria-label="E.g., My Lead Intake Agent" v-model="agent.name" type="text" placeholder="e.g., My Lead Intake Agent" class="field" />
          <p class="mt-1.5 text-xs text-[#667085]">Choose a clear, descriptive name for your agent.</p>
        </div>
        <div>
          <label class="mb-1.5 block text-[13px] font-semibold text-[#344054]">Purpose</label>
          <input aria-label="E.g., Qualify leads and route to the right team" v-model="agent.description" type="text" placeholder="e.g., Qualify leads and route to the right team" class="field" />
          <p class="mt-1.5 text-xs text-[#667085]">What will this agent do?</p>
        </div>
      </div>

      <div class="mt-4">
        <label class="mb-1.5 block text-[13px] font-semibold text-[#344054]">Workspace</label>
        <select aria-label="Selected Workspace" v-model="selectedWorkspace" class="field" disabled>
          <option v-for="w in workspaceChoices" :key="w.id" :value="w.id">{{ w.org_name ? `${w.org_name} · ${w.name}` : w.name }}</option>
        </select>
        <p v-if="isNew" class="mt-1.5 text-xs text-[#667085]">A new agent belongs to the workspace you are working in. To make it in another one, switch workspace first.</p>
        <p v-else class="mt-1.5 text-xs text-[#667085]">This agent belongs to this workspace and works with its data. An agent cannot move to another workspace.</p>
      </div>
    </section>

    <section v-if="isNew" class="mx-auto mt-5 flex max-w-[1120px] items-center justify-between gap-4 rounded-xl border border-[#DCE6FB] bg-[#EFF4FF] px-5 py-4">
      <div class="flex items-start gap-3">
        <Lightbulb :size="20" :stroke-width="2" class="mt-0.5 shrink-0 text-[#2563EB]" />
        <div>
          <p class="text-[13.5px] font-semibold text-[#0F172A]">Not sure where to start?</p>
          <p class="text-[13px] text-[#475569]">You can always modify your agent later. Start simple, add more as you go. Pick a template above for a head start.</p>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, ref, onMounted, watch } from 'vue'
import { useEditorShell } from '../../composables/editorShell'
import { useRouter } from 'vue-router'
import { ArrowRight, Check, Database, FileText, Lightbulb, MessageCircle, Plus, Search, Sparkles, Users } from 'lucide-vue-next'
import api from '../../services/api'
import tenancyApi from '../../services/tenancyApi'
import { getActiveWorkspaceId } from '../../services/activeWorkspace'

const router = useRouter()
const shell = useEditorShell()
const props = defineProps({
  isNew: { type: Boolean, default: false },
})
// The agent draft this step edits, the parent's own object (v-model:agent): the step changes its fields.
const agent = defineModel('agent', { type: Object, required: true })

// The workspaces the person can open (GET /api/v2/workspaces/: the server's own `workspaces_for`, the same set a
// save is checked against). A NEW agent belongs to the ACTIVE workspace (ADM-1465: the create refuses any other), so it
// is chosen for it. An existing agent stays in its own workspace: the server refuses a save that names any other
// (ADM-1418, AgentProfileSerializer: "the active workspace only"), so the field only shows it, as a label, never a
// picker (frontend CLAUDE.md: no workspace picker outside the switcher).
const workspaces = ref([])
const activeWorkspaceId = (() => {
  const raw = getActiveWorkspaceId()
  return raw && /^\d+$/.test(raw) ? Number(raw) : null
})()
if (props.isNew && agent.value.workspace == null && activeWorkspaceId !== null) agent.value.workspace = activeWorkspaceId
const selectedWorkspace = ref(agent.value.workspace ?? null)
const workspaceChoices = computed(() => workspaces.value.filter((w) => w.id === selectedWorkspace.value))
const selectedTemplate = ref('blank')
const showMoreTemplates = ref(false)

// Real built-in templates (GET /agents/templates/) — cards are data-driven, with cycled icons/tints.
const fetchedTemplates = ref([])
const ICONS = [Users, Search, MessageCircle, Sparkles, FileText, Database, Plus]
const TINTS = ['bg-emerald-50 text-emerald-600', 'bg-violet-50 text-violet-600', 'bg-orange-50 text-orange-600', 'bg-cyan-50 text-cyan-600', 'bg-indigo-50 text-indigo-600', 'bg-rose-50 text-rose-600', 'bg-slate-100 text-slate-600']
const templates = computed(() => [
  { key: 'blank', title: 'Start from blank', desc: 'Build a custom agent from scratch', icon: Plus, tint: 'bg-blue-50 text-blue-600', raw: null },
  ...fetchedTemplates.value.map((t, i) => ({
    key: t.id,
    title: t.name,
    desc: t.template_description || t.description || 'Pre-built agent template',
    icon: ICONS[i % ICONS.length],
    tint: TINTS[i % TINTS.length],
    raw: t,
  })),
])
// Collapsed, the grid is "blank" plus the first three — and whichever template is SELECTED, wherever it
// sits. "Show fewer" used to fold the chosen card out of sight while its config stayed applied.
const visibleTemplates = computed(() => {
  if (showMoreTemplates.value) return templates.value
  return templates.value.filter((t, i) => i < 4 || t.key === selectedTemplate.value)
})

// The fields a template overwrites, as they were BEFORE the first template was applied. Choosing another
// template — or "Start from blank" — puts them back first. Without this the first template's prompt,
// rules and tools stayed behind under whatever was picked next, and "blank" was not blank.
const TEMPLATE_FIELDS = ['system_prompt_template', 'description', 'prompt_mode', 'agent_rules', 'tool_ids']
let beforeTemplate = null
// The description the current template filled in (null when it filled none). Only THAT text is ever
// taken back out — a purpose the user typed themselves is theirs and stays.
let templateDescription = null
const copyOf = (v) => (Array.isArray(v) ? [...v] : v)

function restoreBeforeTemplate() {
  if (!beforeTemplate) return
  for (const k of TEMPLATE_FIELDS) {
    if (k === 'description' && agent.value.description !== templateDescription) continue
    if (k in beforeTemplate) agent.value[k] = copyOf(beforeTemplate[k])
    else delete agent.value[k]
  }
  templateDescription = null
}

// Selecting a real template applies its actual config as a starting point (user can still edit).
function selectTemplate(template) {
  selectedTemplate.value = template.key
  restoreBeforeTemplate()
  const t = template.raw
  if (!t) return // "Start from blank" — restore only, apply nothing
  if (!beforeTemplate) {
    beforeTemplate = {}
    for (const k of TEMPLATE_FIELDS) if (k in agent.value) beforeTemplate[k] = copyOf(agent.value[k])
  }
  if (t.system_prompt_template) agent.value.system_prompt_template = t.system_prompt_template
  if (!agent.value.description) {
    templateDescription = t.template_description || t.description || ''
    agent.value.description = templateDescription
  }
  if (t.prompt_mode) agent.value.prompt_mode = t.prompt_mode
  if (Array.isArray(t.agent_rules)) agent.value.agent_rules = [...t.agent_rules]
  if (Array.isArray(t.tools)) agent.value.tool_ids = t.tools.map(x => x.id)
}

watch(selectedWorkspace, (id) => { agent.value.workspace = id })

onMounted(async () => {
  try {
    // Tenancy workspaces (agent.workspace is a FK to tenancy.Workspace) — the same
    // workspaces shown in the Organization page / workspace switcher. NOTE: the legacy
    // /api/workspaces/ endpoint returns Let's-Code WorkspaceConnection rows instead and
    // would never match this FK, so we go through the v2 tenancy API here.
    const res = await tenancyApi.getAllWorkspaces()
    workspaces.value = Array.isArray(res.data) ? res.data : (res.data?.results || [])
  } catch (e) {
    workspaces.value = []
  }
  try {
    const r = await api.listAgentTemplates()
    fetchedTemplates.value = Array.isArray(r.data) ? r.data : (r.data?.results || [])
  } catch (e) {
    fetchedTemplates.value = []
  }
})
</script>

<style scoped>
.field { width: 100%; border: 1px solid var(--admin-line, #D0D5DD); border-radius: 10px; padding: 10px 12px; font-size: 13.5px; color: var(--admin-ink, var(--vm-ink)); background: var(--admin-surface, var(--vm-surface)); outline: none; transition: box-shadow .15s, border-color .15s; }
.field:focus { border-color: #2563EB; box-shadow: 0 0 0 3px #EAF0FF; }
</style>
