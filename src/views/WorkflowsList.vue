<template>
  <div class="wf-list p-6 lg:p-8">
    <div class="max-w-6xl mx-auto">
      <div class="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 class="wf-list__title text-[25px] font-[850] leading-tight tracking-normal flex items-center gap-3">
            <span class="wf-list__badge w-10 h-10 rounded-[10px] flex items-center justify-center shrink-0" aria-hidden="true">
              <Workflow :size="21" :stroke-width="2" />
            </span>
            Workflow Builder
          </h1>
          <p class="wf-list__soft mt-1.5 text-sm">Drag-and-drop graphs of triggers, agents &amp; actions. <span class="wf-list__preview font-medium">Preview</span></p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <!-- Runs is CROSS-workflow, not the runs of one graph — an operator asking "what needs me
               right now" cannot ask it of a single workflow, because the dead run is always on
               whichever one they were not looking at. It lives here rather than in the sidebar so the
               nav carries one line for the feature, not two. -->
          <button type="button" @click="openRuns" class="wf-btn"
            title="Every run across all your workflows — what failed, what needs a decision">
            <Activity :size="15" :stroke-width="2" aria-hidden="true" /> Workflow Runs
          </button>
          <!-- Data Tables (ADM-1363): the workspace's tables the workflows store rows in. Here, like Runs, not in the nav. -->
          <button type="button" @click="openTables" class="wf-btn" title="The workspace's tables your workflows store and read rows in">
            <Table2 :size="15" :stroke-width="2" aria-hidden="true" /> Tables
          </button>
          <!-- The Templates page (ADM-1413): every template as a card, with its apps and how often it was used. -->
          <router-link :to="{ name: 'dashboard-workflow-templates' }" class="wf-btn">
            <LayoutTemplate :size="15" :stroke-width="2" aria-hidden="true" /> Templates
          </router-link>
          <!-- ADM-1487: a workflow file of AADML, n8n, Make.com or Zapier, previewed before it is made (WfImportDialog). -->
          <button type="button" @click="triggerImport" :disabled="creating" class="wf-btn">
            <Upload :size="15" :stroke-width="2" aria-hidden="true" /> Import
          </button>
          <!-- Start from an example (ADM-1448 Phase 4, D3): the camera examples that replace the built-in templates. -->
          <button type="button" @click="openExamples" :disabled="creating" class="wf-btn">
            <Sparkles :size="15" :stroke-width="2" aria-hidden="true" /> Start from an example
          </button>
          <button type="button" @click="createNew" :disabled="creating" class="wf-btn wf-btn--primary">
            <Plus :size="15" :stroke-width="2.2" aria-hidden="true" /> {{ creating ? 'Creating…' : 'New workflow' }}
          </button>
        </div>
      </div>

      <WfImportDialog v-model:open="importOpen" mode="create" @created="onImported" />
      <WfExportResult v-model:result="exportResult" />
      <div class="wf-list__body">
      <WfFolderNav class="wf-list__folders" :folders="org.folders.value" :selected="folderFilter" :can-edit="org.canEdit.value"
        :loading="org.loading.value" :error="org.error.value" :dragging="draggingId !== null"
        @select="selectFolder" @create="org.createFolder" @rename="renameFolder" @remove="deleteFolder"
        @drop="onFolderDrop" @retry="org.load()" />
      <div class="wf-list__main">
      <div class="flex flex-wrap items-center gap-x-5 gap-y-2 mb-4">
        <!-- Whose workflows (ADM-1339): the server lists owned and shared ones; `?shared=` narrows it. -->
        <fieldset class="wf-seg">
          <legend class="wf-sr">Show workflows</legend>
          <label v-for="o in SCOPES" :key="o.value" class="wf-seg__opt">
            <input v-model="scope" type="radio" name="wf-scope" :value="o.value" @change="load" />
            <span>{{ o.label }}</span>
          </label>
        </fieldset>
        <!-- The real control the archive confirmation names: archived workflows come back here, with Restore. -->
        <label class="wf-list__toggle">
          <input type="checkbox" v-model="showArchived" @change="load" />
          Show archived
        </label>
      </div>

      <!-- Labels (ADM-1413): one chip per label filters the list (?label=); Labels opens the list to add, rename,
           recolour or delete them. -->
      <div v-if="org.labels.value.length || org.canEdit.value" class="wf-labels mb-4" role="group" aria-label="Filter by label">
        <button v-for="l in org.labels.value" :key="l.id" type="button" class="wf-labels__chip"
          :class="{ 'is-on': String(labelFilter) === String(l.id) }" :aria-pressed="String(labelFilter) === String(l.id) ? 'true' : 'false'"
          @click="toggleLabel(l.id)">
          <WfLabelChip :name="l.name" :color="l.color" />
        </button>
        <button type="button" class="wf-labels__edit" @click="openLabels(null)">
          <Tag :size="13" :stroke-width="2" aria-hidden="true" /> {{ org.labels.value.length ? 'Edit labels' : 'Add a label' }}
        </button>
      </div>

      <PageLoader v-if="loading" label="Loading workflows…" />
      <div v-else-if="!graphs.length && filtered" class="wf-list__empty rounded-[10px] py-16 text-center">
        <p class="wf-list__soft text-sm font-medium">{{ filteredEmptyText }}</p>
        <button type="button" @click="showEverything" class="wf-btn wf-btn--soft mt-4">Show all workflows</button>
      </div>
      <div v-else-if="!graphs.length && scope === 'me'" class="wf-list__empty rounded-[10px] py-16 text-center">
        <p class="wf-list__soft text-sm font-medium">Nothing is shared with you yet</p>
        <p class="wf-list__faint text-xs mt-1">When someone shares a workflow with you, it shows here with your role.</p>
      </div>
      <div v-else-if="!graphs.length" class="wf-list__empty rounded-[10px] py-16 text-center">
        <p class="wf-list__soft text-sm font-medium">No workflows yet</p>
        <p class="wf-list__faint text-xs mt-1">Build your first graph: a trigger → an agent → an action.</p>
        <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button type="button" @click="createNew" :disabled="creating" class="wf-btn wf-btn--soft">Create your first workflow</button>
          <button type="button" @click="openExamples" :disabled="creating" class="wf-btn">
            <Sparkles :size="15" :stroke-width="2" aria-hidden="true" /> Start from an example
          </button>
        </div>
      </div>

      <div v-else class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        <!-- The card is an <article>: its main button opens the builder and stretches over the whole card,
             and the actions are real buttons BESIDE it, never inside it (a button inside a button is not
             reachable by keyboard and is read as one control). -->
        <!-- A card that can be organized is dragged onto a folder to move it; "Move to folder" in its menu does the same
             from the keyboard. -->
        <article v-for="g in graphs" :key="g.id" class="wf-card"
          :class="{ 'is-archived': g.is_active === false, 'is-dragging': draggingId === g.id }"
          :draggable="canOrganize(g) ? 'true' : 'false'" @dragstart="onDragStart($event, g)" @dragend="draggingId = null">
          <button type="button" class="wf-card__main" @click="open(g)">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="wf-card__name text-[14px] font-bold truncate">{{ g.name }}</div>
                <div class="wf-list__faint text-[11px] mt-0.5">{{ g.node_count }} node{{ g.node_count === 1 ? '' : 's' }} · {{ g.run_count }} run{{ g.run_count === 1 ? '' : 's' }}</div>
              </div>
              <!-- `paused` gets its own colour rather than sharing the neutral one with `draft`. It is
                   the state where a workflow looks fine and quietly is not running, so it is the one that
                   most needs to be legible at a glance in a list. -->
              <span class="flex flex-col items-end gap-1 shrink-0">
                <span class="wf-chip" :class="statusClass(g.status)">{{ g.status }}</span>
                <span v-if="g.is_active === false" class="wf-chip wf-chip--muted">archived</span>
              </span>
            </div>
            <p v-if="!isOwner(g)" class="wf-card__shared mt-2 text-[11px]">
              <Users :size="12" :stroke-width="2" aria-hidden="true" />
              <span class="truncate">Shared by {{ ownerName(g) }}</span>
              <span class="wf-chip wf-chip--role">{{ roleLabel(g) }}</span>
            </p>
            <p v-if="g.description" class="wf-list__soft mt-2 text-[12px] line-clamp-2">{{ g.description }}</p>
            <p v-if="g.folder && folderFilter === 'all'" class="wf-card__folder mt-2 text-[11px]">
              <Folder :size="12" :stroke-width="2" aria-hidden="true" /><span class="truncate">{{ folderName(g.folder) }}</span>
            </p>
            <span v-if="rowLabels(g).length" class="wf-card__labels mt-2" role="list" :aria-label="`Labels of ${g.name}`">
              <span v-for="l in rowLabels(g)" :key="l.id" role="listitem"><WfLabelChip :name="l.name" :color="l.color" /></span>
            </span>
            <div v-if="g.last_run" class="mt-3 flex items-center gap-1.5 text-[11px]">
              <span class="wf-dot" :class="dotClass(g.last_run.status)" aria-hidden="true"></span>
              <span class="wf-list__faint">last run: {{ g.last_run.status }}</span>
            </div>
          </button>
          <div class="wf-card__foot">
            <span class="wf-card__open" aria-hidden="true">Open builder <ArrowRight :size="12" :stroke-width="2.2" /></span>
            <div class="flex-1"></div>
            <div class="wf-card__actions">
              <button type="button" class="wf-card__act" :disabled="creating" :aria-label="`Duplicate ${g.name}`" @click="duplicate(g)">
                <Copy :size="13" :stroke-width="2" aria-hidden="true" /> Duplicate
              </button>
              <!-- ADM-1487: the same four formats as the builder's menu (WfExportItems). -->
              <DropdownMenuRoot>
                <DropdownMenuTrigger class="wf-card__act" :aria-label="`Export ${g.name}`">
                  <Download :size="13" :stroke-width="2" aria-hidden="true" /> Export
                </DropdownMenuTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuContent class="wf-menu" align="end" :side-offset="4">
                    <WfExportItems item-class="wf-menu__item" label-class="wf-menu__label" @export="(f) => exportGraph(g, f)" />
                  </DropdownMenuContent>
                </DropdownMenuPortal>
              </DropdownMenuRoot>
              <!-- Archive and Restore are the owner's; the server refuses them for anyone else. -->
              <button v-if="isOwner(g) && g.is_active === false" type="button" class="wf-card__act" :aria-label="`Restore ${g.name}`" @click="restore(g)">
                <ArchiveRestore :size="13" :stroke-width="2" aria-hidden="true" /> Restore
              </button>
              <button v-else-if="isOwner(g)" type="button" class="wf-card__act wf-card__act--danger" :aria-label="`Archive ${g.name}`" @click="remove(g)">
                <Archive :size="13" :stroke-width="2" aria-hidden="true" /> Archive
              </button>
              <DropdownMenuRoot v-if="canOrganize(g)">
                <DropdownMenuTrigger class="wf-card__act wf-card__more" :aria-label="`More actions for ${g.name}`">
                  <MoreVertical :size="14" :stroke-width="2" aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuContent class="wf-menu" align="end" :side-offset="4">
                    <DropdownMenuItem class="wf-menu__item" @select="openMove(g)"><FolderInput :size="14" :stroke-width="2" aria-hidden="true" />Move to folder</DropdownMenuItem>
                    <DropdownMenuItem class="wf-menu__item" @select="openLabels(g)"><Tag :size="14" :stroke-width="2" aria-hidden="true" />Labels</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenuPortal>
              </DropdownMenuRoot>
            </div>
          </div>
        </article>
      </div>

      <!-- The list is paged (30 a page): offer the rest instead of silently stopping at the first page. -->
      <div v-if="!loading && graphs.length" class="wf-list__faint mt-3 flex items-center justify-between text-[12px]">
        <span>Showing {{ graphs.length }}<template v-if="total"> of {{ total }}</template></span>
        <button v-if="hasMore" type="button" :disabled="loadingMore" @click="loadMore" class="wf-btn wf-btn--pill">
          {{ loadingMore ? 'Loading…' : 'Load more' }}
        </button>
      </div>
      </div>
      </div>
    </div>

    <WfMoveDialog v-model:open="moveOpen" :workflow="moveTarget" :folders="org.folders.value" :busy="moving" @move="onMoveChosen" />
    <WfLabelsDialog v-model:open="labelsOpen" :workflow="labelsTarget" :org="org" @saved="onLabelsSaved" />
    <WfExamplesDialog :open="examplesOpen" :busy="creating" @update:open="setExamplesOpen" @copied="onExampleCopied" />
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Activity, Archive, ArchiveRestore, ArrowRight, Copy, Download, Folder, FolderInput, LayoutTemplate, MoreVertical, Plus,
  Sparkles, Table2, Tag, Upload, Users, Workflow,
} from 'lucide-vue-next'
import { DropdownMenuRoot, DropdownMenuTrigger, DropdownMenuPortal, DropdownMenuContent, DropdownMenuItem } from 'reka-ui'
import api from '../services/api'
import PageLoader from '../components/common/PageLoader.vue'
import WfFolderNav from '../components/workflow-list/WfFolderNav.vue'
import WfImportDialog from '../components/workflows/WfImportDialog.vue'
import WfExportItems from '../components/workflows/WfExportItems.vue'
import WfExportResult from '../components/workflows/WfExportResult.vue'
import { exportWorkflowFile, reportNeedsAttention } from '../components/workflows/wfInterop'
import WfLabelChip from '../components/workflow-list/WfLabelChip.vue'
import WfMoveDialog from '../components/workflow-list/WfMoveDialog.vue'
import WfLabelsDialog from '../components/workflow-list/WfLabelsDialog.vue'
import WfExamplesDialog from '../components/workflow-list/WfExamplesDialog.vue'
import { openCopiedExample } from '../components/workflow-list/workflowExamples'
import { WORKFLOW_DRAG_TYPE } from '../components/workflow-list/workflowDrag'
import { useWorkflowOrganize } from '@/composables/useWorkflowOrganize'
import { notify } from '@/composables/useNotify'
import { confirm } from '@/composables/useConfirm'
import { cameraStarter, cameraWorkflow, NO_CAMERA_WORKSPACE } from '../utils/cameraWorkflow'
import { ROLE_LABELS, personName, serverSentence, workflowCan, workflowRole } from '../utils/workflowAccess'

