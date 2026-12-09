<!--
  Import a workflow file from AADML, n8n, Make.com or Zapier (ADM-1487, agentic-docs/WORKFLOW_INTEROP_PLAN.md):

    <WfImportDialog v-model:open="show" mode="create" @created="(wf) => …" />      the workflows page: makes a workflow
    <WfImportDialog v-model:open="show" mode="replace" @apply="(p) => …" />        the builder: its graph replaces the draft

  1. Choose: upload a .json file or paste the JSON, and the format (detected unless chosen).
  2. Review: the server's preview (POST /api/workflow-graphs/import/ without `confirm`; nothing is made): the format it
     found, the name, and the report: how many steps are mapped, partly mapped or need setup, and every step with why.
     A Zapier file with several Zaps asks which one.
  3. Create (mode create: the same request with `confirm`, in the active workspace) or Replace the draft (mode replace:
     the preview's graph is handed to the builder, which asks before replacing and keeps one undo).

  The file is sent as a file (multipart) whether uploaded or pasted, so a large one is read by the server's own size
  check. Nothing in the file is run here: names and texts are shown as text.
-->
<template>
  <AppDialog :open="open" :title="title" :description="description" size="lg" @update:open="setOpen">
    <div class="wfi wf-tokens">
      <template v-if="step === 'pick'">
        <fieldset class="wfi-source">
          <legend class="wfi-sr">Where the workflow comes from</legend>
          <label class="wfi-source__opt" :class="{ 'is-on': source === 'file' }">
            <input v-model="source" type="radio" :name="`${uid}-src`" value="file" /><Icon icon="lucide:file-up" aria-hidden="true" />Upload a file
          </label>
          <label class="wfi-source__opt" :class="{ 'is-on': source === 'paste' }">
            <input v-model="source" type="radio" :name="`${uid}-src`" value="paste" /><Icon icon="lucide:clipboard-paste" aria-hidden="true" />Paste JSON
          </label>
        </fieldset>

        <div v-if="source === 'file'" class="wfi-drop" :class="{ 'is-over': dragOver }"
          @dragover.prevent="dragOver = true" @dragleave="dragOver = false" @drop.prevent="onDrop">
          <Icon icon="lucide:file-json" class="wfi-drop__icon" aria-hidden="true" />
          <p class="wfi-drop__text">{{ file ? file.name : 'Drop a .json file here, or' }}</p>
          <label class="wfi-btn" :for="`${uid}-file`">{{ file ? 'Choose another file' : 'Choose a file' }}</label>
          <input :id="`${uid}-file`" ref="fileEl" class="wfi-sr" type="file" accept="application/json,.json" @change="onFile" />
          <p class="wfi-help">n8n workflow JSON, a Make.com blueprint, a Zapier Zap export, or an AADML file.</p>
        </div>
        <div v-else class="wfi-field">
          <label class="wfi-label" :for="`${uid}-text`">Workflow JSON</label>
          <textarea :id="`${uid}-text`" v-model="text" class="wfi-text" name="workflow-json" rows="9" spellcheck="false" autocomplete="off"
            placeholder="{ &quot;nodes&quot;: [ … ], &quot;connections&quot;: { … } }" />
        </div>

        <div class="wfi-field">
          <label class="wfi-label" :for="`${uid}-fmt`">Format</label>
          <select :id="`${uid}-fmt`" v-model="format" class="wfi-select" name="format">
            <option value="auto">Detect it</option>
            <option v-for="f in INTEROP_FORMATS" :key="f.id" :value="f.id">{{ f.file }}</option>
          </select>
        </div>
      </template>

      <template v-else-if="preview">
        <div class="wfi-found">
          <span class="wfi-found__fmt" translate="no"><Icon :icon="interopFormat(preview.format)?.icon || 'lucide:file-json'" aria-hidden="true" />
            {{ interopFormat(preview.format)?.file || preview.format }}</span>
          <span class="wfi-found__note">{{ format === 'auto' ? 'detected' : 'as chosen' }}</span>
        </div>
        <div v-if="mode === 'create'" class="wfi-field">
          <label class="wfi-label" :for="`${uid}-name`">Workflow name</label>
          <input :id="`${uid}-name`" v-model="name" class="wfi-input" type="text" name="workflow-name" maxlength="200" autocomplete="off" />
        </div>
        <div v-if="zaps.length > 1" class="wfi-field">
          <label class="wfi-label" :for="`${uid}-zap`">Zap ({{ zaps.length }} in this file)</label>
          <select :id="`${uid}-zap`" v-model.number="zap" class="wfi-select" :disabled="busy" @change="runPreview">
            <option v-for="z in zaps" :key="z.index" :value="z.index">{{ z.title }} ({{ z.steps }} steps)</option>
          </select>
        </div>
        <p v-if="needsSetup" class="wfi-warn" role="status">
          <Icon icon="lucide:circle-dashed" aria-hidden="true" />
          <span>{{ needsSetup }} step{{ needsSetup === 1 ? '' : 's' }} need{{ needsSetup === 1 ? 's' : '' }} setting up. They
            are kept, marked on the canvas, and the workflow does not run until each is set up.</span>
        </p>
        <WfInteropReport :report="preview.report || {}" direction="import" />
      </template>

      <p v-if="error" class="wfi-err" role="alert">{{ error }}</p>
    </div>
    <template #footer>
      <button v-if="step === 'review'" type="button" class="wfi-btn" :disabled="busy" @click="back"><Icon icon="lucide:arrow-left" aria-hidden="true" />Back</button>
      <button type="button" class="wfi-btn" @click="setOpen(false)">Cancel</button>
      <button v-if="step === 'pick'" type="button" class="wfi-btn wfi-btn--primary" :disabled="busy || !ready" @click="runPreview">
        {{ busy ? 'Reading…' : 'Preview' }}
      </button>
      <button v-else type="button" class="wfi-btn wfi-btn--primary" :disabled="busy || !preview" @click="finish">
        {{ busy ? 'Creating…' : (mode === 'create' ? 'Create workflow' : 'Replace the draft') }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup>
import { computed, ref, useId, watch } from 'vue'
import { Icon } from '@iconify/vue'
import AppDialog from '@/components/common/AppDialog.vue'
import defaultApi from '@/services/api'
import { serverSentence } from '@/utils/workflowAccess'
import WfInteropReport from './WfInteropReport.vue'
import { INTEROP_FORMATS, interopFormat } from './wfInterop'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const props = defineProps({
  open: { type: Boolean, default: false },
  mode: { type: String, default: 'create', validator: (v) => ['create', 'replace'].includes(v) },
  api: { type: Object, default: () => defaultApi },
})
const emit = defineEmits(['update:open', 'created', 'apply'])

const uid = `wfi-${useId()}`
const step = ref('pick')
const source = ref('file')
const file = ref(null)
const fileEl = ref(null)
const text = ref('')
const format = ref('auto')
const dragOver = ref(false)
const busy = ref(false)
const error = ref('')
const preview = ref(null)
const name = ref('')
const zap = ref(0)

const title = computed(() => (props.mode === 'create' ? 'Import a workflow' : 'Import into this draft'))
const description = computed(() => (step.value === 'pick'
  ? 'From AADML, n8n, Make.com or Zapier. You see what each step becomes before anything is made.'
  : 'Check what each step became. Credentials are never imported: app steps use your own connections here.'))
const ready = computed(() => (source.value === 'file' ? !!file.value : !!text.value.trim()))
const zaps = computed(() => (Array.isArray(preview.value?.zaps) ? preview.value.zaps : []))
const needsSetup = computed(() => Number(preview.value?.report?.counts?.needs_setup || 0))

watch(() => props.open, (now) => {
  if (!now) return
  step.value = 'pick'; file.value = null; text.value = ''; format.value = 'auto'; error.value = ''
  preview.value = null; name.value = ''; zap.value = 0; busy.value = false
})

function setOpen(v) { if (!busy.value || v) emit('update:open', v) }
function onFile(e) { file.value = e.target.files?.[0] || null; error.value = '' }
function onDrop(e) {
  dragOver.value = false
  const f = e.dataTransfer?.files?.[0]
  if (f) { file.value = f; error.value = '' }
}

function body(extra = {}) {
  const fd = new FormData()
  const blob = source.value === 'file' ? file.value : new Blob([text.value], { type: 'application/json' })
  fd.append('file', blob, source.value === 'file' ? (file.value?.name || 'workflow.json') : 'pasted.json')
  fd.append('format', format.value)
  fd.append('zap', String(zap.value || 0))
  for (const [k, v] of Object.entries(extra)) fd.append(k, v)
  return fd
}

async function runPreview() {
  if (busy.value || !ready.value) return
  busy.value = true
  error.value = ''
  try {
    const { data } = await props.api.importWorkflowGraph(body())
    preview.value = data
    if (!name.value || step.value === 'pick') name.value = data?.name || ''
    step.value = 'review'
  } catch (e) {
    error.value = serverSentence(e, 'The file was not read')
  } finally {
    busy.value = false
  }
}

function back() { step.value = 'pick'; error.value = '' }

async function finish() {
  if (busy.value || !preview.value) return
  if (props.mode === 'replace') {
    emit('apply', { graph: preview.value.graph, name: name.value || preview.value.name, format: preview.value.format,
      report: preview.value.report })
    emit('update:open', false)
    return
  }
  busy.value = true
  error.value = ''
  try {
    const { data } = await props.api.importWorkflowGraph(body({ confirm: 'true', name: (name.value || '').trim() }))
    busy.value = false
    emit('created', data)
    emit('update:open', false)
  } catch (e) {
    error.value = serverSentence(e, 'The workflow was not created')
    busy.value = false
  }
}
</script>

<style scoped>
.wfi { display: grid; gap: 14px; min-width: 0; }
.wfi-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.wfi-source { display: inline-flex; gap: 2px; margin: 0; padding: 2px; border: 1px solid var(--vm-line); border-radius: 8px; width: max-content; }
.wfi-source__opt { position: relative; display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 6px; font-size: 13px; color: var(--vm-ink-soft); cursor: pointer; transition: background-color .15s, color .15s; }
.wfi-source__opt input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.wfi-source__opt.is-on { background: var(--vm-primary-soft); color: var(--vm-ink); font-weight: 600; }
.wfi-source__opt:focus-within { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wfi-drop { display: grid; justify-items: center; gap: 8px; padding: 24px 16px; border: 1.5px dashed var(--vm-line-2); border-radius: 10px; background: var(--vm-surface-soft); text-align: center; transition: border-color .15s, background-color .15s; }
.wfi-drop.is-over { border-color: var(--vm-primary); background: var(--vm-primary-soft); }
.wfi-drop__icon { width: 28px; height: 28px; color: var(--vm-ink-faint); }
.wfi-drop__text { margin: 0; font-size: 13px; color: var(--vm-ink); overflow-wrap: anywhere; }
.wfi-field { display: grid; gap: 6px; }
.wfi-label { font-size: 12px; font-weight: 600; color: var(--vm-ink); }
.wfi-text, .wfi-input, .wfi-select { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid var(--vm-line-2); border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px; }
.wfi-text { font-family: var(--vm-font-mono, ui-monospace, monospace); font-size: 12px; resize: vertical; min-height: 140px; }
.wfi-text:focus-visible, .wfi-input:focus-visible, .wfi-select:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wfi-help { margin: 0; font-size: 12px; color: var(--vm-ink-faint); }
.wfi-found { display: flex; align-items: center; gap: 8px; }
.wfi-found__fmt { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; background: var(--vm-primary-soft); color: var(--vm-ink); font-size: 13px; font-weight: 600; }
.wfi-found__note { font-size: 12px; color: var(--vm-ink-faint); }
.wfi-warn { display: flex; gap: 8px; align-items: flex-start; margin: 0; padding: 8px 10px; border-radius: 8px; background: var(--vm-amber-soft); color: var(--vm-ink); font-size: 12px; line-height: 1.5; }
.wfi-warn svg { flex: none; margin-top: 2px; color: var(--vm-amber-ink); }
.wfi-err { margin: 0; font-size: 12px; color: var(--vm-red-ink); }
.wfi-btn { display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 6px 14px; border: 1px solid var(--vm-line-2); border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 13px; cursor: pointer; transition: background-color .15s; }
.wfi-btn:hover:not(:disabled) { background: var(--vm-surface-soft); }
.wfi-btn--primary { border-color: var(--vm-primary); background: var(--vm-primary); color: var(--wf-on-accent, #fff); font-weight: 600; }
.wfi-btn--primary:hover:not(:disabled) { background: var(--vm-primary-d); }
.wfi-btn:disabled { opacity: .55; cursor: not-allowed; }
.wfi-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .wfi-source__opt, .wfi-drop, .wfi-btn { transition: none; } }
@media (pointer: coarse) { .wfi-btn, .wfi-source__opt { min-height: 44px; } }
</style>
