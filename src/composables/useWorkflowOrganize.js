// Folders and labels of the Workflows page (ADM-1413, plan §10.2).
//
//   const org = useWorkflowOrganize()
//   await org.load()                       // folders and labels of the current workspace, side by side
//   org.folders.value / org.labels.value   // [{ id, name, workflow_count }] / [{ id, name, color, workflow_count }]
//   org.canEdit.value                      // the server's `can_edit` for the workspace (both lists must say true)
//   await org.createFolder('Sales')        // -> the folder, or null after telling the person why
//
// The SERVER decides every right and every count: the page asks again after a change instead of counting itself.
// A failed list is an error with Try again, never an empty list.
import { ref, computed } from 'vue'
import defaultApi from '@/services/api'
import { notify as defaultNotify } from '@/composables/useNotify'

export const LABEL_COLORS = ['gray', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink']

export function refusal(e, fallback) {
  const d = e?.response?.data
  return (d && (d.error || d.detail)) || fallback
}

export function useWorkflowOrganize({ api = defaultApi, notify = defaultNotify } = {}) {
  const folders = ref([])
  const labels = ref([])
  const colors = ref(LABEL_COLORS.slice())
  const foldersEdit = ref(false)
  const labelsEdit = ref(false)
  const loading = ref(false)
  const error = ref('')

  const canEdit = computed(() => foldersEdit.value && labelsEdit.value)

  async function loadFolders() {
    const { data } = await api.getWorkflowFolders()
    if (!data || !Array.isArray(data.folders)) throw new Error('unexpected answer')
    folders.value = data.folders
    foldersEdit.value = data.can_edit === true
  }

  async function loadLabels() {
    const { data } = await api.getWorkflowLabels()
    if (!data || !Array.isArray(data.labels)) throw new Error('unexpected answer')
    labels.value = data.labels
    labelsEdit.value = data.can_edit === true
    if (Array.isArray(data.colors) && data.colors.length) colors.value = data.colors
  }

  async function load() {
    loading.value = true
    error.value = ''
    const results = await Promise.allSettled([loadFolders(), loadLabels()])
    const failed = results.find((r) => r.status === 'rejected')
    if (failed) {
      error.value = failed.reason?.message === 'unexpected answer'
        ? 'Could not read the folders and labels.'
        : refusal(failed.reason, 'Could not load the folders and labels.')
    }
    loading.value = false
  }

  // Counts change with every move or label change: read them again (quietly; a failure here keeps the old ones).
  async function refreshCounts() {
    await Promise.allSettled([loadFolders(), loadLabels()])
  }

  async function run(call, fallback) {
    try {
      const { data } = await call()
      return data ?? true
    } catch (e) {
      notify.error(refusal(e, fallback))
      return null
    }
  }

  async function createFolder(name) {
    const data = await run(() => api.createWorkflowFolder(name), 'Could not create the folder')
    if (data) { await loadFolders().catch(() => {}); notify.success('Folder created') }
    return data
  }

  async function renameFolder(folder, name) {
    const data = await run(() => api.renameWorkflowFolder(folder.id, name), 'Could not rename the folder')
    if (data) folders.value = folders.value.map((f) => (f.id === folder.id ? { ...f, name: data.name ?? name } : f))
    return data
  }

  async function deleteFolder(folder) {
    const ok = await run(() => api.deleteWorkflowFolder(folder.id), 'Could not delete the folder')
    if (ok) { folders.value = folders.value.filter((f) => f.id !== folder.id); notify.success('Folder deleted') }
    return !!ok
  }

  async function createLabel({ name, color }) {
    const data = await run(() => api.createWorkflowLabel({ name, color }), 'Could not create the label')
    if (data) await loadLabels().catch(() => {})
    return data
  }

  async function updateLabel(label, payload) {
    const data = await run(() => api.updateWorkflowLabel(label.id, payload), 'Could not change the label')
    if (data) labels.value = labels.value.map((l) => (l.id === label.id ? { ...l, ...payload, ...data } : l))
    return data
  }

  async function deleteLabel(label) {
    const ok = await run(() => api.deleteWorkflowLabel(label.id), 'Could not delete the label')
    if (ok) labels.value = labels.value.filter((l) => l.id !== label.id)
    return !!ok
  }

  /** -> { folder: {id, name} | null }, or null after telling the person why. */
  async function moveToFolder(workflow, folderId) {
    const data = await run(() => api.moveWorkflowToFolder(workflow.id, folderId), 'Could not move the workflow')
    if (data) refreshCounts()
    return data
  }

  /** -> { labels: [{id, name, color}] }, or null after telling the person why. */
  async function setLabels(workflow, ids) {
    const data = await run(() => api.setWorkflowLabels(workflow.id, ids), 'Could not change the labels')
    if (data) refreshCounts()
    return data
  }

  return {
    folders, labels, colors, canEdit, loading, error,
    load, refreshCounts, createFolder, renameFolder, deleteFolder,
    createLabel, updateLabel, deleteLabel, moveToFolder, setLabels,
  }
}