const router = useRouter()
const route = useRoute()
const graphs = ref([])
const loading = ref(true)
const PAGE_SIZE = 30
const total = ref(0)
const hasMore = ref(false)
const loadingMore = ref(false)
const creating = ref(false)
const importOpen = ref(false)
const exportResult = ref(null)     // ADM-1487: { format, filename, report } of an export that needs checking
// Archived workflows are hidden unless the person asks for them (the list's ?include_archived=true).
const showArchived = ref(false)
// Whose workflows: every one I can see, only mine, or only the ones shared with me (`?shared=mine|me`).
const SCOPES = [{ value: 'all', label: 'All' }, { value: 'mine', label: 'Mine' }, { value: 'me', label: 'Shared with me' }]
const scope = ref('all')

// Folders and labels (ADM-1413). The filters are in the address (?folder=<id>|none, ?label=<id>), so a reload or a
// link keeps them; the server applies them.
const org = useWorkflowOrganize()
const queryText = (v) => (Array.isArray(v) ? v[0] : v) || ''
const folderFilter = ref(String(queryText(route?.query?.folder)) || 'all')
const labelFilter = ref(String(queryText(route?.query?.label)))
const filtered = computed(() => folderFilter.value !== 'all' || !!labelFilter.value)
const draggingId = ref(null)
const moveOpen = ref(false)
const moveTarget = ref(null)
const moving = ref(false)
const labelsOpen = ref(false)
const labelsTarget = ref(null)

