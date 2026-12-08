// useAgentTimeline — the SOLE render model for the agent activity timeline (the legacy raw
// ActivityStream was retired). The backend emits a safe, tier-redacted activity stream:
//   agent_status         { phase, label, reason? }   reason = assistance code (e.g. AUTHENTICATION_REQUIRED)
//   agent_step_started   { step_id, phase, label, tool_call_id?, tool?, coalesced_count? }
//   agent_step_completed { step_id, label, status, tool_call_id?, summary?, duration_ms? }
//   agent_step_failed    { step_id, label, reason, tool_call_id?, next_action? }
//   source_citation      { kind, name, ref? }
//   agent_turn_summary   { final_status, stop_reason?, tools_used_count?, sources_used_count?, had_approval?, duration_ms? }
//                        final_status = how the turn ENDED: completed | paused | waiting | not_verified | failed (ADM-1284)
//
// This composable turns that stream into a clean render model (status line + step timeline + sources +
// turn summary), and additionally folds in streamed reasoning (reasoning_delta/_done) and live token
// metering (token_usage + assistant_message_complete usage) so it's the one source per turn.
//
// We render ONLY backend-provided, already-safe fields (label/status/summary/reason/next_action/
// duration). No raw args, prompts, secrets, model internals, or private debug fields are read here.

import { ref, computed } from 'vue'
import { fmtTokens, shownCost } from './tokens'
import { compactIo, fileDiffs } from '../components/chat/workRail'
import { turnHeadline } from './stopReason'

const RICH_EVENT_TYPES = new Set([
  'agent_status',
  'agent_step_started',
  'agent_step_completed',
  'agent_step_failed',
  'source_citation',
  'agent_turn_summary',
])

// True if `evt` is one of the rich streaming events this composable handles.
export function isRichEvent(evt) {
  return !!evt && RICH_EVENT_TYPES.has(evt.type)
}

// Why a call was not run, in the person's words, from its `tool_blocked` frame: its `outcome` (the person's answer
// on its card) or its `reason` (plan mode, a rule).
export function blockedNote(evt) {
  const outcome = String((evt && evt.outcome) || '')
  if (outcome === 'declined') return "Not run: you didn't approve it"
  // Its card closed before the person answered (its run was closed, or it timed out): never "you didn't approve it".
  if (outcome === 'closed') return 'Not run: the approval card closed before you answered'
  if (outcome === 'waits') return 'Not run yet: it waits for your approval'
  if (evt && evt.reason === 'plan_mode') return 'Not run: plan mode only reads'
  if (evt && evt.reason === 'arguments_cut_off') return "Not run: the model's request was cut off"
  return 'Not run: blocked by a rule'
}

// Dedup key for a source citation. Prefer the explicit ref when present so two distinct
// docs/records with the same display name still count separately; collapse otherwise.
function sourceKey(s) {
  return [s.kind || '', s.name || '', s.ref || ''].join('|')
}

// Map the backend's final_status → a friendly, user-tier line (New Chat / Emulator): how the turn ENDED, never a sum of
// the calls that failed on the way (ADM-1284; `stopReason.turnHeadline`). Public copy is overridden in the component
// (AgentActivityTimeline) so customer-facing wording stays simple + safe. 'detached': the VIEW stopped following the
// turn, which is still running (production conversation 1432 read "Done · 12 steps" over a run still executing).
function finalStatusLabel(status, reason = '') {
  return turnHeadline(status, reason) || 'Completed'
}

/**
 * The timeline row for one compaction: a live `run_compacted` frame, or one the server saved on the answer
 * (`model_info.compactions`, the same fields). ONE wording for both, so a reload reads as the live run did.
 */
export function compactionStep(frame, stepId, startedAt = null) {
  const f = frame || {}
  const before = Number(f.tokens_before) || 0
  const after = Number(f.tokens_after) || 0
  const room = before && after ? ` (${fmtTokens(before)} → ${fmtTokens(after)} tokens)` : ''
  // `scope: 'manual'` is the person's own "Compact now" (Claude Code's /compact), made after the answer it is saved on.
  const manual = f.scope === 'manual'
  return {
    stepId, toolCallId: '', phase: 'compaction', tool: '', argsPreview: '',
    label: manual ? `Conversation compacted on request${room}`
      : `Earlier conversation summarized to fit the context window${room}`,
    status: 'ok', summary: '', durationMs: null, reason: '', nextAction: '',
    coalescedCount: 0, isCompaction: true, isManualCompaction: manual, startedAt,
    tokensBefore: before, tokensAfter: after,
  }
}

