// The lists the camera steps' windows read (ADM-1448, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §3.4, §10.2, §10.4), loaded
// once per page session like dataLists.js (the same loader, one copy):
//   cameras    GET /api/training-data/app/workspace/video-sources/              the workspace's cameras, each with its still
//   zones      GET /api/training-data/app/workspace/video-sources/<id>/zones/   a camera's saved zones and lines
//   endpoints  GET /api/training-data/app/workspace/camera-endpoints/           the devices a Camera device step may call
//   people     GET /api/training-data/app/members/                              the members an Alert people step may name
// Each is the page's ACTIVE workspace's (the X-Workspace-ID header). A workflow of another workspace reads none of them
// (`otherWorkspace`): the builder never offers one workspace's cameras, devices or people in another's workflow. The
// server checks every id again when the workflow is saved and when it runs.
import { reactive } from 'vue'
import api from '@/services/api'
import { workspaceIdOf } from '@/composables/useWorkflowDoc'
import { frameStill } from '@/utils/frameShapes'
import { activeWorkspaceId } from '@/utils/activeWorkspace'
import { loadList, peekList } from './dataLists'

const camerasBy = reactive({})    // workspace key -> list state
const zonesBy = reactive({})      // workspace key + camera id -> list state
const endpointsBy = reactive({})
const peopleBy = reactive({})

/** The page's active workspace id ('' when none is chosen). */
export function activeWorkspaceKey(store = globalThis.localStorage) {
  return activeWorkspaceId(store)
}

/**
 * Whether the workflow belongs to a workspace other than the page's active one (its `meta.workspace`, as the server
 * sent it). Fail-closed: then nothing of the active workspace is offered in it.
 */
export function otherWorkspace(meta, active = activeWorkspaceKey()) {
  const own = workspaceIdOf(meta?.workspace)
  return own !== null && !!active && String(own) !== String(active)
}
export const OTHER_WORKSPACE_TEXT = 'This workflow is in another workspace. Switch to that workspace to pick its cameras, devices and people.'

const key = () => activeWorkspaceKey()

// ── cameras ──
export function camerasState() { return peekList(camerasBy, key()) }
export function loadCameras({ force = false } = {}) {
  return loadList(camerasBy, key(), () => api.getWorkspaceCameras(), (d) => d?.sources, 'cameras', force)
}
/** The workspace's own cameras ({ id, name, still }): a public camera of another workspace is not one of them. */
export function ownCameras(list) {
  return (list || []).filter((c) => c && c.id !== undefined && c.shared !== true).map((c) => ({ id: c.id, name: String(c.name || `Camera ${c.id}`), still: frameStill(c) }))
}

// ── a camera's saved zones and lines ──
const zoneKey = (cameraId) => `${key()}:${cameraId}`
export function zonesState(cameraId) { return peekList(zonesBy, zoneKey(cameraId)) }
export function loadZones(cameraId, { force = false } = {}) {
  if (cameraId === null || cameraId === undefined || cameraId === '') return Promise.resolve(null)
  return loadList(zonesBy, zoneKey(cameraId), () => api.getCameraZones(cameraId), (d) => d?.zones, 'saved zones', force)
}
/** The saved shapes a step may copy: zones for a zone (never a privacy mask), lines for a line. */
export function savedShapes(zones, kind) {
  return (zones || []).filter((z) => z && z.kind === (kind === 'line' ? 'line' : 'zone') && Array.isArray(z.points))
}

// ── devices ──
export function endpointsState() { return peekList(endpointsBy, key()) }
export function loadEndpoints({ force = false } = {}) {
  return loadList(endpointsBy, key(), () => api.getCameraEndpoints(), (d) => d?.endpoints, 'devices', force)
}
/** The endpoints a Camera device step calls: the device actions (siren, light, relay, gate), not webhooks. */
export function deviceEndpoints(list) {
  return (list || []).filter((e) => e && e.kind === 'device')
}

// ── people ──
export function peopleState() { return peekList(peopleBy, key()) }
export function loadPeople({ force = false } = {}) {
  return loadList(peopleBy, key(), () => api.getWorkspacePeople(), (d) => d?.people, 'members', force)
}

/** For tests: forget every list. */
export function resetCameraLists() {
  for (const store of [camerasBy, zonesBy, endpointsBy, peopleBy]) for (const k of Object.keys(store)) delete store[k]
}