// The role the server sends for each row (`my_role`); the server enforces it, the card only hides what it refuses.
const isOwner = (g) => workflowRole(g.my_role) === 'owner'
const roleLabel = (g) => ROLE_LABELS[workflowRole(g.my_role)]
const ownerName = (g) => personName(g.owner) || 'another person'

const dotClass = (s) => ({ success: 'wf-dot--ok', failed: 'wf-dot--bad', running: 'wf-dot--busy' }[s] || 'wf-dot--muted')
const statusClass = (s) => ({ published: 'wf-chip--ok', paused: 'wf-chip--wait', retired: 'wf-chip--bad' }[s] || 'wf-chip--muted')

function listParams(offset) {
  const params = { limit: PAGE_SIZE, offset }
  if (showArchived.value) params.include_archived = 'true'
  if (scope.value !== 'all') params.shared = scope.value
  if (folderFilter.value !== 'all') params.folder = folderFilter.value
  if (labelFilter.value) params.label = labelFilter.value
  return params
}

const pickRows = (data) => (Array.isArray(data) ? data : (data?.results || []))

async function load() {
  loading.value = true
  try {
    const { data } = await api.getWorkflowGraphs(listParams(0))
    graphs.value = pickRows(data)
    total.value = Number(data?.count) || 0
    hasMore.value = !!data?.next
  } catch (e) {
    notify.error(e?.response?.data?.error || 'Failed to load workflows')
  } finally {
    loading.value = false
  }
}

