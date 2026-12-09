<!--
  An AI Agent's knowledge base Tool node (ADM-1471, aiAttach.RESOURCE_TOOLS): the person's own knowledge bases the agent
  may search in this step (GET /api/knowledge/, dataLists.loadKnowledge), ticked in a list. Written as
  { kb_ids: [<id>], kb_names: [<name>] }: the server reads kb_ids (kb.unknown names one it cannot use); kb_names is
  only for the card. No knowledge base yet: a link to the Knowledge page (a new tab) and Check again.
  A workflow of another workspace than the page's lists none (cameraLists.otherWorkspace): one workspace's knowledge is
  never offered in another's workflow.
-->
<template>
  <FieldShell :id="`${uid}-kb`" title="Knowledge bases" required group :errors="errorsAt('data.kb_ids')" :help="HELP">
    <p v-if="other" class="ak-warn" role="alert"><Icon icon="lucide:triangle-alert" aria-hidden="true" /><span>{{ OTHER_TEXT }}</span></p>
    <p v-else-if="state.loading && !state.items" class="ak-note" role="status">
      <Icon icon="lucide:loader-circle" class="ak-spin" aria-hidden="true" />Loading your knowledge bases…
    </p>
    <p v-else-if="state.error" class="ak-warn" role="alert">
      <Icon icon="lucide:circle-alert" aria-hidden="true" /><span>{{ state.error }}</span>
      <button type="button" class="ak-btn" @click="reload">Try again</button>
    </p>
    <div v-else-if="state.items && !state.items.length" class="ak-empty">
      <p class="ak-empty-text">You have no knowledge bases yet. Add a file or a website on the Knowledge page, then check again.</p>
      <span class="ak-acts">
        <a class="ak-btn" :href="KNOWLEDGE_PATH" target="_blank" rel="noopener"><Icon icon="lucide:external-link" aria-hidden="true" />Open Knowledge</a>
        <button type="button" class="ak-link" @click="reload">Check again</button>
      </span>
    </div>
    <AiCheckList
      v-else-if="state.items" :id="`${uid}-list`" :items="items" :model-value="chosen" noun="knowledge base"
      :labelled-by="`${uid}-kb-title`" :described-by="`${uid}-kb-help`" :disabled="ro" :unknown-label="unknownLabel"
      @update:model-value="pick"
    />
  </FieldShell>
</template>

<script setup>
import { computed, onMounted, useId } from 'vue'
import { Icon } from '@iconify/vue'
import FieldShell from './FieldShell.vue'
import AiCheckList from './AiCheckList.vue'
import { useNodeEditor } from './nodeEditor'
import { knowledgeState, loadKnowledge } from './dataLists'
import { otherWorkspace } from './cameraLists'
import 'virtual:icon-subset-workflows' // the Workflow Builder's own icons (not in the entry)

const KNOWLEDGE_PATH = '/dashboard/knowledge'
const HELP = 'The agent searches only these knowledge bases, and only when it decides a question needs them: nothing is searched up front. Its answer names the sources it used.'
const OTHER_TEXT = 'This workflow is in another workspace. Switch to that workspace to choose its knowledge bases.'
const KINDS = { file: 'File', website: 'Website', empty: 'Empty' }

const editor = useNodeEditor()
const uid = `ak-${useId()}`
const ro = computed(() => editor.readOnly.value)
const data = computed(() => editor.data.value)
const errorsAt = (path) => (editor.issuesAt?.(path) || []).map((i) => i.message)
const other = computed(() => otherWorkspace(editor.doc.meta))
const state = computed(() => knowledgeState())
onMounted(() => { if (!other.value) loadKnowledge() })
function reload() { loadKnowledge({ force: true }) }

/** "File, 120 passages" / "Website, indexing": what the person needs to tell two bases apart and see one is ready. */
function hint(r) {
  const parts = [KINDS[r.kind] || '']
  if (r.status && r.status !== 'ready' && r.status !== 'completed') parts.push(String(r.status).replace(/_/g, ' '))
  const n = Number(r.chunk_count)
  parts.push(Number.isFinite(n) && n > 0 ? `${n.toLocaleString()} ${n === 1 ? 'passage' : 'passages'}` : 'nothing indexed yet')
  return parts.filter(Boolean).join(', ')
}
const items = computed(() => (state.value.items || []).map((r) => ({ value: r.id, label: r.name || `Knowledge base ${r.id}`, hint: hint(r) })))
const chosen = computed(() => (Array.isArray(data.value.kb_ids) ? data.value.kb_ids : []))
// The name saved with an id, for one the list no longer has.
const savedName = (id) => {
  const i = chosen.value.findIndex((x) => String(x) === String(id))
  return i === -1 ? '' : (Array.isArray(data.value.kb_names) ? data.value.kb_names[i] : '') || ''
}
const unknownLabel = (id) => savedName(id) || `Knowledge base ${id}`
function pick(ids) {
  const names = ids.map((id) => (state.value.items || []).find((r) => String(r.id) === String(id))?.name || savedName(id))
  editor.patch({ kb_ids: ids, kb_names: names })
}
</script>

<style scoped>
.ak-note, .ak-warn { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 0; font-size: 12px; line-height: 1.5; }
.ak-note { color: var(--vm-ink-soft); }
.ak-warn { padding: 7px 9px; border-radius: 6px; background: var(--vm-red-soft); color: var(--vm-red-ink); }
.ak-note :deep(svg), .ak-warn :deep(svg), .ak-btn :deep(svg) { width: 14px; height: 14px; flex-shrink: 0; }
.ak-empty { display: grid; gap: 8px; padding: 10px; border: 1px dashed var(--vm-line-2); border-radius: 8px; }
.ak-empty-text { margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--vm-ink-soft); }
.ak-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
.ak-btn {
  display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 3px 10px; border: 1px solid var(--vm-line-2);
  border-radius: 6px; background: var(--vm-surface); color: var(--vm-ink); font: inherit; font-size: 12px; text-decoration: none; cursor: pointer;
}
.ak-btn:hover { background: var(--vm-surface-soft); }
.ak-link { padding: 0; border: 0; background: none; color: var(--vm-primary); font: inherit; font-size: 12px; text-decoration: underline; cursor: pointer; }
.ak-btn:focus-visible, .ak-link:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.ak-spin { animation: ak-spin 1s linear infinite; }
@keyframes ak-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ak-spin { animation: none; } }
@media (pointer: coarse) { .ak-btn, .ak-link { min-height: 44px; } }
</style>
