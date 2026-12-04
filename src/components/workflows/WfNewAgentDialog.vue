<!--
  "New agent" from a Run agent step (ADM-1465): a small dialog that makes a normal, reusable agent in the active workspace
  and hands it back to the step, as Make's "Run an agent" and Zapier's "Run Agent" do. Connectors, MCP servers,
  knowledge, skills and channels are set in the agent editor, never in the step.

    <WfNewAgentDialog v-model:open="open" @created="(agent) => ..." />

  Fields: Name (required), Instructions (the agent's system prompt), Model (required: the agent editor's model picker
  and model list, GET /api/llm/models/?with_slots=1, only models that fit the main model slot can be picked). The run
  mode is the agent default, manual. Tools (optional): the agent editor's tool catalog (WfAgentToolsField), sent as
  `tool_ids`. The agent's tool-set switches, as the editor's "Configure Autonomy & Safety" writes them:
  `workflows_enabled`, `video_studio_enabled`, `training_data_enabled` (sent when turned on). Create calls the agent
  editor's own create, POST /api/agents/ with all of it in one request (the X-Workspace-ID header names the workspace
  the agent belongs to), and emits created(<the server's agent>). A refusal (a tool that comes with a switch, a name
  already used, a workspace the person cannot open) is shown in the server's words and nothing is created.
-->
<template>
  <AppDialog
    :open="open" title="New agent" size="md" :initial-focus="() => nameEl"
    description="A reusable agent you can also chat with and use in other workflows."
    @update:open="setOpen"
  >
    <form :id="`${uid}-form`" class="wna wf-tokens" novalidate @submit.prevent="create">
      <div class="wna-field">
        <label class="wna-label" :for="`${uid}-name`">Name<span class="wna-star" aria-hidden="true">*</span><span class="wna-sr"> (required)</span></label>
        <input
          :id="`${uid}-name`" ref="nameEl" v-model="name" class="wna-in" type="text" maxlength="255" autocomplete="off"
          :aria-invalid="nameError ? 'true' : undefined" :aria-describedby="nameError ? `${uid}-name-err` : undefined"
          @input="nameError = ''"
        >
        <p v-if="nameError" :id="`${uid}-name-err`" class="wna-err">{{ nameError }}</p>
      </div>

      <div class="wna-field">
        <label class="wna-label" :for="`${uid}-instructions`">Instructions</label>
        <textarea
          :id="`${uid}-instructions`" v-model="instructions" class="wna-in" rows="5"
          placeholder="Who the agent is and how it should work. For example: You write short, friendly replies to customer emails."
          :aria-describedby="`${uid}-instructions-help`"
        />
        <p :id="`${uid}-instructions-help`" class="wna-help">The step's prompt says what to do each time; these say how the agent works every time.</p>
      </div>

      <div ref="modelWrap" class="wna-field">
        <span :id="`${uid}-model-title`" class="wna-label">Model<span class="wna-star" aria-hidden="true">*</span><span class="wna-sr"> (required)</span></span>
        <ModelPicker
          :model-value="model" :models="models" :loading="modelsLoading" for-slot="default_model" aria-label="Model"
          placeholder="Choose a model…" @update:model-value="pickModel"
        />
        <p v-if="modelsError" class="wna-err" role="alert">{{ modelsError }}</p>
        <p v-else-if="modelError" class="wna-err">{{ modelError }}</p>
      </div>

      <WfAgentToolsField v-model="toolIds" :tools="tools" :loading="toolsLoading" :error="toolsError" />

      <fieldset class="wna-switches">
        <legend class="wna-label">Tool sets</legend>
        <label v-for="sw in SWITCHES" :key="sw.key" class="wna-switch">
          <input v-model="switches[sw.key]" type="checkbox" role="switch" :aria-describedby="`${uid}-${sw.key}`">
          <span>
            <strong>{{ sw.label }}</strong>
            <span :id="`${uid}-${sw.key}`" class="wna-help">{{ sw.help }}</span>
          </span>
        </label>
      </fieldset>
      <p v-if="error" class="wna-err wna-refused" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <button type="button" class="wna-btn" @click="setOpen(false)">Cancel</button>
      <button type="submit" class="wna-btn wna-btn--primary" :form="`${uid}-form`" :disabled="busy">{{ busy ? 'Creating…' : 'Create agent' }}</button>
    </template>
  </AppDialog>
</template>

<script setup>
import { nextTick, reactive, ref, useId, watch } from 'vue'
import AppDialog from '@/components/common/AppDialog.vue'
import ModelPicker from '@/components/common/ModelPicker.vue'
import WfAgentToolsField from './WfAgentToolsField.vue'
import defaultApi from '@/services/api'
import { uniqueModels } from '@/utils/uniqueModels'
import { drfErrorReason } from '@/utils/drfErrorReason'
import { loadToolDefinitions } from '@/utils/toolDefinitions'

const props = defineProps({
  open: { type: Boolean, default: false },
  api: { type: Object, default: () => defaultApi },
})
const emit = defineEmits(['update:open', 'created'])

const uid = `wna-${useId()}`
const nameEl = ref(null)
const modelWrap = ref(null)
const name = ref('')
const instructions = ref('')
const model = ref(null)
const nameError = ref('')
const modelError = ref('')
const error = ref('')
const busy = ref(false)

// The agent's tool-set switches: the fields and words of the agent editor's "Configure Autonomy & Safety" (ADM-1358).
const SWITCHES = [
  { key: 'workflows_enabled', label: 'Workflows', help: 'Let the agent build, check, publish, run and manage workflows for the person chatting.' },
  { key: 'video_studio_enabled', label: 'Video Studio', help: 'Let the agent make and edit videos, images and audio with every Video Studio tool.' },
  { key: 'training_data_enabled', label: 'Training Data', help: 'Let the agent work in the Training Data app: projects, labelling, training, deploying, cameras and streams.' },
]
const toolIds = ref([])
const switches = reactive({ workflows_enabled: false, video_studio_enabled: false, training_data_enabled: false })