// The next page starts after the rows on screen, so a workflow archived here does not make one get skipped.
async function loadMore() {
  if (loadingMore.value || !hasMore.value) return
  loadingMore.value = true
  try {
    const { data } = await api.getWorkflowGraphs(listParams(graphs.value.length))
    const seen = new Set(graphs.value.map((g) => g.id))
    graphs.value = graphs.value.concat(pickRows(data).filter((g) => !seen.has(g.id)))
    total.value = Number(data?.count) || total.value
    hasMore.value = !!data?.next
  } catch (e) {
    notify.error(e?.response?.data?.error || 'Could not load more workflows')
  } finally {
    loadingMore.value = false
  }
}

// `creating` is the one guard for every action that creates a workflow (New, template, Duplicate,
// Import): a second click while one is in flight is ignored instead of creating a second copy.
async function createNew() {
  if (creating.value) return
  creating.value = true
  try {
    const { data } = await api.createWorkflowGraph({
      name: 'Untitled workflow',
      graph: { nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } },
    })
    router.push(`/dashboard/workflow-builder/${data.id}`)
  } catch (e) {
    notify.error(e?.response?.data?.error || 'Failed to create workflow')
  } finally {
    creating.value = false
  }
}

function open(g) { router.push(`/dashboard/workflow-builder/${g.id}`) }

async function duplicate(g) {
  if (creating.value) return
  creating.value = true
  try {
    const { data: full } = await api.getWorkflowGraph(g.id)
    const { data: copy } = await api.createWorkflowGraph({ name: `${g.name} (copy)`, graph: full.graph })
    notify.success('Workflow duplicated')
    router.push(`/dashboard/workflow-builder/${copy.id}`)
  } catch (e) {
    notify.error(e?.response?.data?.error || 'Failed to duplicate')
  } finally {
    creating.value = false
  }
}

