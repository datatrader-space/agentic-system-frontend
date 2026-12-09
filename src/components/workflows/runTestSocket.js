// The live socket of a Run panel test (ADM-1517, contract WORKFLOW_BUILDER_LIVE_RUN_CONTRACT.md §3): a video, camera
// or webcam test pushes each answered frame here. Signed in with the page's cookie; the URL is built with socketUrl, so it
// names the ACTIVE workspace (ADM-1418) and the server checks it. The page sends nothing. The test ends when the socket
// closes, so it is never reopened: a drop ends the test and the panel says so.
import { socketUrl } from '@/services/activeWorkspace'
import { testSocketPath } from './runTest'

/**
 * Opens the socket of test (or webcam session) `id` of workflow `graphId`. `onMessage(body)` gets each JSON message
 * (ready, frame, rate, ended); `onClose({ code, reason })` once, unless the page closed it. Returns close(), or null when
 * the ids are not a test's (no socket is opened).
 */
export function openTestSocket(graphId, id, { onMessage, onClose = () => {}, Socket = globalThis.WebSocket } = {}) {
  const path = testSocketPath(graphId, id)
  if (!path || typeof Socket !== 'function') return null
  let closed = false
  const socket = new Socket(socketUrl(path))
  socket.onmessage = (event) => {
    let body
    try { body = JSON.parse(event.data) } catch { return }
    if (body && typeof body === 'object') onMessage?.(body)
  }
  socket.onclose = (event) => {
    if (closed) return
    closed = true
    // 4401 not signed in, 4403 the workspace or the right to run, 4404 no such test; 1000 after `ended`.
    const code = event?.code || 0
    const reason = code === 4403 ? 'refused' : code === 4404 ? 'gone' : code === 4401 ? 'signed_out' : code === 1000 ? 'ended' : 'lost'
    onClose({ code, reason })
  }
  return () => { closed = true; try { socket.close() } catch { /* already closed */ } }
}
