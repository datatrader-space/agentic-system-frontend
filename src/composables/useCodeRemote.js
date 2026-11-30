// The Remote chats page's live link to the person's PCs (AADML Code Remote Control, RC4): one browser socket,
// wss://<host>/ws/code/remote/, signed in with the web session cookie (backend code_api/remote/consumers.py).
//
// Frames (protocol packages/protocol/src/remote/frames.ts, the source of truth):
//   in   devices | event | state | page | ack | error
//   out  subscribe | unsubscribe | history | command
// The server keeps no transcript (RC-D1): a session's chat is built here, live, from what its PC answers. A `state`
// is the newest page and the open cards; older pages come one `history` request at a time. The engine's UI events
// are applied with the shared chat-core reducer, exactly as the VS Code chat panel does.
//
// What a remote person may do is the protocol's command allow-list (RC-D3): no rules, trust, hooks, MCP or
// settings; "Always allow" is for this session only; only three modes; a new chat only in a folder the PC offered
// (RC-D4); a model only from the list the PC sent in its `state`. The PC checks every command again; the checks here
// only keep the page from offering what would be refused. Paths arrive already rewritten by the PC (RC-D1): the
// working folder by its name, others relative or `<outside the project>/<file name>`.
import { markRaw, reactive, ref } from 'vue'
import { applyEvent, createChatState, joinDraft, prependHistory, restoreSession, takeRestoreDraft } from '@aadml/chat-core'
import { reconnectingSocket } from '@/utils/reconnectingSocket'

/** Modes a remote person may pick (protocol REMOTE_PERMISSION_MODES): never Autonomous or Bypass. */
export const REMOTE_MODES = Object.freeze(['default', 'auto_edit', 'plan'])

/** chat-core's DEFAULT_CONTEXT_WINDOW: what the picker shows for a model whose window the server does not know. */
const DEFAULT_CONTEXT_WINDOW = 128000

/**
 * A model of the PC's list (protocol RemoteModelSchema, in the `state` frame) as chat-ui's model picker takes it
 * (`PickerModel`), the same mapping as the VS Code chat panel's (`webview/src/store.ts` toPickerModel).
 */
export function toPickerModel(m) {
  const p = m.price_per_million_usd || {}
  const levels = Array.isArray(m.thinking_levels) ? m.thinking_levels : []
  return {
    id: m.id,
    name: m.name,
    contextWindow: m.context_window ?? DEFAULT_CONTEXT_WINDOW,
    supportsVision: !!m.vision,
    supportsTools: !!m.tools,
    thinkingLevels: levels.length ? ['off', ...levels] : [],
    price: { input: p.input ?? 0, output: p.output ?? 0, cachedInput: p.cached_input ?? null },
  }
}

/** Why the socket is not open, in plain words. Keys are the relay's close codes (consumers.py). */
export const CLOSE_WORDS = {
  1013: 'The service is busy. Try again in a moment.',
  4401: 'You are signed out. Sign in again to see your PCs.',
  4403: 'This page is not allowed to reach your PCs from this address.',
  4429: 'Too many Remote chats tabs are open. Close one, then try again.',
}
/** Closes after which reconnecting cannot help: the person has to act first. */
const FINAL_CLOSES = new Set([4401, 4403])

export const STATE_LABELS = { working: 'Working', needs_input: 'Waiting for you', idle: 'Idle', offline: 'Offline' }