function openRuns() { router.push('/dashboard/workflow-runs') }
function openTables() { router.push({ name: 'dashboard-workflow-tables' }) }

function triggerImport() { if (!creating.value) importOpen.value = true }

/** The Import dialog made the workflow in the active workspace: open it (its steps that need setup are marked there). */
function onImported(data) {
  const setup = Number(data?.import_report?.counts?.needs_setup || 0)
  if (setup) notify.warning(`Imported. ${setup} step${setup === 1 ? '' : 's'} need${setup === 1 ? 's' : ''} setting up before it runs.`)
  else if (data?.import_valid === false) notify.warning('Imported with validation issues. Fix them on the canvas.')
  else notify.success('Workflow imported')
  router.push(`/dashboard/workflow-builder/${data.id}`)
}

/** Export (ADM-1487): the workflow as a file for AADML, n8n, Make.com or Zapier, as the builder's menu does; an export
 * to another platform whose report has steps to check opens that report. */
async function exportGraph(g, format = 'aadml') {
  try {
    const { filename, report } = await exportWorkflowFile(api, g.id, format)
    if (format !== 'aadml' && reportNeedsAttention(report)) exportResult.value = { format, filename, report }
    else notify.success(`Exported ${filename}`)
  } catch (e) {
    notify.error(serverSentence(e, 'The workflow was not exported'))
  }
}

async function remove(g) {
  // Archive (soft-delete): preserves historical cost attribution + any workflow budget's spend history.
  if (!(await confirm({ title: 'Archive workflow?', message: `Archive "${g.name}"? Its triggers stop and it is hidden from this list, but its run history and budget spend are kept. To bring it back, tick "Show archived" above the list and press Restore on its card.`, confirmText: 'Archive' }))) return
  try {
    await api.deleteWorkflowGraph(g.id)
    if (showArchived.value) {
      graphs.value = graphs.value.map((x) => (x.id === g.id ? { ...x, is_active: false } : x))
    } else {
      graphs.value = graphs.value.filter(x => x.id !== g.id)
      if (total.value) total.value -= 1
    }
    notify.success('Workflow archived')
  } catch (e) {
    notify.error(e?.response?.data?.error || 'Failed to archive')
  }
}

// Un-archive: the same `is_active` switch the server's archive sets, turned back on (its triggers follow it).
async function restore(g) {
  try {
    const { data } = await api.saveWorkflowGraph(g.id, { is_active: true })
    graphs.value = graphs.value.map((x) => (x.id === g.id ? { ...x, is_active: data?.is_active ?? true } : x))
    notify.success('Workflow restored')
  } catch (e) {
    notify.error(e?.response?.data?.error || 'Failed to restore')
  }
}

// From a camera's page in Training Data ("Build a workflow"): a new workflow whose canvas holds that camera's event
// trigger, made in the camera's own workspace and opened at once (utils/cameraWorkflow.js). A person who cannot use
// that workspace is told so by the server, and nothing is made anywhere. Any other visit lists the workflows.
async function createFromCamera(starter) {
  if (creating.value) return
  if (!starter.workspace) {
    notify.error(NO_CAMERA_WORKSPACE)
    load()
    return
  }
  creating.value = true
  try {
    const { data } = await api.createWorkflowGraph(cameraWorkflow(starter))
    router.push(`/dashboard/workflow-builder/${data.id}`)
  } catch (e) {
    notify.error(e?.response?.data?.error || 'Could not create the workflow for this camera')
    load()
  } finally {
    creating.value = false
  }
}

// ── Start from an example (ADM-1448 Phase 4, D3) ──────────────────────────────────────────────────────────────────
// The gallery is in the address (?examples=1: Training Data links there), so a reload or a link opens it again.
const examplesOpen = ref(queryText(route?.query?.examples) === '1')
function setExamplesOpen(value) {
  examplesOpen.value = !!value
  router.replace?.({ query: { ...(route?.query || {}), examples: value ? '1' : undefined } })
}
function openExamples() { if (!creating.value) setExamplesOpen(true) }
// The copy is made in the active workspace as drafts; the first (the frame workflow) opens in the builder, and the
// notification names every one made and says where the second is.
function onExampleCopied(copied) {
  // Leave ?examples=1 off this page's history entry, so Back returns to the list, not to the gallery.
  setExamplesOpen(false)
  openCopiedExample(copied, { router, notify })
}

// ── Folders and labels (ADM-1413) ─────────────────────────────────────────────────────────────────────────────────
// Moving and labelling need the edit right on the workflow AND on the workspace's folders; the server checks both.
const canOrganize = (g) => org.canEdit.value && workflowCan(g.my_role, 'edit')

