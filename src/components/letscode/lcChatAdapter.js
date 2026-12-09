// THE ONE ADAPTER from the server's chat frames to the AADML Code UI events (@aadml/protocol `ui/events`), for the
// Let's Code chat (AADML Code plan 9.9, phase W1). chat-core turns the events into chat state and chat-ui draws it
// (Transcript, its tool rows, thoughts and cards), the same components the VS Code extension uses.
//
// What it reads: the shared chat store keeps the transport and REST (plan W1: "useChatStore keeps transport and
// REST"). It folds the ~70 server frame types (the backend EventAdapter's `assistant_message_chunk`, `reasoning_*`,
// `tool_call`, `tool_result`, `run_compacted`, `steering_applied`, replays after a reload, the turns another tab or
// the server started, the saved history) into one message list, the same for the main chat. This adapter maps that
// list, message by message, to UI events: a live turn from the store's live steps, a saved one from the timeline
// saved on the message. A second reader of the raw socket next to the store would have to repeat every rule the
// store already has (a replaced draft, a second `assistant_message_complete`, a replay) and could drift from it.
//
// Pure: no DOM, no store import. `buildLcChatState` is called by the chat panel with the store's messages; each
// message's entries are cached by the message and a signature of what it shows, so a 5,000-message chat
// re-reads only the message that changed while a turn streams.
import { applyEvent, createChatState } from '@aadml/chat-core'
import { workRows, isSubagent, needsLoad, outputText, fileDiffs, subagentResult, sentMessageResult } from '@/components/chat/workRail'

const SESSION = 'lets-code'

// Step status (useAgentTimeline) to tool status (protocol ToolStatus).
function toolStatus(s, streaming) {
  switch (String(s || '')) {
    case 'ok': case 'done': return 'ok'
    case 'failed': case 'error': return 'failed'
    case 'held': case 'blocked': case 'denied': return 'denied'
    case 'interrupted': case 'stopped': return 'interrupted'
    case 'running': return streaming ? 'running' : 'interrupted'
    default: return 'ok'
  }
}

function inputObject(v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) return v
  if (typeof v === 'string') {
    try { const o = JSON.parse(v); if (o && typeof o === 'object' && !Array.isArray(o)) return o } catch { /* text */ }
    return v.trim() ? { input: v } : {}
  }
  return {}
}

// The steps a message shows: the store's live ones while it streams, the saved snapshot after.
export function stepsOf(m, liveSteps) {
  if (m && m.status === 'streaming') return Array.isArray(liveSteps) ? liveSteps : []
  return (m && m.timeline && Array.isArray(m.timeline.steps)) ? m.timeline.steps : []
}

// A step's full IN/OUT loaded on demand (`loaded[ref]`), else what the saved timeline kept.
function withLoaded(step, loaded) {
  const l = step.ioRef && loaded ? loaded[step.ioRef] : null
  if (!l) return step
  return { ...step, input: step.input != null ? step.input : l.input, output: step.output != null ? step.output : l.output }
}

const STOP_REASONS = { balance_empty: 'wallet_empty', cost_budget_reached: 'spend_limit' }

// ADM-1434: a SEND_MESSAGE row (Claude Code's SendMessage). The line under it that follows the subagent it reached is
// made by `lcMessageFollow.js` (a lazy chunk: this file is in the page's first load); the panel hands it in as
// `followLine(step)`, '' for no line.
const SEND_MESSAGE = 'SEND_MESSAGE'

// A step's diffs: the ones its live frame carried, else the server's copy by its call id (`diffs`, ADM-1478).
function stepDiff(s, diffs) {
  if (Array.isArray(s.diff) && s.diff.length) return s.diff
  return s.toolCallId && diffs ? diffs[String(s.toolCallId)] || null : null
}

/**
 * ADM-1478: the call ids of the finished tool steps of saved answers that have no diff yet and were not asked for
 * (`asked`), whose diffs the panel asks the server for (`GET /conversations/<id>/file-diffs/`); the server answers
 * only the calls that changed files. A streaming answer's steps get theirs on their live frames.
 */
export function callsWithoutDiffs(messages, asked) {
  const out = []
  for (const m of messages || []) {
    if (!m || m.role !== 'assistant' || m.status === 'streaming') continue
    for (const s of stepsOf(m, [])) {
      if (!s || !s.toolCallId || s.isText || s.isPhase || s.isCompaction || s.status === 'running') continue
      if (Array.isArray(s.diff) && s.diff.length) continue
      const id = String(s.toolCallId)
      if (!(asked && asked.has(id))) out.push(id)
    }
  }
  return out
}

