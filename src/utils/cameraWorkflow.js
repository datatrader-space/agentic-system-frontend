// A new workflow started from a camera's page in Training Data (Cloud Streaming, ADM-1106 phase 6): the Workflow
// Builder opens with a "Camera event" trigger of that camera already on the canvas. The camera page links to
// /dashboard/workflow-builder?trigger=training.stream_event&source=<id>&camera=<name>&workspace=<id>
// Camera rules are gone (ADM-1448): the trigger listens for an event NAME a Raise event step raises; the person picks it
// in the trigger's settings. An old link's `rule` is ignored.
// (training-data's api/streaming.js workflowFromCamera); WorkflowsList.vue reads it. The workflow is made IN the
// camera's workspace (the owner's decision, 2026-11-18): the server makes it there or refuses, never elsewhere. The ids
// are only what the canvas starts with: the server fires the trigger only for a camera of the workflow's own workspace,
// and only once it is published. The camera and the workspace are named by their UUIDs (ADM-1452): a number names nothing.
import { isPublicId } from './publicId'

export const CAMERA_EVENT_NODE = 'trigger.training.stream_event'

const publicIdOf = (value) => (isPublicId(String(value ?? '')) ? String(value).toLowerCase() : null)

// What the query asks for, or null when it does not ask for a camera workflow.
export function cameraStarter(query) {
  if (!query || query.trigger !== 'training.stream_event') return null
  const source = publicIdOf(query.source)
  if (!source) return null
  const camera = [...String(query.camera || '')].filter((ch) => ch.charCodeAt(0) > 31 && ch.charCodeAt(0) !== 127)
    .join('').trim().slice(0, 80)
  return { source, camera, workspace: publicIdOf(query.workspace) }
}

// What is said when the link does not name the camera's workspace (a link made before 2026-11-18): nothing is made.
export const NO_CAMERA_WORKSPACE = 'This link does not say which workspace the camera is in, so no workflow was made. '
  + 'Open the camera in Cloud Streaming and choose Build a workflow again.'

// The new workflow: its name, the camera's workspace it is made in, and a canvas holding only the camera-event trigger.
export function cameraWorkflow({ source, camera = '', workspace = null }) {
  const data = { source, source_name: camera, event_name: '' }
  return {
    name: `${camera || 'Camera'} events`.slice(0, 200),

    ...(workspace ? { workspace } : {}),
    graph: {
      nodes: [{ id: 'camera_event', type: CAMERA_EVENT_NODE, position: { x: 80, y: 120 }, data }],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
    },
  }
}