const folderName = (f) => org.folders.value.find((x) => String(x.id) === String(f?.id))?.name || f?.name || ''
// A row's labels as they are now: a label renamed, recoloured or deleted on this page shows so at once.
function rowLabels(g) {
  const rows = Array.isArray(g.labels) ? g.labels : []
  if (org.loading.value || org.error.value) return rows
  const now = new Map(org.labels.value.map((l) => [String(l.id), l]))
  return rows.filter((l) => now.has(String(l.id))).map((l) => now.get(String(l.id)))
}

const filteredEmptyText = computed(() => {
  const label = org.labels.value.find((l) => String(l.id) === String(labelFilter.value))
  const where = folderFilter.value === 'none' ? 'outside any folder'
    : folderFilter.value === 'all' ? '' : `in “${folderName({ id: folderFilter.value }) || 'this folder'}”`
  if (label && where) return `No workflow ${where} has the label “${label.name}”.`
  if (label) return `No workflow has the label “${label.name}”.`
  return `No workflows ${where}.`
})

function syncFilters() {
  const query = { ...(route?.query || {}) }
  query.folder = folderFilter.value !== 'all' ? folderFilter.value : undefined
  query.label = labelFilter.value || undefined
  router.replace?.({ query })
}
function selectFolder(value) {
  folderFilter.value = String(value)
  syncFilters()
  load()
}
function toggleLabel(id) {
  labelFilter.value = String(labelFilter.value) === String(id) ? '' : String(id)
  syncFilters()
  load()
}
function showEverything() {
  folderFilter.value = 'all'
  labelFilter.value = ''
  syncFilters()
  load()
}

// A row stays on screen only while it still matches the filters on the page.
function patchRow(id, patch) {
  graphs.value = graphs.value.map((x) => (x.id === id ? { ...x, ...patch } : x))
  const row = graphs.value.find((x) => x.id === id)
  if (!row) return
  const inFolder = folderFilter.value === 'all'
    || (folderFilter.value === 'none' ? !row.folder : String(row.folder?.id) === folderFilter.value)
  const hasLabel = !labelFilter.value || (row.labels || []).some((l) => String(l.id) === String(labelFilter.value))
  if (!inFolder || !hasLabel) {
    graphs.value = graphs.value.filter((x) => x.id !== id)
    if (total.value) total.value -= 1
  }
}

async function moveTo(g, folderId) {
  if (String(g.folder?.id ?? '') === String(folderId ?? '')) return true
  const data = await org.moveToFolder(g, folderId)
  if (!data) return false
  const folder = data.folder ?? null
  patchRow(g.id, { folder })
  notify.success(folder ? `Moved to ${folder.name}` : 'Moved out of its folder')
  return true
}

function onDragStart(e, g) {
  if (!canOrganize(g) || !e.dataTransfer) { e.preventDefault?.(); return }
  e.dataTransfer.setData(WORKFLOW_DRAG_TYPE, String(g.id))
  e.dataTransfer.effectAllowed = 'move'
  draggingId.value = g.id
}
async function onFolderDrop(folderId, workflowId) {
  draggingId.value = null
  const g = graphs.value.find((x) => String(x.id) === String(workflowId))
  if (g && canOrganize(g)) await moveTo(g, folderId)
}

function openMove(g) { moveTarget.value = g; moveOpen.value = true }
async function onMoveChosen(folderId) {
  if (!moveTarget.value || moving.value) return
  moving.value = true
  try {
    if (await moveTo(moveTarget.value, folderId)) moveOpen.value = false
  } finally {
    moving.value = false
  }
}

function openLabels(g) { labelsTarget.value = g; labelsOpen.value = true }
function onLabelsSaved(labels) {
  if (labelsTarget.value) patchRow(labelsTarget.value.id, { labels })
  notify.success('Labels saved')
}

async function renameFolder(folder, name) {
  const data = await org.renameFolder(folder, name)
  if (!data) return
  const newName = data.name ?? name
  graphs.value = graphs.value.map((x) => (String(x.folder?.id) === String(folder.id) ? { ...x, folder: { ...x.folder, name: newName } } : x))
}

async function deleteFolder(folder) {
  const n = folder.workflow_count ?? 0
  const ok = await confirm({
    title: 'Delete folder?',
    message: `Delete the folder "${folder.name}"? Its ${n} workflow${n === 1 ? '' : 's'} stay${n === 1 ? 's' : ''}, in no folder.`,
    confirmText: 'Delete folder',
    danger: true,
  })
  if (!ok || !(await org.deleteFolder(folder))) return
  if (folderFilter.value === String(folder.id)) { selectFolder('all'); return }
  graphs.value = graphs.value.map((x) => (String(x.folder?.id) === String(folder.id) ? { ...x, folder: null } : x))
}

onMounted(() => {
  const starter = cameraStarter(route?.query)
  if (starter) createFromCamera(starter)
  else { load(); org.load() }
})
</script>

