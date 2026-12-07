// The plan card's answers in plan mode (ADM-1481, backend agent/services/plan_mode.py).
//
// The agent's plan is a message in the chat with its file (`planFile`, the saved answer's `model_info.plan_file`). The
// person answers it with the card's buttons (Approve in the Manual or Autonomous mode, Ask for changes, Cancel) or by
// typing their next message; both reach the same record on the server. What the card shows comes from the plan's own
// record: `planFile.state` after a reload (the server's `with_plan_state`), and the server's `plan_reply` frame live.

//: The message an Approve button sends, in the mode the person chose (the server records the button's decision; these
//: words are what the chat shows and the agent reads).
export const PLAN_APPROVE_MANUAL_TEXT = 'Approve the plan. Ask me before risky changes.'
export const PLAN_APPROVE_AUTONOMOUS_TEXT = 'Approve the plan. Run it on its own.'

//: `plan_reply` decisions and the card state each one records. `other` (a question) and '' (a reply that could not be
//: read) record nothing: the plan still waits.
const STATE_OF_DECISION = {
  approve: (frame) => ({ status: 'approved', tool_mode: frame.tool_mode === 'autonomous' ? 'autonomous'
    : (frame.tool_mode === 'manual' ? 'manual' : null) }),
  change: () => ({ status: 'changes_requested' }),
  cancel: () => ({ status: 'cancelled' }),
  stale: () => ({ status: 'closed' }),
}

function versionOf(message) {
  return String((message && message.planFile && message.planFile.plan_version_id) || '')
}

// The newest message of the chat that gives a plan, or null.
export function newestPlanMessage(messages) {
  for (let i = (messages || []).length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m && m.role === 'assistant' && m.planFile && m.planFile.path) return m
  }
  return null
}

// What a plan card shows: 'waiting' (its buttons), 'sending', 'approved', 'changes_requested', 'cancelled' or 'closed'.
// A plan with no recorded state (it arrived live, or the server could not read it) waits only when it is the newest
// plan of the chat; an older one was replaced. `busy`: a turn runs. An Approve or a change is answered by the server
// early in the turn it starts, so one still "sending" when no turn runs was never recorded: the card is as it was.
export function planCardStatus(message, messages, { busy = false } = {}) {
  const state = message && message.planFile && message.planFile.state
  if (state && state.status === 'sending' && state.decision !== 'cancel' && !busy) {
    return (state.was && state.was.status) || (newestPlanMessage(messages) === message ? 'waiting' : 'closed')
  }
  if (state && state.status) return state.status
  return newestPlanMessage(messages) === message ? 'waiting' : 'closed'
}

// Put the server's `plan_reply` on the card it answers (its `plan_version_id`; a frame without one, from a typed answer,
// answers the newest plan). A decision that records nothing puts back the state the card had before it was sent.
export function applyPlanReply(messages, frame) {
  if (!frame) return null
  const vid = String(frame.plan_version_id || '')
  const target = vid
    ? [...(messages || [])].reverse().find((m) => m && m.role === 'assistant' && versionOf(m) === vid)
    : newestPlanMessage(messages)
  if (!target || !target.planFile) return null
  const make = STATE_OF_DECISION[frame.decision]
  const current = target.planFile.state
  if (make) {
    target.planFile = { ...target.planFile, state: make(frame) }
  } else if (current && current.status === 'sending') {
    target.planFile = { ...target.planFile, state: current.was || null }
  }
  return target
}
