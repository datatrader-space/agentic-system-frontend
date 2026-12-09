// Real chat transport — Phase 2 backend wiring.
//
// Wraps the backend chat WebSocket consumer (ws/chat/repository/<repoId>/).
// The conversation itself is created over REST (POST /agents/<id>/chat/) by the
// store; this class only carries the live message stream.
//
// Protocol (confirmed against agent/consumers.py + AgentPlayground.vue):
//   client → server:  { type:'subscribe', conversation_id }
//                     { type:'chat_message', message, conversation_id, agentId, model_id }
//                     { type:'stop_execution', conversation_id }
//   server → client:  assistant_message_chunk {chunk}
//                     assistant_message_complete {full_message}
//                     chat_response|assistant|assistant_message {content|message}
//                     tool_call {tool, params} / tool_result {tool_name, result, success}
//                     agent_session_complete | stop_acknowledged | error {error|message}
import { reconnectDelay, RECONNECT_BASE_MS, RECONNECT_CAP_MS } from '../utils/reconnectingSocket.js'
import { socketUrl, noteSocketClose, isRefusalClose, getActiveWorkspaceId } from './activeWorkspace.js'

// Heartbeat / reconnect tuning. A backend reload kills the socket WITHOUT always delivering a
// close frame (half-open) — so we ping and treat silence as death, then reconnect automatically.
// Keepalive: an idle WebSocket through the Vite dev proxy gets cut (code 1006) — which is exactly
// what happens during a long, silent clarification-card wait. Ping OFTEN (and immediately on open)
// so the socket is never idle long enough to be dropped. STALE_MS stays a comfortable multiple of
// HEARTBEAT_MS so a single missed pong doesn't false-trip a reconnect.
const HEARTBEAT_MS = 10000   // send a ping this often (and once immediately on open)
const STALE_MS = 35000       // no message (incl. pong) for this long => socket is dead
// NEVER give up (page-speed plan F-H4). It used to stop after 10 failures with "Lost connection — please
// refresh", which after a long outage left a chat that only a refresh could revive. Backoff is capped
// exponential with FULL jitter (random 0..base), so thousands of tabs reconnecting after a redeploy spread
// out instead of arriving in waves. The backoff is shared with every other live socket (utils/reconnectingSocket).
export { reconnectDelay, RECONNECT_BASE_MS, RECONNECT_CAP_MS }
// After this many failed attempts in a row the UI offers "Reconnect now" (onConnectionState('lost')).
export const RECONNECT_LOST_AFTER = 3

/** The browser's IANA time zone ("Asia/Karachi"), or undefined when the browser does not say. */
export function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined
  } catch {
    return undefined
  }
}

export class ChatConnection {
  constructor(conversationId, handlers = {}) {
    this.conversationId = conversationId
    this.handlers = handlers
    this.ws = null
    this.isOpen = false
    this.queue = []
    this.closedByUs = false
    this.repoId = 0
    this._hb = null
    this._lastActivity = 0
    this._reconnectAttempts = 0
    this._reconnectTimer = null
    this._lost = false                 // "lost" was said and "open" not yet (onConnectionState)
    // Chat messages sent on a socket and not yet acknowledged (`message_received`), by client_message_id, in send
    // order. Sent again on the next socket: the server saves a resent message once (it acknowledges the copy).
    this._unacked = new Map()
    // Resent only to a server that acknowledges (one that de-duplicates by client_message_id): it said so once.
    this._serverAcks = false
    this._wakeInstalled = false
    this._installWakeListeners()
  }

  // Recover a long-dead socket the INSTANT the environment comes back — network back online, tab
  // refocused, or visibility restored — without waiting out the backoff or forcing a manual refresh.
  // This is what makes a laptop that slept for an hour (or a phone that backgrounded the tab)
  // reconnect on wake instead of waiting out the backoff.
  _installWakeListeners() {
    if (this._wakeInstalled || typeof window === 'undefined') return
    this._wake = () => {
      if (this.closedByUs) return
      if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return
      this._reconnectAttempts = 0   // fresh reconnect budget on a real environment change
      if (this._reconnectTimer) { clearTimeout(this._reconnectTimer); this._reconnectTimer = null }
      this.connect(this.repoId)
    }
    this._onVisible = () => { if (!document.hidden) this._wake() }
    window.addEventListener('online', this._wake)
    window.addEventListener('focus', this._wake)
    document.addEventListener('visibilitychange', this._onVisible)
    this._wakeInstalled = true
  }