<style scoped>
/* Every colour is a --vm-* token, so [data-theme="dark"] in style.css re-skins the page (F2). */
.wf-list { color: var(--vm-ink); }
.wf-list__title { color: var(--vm-ink); }
.wf-list__badge { background: var(--vm-primary-soft); color: var(--vm-link); }
.wf-list__soft { color: var(--vm-ink-soft); }
.wf-list__faint { color: var(--vm-ink-faint); }
.wf-list__preview { color: var(--vm-amber-ink); }
.wf-list__toggle {
  display: inline-flex; align-items: center; gap: 8px; min-height: 32px;
  font-size: 13px; font-weight: 600; color: var(--vm-ink-soft); cursor: pointer;
}
.wf-list__toggle input { accent-color: var(--vm-primary); width: 16px; height: 16px; }
.wf-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
/* A segmented choice made of real radio buttons (keyboard: Tab in, arrow keys between). */
.wf-seg { display: inline-flex; margin: 0; padding: 2px; border: 1px solid var(--vm-line-2); border-radius: 8px; background: var(--vm-surface); }
.wf-seg__opt { position: relative; display: inline-flex; }
.wf-seg__opt input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
.wf-seg__opt span {
  display: inline-flex; align-items: center; min-height: 30px; padding: 0 12px; border-radius: 6px;
  font-size: 12px; font-weight: 600; color: var(--vm-ink-soft); pointer-events: none;
}
.wf-seg__opt input:checked + span { background: var(--vm-primary-soft); color: var(--vm-link); }
.wf-seg__opt input:focus-visible + span { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wf-card__shared { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--vm-ink-soft); }
.wf-chip--role { flex-shrink: 0; background: var(--vm-primary-soft); color: var(--vm-link); }
.wf-list__empty { border: 1px dashed var(--vm-line-2); background: var(--vm-surface); box-shadow: var(--vm-shadow-m); }