/** The person's messages and the server's notes between turns. */
function userEvents(m) {
  const id = String(m.id)
  if (m.kind === 'plan_approval') return [{ type: 'notice', text: 'You approved the plan', level: 'info' }]
  // A background task ended (ADM-1360): the panel draws its card under this (empty) line. A chat's goal started this
  // turn (ADM-1485, /goal): its note says what the check found missing.
  if (m.kind === 'system_event') {
    const goal = !(m.backgroundTasks || []).length && /^\[Goal\]/.test(String(m.content || ''))
    return [{ type: 'notice', text: goal ? String(m.content).replace(/^\[Goal\]\s*/, 'Goal: ') : '', level: 'info' }]
  }
  const chips = (Array.isArray(m.attachments) ? m.attachments : [])
    .filter((a) => a && !a.isVoiceNote)
    .map((a) => ({ kind: a.isImage ? 'image' : 'file', label: String(a.name || 'file') }))
  const voice = (Array.isArray(m.attachments) ? m.attachments : []).some((a) => a && a.isVoiceNote)
  const text = voice ? '' : String(m.content || '')
  const events = [{
    type: 'message.user', message_id: id,
    // The message's saved id: where "Fork from here" cuts the copy (ADM-1482) and the menu's rewind target. The page's
    // own "Restore to before this message" button is the restore (a message the server kept a restore point for).
    record_id: m.serverId != null ? String(m.serverId) : '',
    text, chips, ts: m.createdAt || m.created_at || '',
  }]
  if (m.queued) events.push({ type: 'message.queued', message_id: id, text })
  return events
}

