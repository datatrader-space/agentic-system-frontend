// The camera event list a Raise event step's `name` and a Camera event trigger's `event_name` pick from (ADM-1448
// Phase 2, CAMERA_WORKFLOWS_ON_THE_CANVAS_PLAN.md §11.2 "Events"; optionsKey "cameraEvents", allowNew):
//   GET  /api/workflow-graphs/<id>/camera-events/                      the standard events, the workflow's workspace's
//                                                                      custom ones and the names its published workflows use
//   POST /api/training-data/app/workspace/camera-event-types/          a name typed in, saved to the list
// The list is read by the WORKFLOW (the server reads its own workspace's). A name is saved to the page's ACTIVE
// workspace (the X-Workspace-ID header), so it is offered only when the workflow is that workspace's: a workflow of
// another workspace never writes to the active one's list (fail-closed; the server checks the camera-manager right).
import { reactive } from 'vue'
import api from '@/services/api'
import { listError, loadList, peekList } from './dataLists'
import { otherWorkspace } from './cameraLists'

const byGraph = reactive({})        // graph id -> list state

export function cameraEventsState(graphId) { return peekList(byGraph, String(graphId)) }
export function loadCameraEvents(graphId, { force = false } = {}) {
  if (graphId === null || graphId === undefined) return Promise.resolve(null)
  return loadList(byGraph, String(graphId), () => api.getWorkflowCameraEvents(graphId), (d) => d?.events, 'event list', force)
}

/** The list as the combobox's options: { value, label, description, kind }. */
export function cameraEventOptions(events) {
  return (events || []).filter((e) => e && typeof e.value === 'string' && e.value)
    .map((e) => ({ value: e.value, label: e.label || e.value, description: e.description || '', kind: e.kind || '' }))
}

export const SAVE_EVENT_LABEL = 'Save to the event list'
export const SAVE_ELSEWHERE_TEXT = 'This workflow is in another workspace. Switch to it to save a name to its event list.'

/** Why a name cannot be saved from this workflow's window ('' when it can be). */
export function saveBlocked(meta) {
  if (meta?.id === null || meta?.id === undefined) return 'Save the workflow first.'
  return otherWorkspace(meta) ? SAVE_ELSEWHERE_TEXT : ''
}

/**
 * Save `name` (and an optional description) to the active workspace's event list, then read the workflow's list again
 * so the name shows as the workspace's own. Never throws: { ok, message } with the server's own words.
 */
export async function saveCameraEvent(graphId, { name, description = '' }) {
  try {
    const { data } = await api.addCameraEventType({ name: String(name || '').trim(), description: String(description || '').trim() })
    await loadCameraEvents(graphId, { force: true })
    return { ok: true, message: data?.said || `The event "${String(name).trim()}" is added.` }
  } catch (err) {
    return { ok: false, message: listError(err, 'event').replace(/^The event could not be loaded/, 'The event could not be saved') }
  }
}

/** For tests: forget every list. */
export function resetCameraEvents() { for (const k of Object.keys(byGraph)) delete byGraph[k] }