export function useAgentTimeline() {
  const currentStatus = ref(null) // { phase, label } | null — the live "what it's doing now" line
  const steps = ref([]) // [{ stepId, toolCallId, phase, tool, label, status, summary, durationMs, reason, nextAction, coalescedCount }]
  const sources = ref([]) // [{ kind, name, ref }] — deduped
  const summary = ref(null) // { finalStatus, stopReason, label, toolsUsedCount, sourcesUsedCount, hadApproval, durationMs } | null
  const isComplete = ref(false)
  const interrupted = ref(false) // socket dropped / cancelled mid-turn (no backend terminal event)
  // Live token metering for this turn (fed by `token_usage`, reconciled by assistant_message_complete):
  // the latest running snapshot { total, prompt, completion, cached, cost, estimated }. null until the
  // first tick. Powers the live session token/cost footer while streaming.
  const tokens = ref(null)
  // WORK MODE (ADM-1302): the turn is drawn on the Work timeline's rail, so its rows also keep what the rail shows:
  // the model's narration (`addText`), each call's tool name, its whole IN (the raw `tool_call`'s `tool_input`) and
  // OUT (the raw `tool_result`'s `output`), and the ref they were recorded under. '' for a Chat or Plan turn, whose
  // card keeps today's shape. Set per turn by `reset(mode)`.
  const mode = ref('')
  // When this turn began here (the live status line's elapsed time).
  const startedAt = ref(null)
  // A call's IN/OUT that arrived before its row opened (the raw frame goes out before the activity line derived from
  // it), keyed by tool_call_id, applied when the row opens.
  let _pendingIo = {}

  // step status vocabulary: 'running' | 'ok' | 'failed'
  const activeStep = computed(() => {
    for (let i = steps.value.length - 1; i >= 0; i--) {
      if (steps.value[i].status === 'running') return steps.value[i]
    }
    return null
  })

  function reset(turnMode = '') {
    mode.value = turnMode === 'work' ? 'work' : ''
    startedAt.value = Date.now()
    _pendingIo = {}
    currentStatus.value = null
    steps.value = []
    sources.value = []
    summary.value = null
    isComplete.value = false
    interrupted.value = false
    tokens.value = null
  }

  function _find(stepId) {
    if (!stepId) return null
    return steps.value.find((s) => s.stepId === stepId) || null
  }

  const _now = () => Date.now()

  // The row of a call, by its tool_call_id.
  function _rowOfCall(callId) {
    if (!callId) return null
    return steps.value.find((x) => x.toolCallId && String(x.toolCallId) === String(callId)) || null
  }

  // Put what a raw frame said about a call onto its row (Work turns only), or hold it until the row opens.
  function _applyIo(callId, io) {
    const row = _rowOfCall(callId)
    if (!row) { _pendingIo[callId] = { ...(_pendingIo[callId] || {}), ...io }; return }
    Object.assign(row, io)
  }
  function _takePendingIo(row) {
    const io = row && row.toolCallId && _pendingIo[row.toolCallId]
    if (!io) return
    delete _pendingIo[row.toolCallId]
    Object.assign(row, io)
  }

  // A "phase row" is a non-tool timeline row for a status phase (Thinking / Searching the knowledge
  // base / Generating response). It renders identically to a tool step so the timeline reads as one
  // consistent sequence of rows — instead of a single replacing status line that morphs the UI.
  function _phaseRow(phase, label) {
    return {
      stepId: `phase_${phase || 'x'}_${steps.value.length}`,
      toolCallId: '', phase: phase || '', tool: '', argsPreview: '',
      label: label || 'Working', status: 'running', summary: '',
      durationMs: null, reason: '', nextAction: '', coalescedCount: 0,
      isPhase: true, startedAt: _now(),
    }
  }

  function _closeRow(s, status = 'ok') {
    if (!s || s.status !== 'running') return
    s.status = status
    if (s.durationMs == null && s.startedAt) s.durationMs = Math.max(0, _now() - s.startedAt)
  }

  // A phase is a point-in-time state of the TURN ("Working on: X", "Generating response"), so two of
  // them can never be live at once. Closing only the LAST row left an EARLIER phase running: it then
  // survived to the terminal sweep, which stamped it with a duration spanning the rest of the turn.
  //
  // MEASURED on conv 1358: "Working on: fetch page: asifsolar.com" reported 11.1s and "Generating
  // response" 6.5s for the SAME 7.4s of round-2 model time, and the 14 rows summed to 23.6s on a turn
  // whose trace was ~15s. Both rows were closed by the terminal sweep at the same instant, which is
  // what a timeline looks like when nothing ever closed the first one.
  //
  // Tool rows are deliberately NOT closed here. A tool carries its own completion event with the
  // backend's measured `duration_ms`; force-closing it from a phase change would invent a client-side
  // time for something the backend already measured (FETCH_PAGE really did take 450ms).
  function _closeOpenPhases(except = null) {
    for (const s of steps.value) {
      if (s !== except && s.isPhase && s.status === 'running') _closeRow(s, 'ok')
    }
  }

  // Consume one event. Returns true iff it was a rich event we handled (so the host can
  // `return` early and avoid double-processing). Out-of-order completes are fine — we match
  // by step_id, never by arrival order.
  function ingest(evt) {
    // Streamed model reasoning (reasoning_delta/_done) isn't a "rich" event, but we fold it INTO the
    // one unified panel by attaching the text to the reasoning ("Thinking") step. The backend never
    // sends reasoning on the public tier, so public timelines never carry it.
    if (evt && (evt.type === 'reasoning_delta' || evt.type === 'reasoning_done')) {
      if (isComplete.value) return true
      const last = steps.value[steps.value.length - 1]
      const openReasoning = (last && last.phase === 'reasoning' && last.status === 'running') ? last : null
      // A reasoning_done CLOSES the current thought so the NEXT reasoning_delta opens a fresh row. This
      // segmentation is what lets the UI collapse to just the LATEST thought while streaming (each burst
      // is its own item) instead of one ever-growing blob.
      if (evt.type === 'reasoning_done') {
        if (openReasoning) {
          // A positive duration is the server's; none (or 0) is unknown and the row's own elapsed time is used, never
          // "Thought for 0.0s" (live test 2026-11-18, every model).
          if (evt.duration_ms > 0) openReasoning.durationMs = evt.duration_ms
          _closeRow(openReasoning, 'ok')
        } else if (evt.hidden) {
          // The model thought but keeps its reasoning private (sent only encrypted): one closed thought with its
          // time and no text, so the timeline still shows that it thought (Claude Code's "Thought for Ns").
          _closeOpenPhases()
          const row = _phaseRow('reasoning', 'Thinking')
          row.status = 'ok'
          row.hiddenThought = true
          row.durationMs = evt.duration_ms != null ? evt.duration_ms : null
          if (evt.plan_step_id) row.planStepId = evt.plan_step_id
          steps.value.push(row)
        }
        return true
      }
      // reasoning_delta: append to the open burst, or start a new one. Strip any <think> tags the
      // backend wrapped native reasoning in so they never show literally.
      let s = openReasoning
      if (!s) {
        s = _phaseRow('reasoning', 'Thinking')
        // Which plan step this thought belongs to, so a Work run can show it inside that step.
        if (evt.plan_step_id) s.planStepId = evt.plan_step_id
        steps.value.push(s)
      }
      if (evt.text) s.reasoningText = ((s.reasoningText || '') + evt.text).replace(/<\/?think>/gi, '')
      return true
    }

    // Live token metering. `token_usage` streams a running counter; `assistant_message_complete` carries
    // the final exact usage that reconciles it. Prefer an exact tick over an estimate at the same total.
    if (evt && evt.type === 'token_usage') {
      const prompt = evt.prompt_tokens != null ? evt.prompt_tokens : null
      const completion = evt.completion_tokens != null ? evt.completion_tokens : null
      const total = evt.total_tokens != null ? evt.total_tokens : (((prompt || 0) + (completion || 0)) || 0)
      if (!total) return true
      const prev = tokens.value
      if (prev && evt.estimated && !prev.estimated && total < prev.total) return true
      tokens.value = {
        total, prompt, completion,
        cached: evt.cached_tokens != null ? evt.cached_tokens : (prev ? prev.cached : null),
        cost: shownCost(evt) != null ? shownCost(evt) : (prev ? prev.cost : null),
        estimated: !!evt.estimated,
      }
      return true
    }
    if (evt && evt.type === 'assistant_message_complete' && evt.usage) {
      const u = evt.usage
      const prompt = u.prompt_tokens != null ? u.prompt_tokens : (u.input_tokens != null ? u.input_tokens : null)
      const completion = u.completion_tokens != null ? u.completion_tokens : (u.output_tokens != null ? u.output_tokens : null)
      const total = u.total_tokens != null ? u.total_tokens : (((prompt || 0) + (completion || 0)) || 0)
      if (total) {
        tokens.value = {
          total, prompt, completion,
          cached: u.cached_tokens != null ? u.cached_tokens : null,
          cost: shownCost(u),
          estimated: false,
        }
      }
      // fall through: not a rich event, returns false below so the host still processes it normally
    }
    // A WORK TURN'S IN AND OUT (ADM-1302), from the raw frames of a call (never on the public tier: the server sends
    // them only to the person the run acts for). Not consumed: the host still handles them.
    if (mode.value === 'work' && evt && evt.type === 'tool_call' && evt.tool_call_id) {
      // `title`: the call's short name ("Read", "Bash"), declared by the server beside the tool's label.
      const io = { tool: evt.tool || evt.tool_name || '' }
      if (evt.title) io.title = String(evt.title)
      if (evt.tool_input !== undefined) io.input = evt.tool_input
      _applyIo(evt.tool_call_id, io)
    }
    if (mode.value === 'work' && evt && evt.type === 'tool_result' && evt.tool_call_id) {
      const io = { tool: evt.tool || evt.tool_name || '' }
      if (evt.title) io.title = String(evt.title)
      if (evt.output !== undefined && evt.output !== null && evt.output !== '') {
        io.output = typeof evt.output === 'string' ? evt.output : JSON.stringify(evt.output, null, 2)
      }
      if (evt.success === false && evt.error) io.error = String(evt.error)
      if (evt.result_ref) io.ioRef = String(evt.result_ref)
      if (Array.isArray(evt.used_titles)) io.usedTitles = evt.used_titles.map(String)
      _applyIo(evt.tool_call_id, io)
    }
    // WHAT A CALL PRODUCED, ON THE ROW FOR THAT CALL. A result names its call (`tool_call_id`), so the
    // image a parallel generation returned lands under the step it served the moment it exists, instead of
    // every image appearing together at the end (prod conv 1588). Not consumed: the host still handles it.
    if (evt && evt.type === 'tool_result' && evt.tool_call_id && Array.isArray(evt.media_artifacts)) {
      const row = steps.value.find((x) => x.toolCallId && String(x.toolCallId) === String(evt.tool_call_id))
      if (row) {
        const media = evt.media_artifacts
          .map((a) => ({ url: a && (a.url || a.abs_url || a.file_url), type: (a && a.type) || 'image',
                         attachment_id: a && a.attachment_id }))     // its id: the card shows the thumbnail
          .filter((a) => a.url)
        if (media.length) row.media = [...(row.media || []), ...media]
      }
    }
    // WHAT A FILE EDIT DID (ADM-1478): the server's diff of each file the call changed (`diff`, the protocol's
    // FileDiff list), on the row of that call, for the chat to draw it (side by side when wide). Person-only, like the
    // rest of this frame; one that arrives before its row opens lands on it when it does. Not consumed: the host still
    // handles it.
    if (evt && evt.type === 'tool_result' && evt.tool_call_id && Array.isArray(evt.diff) && evt.diff.length) {
      const diff = fileDiffs(evt.diff)
      if (diff.length) _applyIo(evt.tool_call_id, { diff })
    }
    // A CALL THAT WAS NOT RUN (`tool_blocked`) STAYS A STEP, WITH WHY (ADM-1290), like Claude Code's rejected tool
    // row. Plan mode refusing a change is the mode doing its job; a call the person did not approve says so; a rule
    // says it blocked it. None marks the run as having failures. The row of that call takes the note; a call the
    // person turned down on its card never opened one (it was not about to run), so one is added, with its short
    // name and, on a Work turn, its IN. Phase 8 live, 2026-11-19: a cancelled `rm -rf` had no row at all.
    if (evt && evt.type === 'tool_blocked') {
      const note = blockedNote(evt)
      const callId = evt.tool_call_id ? String(evt.tool_call_id) : ''
      const open = (callId && steps.value.find((x) => x.toolCallId && String(x.toolCallId) === callId))
        || [...steps.value].reverse().find((x) => x.status === 'running' && !x.isPhase && evt.tool && x.tool === evt.tool)
      if (open) {
        open.status = 'held'
        open.reason = note
      } else {
        _closeOpenPhases()
        const row = {
          stepId: `held_${steps.value.length}_${_now()}`, toolCallId: callId, phase: 'held', tool: evt.tool || '',
          argsPreview: '', label: note, status: 'held', summary: '', durationMs: null, reason: '', nextAction: '',
          coalescedCount: 0, startedAt: _now(),
        }
        // The Work rail's row: its short name, its IN (the line under the name) and the note under that. The card of
        // a Chat or Plan turn reads the note as the row's label, so it is not repeated as its reason there.
        if (mode.value === 'work') {
          row.reason = note
          if (evt.title) row.title = String(evt.title)
          if (evt.tool_input !== undefined) row.input = evt.tool_input
        }
        steps.value.push(row)
      }
      return false
    }
    if (!isRichEvent(evt)) return false
    switch (evt.type) {
      case 'agent_status': {
        // Don't overwrite the final state with a late status tick.
        if (isComplete.value) return true
        const phase = evt.phase || ''
        const label = evt.label || ''
        // Optional assistance reason code (e.g. AUTHENTICATION_REQUIRED) — carried so the UI can explain
        // WHY the runtime paused; it's already reflected in `label`, this is the machine-readable form.
        const reason = evt.reason || ''
        currentStatus.value = { phase, label, reason }
        if (!label) return true
        // Reflect the phase as an accumulating ROW so the timeline reads as a clean sequence
        // (Thinking → Searching the knowledge base → Generating response) instead of one replacing
        // status line. If the current running row already covers this phase (a phase row OR the tool
        // step the normalizer emits for it), just relabel — never duplicate.
        const last = steps.value[steps.value.length - 1]
        if (last && last.status === 'running' && last.phase === phase) {
          if (last.isPhase) { last.label = label; if (reason) last.reason = reason }
          _closeOpenPhases(last)
          return true
        }
        _closeOpenPhases()
        const row = _phaseRow(phase, label)
        if (reason) row.reason = reason
        if (evt.plan_step_id) row.planStepId = evt.plan_step_id
        steps.value.push(row)
        return true
      }

      case 'agent_step_started': {
        const existing = _find(evt.step_id)
        if (existing) {
          // Re-entrant safety: a duplicate start just refreshes the live step.
          existing.label = evt.label || existing.label
          existing.status = 'running'
          if (evt.coalesced_count) existing.coalescedCount = evt.coalesced_count
          if (evt.tool) existing.tool = evt.tool
          if (evt.args_preview) existing.argsPreview = evt.args_preview
          return true
        }
        // If the live phase row already represents this phase (the normalizer emits agent_status for
        // the same phase as the tool), UPGRADE it into the concrete tool step rather than adding a
        // duplicate row — keeps the timeline one clean sequence.
        const lastRow = steps.value[steps.value.length - 1]
        if (lastRow && lastRow.isPhase && lastRow.status === 'running' && lastRow.phase === (evt.phase || '')) {
          // This row is about to STOP being a phase row (it becomes the concrete tool step), so any
          // other phase still open has nothing left to close it later.
          _closeOpenPhases(lastRow)
          lastRow.stepId = evt.step_id
          if (evt.plan_step_id) lastRow.planStepId = evt.plan_step_id
          lastRow.toolCallId = evt.tool_call_id || ''
          lastRow.tool = evt.tool || ''
          lastRow.argsPreview = evt.args_preview || ''
          lastRow.label = evt.label || lastRow.label
          lastRow.isPhase = false
          if (evt.coalesced_count) lastRow.coalescedCount = evt.coalesced_count
          _takePendingIo(lastRow)
        } else {
          _closeOpenPhases()
          steps.value.push({
            stepId: evt.step_id,
            // The PLAN step this activity belongs to, stamped by the chat store from the live
            // snapshot. Empty on a turn with no plan, which is most of them.
            planStepId: evt.plan_step_id || '',
            toolCallId: evt.tool_call_id || '',
            phase: evt.phase || '',
            // Builder tier only — the backend omits these on the user/public tiers, so they
            // are simply absent there (we never reconstruct them on the frontend).
            tool: evt.tool || '',
            argsPreview: evt.args_preview || '',
            label: evt.label || 'Working',
            status: 'running',
            summary: '',
            durationMs: null,
            reason: '',
            nextAction: '',
            coalescedCount: evt.coalesced_count || 0,
          })
          _takePendingIo(steps.value[steps.value.length - 1])
        }
        return true
      }

      case 'agent_step_completed': {
        const s = _find(evt.step_id)
        // A call plan mode refused stays "Not run" whatever its closing frame says.
        if (s && s.status === 'held') return true
        if (s) {
          s.status = !evt.status || evt.status === 'ok' ? 'ok' : evt.status
          if (evt.label) s.label = evt.label
          if (evt.summary) s.summary = evt.summary
          // Prefer the backend duration; otherwise fall back to client-side elapsed so EVERY row
          // (incl. KB searches, whose tool_result omits duration_ms) shows a time.
          if (evt.duration_ms != null) s.durationMs = evt.duration_ms
          else if (s.durationMs == null && s.startedAt) s.durationMs = Math.max(0, _now() - s.startedAt)
        }
        return true
      }

      case 'agent_step_failed': {
        const s = _find(evt.step_id)
        if (s && s.status === 'held') return true
        if (s) {
          s.status = 'failed'
          if (evt.label) s.label = evt.label
          s.reason = evt.reason || ''
          s.nextAction = evt.next_action || ''
        } else {
          // A failure for a step we never saw start — record it so nothing is lost.
          steps.value.push({
            stepId: evt.step_id || `failed_${steps.value.length}`,
            toolCallId: evt.tool_call_id || '',
            phase: 'failed',
            tool: '',
            label: evt.label || 'Step failed',
            status: 'failed',
            summary: '',
            durationMs: null,
            reason: evt.reason || '',
            nextAction: evt.next_action || '',
            coalescedCount: 0,
          })
        }
        return true
      }

      case 'source_citation': {
        const src = { kind: evt.kind || '', name: evt.name || '', ref: evt.ref || '' }
        if (!src.name && !src.kind) return true
        const key = sourceKey(src)
        if (!sources.value.some((x) => sourceKey(x) === key)) sources.value.push(src)
        return true
      }

      case 'agent_turn_summary': {
        const status = evt.final_status || 'completed'
        const reason = evt.stop_reason || ''
        summary.value = {
          finalStatus: status,
          stopReason: reason,
          label: finalStatusLabel(status, reason),
          toolsUsedCount: evt.tools_used_count != null ? evt.tools_used_count : null,
          sourcesUsedCount: evt.sources_used_count != null ? evt.sources_used_count : null,
          hadApproval: evt.had_approval != null ? evt.had_approval : null,
          durationMs: evt.duration_ms != null ? evt.duration_ms : null,
        }
        // Close any still-running rows (the final phase row, e.g. "Generating response") so they
        // settle to ✓ with a duration instead of spinning forever.
        for (const s of steps.value) if (s.status === 'running') _closeRow(s, 'ok')
        isComplete.value = true
        currentStatus.value = null
        return true
      }

      default:
        return false
    }
  }

  // Close the live status line when the turn ends without a summary (e.g. the answer
  // finished before a turn summary arrived). Marks complete so the spinner stops.
  function finalize() {
    for (const s of steps.value) if (s.status === 'running') _closeRow(s, 'ok')
    isComplete.value = true
    currentStatus.value = null
  }

  // The turn ended ABNORMALLY (socket dropped, network error, user cancelled) — the backend never
  // sent a terminal event. Stop every spinner: any still-running step becomes 'interrupted', the live
  // status line clears, and a minimal interrupted summary is set so the UI never spins forever. The
  // component maps the wording per tier (public stays customer-safe). Idempotent.
  function interrupt(note = '') {
    for (const s of steps.value) {
      if (s.status === 'running') {
        s.status = 'interrupted'
        if (s.durationMs == null && s.startedAt) s.durationMs = Math.max(0, _now() - s.startedAt)
        if (note && !s.reason) s.reason = note
      }
    }
    currentStatus.value = null
    isComplete.value = true
    interrupted.value = true
    if (!summary.value || summary.value.finalStatus === 'completed') {
      summary.value = {
        finalStatus: 'interrupted',
        stopReason: '',
        label: finalStatusLabel('interrupted'),
        toolsUsedCount: null,
        sourcesUsedCount: null,
        hadApproval: null,
        durationMs: null,
      }
    }
  }

  // The SERVER ended the turn with an error frame (a provider refused the call, a key hit its limit). That is
  // a terminal event, not a dropped socket, so it must not read "Interrupted — connection lost": prod conv
  // 1661 showed exactly that over an OpenRouter key-limit refusal the backend had reported precisely.
  function fail() {
    // No note on the step: the answer bubble already carries the error, and copying it onto the last row
    // printed the same paragraph twice (prod conv 1662).
    interrupt('')
    interrupted.value = false
    if (summary.value && summary.value.finalStatus === 'interrupted') {
      summary.value = { ...summary.value, finalStatus: 'failed', label: finalStatusLabel('failed') }
    }
  }

  // The VIEW stopped following a turn that never reported a terminal event — the user switched
  // conversation, or closed the chat, while the agent kept working. Not `interrupt()`: nothing was
  // interrupted, and telling someone their run died when it is still going is worse than saying
  // nothing. Spinners stop (this client will receive no more frames for them) but the outcome is
  // recorded as unknown-and-ongoing rather than as success.
  //
  // MEASURED, conversation 1432: the panel said "Done · 12 steps" on a run that was mid-flight, then
  // later "Completed with issues · 14 steps" once it really ended. The first of those was never true.
  function detach() {
    for (const s of steps.value) {
      if (s.status === 'running') {
        s.status = 'interrupted'
        if (s.durationMs == null && s.startedAt) s.durationMs = Math.max(0, _now() - s.startedAt)
      }
    }
    currentStatus.value = null
    isComplete.value = true
    if (!summary.value || summary.value.finalStatus === 'completed') {
      summary.value = {
        finalStatus: 'detached',
        stopReason: '',
        label: finalStatusLabel('detached'),
        toolsUsedCount: null,
        sourcesUsedCount: null,
        hadApproval: null,
        durationMs: null,
      }
    }
  }

  // A message the person sent WHILE this run was working, taken in by the run (`steering_applied`). It is
  // placed in the step list at the point the run took it in — the work before it above, the work and the
  // answer after it below — so it never jumps, and it is saved with the run's timeline for a reload.
  // ``key``: the saved message's id. The same frame can arrive twice (live and in the run's replay, or on two
  // channels); a message is one line in the run, never two (release check C-07 / F17, 2026-11-23).
  function addSteer(text, key = null) {
    const t = String(text || '').trim()
    if (!t) return
    if (key != null && steps.value.some((s) => s.isSteer && s.steerKey === String(key))) return
    steps.value.push({
      steerKey: key != null ? String(key) : undefined,
      stepId: `steer_${steps.value.length}_${_now()}`,
      toolCallId: '', phase: 'steer', tool: '', argsPreview: '',
      label: t, status: 'ok', summary: '', durationMs: null, reason: '', nextAction: '',
      coalescedCount: 0, isSteer: true, startedAt: _now(),
    })
  }

  // The earlier conversation was summarized to stay within the model's context window (`run_compacted`, Claude
  // Code's "conversation compacted"). A row at the point it happened, saved with the run's timeline like a steer, so
  // the person can see that what came before was condensed and how much room it made.
  function addCompaction(frame) {
    steps.value.push(compactionStep(frame, `compact_${steps.value.length}_${_now()}`, _now()))
  }

  // WORK MODE: what the model wrote in a round, as its own row between the rows of its tool calls, in the order it
  // happened (Claude Code's narration). The first chunk of each model round (`replace`) opens a new row; the rest of
  // the round is added to it. A status phase in between ("Generating response") does not end it: phases are not rows
  // on the rail. Nor does a thought of the SAME round: a model that streams its reasoning and its text interleaved
  // (the server closes the thought at each text chunk and opens another at the next reasoning chunk) had every chunk
  // after a thought open a row of its own, so the answer read "I / 'll / inspect…" and "ident / ify" (Let's Code live
  // check 2026-12-08). Only a new round (`replace`) or a tool call ends the row. A Chat or Plan turn keeps none (its
  // card shows the answer once, under it).
  function addText(text, replace = false) {
    if (mode.value !== 'work') return
    const t = String(text || '')
    if (!t) return
    let open = null
    if (!replace) {
      for (let i = steps.value.length - 1; i >= 0; i--) {
        const s = steps.value[i]
        if (s.isText) { open = s; break }
        if (!s.isPhase) break
      }
    }
    if (open) { open.text += t; return }
    steps.value.push({
      stepId: `text_${steps.value.length}_${_now()}`, toolCallId: '', phase: 'text', tool: '', argsPreview: '',
      label: '', status: 'ok', summary: '', durationMs: null, reason: '', nextAction: '', coalescedCount: 0,
      isText: true, text: t, startedAt: _now(),
    })
  }

  // A plain, deep-copied snapshot for pinning the finished timeline onto a chat message
  // (so it persists after the live refs are reset for the next turn).
  function snapshot() {
    const work = mode.value === 'work'
    return {
      statusLabel: '',
      // A Work turn's snapshot says so (the rail reads its rows), and a long IN or OUT the server holds under the row's
      // ref is kept as that ref (`compactIo`): loaded whole again on expand, never cut.
      ...(work ? { mode: 'work' } : {}),
      steps: steps.value.map((s) => (work ? compactIo({ ...s }) : { ...s })),
      sources: sources.value.map((s) => ({ ...s })),
      summary: summary.value ? { ...summary.value } : null,
      isComplete: true,
      interrupted: interrupted.value,
    }
  }

  // True if anything worth rendering has been received this turn.
  function hasActivity() {
    return steps.value.length > 0 || sources.value.length > 0 || !!currentStatus.value || !!summary.value
      || !!tokens.value
  }

  // Model reasoning items [{ label, text }] folded from the timeline's steps — the ChatGPT-style
  // "Thinking" panel (AgentActivityTimeline consumes this via its `reasoning` prop).
  const reasoning = computed(() => reasoningItems(steps.value))

  return {
    currentStatus,
    steps,
    activeStep,
    sources,
    summary,
    isComplete,
    interrupted,
    fail,
    tokens,
    reasoning,
    mode,
    startedAt,
    ingest,
    addSteer,
    addCompaction,
    addText,
    reset,
    finalize,
    interrupt,
    detach,
    snapshot,
    hasActivity,
    isRichEvent,
  }
}

// ── Pure view helpers (shared by hosts + the done-snapshot render; no reactive state) ───────────
// Strip any literal <think>…</think> tags the backend wraps native reasoning in.
export function stripThinkTags(s) {
  return String(s || '').replace(/<\/?think>/gi, '').trim()
}

// One entry per reasoning fragment carried on a timeline step — the phrase label + streamed text.
// Works on both the live `steps` and a pinned `timeline.steps` snapshot. Deduplicates identical items.
export function reasoningItems(steps) {
  if (!Array.isArray(steps)) return []
  const out = [], seen = new Set()
  for (const s of steps) {
    const text = stripThinkTags(s.reasoningText)
    if (!text) continue
    const label = s.phase === 'reasoning' ? stripThinkTags(s.label) : ''
    const key = `${label}|${text}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ label: label || 'Thinking', text })
  }
  return out
}

// Elapsed seconds for a finished step (or null while running / unknown).
export function stepSeconds(s) {
  if (!s) return null
  if (s.durationMs != null) return Math.max(0, s.durationMs / 1000)
  if (s.endTs && s.startTs) return Math.max(0, (s.endTs - s.startTs) / 1000)
  return null
}

export default useAgentTimeline
