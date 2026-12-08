// ADM-1434: the line under a SEND_MESSAGE row in the Let's Code chat, as Claude Code's SendMessage row: the subagent the
// call reached (its result's `task_id`), followed live from the chat's background tasks until it finishes. A lazy chunk
// of its own (the chat panel loads it): `lcChatAdapter.js` is in the page's first load.
const SEND_MESSAGE = 'SEND_MESSAGE'

/** The background task a finished SEND_MESSAGE call reached (its result's `task_id`), or ''. */
export function sentMessageTaskId(step) {
  if (!step || String(step.tool || step.title || '') !== SEND_MESSAGE) return ''
  const raw = step.output != null && step.output !== '' ? step.output : step.outputHead
  const pick = (r) => (r && typeof r === 'object' && r.to_kind === 'subagent' && r.task_id ? String(r.task_id) : '')
  if (raw && typeof raw === 'object') return pick(raw)
  const text = String(raw || '').trim()
  if (!text) return ''
  for (const candidate of [text, text.split(/\r?\n/, 1)[0]]) {
    try { return pick(JSON.parse(candidate)) } catch { /* not whole JSON */ }
  }
  // A long result kept as its start only: its leading fields are still there.
  const m = /"to_kind"\s*:\s*"subagent"[\s\S]*?"task_id"\s*:\s*"([^"]+)"/.exec(text)
  return m ? m[1] : ''
}

/**
 * The line under a SEND_MESSAGE row, following the subagent's background task live, in Claude Code's words: "Working
 * in the background: Reading app.py · type /tasks to see its transcript", then "Finished · type /tasks to see its
 * transcript" (or Failed, Stopped). /tasks opens the chat's background tasks; a subagent's opens its own chat.
 */
export function followText(task) {
  if (!task) return ''
  const hint = ' · type /tasks to see its transcript'
  if (task.state === 'running') {
    if (task.status === 'needs_approval') return `Waiting for your approval in its chat${hint}`
    const doing = String(task.activity || '').trim()
    return `Working in the background${doing ? `: ${doing}` : ''}${hint}`
  }
  if (task.state === 'stopped' || task.status === 'cancelled') return `Stopped${hint}`
  const failed = ['failed', 'timed_out', 'lost', 'sandbox_stopped'].includes(String(task.status || ''))
  return `${failed ? 'Failed' : 'Finished'}${hint}`
}

/** `followLine(step)` for the chat adapter over the chat's background tasks: the line under that call, or ''. */
export function followLines(tasks) {
  const byId = {}
  for (const t of tasks || []) if (t && t.id != null) byId[String(t.id)] = t
  return (step) => {
    const id = sentMessageTaskId(step)
    return id ? followText(byId[id]) : ''
  }
}