  _removeWakeListeners() {
    if (!this._wakeInstalled || typeof window === 'undefined') return
    window.removeEventListener('online', this._wake)
    window.removeEventListener('focus', this._wake)
    document.removeEventListener('visibilitychange', this._onVisible)
    this._wakeInstalled = false
  }

  connect(repoId = 0) {
    this.repoId = repoId || 0
    this.closedByUs = false
    if (this._reconnectTimer) { clearTimeout(this._reconnectTimer); this._reconnectTimer = null }
    // Never orphan a live socket into a duplicate: if one is already open/connecting, keep it.
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return
    }
    // Same-origin: the Vite dev server proxies /ws → the backend (see vite.config.js).
    // General agent chat (no repo) → dedicated /ws/chat/agent/ route; a real repo → repo-scoped route.
    const path = this.repoId ? `/ws/chat/repository/${this.repoId}/` : '/ws/chat/agent/'
    // This chat draws `chat_action` cards (ChatActionButtons), so the agent may offer a Connect / Assign button;
    // a client that does not say so is given a link instead (backend `_renders_chat_actions`).
    // THE ACTIVE WORKSPACE (ADM-1418, ADM-1467): socketUrl adds it as `?workspace_id=` (what the consumer's
    // `_resolve_workspace` reads), read again on every reconnect. The id it named is kept, so a message sent after a
    // workspace switch goes on a socket of the new workspace, never this one (`_dropSocketOfAnotherWorkspace`).
    this._workspaceId = getActiveWorkspaceId()
    const url = socketUrl(path, { params: { client_caps: 'chat_action' } })
    try {
      this.ws = new WebSocket(url)
    } catch (e) {
      this.handlers.onError?.('Could not open chat connection')
      this._scheduleReconnect()
      return
    }

