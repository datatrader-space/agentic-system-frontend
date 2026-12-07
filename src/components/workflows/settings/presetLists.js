// The lists the built-in agent steps' panels pick from (ADM-1471 part B), loaded once per page session with the same
// loader as codeProjects.js, for the page's ACTIVE workspace (the X-Workspace-ID header every request carries):
//   videoModels       GET  /api/video/routes/?task=text_to_video   the video models the person may render on (the
//                                                                  Video Studio agent's list), each with its price
//   trainingProjects  GET  /api/training-data/app/projects/         the Training Data projects of the workspace the
//                                                                  person has a role in
//   datasetVersions   GET  /api/training-data/app/projects/~<id>/versions/
// and the Video agent's cost line, POST /api/video/quote/ (the Studio's own estimate; nothing is held or made). The
// server checks every choice again when the workflow is saved and when the step runs.
import { reactive } from 'vue'
import api from '@/services/api'
import { loadList, peekList } from './dataLists'
import { activeWorkspaceKey } from './cameraLists'

const modelsBy = reactive({})
const projectsBy = reactive({})
const versionsBy = reactive({})

export function videoModelsState() { return peekList(modelsBy, activeWorkspaceKey()) }
export function loadVideoModels({ force = false } = {}) {
  return loadList(modelsBy, activeWorkspaceKey(), () => api.getStudioRoutes('text_to_video'),
    (d) => (Array.isArray(d?.routes) ? d.routes.filter((r) => r && r.kind === 'video' && r.ready !== false) : d?.routes),
    'video models', force)
}

export function trainingProjectsState() { return peekList(projectsBy, activeWorkspaceKey()) }
export function loadTrainingProjects({ force = false } = {}) {
  return loadList(projectsBy, activeWorkspaceKey(), () => api.get('/training-data/app/projects/', { noCache: true }),
    (d) => d?.projects, 'Training Data projects', force)
}

const versionKey = (projectId) => `${activeWorkspaceKey()}:${projectId}`
export function datasetVersionsState(projectId) { return peekList(versionsBy, versionKey(projectId)) }
export function loadDatasetVersions(projectId, { force = false } = {}) {
  return loadList(versionsBy, versionKey(projectId),
    () => api.get(`/training-data/app/projects/~${encodeURIComponent(projectId)}/versions/`, { noCache: true }),
    (d) => d?.versions, 'dataset versions', force)
}

/** The Studio's estimate for one video of these settings (no hold, nothing made). */
export function quoteVideo({ routeId, duration, resolution, aspectRatio }) {
  const params = {}
  if (Number(duration) > 0) params.duration = Number(duration)
  if (resolution) params.resolution = resolution
  if (aspectRatio) params.aspect_ratio = aspectRatio
  return api.getStudioQuote({ kind: 'video', ...(routeId ? { route_id: routeId } : {}), prompt: 'a video', params })
    .then(({ data }) => data)
}

/** For tests: forget every list. */
export function resetPresetLists() {
  for (const store of [modelsBy, projectsBy, versionsBy]) for (const k of Object.keys(store)) delete store[k]
}