// The tools the person may assign: the agent editor's catalog, read once.
const tools = ref([])
const toolsLoading = ref(false)
const toolsError = ref('')
async function loadTools() {
  if (tools.value.length || toolsLoading.value) return
  toolsLoading.value = true
  toolsError.value = ''
  try {
    tools.value = await loadToolDefinitions(props.api)
  } catch {
    toolsError.value = 'Could not load the tools. Close this window and open it again to try again.'
  } finally {
    toolsLoading.value = false
  }
}

// The models the person may use: the agent editor's list (every platform provider, each model once).
const models = ref([])
const modelsLoading = ref(false)
const modelsError = ref('')
async function loadModels() {
  if (models.value.length || modelsLoading.value) return
  modelsLoading.value = true
  modelsError.value = ''
  try {
    const { data } = await props.api.getLlmModels({ with_slots: 1 })
    models.value = uniqueModels(Array.isArray(data) ? data : (data?.results || []))
  } catch {
    modelsError.value = 'Could not load the models. Close this window and open it again to try again.'
  } finally {
    modelsLoading.value = false
  }
}

watch(() => props.open, (now) => {
  if (!now) return
  name.value = ''
  instructions.value = ''
  model.value = null
  toolIds.value = []
  for (const sw of SWITCHES) switches[sw.key] = false
  nameError.value = modelError.value = error.value = ''
  loadModels()
  loadTools()
}, { immediate: true })

function setOpen(value) {
  if (!value && busy.value) return        // the create is on its way: its answer decides
  emit('update:open', value)
}
function pickModel(id) {
  model.value = id
  modelError.value = ''
}

// A refusal of a field this dialog sets, in the server's words without the field's key.
function fieldReason(e) {
  const d = e?.response?.data
  for (const key of ['tool_ids', 'default_model', 'workspace', ...SWITCHES.map((sw) => sw.key)]) {
    const v = Array.isArray(d?.[key]) ? d[key][0] : d?.[key]
    if (typeof v === 'string' && v) return v
  }
  return ''
}

async function create() {
  if (busy.value) return
  error.value = ''
  nameError.value = name.value.trim() ? '' : 'Give the agent a name.'
  modelError.value = model.value ? '' : 'Choose the model the agent runs on.'
  if (nameError.value) { nameEl.value?.focus(); return }
  if (modelError.value) {
    await nextTick()
    modelWrap.value?.querySelector('button')?.focus()
    return
  }
  busy.value = true
  try {
    const { data } = await props.api.post('/agents/', {
      name: name.value.trim(),
      system_prompt_template: instructions.value,
      default_model: model.value,
      agent_run_mode: 'manual',
      ...(toolIds.value.length ? { tool_ids: toolIds.value } : {}),
      ...Object.fromEntries(SWITCHES.filter((sw) => switches[sw.key]).map((sw) => [sw.key, true])),
    })
    busy.value = false
    emit('created', data)
    emit('update:open', false)
  } catch (e) {
    error.value = fieldReason(e) || drfErrorReason(e) || 'The agent could not be created. Check your connection and try again.'
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.wna { display: grid; gap: 14px; }
.wna-field { display: grid; gap: 5px; min-width: 0; }
.wna-label { font-size: 12px; font-weight: 600; color: var(--wf-ink-soft); }
.wna-star { margin-left: 2px; color: var(--wf-danger-ink); }
.wna-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; }
.wna-in {
  width: 100%; min-height: 34px; padding: 6px 8px; border: 1px solid var(--wf-line-2); border-radius: 6px;
  background-color: var(--wf-surface); color: var(--wf-ink); font: inherit; font-size: 13px;
}
.wna-in[aria-invalid='true'] { border-color: var(--wf-danger-ink); }
.wna-in:focus-visible { outline: 2px solid var(--wf-focus); outline-offset: 1px; }
textarea.wna-in { resize: vertical; }
.wna-help { margin: 0; font-size: 12px; color: var(--wf-muted); }
.wna-switches { display: grid; gap: 8px; margin: 0; padding: 0; border: 0; }
.wna-switch { display: flex; align-items: flex-start; gap: 8px; font-size: 13px; color: var(--wf-ink); cursor: pointer; }
.wna-switch > span { display: grid; gap: 1px; }
.wna-switch input { margin-top: 3px; accent-color: var(--wf-accent); }
.wna-switch input:focus-visible { outline: 2px solid var(--wf-focus); outline-offset: 1px; }
.wna-err { margin: 0; font-size: 12px; color: var(--wf-danger-ink); }
.wna-refused { padding: 8px 10px; border: 1px solid var(--wf-danger-line); border-radius: 6px; background: var(--wf-danger-soft); }
.wna-btn {
  min-height: 34px; padding: 6px 14px; border: 1px solid var(--vm-line-2); border-radius: 6px;
  background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px; cursor: pointer;
}
.wna-btn:hover { background: var(--vm-surface-soft); }
.wna-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wna-btn--primary { border-color: var(--vm-primary); background: var(--vm-primary); color: var(--wf-on-accent, #fff); font-weight: 600; }
.wna-btn--primary:hover { background: var(--vm-primary-d); }
.wna-btn:disabled { opacity: .55; cursor: not-allowed; }
@media (pointer: coarse) { .wna-in, .wna-btn { min-height: 44px; } }
</style>