.wf-btn {
  display: inline-flex; align-items: center; gap: 6px; height: 36px; padding: 0 12px;
  border: 1px solid var(--vm-line-2); border-radius: 8px; background: var(--vm-surface);
  color: var(--vm-ink-soft); font-size: 12px; font-weight: 850; cursor: pointer;
  transition: background-color .15s var(--vm-ease2), color .15s var(--vm-ease2);
}
.wf-btn:hover:not(:disabled) { background: var(--vm-surface-soft); color: var(--vm-ink); }
.wf-btn:disabled { opacity: .6; cursor: not-allowed; }
.wf-btn--primary { padding: 0 16px; border-color: transparent; background: var(--vm-primary); color: #fff; box-shadow: var(--vm-glow-v); }
.wf-btn--primary:hover:not(:disabled) { background: var(--vm-primary-d); color: #fff; }
.wf-btn--soft { border-color: transparent; background: var(--vm-primary-soft); color: var(--vm-link); }
.wf-btn--soft:hover:not(:disabled) { background: var(--vm-primary-hover-soft); color: var(--vm-link); }
.wf-btn--pill { height: 32px; border-radius: 999px; font-weight: 600; }

.wf-chip { font-size: 10px; font-weight: 600; border-radius: 6px; padding: 4px 8px; }
.wf-chip--ok { background: var(--vm-green-soft); color: var(--vm-green-ink); }
.wf-chip--wait { background: var(--vm-amber-soft); color: var(--vm-amber-ink); }
.wf-chip--bad { background: var(--vm-red-soft); color: var(--vm-red-ink); }
.wf-chip--muted { background: var(--vm-surface-soft); color: var(--vm-ink-soft); }
.wf-dot { width: 6px; height: 6px; border-radius: 999px; }
.wf-dot--ok { background: var(--vm-green); }
.wf-dot--bad { background: var(--vm-danger); }
.wf-dot--busy { background: var(--vm-link); }
.wf-dot--muted { background: var(--vm-ink-faint); }

/* The card: the main button's ::after stretches over the whole card, so a click anywhere opens the
   builder; the actions sit above it (z-index) as their own buttons. */
.wf-card {
  position: relative; display: flex; flex-direction: column;
  border: 1px solid var(--vm-border); border-radius: 10px; background: var(--vm-surface);
  box-shadow: var(--vm-shadow-m); transition: border-color .15s var(--vm-ease2);
}
.wf-card:hover { border-color: var(--vm-primary-line); }
.wf-card.is-archived { background: var(--vm-surface-soft); }
.wf-card__main {
  display: block; width: 100%; padding: 16px 16px 0; border: none; background: none;
  color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.wf-card__main::after { content: ''; position: absolute; inset: 0; border-radius: 10px; }
.wf-card__main:focus-visible { outline: none; }
.wf-card__main:focus-visible::after { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.wf-card__name { color: var(--vm-ink); }
.wf-card__foot { display: flex; align-items: center; gap: 8px; padding: 10px 16px 12px; }
.wf-card__open {
  display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 850; color: var(--vm-link);
  opacity: 0; transition: opacity .15s var(--vm-ease2);
}
.wf-card__actions { position: relative; z-index: 1; display: flex; align-items: center; gap: 2px; }
.wf-card__act {
  display: inline-flex; align-items: center; gap: 4px; min-height: 32px; padding: 0 8px;
  border: none; border-radius: 6px; background: none;
  color: var(--vm-ink-soft); font-size: 11px; font-weight: 600; cursor: pointer;
  opacity: 0; transition: opacity .15s var(--vm-ease2), background-color .15s var(--vm-ease2);
}
.wf-card__act:hover:not(:disabled) { background: var(--vm-surface-soft); color: var(--vm-ink); }
.wf-card__act:disabled { cursor: not-allowed; }
.wf-card__act--danger { color: var(--vm-red-ink); }
.wf-card__act--danger:hover:not(:disabled) { background: var(--vm-red-soft); color: var(--vm-red-ink); }
/* Shown on hover, whenever focus is inside the card (keyboard), and always on a touch screen (no hover). */
.wf-card:hover .wf-card__act, .wf-card:focus-within .wf-card__act,
.wf-card:hover .wf-card__open, .wf-card:focus-within .wf-card__open { opacity: 1; }
.wf-card:hover .wf-card__act:disabled, .wf-card:focus-within .wf-card__act:disabled { opacity: .6; }
@media (hover: none), (pointer: coarse) {
  .wf-card__act, .wf-card__open { opacity: 1; }
  .wf-card__act:disabled { opacity: .6; }
  .wf-card__act { min-height: 44px; padding: 0 10px; }
  .wf-btn { height: 44px; }
  .wf-list__toggle { min-height: 44px; }
  .wf-seg__opt span { min-height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  .wf-btn, .wf-card, .wf-card__act, .wf-card__open { transition: none; }
}

/* Folders on the left of the list (ADM-1413); above it on a narrow screen. */
.wf-list__body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.wf-list__main { min-width: 0; }
@media (min-width: 1024px) {
  .wf-list__body { grid-template-columns: 220px minmax(0, 1fr); gap: 24px; }
  .wf-list__folders { position: sticky; top: 16px; align-self: start; }
}
a.wf-btn { text-decoration: none; }
.wf-btn:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.wf-labels { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.wf-labels__chip {
  display: inline-flex; max-width: 220px; padding: 0; border: none; border-radius: 999px; background: none; cursor: pointer;
}
.wf-labels__chip :deep(.wf-label) { transition: border-color .15s var(--vm-ease2), background-color .15s var(--vm-ease2); }
.wf-labels__chip:hover :deep(.wf-label) { border-color: var(--vm-primary-line); }
.wf-labels__chip.is-on :deep(.wf-label) { border-color: var(--vm-primary); background: var(--vm-primary-soft); color: var(--vm-link); }
.wf-labels__chip:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 2px; }
.wf-labels__edit {
  display: inline-flex; align-items: center; gap: 4px; min-height: 28px; padding: 0 8px; border: none; border-radius: 6px;
  background: none; color: var(--vm-link); font-size: 12px; font-weight: 700; cursor: pointer;
}
.wf-labels__edit:hover { background: var(--vm-primary-soft); }
.wf-labels__edit:focus-visible { outline: 2px solid var(--vm-focus); outline-offset: 1px; }
.wf-card__folder { display: flex; align-items: center; gap: 5px; min-width: 0; color: var(--vm-ink-faint); }
.wf-card__labels { display: flex; flex-wrap: wrap; gap: 4px; min-width: 0; }
.wf-card__labels > span { min-width: 0; max-width: 100%; display: inline-flex; }
.wf-card[draggable="true"] { cursor: grab; }
.wf-card.is-dragging { opacity: .55; user-select: none; }
.wf-card__more[data-state="open"] { opacity: 1; background: var(--vm-surface-soft); }
.wf-menu {
  z-index: 60; min-width: 170px; padding: 4px; border: 1px solid var(--vm-line-2); border-radius: 8px;
  background: var(--vm-surface); box-shadow: var(--vm-shadow-m);
}
.wf-menu__item {
  display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 10px; border-radius: 6px;
  font-size: 13px; color: var(--vm-ink); cursor: pointer; outline: none;
}
.wf-menu__item[data-highlighted] { background: var(--vm-surface-soft); }
.wf-menu__label { padding: 6px 10px 2px; font-size: 11px; font-weight: 600; letter-spacing: .02em; text-transform: uppercase; color: var(--vm-ink-faint); }
@media (hover: none), (pointer: coarse) {
  .wf-labels__edit, .wf-menu__item { min-height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  .wf-labels__chip :deep(.wf-label) { transition: none; }
}

.line-clamp-2 { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
</style>