export function uuid() {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  const b = new Uint8Array(16)
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(b)
  else for (let i = 0; i < 16; i += 1) b[i] = Math.floor(Math.random() * 256)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export const sessionKey = (deviceId, sessionId) => `${deviceId}/${sessionId}`

export function defaultUrl() {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
  // Same origin: the dev server proxies /ws to the backend (vite.config.js); no query string (the relay refuses one).
  return `${proto}://${window.location.host}/ws/code/remote/`
}

/**
 * The page's state and actions. `socket` is the reconnecting-socket factory (tests pass the real one over a fake
 * WebSocket); `onSessionCreated(deviceId, sessionId)` is called when a new chat the page asked for exists.
 */
export function createCodeRemote({ url = defaultUrl, socket = reconnectingSocket, onSessionCreated = null } = {}) {
  /** 'connecting' | 'open' | 'retrying' | 'stopped' */
  const status = ref('connecting')
  /** Plain words for the last close, or ''. */
  const closeReason = ref('')
  const closeCode = ref(null)
  /** The devices frame has arrived at least once. */
  const loaded = ref(false)
  const devices = ref([])
  /** One entry per session the page opened, by sessionKey. */
  const sessions = reactive({})
  /** A new chat waiting for its PC: { deviceId, commandId, error }. */
  const creating = ref(null)

  const pendingRequests = new Map()   // requestId -> { kind: 'sub' | 'hist', key }
  const pendingCommands = new Map()   // commandId -> { name, key, deviceId }
  const watched = new Set()           // keys the page shows now (re-subscribed after a reconnect)

  const live = socket({
    onOpen: () => {
      status.value = 'open'
      closeReason.value = ''
      closeCode.value = null
      for (const key of watched) subscribe(key)
    },
    onMessage: (e) => {
      let frame
      try { frame = JSON.parse(e.data) } catch { return }
      if (frame && typeof frame.type === 'string') handle(frame)
    },
    onClose: (e) => {
      const code = e && e.code
      closeCode.value = code ?? null
      closeReason.value = CLOSE_WORDS[code] || 'The connection to your PCs dropped. Reconnecting...'
      pendingRequests.clear()
      for (const [, cmd] of pendingCommands) failCommand(cmd, 'The connection dropped before your PC answered. Try again.')
      pendingCommands.clear()
      for (const key of Object.keys(sessions)) {
        const s = sessions[key]
        s.loadingOlder = false
        if (s.status === 'loading') s.status = 'idle'
      }
      if (FINAL_CLOSES.has(code)) {
        status.value = 'stopped'
        live.close()
      } else {
        status.value = 'retrying'
      }
    },
  })

  function connect() {
    status.value = 'connecting'
    live.connect(url)
  }
  function close() {
    live.close()
    status.value = 'stopped'
  }
  /** After a final close: try again on the person's word. */
  function retry() {
    closeReason.value = ''
    connect()
  }

  function send(frame) {
    return live.send(JSON.stringify(frame))
  }

  // ---------------------------------------------------------------------------------------------- lookups

  function device(deviceId) {
    return devices.value.find((d) => d.device_id === deviceId) || null
  }
  function row(deviceId, sessionId) {
    const d = device(deviceId)
    return d ? d.sessions.find((s) => s.session_id === sessionId) || null : null
  }
  /** The session can be reached now: its device is online and its row is not offline. */
  function reachable(deviceId, sessionId) {
    const d = device(deviceId)
    const r = row(deviceId, sessionId)
    return !!(d && d.online && r && r.state !== 'offline')
  }

  function entry(key) {
    if (!sessions[key]) {
      const [deviceId, sessionId] = key.split('/')
      sessions[key] = {
        deviceId,
        sessionId,
        /** 'idle' (nothing asked yet) | 'loading' | 'ready' | 'error' */
        status: 'idle',
        error: '',
        /** The last command error, in plain words; shown until the next command. */
        commandError: '',
        chat: markRaw(createChatState()),
        hasMore: false,
        nextBefore: null,
        omitted: 0,
        loadingOlder: false,
        /** A message was sent and the PC has not answered yet. */
        sending: false,
        /** The models the PC's account may use (its `state` answer), as the picker takes them. */
        models: [],
        /**
         * Text to put back in this chat's input, as Claude Code does (ADM-1401): what Esc handed back, and a waiting
         * message taken back with Edit or Up once the PC confirms it left the queue. The view takes it with
         * `takeDraft` and clears it.
         */
        restoreText: '',
        /** Waiting messages asked back for editing (`editQueued`), until the PC says they left the queue. */
        editing: new Set(),
      }
    }
    return sessions[key]
  }

  // ---------------------------------------------------------------------------------------------- frames in

  function handle(frame) {
    switch (frame.type) {
      case 'devices':
        devices.value = Array.isArray(frame.devices) ? frame.devices : []
        loaded.value = true
        onDevices()
        break
      case 'state': onState(frame); break
      case 'page': onPage(frame); break
      case 'event': onEvent(frame); break
      case 'ack': onAck(frame); break
      case 'error': onError(frame); break
      default: break
    }
  }

  /** A watched session whose PC came back is opened again; one that went offline keeps what it shows, read-only. */
  function onDevices() {
    for (const key of watched) {
      const s = entry(key)
      if (reachable(s.deviceId, s.sessionId) && (s.status === 'idle' || s.status === 'error')) subscribe(key)
    }
    const c = creating.value
    if (c && c.sessionId && row(c.deviceId, c.sessionId)) creating.value = null
  }

  function onState(frame) {
    const req = pendingRequests.get(frame.requestId)
    if (!req || req.kind !== 'sub') return
    pendingRequests.delete(frame.requestId)
    const s = entry(req.key)
    const r = frame.result
    // As the web view builds it: the open cards then the events on a fresh state, the snapshot on top, then the
    // newest page put before it (prependHistory drops a message the events already show).
    let chat = restoreSession({ snapshot: r.snapshot, events: [...(r.pending || []), ...(r.events || [])], lastSeq: r.lastSeq }, null)
    const h = r.history || { records: [], hasMore: false, nextBefore: null, omitted: 0 }
    chat = prependHistory(chat, { records: h.records, hasMore: h.hasMore })
    s.chat = markRaw(chat)
    s.hasMore = !!h.hasMore
    s.nextBefore = h.nextBefore ?? null
    s.omitted = h.omitted || 0
    s.models = markRaw((Array.isArray(r.models) ? r.models : []).map(toPickerModel))
    s.status = 'ready'
    s.error = ''
  }

  function onPage(frame) {
    const req = pendingRequests.get(frame.requestId)
    if (!req || req.kind !== 'hist') return
    pendingRequests.delete(frame.requestId)
    const s = entry(req.key)
    s.loadingOlder = false
    s.chat = markRaw(prependHistory(s.chat, { records: frame.records || [], hasMore: !!frame.hasMore }))
    s.hasMore = !!frame.hasMore
    s.nextBefore = frame.nextBefore ?? null
    s.omitted += frame.omitted || 0
  }

  function onEvent(frame) {
    const p = frame.payload
    if (!p || !p.sessionId) return
    const key = sessionKey(frame.deviceId, p.sessionId)
    const s = sessions[key]
    if (!s || s.status !== 'ready') return
    const ev = p.event
    // A waiting message taken back to edit: its text goes back only when the PC cancelled it (if the agent had
    // already taken it in, the dequeue says 'sent' and nothing is put back, so it is never doubled).
    if (ev && ev.type === 'message.dequeued' && s.editing.has(ev.message_id)) {
      s.editing.delete(ev.message_id)
      const q = s.chat.queued.find((m) => m.messageId === ev.message_id)
      if (ev.reason === 'cancelled' && q) s.restoreText = joinDraft(s.restoreText, q.text)
    }
    const taken = takeRestoreDraft(applyEvent(s.chat, p))
    const next = taken.state
    if (taken.text) s.restoreText = joinDraft(s.restoreText, taken.text)
    if (next === s.chat) return
    if (ev && ev.type === 'message.user') s.sending = false
    if (next.gap) {
      // Events were missed: build the chat again from the PC (a state applied over a gap would hide them).
      s.chat = markRaw({ ...next, gap: false })
      subscribe(key)
      return
    }
    s.chat = markRaw(next)
  }

  function onAck(frame) {
    const cmd = pendingCommands.get(frame.commandId)
    if (!cmd) return
    pendingCommands.delete(frame.commandId)
    if (cmd.name === 'session/new') {
      creating.value = { deviceId: frame.deviceId, commandId: frame.commandId, sessionId: frame.sessionId, error: '' }
      onSessionCreated?.(frame.deviceId, frame.sessionId)
      return
    }
    const s = cmd.key ? sessions[cmd.key] : null
    if (s) s.commandError = ''
  }

  function onError(frame) {
    const message = frame.message || 'Your PC could not do that.'
    if (frame.requestId && pendingRequests.has(frame.requestId)) {
      const req = pendingRequests.get(frame.requestId)
      pendingRequests.delete(frame.requestId)
      const s = entry(req.key)
      if (req.kind === 'sub') {
        s.status = 'error'
        s.error = message
      } else {
        s.loadingOlder = false
        s.commandError = `Earlier messages could not be loaded: ${message}`
      }
      return
    }
    if (frame.commandId && pendingCommands.has(frame.commandId)) {
      const cmd = pendingCommands.get(frame.commandId)
      pendingCommands.delete(frame.commandId)
      failCommand(cmd, message)
    }
  }

  function failCommand(cmd, message) {
    if (cmd.name === 'session/new') {
      if (creating.value && creating.value.commandId === cmd.commandId) creating.value = { ...creating.value, error: message }
      return
    }
    const s = cmd.key ? sessions[cmd.key] : null
    if (!s) return
    if (cmd.name === 'turn/send') {
      s.sending = false
      s.commandError = `Your message was not sent: ${message}`
    } else {
      s.commandError = message
    }
  }

  // ---------------------------------------------------------------------------------------------- frames out

  function subscribe(key) {
    const s = entry(key)
    if (!reachable(s.deviceId, s.sessionId)) return false
    const requestId = uuid()
    for (const [id, r] of pendingRequests) if (r.key === key) pendingRequests.delete(id)
    if (!send({ type: 'subscribe', requestId, deviceId: s.deviceId, sessionId: s.sessionId })) return false
    pendingRequests.set(requestId, { kind: 'sub', key })
    // A chat already shown stays on screen while it is fetched again (a reconnect or a gap); a new one shows loading.
    if (s.status !== 'ready') s.status = 'loading'
    return true
  }

  /** The page shows this session: open it (and again after every reconnect) until `close`. */
  function open(deviceId, sessionId) {
    const key = sessionKey(deviceId, sessionId)
    watched.add(key)
    const s = entry(key)
    if (s.status !== 'loading') subscribe(key)
    return s
  }

  function leave(deviceId, sessionId) {
    const key = sessionKey(deviceId, sessionId)
    if (!watched.delete(key)) return
    send({ type: 'unsubscribe', deviceId, sessionId })
    // Nothing of the chat is kept once the page leaves it (RC-D1: the PC holds it).
    delete sessions[key]
    for (const [id, r] of pendingRequests) if (r.key === key) pendingRequests.delete(id)
  }

  function loadOlder(deviceId, sessionId) {
    const key = sessionKey(deviceId, sessionId)
    const s = sessions[key]
    if (!s || s.loadingOlder || !s.hasMore || !reachable(deviceId, sessionId)) return false
    const requestId = uuid()
    const frame = { type: 'history', requestId, deviceId, sessionId }
    if (s.nextBefore) frame.before = s.nextBefore
    if (!send(frame)) return false
    pendingRequests.set(requestId, { kind: 'hist', key })
    s.loadingOlder = true
    return true
  }

  function command(deviceId, sessionId, name, params) {
    const key = sessionId ? sessionKey(deviceId, sessionId) : null
    const s = key ? sessions[key] : null
    const commandId = uuid()
    const cmd = sessionId ? { command: name, commandId, sessionId, params } : { command: name, commandId, params }
    if (s) s.commandError = ''
    if (!send({ type: 'command', deviceId, command: cmd })) {
      failCommand({ name, key, commandId }, 'You are not connected to your PCs right now. Wait for the connection to come back.')
      return null
    }
    pendingCommands.set(commandId, { name, key, deviceId, commandId })
    return commandId
  }

  // The commands a remote person may send (RC-D3). Each takes the page's own answer shapes (chat-ui's events).
  const actions = {
    sendMessage(deviceId, sessionId, text) {
      const t = String(text || '').trim()
      if (!t) return null
      const id = command(deviceId, sessionId, 'turn/send', { text: t })
      if (id && sessions[sessionKey(deviceId, sessionId)]) sessions[sessionKey(deviceId, sessionId)].sending = true
      return id
    },
    stop(deviceId, sessionId) { return command(deviceId, sessionId, 'turn/interrupt', {}) },
    cancelQueued(deviceId, sessionId, messageId) { return command(deviceId, sessionId, 'turn/cancelQueued', { messageId }) },
    /** Edit or Up on a waiting message: take it out of the queue; its text comes back through `takeDraft`. */
    editQueued(deviceId, sessionId, messageId) {
      const s = sessions[sessionKey(deviceId, sessionId)]
      const id = command(deviceId, sessionId, 'turn/cancelQueued', { messageId })
      if (id && s) s.editing.add(messageId)
      return id
    },
    /** The text to put back in this chat's input (see `restoreText`), once. */
    takeDraft(deviceId, sessionId) {
      const s = sessions[sessionKey(deviceId, sessionId)]
      if (!s || !s.restoreText) return ''
      const t = s.restoreText
      s.restoreText = ''
      return t
    },
    respondPermission(deviceId, sessionId, answer) {
      const params = { requestId: answer.requestId, decision: answer.decision }
      // From the web "Always allow" is saved for this session only, and the rule is the card's own (RC-D3).
      if (answer.decision === 'allow_always') {
        if (answer.ruleScope && answer.ruleScope !== 'session') return null
        params.ruleScope = 'session'
      }
      if (answer.decision === 'deny' && answer.message) params.message = answer.message
      return command(deviceId, sessionId, 'permission/respond', params)
    },
    respondQuestion(deviceId, sessionId, reply) {
      return command(deviceId, sessionId, 'question/respond', { requestId: reply.requestId, answers: reply.answers || [], cancelled: !!reply.cancelled })
    },
    respondPlan(deviceId, sessionId, reply) {
      const params = { requestId: reply.requestId, decision: reply.decision }
      if (reply.decision === 'approve' && reply.mode) {
        if (!REMOTE_MODES.includes(reply.mode) || reply.mode === 'plan') return null
        params.mode = reply.mode
      }
      if (reply.feedback) params.feedback = reply.feedback
      return command(deviceId, sessionId, 'plan/respond', params)
    },
    setMode(deviceId, sessionId, mode) {
      if (!REMOTE_MODES.includes(mode)) return null
      return command(deviceId, sessionId, 'session/setMode', { mode })
    },
    /** Only a model of the list this PC sent, and one that takes tools (the PC refuses any other id itself). */
    setModel(deviceId, sessionId, modelId) {
      const s = sessions[sessionKey(deviceId, sessionId)]
      const m = s ? s.models.find((x) => x.id === modelId) : null
      if (!m || !m.supportsTools) return null
      return command(deviceId, sessionId, 'session/setModel', { model: modelId })
    },
    /** A new chat in a folder this PC offers now; never a path (RC-D4). */
    newChat(deviceId, folderId) {
      const d = device(deviceId)
      if (!d || !d.online || !d.folders.some((f) => f.folder_id === folderId)) return null
      const commandId = command(deviceId, null, 'session/new', { folderId })
      creating.value = commandId ? { deviceId, commandId, sessionId: null, error: '' } : { deviceId, commandId: null, sessionId: null, error: 'You are not connected to your PCs right now.' }
      return commandId
    },
    clearCreating() { creating.value = null },
  }

  return {
    status, closeReason, closeCode, loaded, devices, sessions, creating,
    connect, close, retry, open, leave, loadOlder, device, row, reachable,
    ...actions,
  }
}
