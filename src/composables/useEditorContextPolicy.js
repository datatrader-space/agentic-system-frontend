// The active workspace's editor context policy (owner 2026-12-16): which items of the editor context its members' chat
// messages may carry (the active file, the selection, the cursor, the open tabs, unsaved changes). A workspace admin
// turns an item off for everyone; it then overrides the person's own switch (Editor settings). The SERVER enforces it
// on every message (agent/services/lets_code_context.py): this copy only shows it and keeps the page from sending what
// the server would drop. One state for the page, for ONE workspace: FAIL CLOSED until that workspace's policy is read
// (every item off), and when the active workspace changes the old policy is dropped at once and the new one read (the
// request carries the new X-Workspace-ID, services/api.js). The editor's API module is loaded only when the policy is
// read or saved: the shared approval card reads this state, and must not pull the editor's calls into the first load.
const editorApi = async () => (await import('@/services/inlineEditorApi')).default
import { reactive, computed, watch } from 'vue'
import { EDITOR_SHARE_ITEMS } from '@/utils/codeMentions'
import { useWorkspace } from '@/composables/useWorkspace'
import { getActiveWorkspaceId } from '@/services/activeWorkspace'

const allOff = () => Object.fromEntries(EDITOR_SHARE_ITEMS.map((k) => [k, false]))

const state = reactive({
  loaded: false,
  saving: false,
  error: '',
  canEdit: false,
  allowed: allOff(),
  workspaceId: '',           // the workspace `allowed` was read for
})

// The active workspace now: the switcher's choice, else the stored one every request carries.
let activeWs = null
function currentWorkspace() {
  return String(activeWs?.value?.id || getActiveWorkspaceId() || '')
}
function failClosed() {
  state.loaded = false; state.canEdit = false; state.error = ''; state.allowed = allOff(); state.workspaceId = ''
}
let watching = false
function watchWorkspace() {
  if (watching) return
  watching = true
  const { activeWorkspace } = useWorkspace()
  const id = computed(() => String(activeWorkspace.value?.id || getActiveWorkspaceId() || ''))
  activeWs = computed(() => (id.value ? { id: id.value } : null))
  watch(id, (now, before) => {
    if (now === before) return
    failClosed()                       // the old workspace's policy never applies to the new one
    if (now) loadEditorContextPolicy({ force: true })
  })
}

function take(data, ws) {
  const a = data && typeof data.allowed === 'object' ? data.allowed : {}
  for (const k of EDITOR_SHARE_ITEMS) state.allowed[k] = a[k] === true
  state.canEdit = data?.can_edit === true
  state.workspaceId = ws
  state.loaded = true
}

function errorText(e, fallback) {
  const d = e?.response?.data
  return (d && (d.error || d.detail)) || fallback
}

let inflight = null              // { ws, promise }: one read at a time per workspace
export async function loadEditorContextPolicy({ force = false } = {}) {
  watchWorkspace()
  const ws = currentWorkspace()
  if (state.loaded && !force && state.workspaceId === ws) return state
  if (inflight && inflight.ws === ws) return inflight.promise
  const mine = { ws, promise: null }
  mine.promise = editorApi().then((api) => api.getEditorContextPolicy())
    .then(({ data }) => {
      if (currentWorkspace() !== ws) return          // the workspace changed meanwhile: this answer is another's
      take(data, ws); state.error = ''
    })
    .catch((e) => {
      if (currentWorkspace() !== ws) return
      failClosed()
      state.error = errorText(e, "The workspace's editor context policy could not be read, so nothing about the "
        + 'editor is shared until it is.')
    })
    .finally(() => { if (inflight === mine) inflight = null })
  inflight = mine
  await mine.promise
  return state
}

// A workspace admin's change: { item: bool, ... } merged over the current policy. True when saved.
export async function saveEditorContextPolicy(patch) {
  if (!state.canEdit) return false
  state.saving = true
  state.error = ''
  try {
    const ws = currentWorkspace()
    const { data } = await (await editorApi()).saveEditorContextPolicy({ ...state.allowed, ...patch })
    if (currentWorkspace() === ws) take(data, ws)
    return true
  } catch (e) {
    state.error = errorText(e, "The workspace's editor context policy could not be saved. Please try again.")
    return false
  } finally {
    state.saving = false
  }
}

export function useEditorContextPolicy() {
  watchWorkspace()
  return { policy: state, load: loadEditorContextPolicy, save: saveEditorContextPolicy }
}

// Tests: start again.
export function _resetEditorContextPolicy() {
  failClosed(); state.saving = false
  inflight = null
}