/** One answer of the agent: its rail (thoughts, narration, tools, subagents, steers, compactions) and its answer. */
function turnEvents(m, steps, loaded, fullText, diffs, followLine = null) {
  const streaming = m.status === 'streaming'
  const turnId = `t${m.id}`
  // A long answer's whole text, once loaded ("Show full answer"), in place of the stub the history keeps.
  const content = String((fullText && fullText[m.id]) || m.content || '')
  // A new block once the whole text is in, so the answer is drawn again from its start (the stub is not a prefix
  // the stream can append to).
  const answerId = fullText && fullText[m.id] ? 'answer-full' : 'answer'
  const events = [{ type: 'turn.started', turn_id: turnId, message_id: String(m.id) }]
  const work = m.turnMode === 'work'
  const rows = workRows(steps, { finished: !streaming, hasAnswer: !!content.trim() })
  let answered = false
  for (const row of rows) {
    const s = row.step ? withLoaded(row.step, loaded) : null
    const key = String(row.key)
    switch (row.kind) {
      case 'text':
        // A Chat turn's text streams into the answer below; only a Work turn's rounds are rows of their own.
        if (work) events.push({ type: 'assistant.text.done', block_id: key, text: String(s.text || '') })
        break
      case 'thought': {
        const text = String(s.reasoningText || '')
        if (s.status === 'running' && streaming) events.push({ type: 'assistant.thinking.delta', block_id: key, text })
        else events.push({ type: 'assistant.thinking.done', block_id: key, text, hidden: !!s.hiddenThought && !text.trim(),
                           ...(s.durationMs != null ? { duration_ms: Math.max(0, Math.round(s.durationMs)) } : {}) })
        break
      }
      case 'steer':
        events.push({ type: 'notice', text: `You added: ${String(s.text || s.label || '')}`, level: 'info' })
        break
      case 'compaction':
        events.push({ type: 'compaction.started', trigger: s.scope === 'manual' ? 'manual' : 'auto' })
        events.push({ type: 'compaction.finished', ok: s.status !== 'failed', record_id: null })
        break
      case 'tool':
      case 'subagent': {
        const status = toolStatus(s.status, streaming)
        const input = inputObject(s.input)
        const isMessage = String(s.tool || s.title || '') === SEND_MESSAGE
        const out = s.output != null && s.output !== '' ? s.output : null
        // ADM-1434: a SEND_MESSAGE result reads as who it went to, queued/resumed/delivered and the replies, never
        // its JSON for the model (live check 2026-12-09).
        const head = isMessage ? (sentMessageResult(out != null ? out : s.outputHead) || String(s.error || ''))
          : out != null ? outputText(out) : String(s.outputHead || s.error || '')
        const ref = needsLoad(s) ? String(s.ioRef) : null
        if (row.kind === 'subagent' || isSubagent(s)) {
          events.push({ type: 'subagent.started', subagent_id: key, agent_type: String(input.subagent_type || 'Subagent'),
                        description: String(input.description || input.prompt || s.label || ''), background: !!input.run_in_background })
          if (status !== 'running') {
            // What the subagent answered (or why it paused or failed), never the tool's JSON for the model (live check
            // 2026-12-08). A saved long result keeps only its head; its answer is read as far as it was kept.
            const result = subagentResult(s.output != null && s.output !== '' ? s.output : s.outputHead)
              || String(s.error || '')
            events.push({ type: 'subagent.finished', subagent_id: key,
                          status: status === 'ok' ? 'ok' : status === 'interrupted' ? 'interrupted' : 'failed',
                          ...(result ? { summary: result } : {}) })
          }
          break
        }
        // ADM-1434: a SEND_MESSAGE row's label is the call's `summary` (Claude Code's SendMessage).
        const summary = isMessage && typeof input.summary === 'string' ? input.summary.trim() : ''
        events.push({ type: 'tool.started', id: key, name: String(s.tool || s.title || 'Tool'), label: summary || String(s.label || ''), input })
        if (status !== 'running') {
          // ADM-1478: what a file edit did, as the server diffed it: live from its `tool_result.diff`, after a reload
          // from the server's own copy (`diffs`, by call id). The edit card shows it, side by side when the chat is
          // wide, one column when it is narrow.
          const diff = status === 'ok' ? fileDiffs(stepDiff(s, diffs)) : []
          events.push({ type: 'tool.finished', id: key, status, head, ref,
                        duration_ms: s.durationMs != null ? Math.max(0, Math.round(s.durationMs)) : 0,
                        ...(diff.length ? { diff } : {}) })
          // ADM-1434: directly under the call, the subagent it reached, live (its background task).
          const line = status === 'ok' && isMessage && followLine ? followLine(s) : ''
          if (line) events.push({ type: 'notice', text: line, level: 'info' })
        }
        break
      }
      case 'answer':
        answered = true
        events.push({ type: 'assistant.text.done', block_id: answerId, text: content })
        break
      default:
        break
    }
  }
  // A Chat turn (or a Work turn with no rail) shows its text as the answer, live while it streams.
  if (!answered && content.trim() && !(work && streaming)) {
    events.push(streaming ? { type: 'assistant.text.delta', block_id: answerId, text: content }
      : { type: 'assistant.text.done', block_id: answerId, text: content })
  }
  if (m.status === 'error') {
    const code = String(m.errorCode || 'turn_failed')
    const retryable = m.retryable !== false
    // An error no retry can help offers "Report a problem" on its card (ADM-1482); the chat opens the report form.
    events.push({ type: 'error', code, message: String(m.error || 'Something went wrong.'), retryable,
                  action: code === 'wallet_empty' ? 'topup' : retryable ? 'retry' : 'report' })
  }
  if (!streaming) {
    const reason = m.status === 'error' ? 'error' : STOP_REASONS[m.stopReason] || (m.interrupted ? 'interrupted' : 'end')
    events.push({ type: 'turn.finished', turn_id: turnId, reason })
  }
  return events
}

/**
 * The UI events one store message stands for. `liveSteps`: the store's live timeline (used while the message
 * streams); `loaded`: full tool texts loaded on demand, by ref. A server-written run prompt is not the person's
 * message and gives nothing.
 */
export function messageEvents(m, { liveSteps = [], loaded = null, fullText = null, diffs = null, followLine = null } = {}) {
  if (!m) return []
  if (m.role === 'assistant') return turnEvents(m, stepsOf(m, liveSteps), loaded, fullText, diffs, followLine)
  if (m.role === 'user' && m.authoredBy === 'system' && m.kind !== 'system_event') return []
  if (m.role === 'user') return userEvents(m)
  return []
}

/** Apply a list of events to a fresh state (the protocol's envelope: one session, `seq` from 1). */
export function stateFromEvents(events) {
  let s = createChatState()
  let seq = 0
  for (const event of events) s = applyEvent(s, { sessionId: SESSION, seq: ++seq, event })
  return s
}