    this.ws.onopen = () => {
      this.isOpen = true
      // "Lost" was said (`_lost`), so "open" is said back. Not read from the attempt count: "Reconnect now" and a send
      // on a dead socket reset it to 0 before connecting, so the page kept showing "Reconnecting" over an open socket
      // (ADM-1484, live 2026-12-09).
      const wasLost = this._lost || this._reconnectAttempts >= RECONNECT_LOST_AFTER
      this._lost = false
      this._attemptsAtOpen = this._reconnectAttempts
      this._reconnectAttempts = 0
      if (wasLost) this.handlers.onConnectionState?.('open')
      this._lastActivity = Date.now()
      this._startHeartbeat()
      // No 'subscribe' handshake: the chat consumer routes by conversation_id on the
      // chat_message itself and rejects unknown types. The messages the last socket sent and the server never
      // acknowledged go first (it runs a resent one once), then anything queued before the socket opened.
      if (this._serverAcks) for (const m of this._unacked.values()) this._raw(m)
      const pending = this.queue.splice(0)
      pending.forEach((m) => this._send(m))
      // Reopening an existing conversation: ask the server to resume any turn still running for it
      // (live re-stream after a refresh). No-op for a brand-new chat (no conversation id yet).
      if (this.conversationId) {
        try { this._raw({ type: 'resume', conversation_id: this.conversationId }) } catch (e) { /* noop */ }
      }
      this.handlers.onOpen?.()
    }
    this.ws.onmessage = (e) => {
      this._lastActivity = Date.now()   // any inbound traffic proves the socket is alive
      let msg
      try {
        msg = JSON.parse(e.data)
      } catch {
        return
      }
      if (msg.type === 'pong') return   // liveness only — don't surface to the UI
      // The server saved this message for its turn: it is no longer sent again on a reconnect.
      if (msg.type === 'message_received' && msg.client_message_id) {
        this._serverAcks = true
        this._unacked.delete(String(msg.client_message_id))
      }
      this.handlers.onEvent?.(msg)
    }
    this.ws.onerror = () => this.handlers.onError?.('Chat connection error')
    this.ws.onclose = (event) => {
      // A refusal (accepted, then closed at once, ADM-1418) was no success: the backoff keeps growing from before
      // its open, so a refused socket never reconnects in a tight loop.
      if (isRefusalClose(event)) this._reconnectAttempts = Math.max(this._reconnectAttempts, this._attemptsAtOpen || 0)
      noteSocketClose(event)
      this.isOpen = false
      this._stopHeartbeat()
      // Detach this dead socket's handlers so a half-open/late event can't drive reconnect churn.
      const dead = this.ws
      if (dead) { dead.onopen = dead.onmessage = dead.onerror = dead.onclose = null }
      this.ws = null
      // Notify (so the store can show "reconnecting") AND auto-reconnect for the next turn.
      if (!this.closedByUs) {
        this.handlers.onClose?.()
        this._scheduleReconnect()
      }
    }
  }

  _startHeartbeat() {
    this._stopHeartbeat()
    this._raw({ type: 'ping' })   // ping immediately so the socket is never idle from t=0
    this._hb = setInterval(() => {
      // Dead socket detection: no inbound traffic for STALE_MS even though we keep pinging.
      if (Date.now() - this._lastActivity > STALE_MS) {
        try { this.ws?.close() } catch { /* ignore */ }   // triggers onclose -> reconnect
        return
      }
      this._raw({ type: 'ping' })
    }, HEARTBEAT_MS)
  }

  _stopHeartbeat() {
    if (this._hb) { clearInterval(this._hb); this._hb = null }
  }

  _scheduleReconnect() {
    if (this.closedByUs || this._reconnectTimer) return
    // A socket that is still connecting is not a failure: wait for it (its onclose schedules if it fails).
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) return
    const delay = reconnectDelay(this._reconnectAttempts)
    this._reconnectAttempts += 1
    if (this._reconnectAttempts === RECONNECT_LOST_AFTER) {
      this._lost = true
      this.handlers.onConnectionState?.('lost')
      this._checkSignedIn()
    }
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null
      this.connect(this.repoId)
    }, delay)
  }

  // A refused handshake reaches the browser as a plain close (1006), the same as a network drop, so a signed-out page
  // retried forever (one tab: 83 refusals in 40 minutes, 2026-11-18). After a few failures ask the server once: a
  // 401 means the session is gone, so stop retrying; the global 401 handler (services/api.js) then lands on /login.
  // The check is the caller's (handlers.checkSignedIn -> false when the session is gone): this file is shared with the
  // Training Data app, which has its own API and build, so it imports neither app's API itself (CI of b6df47a/c29a21b).
  async _checkSignedIn() {
    const check = this.handlers.checkSignedIn
    if (!check) return
    let signedIn = true
    try { signedIn = (await check()) !== false } catch { signedIn = true }
    if (!signedIn) {
      this.closedByUs = true
      if (this._reconnectTimer) { clearTimeout(this._reconnectTimer); this._reconnectTimer = null }
      this.handlers.onConnectionState?.('signed_out')
    }
  }

  _raw(obj) {
    try {
      this.ws?.send(JSON.stringify(obj))
    } catch {
      /* ignore */
    }
  }

  // The person switched workspace since this socket opened: a message goes on a socket of the new one, never the old.
  // The old socket is dropped (its unacknowledged messages go again on the new one, which saves a resent message once).
  _dropSocketOfAnotherWorkspace() {
    const dead = this.ws
    if (!dead || getActiveWorkspaceId() === (this._workspaceId || '')) return
    dead.onopen = dead.onmessage = dead.onerror = dead.onclose = null
    try { dead.close() } catch { /* ignore */ }
    this._stopHeartbeat()
    this.ws = null
    this.isOpen = false
  }

  _send(obj) {
    if (obj && obj.type === 'chat_message') this._dropSocketOfAnotherWorkspace()
    if (this.isOpen && this.ws?.readyState === WebSocket.OPEN) {
      // A chat message is kept until the server acknowledges it (see `_unacked`).
      if (obj && obj.type === 'chat_message' && obj.client_message_id) {
        this._unacked.set(String(obj.client_message_id), obj)
      }
      this._raw(obj)
      return
    }
    // Not connected: keep the message; it flushes when the socket opens.
    this.queue.push(obj)
    if (this.closedByUs) return
    // Still connecting: the queued message goes out on open. Not a failure, so no attempt is counted.
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) return
    // Dead socket: the person is waiting on THIS message, so connect now instead of sitting out the
    // backoff, with a fresh attempt budget.
    this.reconnectNow()
  }

  // Connect immediately (the "Reconnect now" action, or a send on a dead socket): resets the backoff.
  reconnectNow() {
    if (this.closedByUs) return
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return
    if (this._reconnectTimer) { clearTimeout(this._reconnectTimer); this._reconnectTimer = null }
    this._reconnectAttempts = 0
    this.connect(this.repoId)
  }

  // The chat socket is keyed by repoId (stable); conversation_id travels PER-MESSAGE, so ONE socket
  // serves every conversation. Switch the active conversation without tearing down the connection.
  setConversation(conversationId) {
    const changed = String(conversationId ?? '') !== String(this.conversationId ?? '')
    this.conversationId = conversationId
    // Switching conversations on an ALREADY-OPEN socket must still ask whether a turn is running for the
    // one just opened. `resume` was sent only from `onopen`, and the app deliberately keeps ONE stable
    // socket across conversation changes — so opening a chat whose run started somewhere else (a webhook,
    // signal or schedule) asked nothing, and the user saw their message and nothing else. The status only
    // appeared after a full page refresh, because a refresh is what builds a new socket.
    if (changed && conversationId && this.isOpen && this.ws?.readyState === WebSocket.OPEN) {
      this._raw({ type: 'resume', conversation_id: conversationId })
    }
  }

  sendMessage(text, agentId, modelId = null, opts = {}) {
    this._send({
      type: 'chat_message',
      message: text,
      conversation_id: this.conversationId,
      agentId: agentId || undefined,
      model_id: modelId || undefined,
      // Turn-level attachment binding: the exact attachment ids (uuids, in order) the user attached to
      // THIS message. The backend binds them to the created ChatMessage — it does not guess by recency.
      attachment_ids: (opts.attachmentIds && opts.attachmentIds.length) ? opts.attachmentIds : undefined,
      // Client-generated id for message idempotency (retries/reconnects don't double-create/rebind).
      client_message_id: opts.clientMessageId || undefined,
      // A VOICE NOTE: the one attachment is a recording; the server hears it and its words are the message
      // (backend agent/services/voice_notes.py). The answer comes back as text and as a voice note.
      voice_note: opts.voiceNote ? true : undefined,
      // The person's time zone (IANA name), so the agent knows the local date and time. Without it an
      // agent asked "what date is today" woke a sandbox to run `date` and took 3 minutes (conv 2789).
      timezone: browserTimeZone(),
      // Canvas mode, and WHICH Canvas (static | nextjs | web_builder): the backend grants a different
      // toolset for each kind. Only sent with Canvas on — a kind means nothing without it.
      canvas_mode: opts.canvasMode || undefined,
      canvas_kind: (opts.canvasMode && opts.canvasKind) || undefined,
      // Create-Image mode: run the agent as a focused image assistant for this turn (image toolset +
      // guided pipeline prompt). Backend gates on this flag + the agent having an image model.
      image_mode: opts.imageMode || undefined,
      // Video mode: the Video panel's choices for THIS message (task, the video model the person picked,
      // settings, references with roles). The agent writes the video prompt; the backend applies these.
      video_request: opts.videoRequest || undefined,
      // Image mode in Video Studio: the Image panel's choices for THIS message (image model, shape, count,
      // references). The agent writes the image prompt; the backend applies these.
      image_request: opts.imageRequest || undefined,
      // Video Studio's Agent / Manual mode for THIS message. Grants nothing: in Agent mode the agent may pick a
      // model from the person's own list, and in the Studio every paid step waits for the person's approval.
      studio_mode: opts.studioMode || undefined,
      // The Studio page (and preset) this message is sent from: the agent is told it on every turn and the chat is
      // named from it. Only known page ids are kept by the backend.
      studio_context: opts.studioContext || undefined,
      // Workflow Builder agent bar (ADM-1333): the workflow open in the builder, {graph_id: <int>}. The server
      // checks the person owns it before the turn gets the two read-only workflow tools.
      workflow_context: opts.workflowContext || undefined,
      // Deep Research mode + the depth the user chose (quick | standard | deep). The depth sets the
      // sub-question breadth and the sources read per sub-question, so the cost of a research run is a
      // deliberate choice rather than whatever the model happens to pick. Backend enforces both.
      research_mode: opts.researchMode || undefined,
      research_depth: opts.researchDepth || undefined,
      // Per-turn reasoning effort: off | minimal | low | medium | high. Omitted when the user has made no
      // choice, so the agent's own stream_reasoning default is left untouched.
      reasoning_effort: opts.reasoningEffort || undefined,
      // Canvas click-to-select (Phase 5): the element the user clicked, so "change this" targets it.
      canvas_selection: opts.canvasSelection || undefined,
      // Let's Code (ADM-1205 phase E): { files: [path], selection: { path, start_line, end_line, text } }. The server
      // reads each file in the person's own project and checks protected files as CODE_READ_FILE does.
      code_context: opts.codeContext || undefined,
      // Let's Code (ADM-1327): a new chat starts on its own branch lets-code/<chat>. Only a literal true is read.
      own_branch: opts.ownBranch === true || undefined,
      // Chat / Work / Plan: the person's mode for this conversation. The server keeps it on the conversation
      // (agent/services/turn_modes.py); omitted, the turn takes the conversation's kept mode or its default.
      turn_mode: opts.turnMode || undefined,
      // 'plan_approval' on the turn that carries out an approved plan. The server runs it once per
      // approval and records it as the approval, not as something the person typed.
      continuation: opts.continuation || undefined,
      // The plan card's button this message answers the waiting plan with (ADM-1481): { decision: 'approve', mode:
      // 'manual' | 'autonomous', plan_version_id } or { decision: 'change', plan_version_id }. The server records it
      // as the person's answer without a model reading the message (backend plan_mode.parse_plan_answer).
      plan_answer: opts.planAnswer || undefined,
    })
  }

  stop() {
    this._send({ type: 'stop_execution', conversation_id: this.conversationId })
  }

  // Generic safe send (used for HITL approval responses, etc.). Queues if not yet open.
  send(obj) {
    this._send(obj)
  }

  // Fire-and-forget: send ONLY if the socket is open right now, never queue. For polls whose value is
  // entirely in being current — a progress request flushed on a later reopen answers a question nobody
  // is asking any more, and the reopen already re-sends `resume`.
  sendIfOpen(obj) {
    if (this.isOpen && this.ws?.readyState === WebSocket.OPEN) this._raw(obj)
  }

  // Send a human-in-the-loop approval/clarification response.
  sendHitlResponse(requestId, responseValue, feedback = '') {
    this._send({
      type: 'hitl_response',
      request_id: requestId,
      response_value: responseValue,
      feedback,
    })
  }

  // Manual Mode plan approval (v3 Layer 2). decision ∈ {'approve','reject','revise'}.
  // For 'revise', `feedback` carries the user's requested changes (handed back to the agent).
  sendPlanDecision(decision, feedback) {
    this._send({
      type: 'plan_approval_response',
      decision,
      feedback,
      conversation_id: this.conversationId,
    })
  }

  // The plan card's Cancel (ADM-1481): the waiting plan version is cancelled and no turn runs. Answered with
  // `plan_reply` (decision 'cancel', or 'stale' when that plan no longer waits).
  sendPlanCancel(planVersionId) {
    this._send({
      type: 'plan_cancel',
      conversation_id: this.conversationId,
      plan_version_id: planVersionId,
    })
  }

  close() {
    this.closedByUs = true
    this._stopHeartbeat()
    this._removeWakeListeners()
    if (this._reconnectTimer) { clearTimeout(this._reconnectTimer); this._reconnectTimer = null }
    try {
      this.ws?.close()
    } catch {
      /* ignore */
    }
    this.ws = null
    this.isOpen = false
  }
}
