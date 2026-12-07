// The workspace a Studio page works in (ISSUE-19, ADM-1418): the person's ACTIVE workspace, the one the workspace
// switcher shows, and no other. The page shows it as a label; there is no picker on the page and never a list of
// "my workspaces". Switching happens only in the switcher, which reloads the page into the new workspace
// (useWorkspace switchWorkspace). `onChange` runs when the active workspace settles or changes while the page is open
// (the app's first start picking it, a link's workspace, the server naming another one).
import { computed, watch } from 'vue'
import { useWorkspace } from './useWorkspace'

export function useStudioWorkspace({ onChange } = {}) {
  const { activeWorkspace } = useWorkspace()
  const workspaceId = computed(() => {
    const id = activeWorkspace.value?.id
    return id != null && id !== '' ? String(id) : ''
  })
  const workspaceName = computed(() => activeWorkspace.value?.name || '')
  watch(workspaceId, (next, prev) => { if (next !== prev) onChange?.(next) })
  return { workspaceId, workspaceName }
}