// The ids chat-core gives a notice, an error or a compaction count from the message's own events (`error:3`), so they
// repeat from one message to the next. Prefixed with the message's id they stay unique across the chat (the list's
// keys, and which error is the latest).
function scoped(prefix, s) {
  const id = (x) => `${prefix}/${x}`
  const entries = s.entries.map((e) => {
    if (e.kind === 'event') return { ...e, id: id(e.id), item: { ...e.item, id: id(e.item.id) } }
    if (e.kind === 'turn' && e.items.some((x) => x.kind === 'error' || x.kind === 'notice' || x.kind === 'compaction')) {
      return { ...e, items: e.items.map((x) => (x.kind === 'error' || x.kind === 'notice' || x.kind === 'compaction')
        ? { ...x, id: id(x.id) } : x) }
    }
    return e
  })
  return { entries, lastError: s.lastError ? { ...s.lastError, id: id(s.lastError.id) } : null }
}

// What a message shows, cheaply: enough to know its entries must be built again. Never its whole text.
function signature(m, steps, loaded, fullText, diffs, followLine = null) {
  const c = String((fullText && fullText[m.id]) || m.content || '')
  let sig = `${m.role}|${m.status}|${m.kind || ''}|${m.queued ? 1 : 0}|${m.serverId ?? ''}|${m.restoreCheckpointId ?? ''}|` +
    `${m.errorCode || ''}|${m.stopReason || ''}|${c.length}|${c.slice(-24)}|${(m.attachments || []).length}|${steps.length}`
  for (const s of steps) {
    if (!s) continue
    sig += `;${s.stepId}:${s.status}:${String(s.text || '').length}:${String(s.reasoningText || '').length}:` +
      `${s.output != null ? 1 : 0}${s.ioRef && loaded && loaded[s.ioRef] ? 'L' : ''}:${(stepDiff(s, diffs) || []).length}`
    // ADM-1434: a SEND_MESSAGE row's line follows its subagent's task.
    if (followLine && String(s.tool || s.title || '') === SEND_MESSAGE) sig += `:${followLine(s)}`
  }
  return sig
}

/**
 * The chat state the Transcript draws, from the store's messages. `cache` is a WeakMap kept by the caller; each
 * message's entries (and its cards) are reused while its signature stays the same.
 * Returns the state plus `messageOf`: entry id -> the store message it came from (for the panel's own lines).
 */
export function buildLcChatState(messages, { liveSteps = [], loaded = null, fullText = null, diffs = null, streaming = false, hasMore = false,
                                             followLine = null, cache = new WeakMap() } = {}) {
  const state = createChatState()
  const entries = []
  const permissions = {}
  const questions = {}
  const plans = {}
  const messageOf = new Map()
  let lastError = null
  let activeTurnId = null
  let lastAssistant = null
  for (const m of messages || []) {
    if (!m) continue
    const steps = m.role === 'assistant' ? stepsOf(m, liveSteps) : []
    const sig = signature(m, steps, loaded, fullText, diffs, followLine)
    let built = cache.get(m)
    if (!built || built.sig !== sig) {
      const s = stateFromEvents(messageEvents(m, { liveSteps, loaded, fullText, diffs, followLine }))
      const ids = scoped(String(m.id), s)
      built = { sig, entries: ids.entries, permissions: s.permissions, questions: s.questions, plans: s.plans,
                lastError: ids.lastError, activeTurnId: s.activeTurnId }
      cache.set(m, built)
    }
    for (const e of built.entries) { entries.push(e); messageOf.set(e.id, m) }
    Object.assign(permissions, built.permissions)
    Object.assign(questions, built.questions)
    Object.assign(plans, built.plans)
    if (m.role === 'assistant') {
      lastAssistant = m
      lastError = built.lastError
      if (built.activeTurnId) activeTurnId = built.activeTurnId
    }
  }
  state.sessionId = SESSION
  state.entries = entries
  state.permissions = permissions
  state.questions = questions
  state.plans = plans
  state.turn = streaming ? 'running' : 'idle'
  state.activeTurnId = streaming ? activeTurnId : null
  // Only the newest answer's error offers its buttons (Try again, Top up).
  state.lastError = lastAssistant && lastAssistant.status === 'error' ? lastError : null
  state.history = { hasMore: !!hasMore, beforeRecordId: null }
  return { state, messageOf }
}
