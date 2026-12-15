// The Let's Code projects a Run agent step may work in (ADM-1466, WORKFLOW_CODE_WORKSPACE_PLAN.md): the signed-in
// person's own projects, GET /api/lets-code/projects/ (the list the Let's Code page reads), of the page's ACTIVE
// workspace (the X-Workspace-ID header), loaded once per page session with the same loader as cameraLists.js. A workflow
// of another workspace is offered none of them (`otherWorkspace`). The server checks the project again when the
// workflow is saved and when the step runs.
import { reactive } from 'vue'
import api from '@/services/api'
import { loadList, peekList } from './dataLists'
import { activeWorkspaceKey } from './cameraLists'

const projectsBy = reactive({})   // workspace key -> list state

export function codeProjectsState() { return peekList(projectsBy, activeWorkspaceKey()) }
export function loadCodeProjects({ force = false } = {}) {
  return loadList(projectsBy, activeWorkspaceKey(), () => api.listProjects(), (d) => d?.projects, 'projects', force)
}

const GITHUB = /^https:\/\/github\.com\/([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/

/**
 * The picker's projects: { id, name, ready, repository }; `ready` is false while the project's repository is being
 * prepared; `repository` is its GitHub owner/name, '' when it was not cloned from GitHub.
 */
export function projectOptions(list) {
  return (list || [])
    .filter((p) => p && p.repo_id !== undefined && p.repo_id !== null)
    .map((p) => ({ id: String(p.repo_id), name: String(p.name || 'Untitled project'), ready: p.clone_ready === true,
      repository: (GITHUB.exec(String(p.github_url || '').trim()) || [])[1] || '' }))
}
