// A Work turn's timeline (ADM-1302), the pure half: the rail's rows from the turn's timeline steps, and how a tool
// row reads (its one-line description, its IN and OUT as text, a file edit's diff). WorkTimeline.vue draws them.
//
// The steps are useAgentTimeline's (live, or the snapshot saved on the message): the same list the card reads, with
// a Work turn's additions — narration rows (`isText`), each call's tool name, IN, OUT and the ref they were recorded
// under (`ioRef`). Nothing here decides what the agent does; it only orders and words what already happened.

//: A row's IN or OUT longer than this is not kept in the saved timeline: the row keeps its `ioRef` and the length,
//: and the rail loads the whole text again on expand (`GET /conversations/<id>/tool-result/`). Nothing is cut.
export const INLINE_IO_CHARS = 4000

//: The `Agent` tool: a subagent. Its row shows the agent type and the tools it used, nested under it.
const SUBAGENT_TOOLS = new Set(['AGENT', 'Agent'])

// The argument that says what a call did, in the order a person looks for it (the same order the Coding Agent's own
// status line uses, `graph_adapter._STEP_ARGS`, then the common ones of other tools).
const DESCRIBE_KEYS = ['command', 'path', 'file_path', 'target', 'pattern', 'query', 'url', 'name', 'label', 'subdir',
  'handle', 'description', 'prompt']

// Base64 is never shown as text (the no-base64 rule): data URIs and long runs read `<base64>`, as the backend writes
// them (`audit_redaction.strip_base64_payloads`). Applied to everything the rail prints.
const DATA_URI = /data:[^;,\s]{0,120};base64,[A-Za-z0-9+/=]+/gi
const BASE64_RUN = /(?<![A-Za-z0-9+/=])[A-Za-z0-9+/]{200,}={0,2}(?![A-Za-z0-9+/=])/g
export function stripBase64(text) {
  const s = String(text == null ? '' : text)
  if (s.length < 64) return s
  return s.replace(DATA_URI, '<base64>').replace(BASE64_RUN, '<base64>')
}

export function isSubagent(row) {
  return !!row && SUBAGENT_TOOLS.has(String(row.tool || ''))
}

// What a subagent (`Agent`) call came back with, as a person reads it: the subagent's own answer (`response`), or why
// it paused or failed, or that it works in the background; never the tool's JSON for the model (Let's Code live check
// 2026-12-08: the row showed `{"delegation_id": ..., "response": ...}`). The result is the backend's
// `agent_tool` payload (`delegation_tools._delegate_one`, `background_agents.launch`). A saved long result keeps only
// its head (`outputHead`, cut JSON): its `response` is read as far as it was kept. Anything else reads as ioText does.
const SUBAGENT_TEXT_KEYS = ['paused', 'response', 'error']
function jsonStringAt(text, key) {
  const m = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`).exec(text)
  if (!m) return ''
  // The head may end inside an escape (`\` or `\u00`): what was kept up to it.
  const kept = m[1].replace(/\\u[0-9a-fA-F]{0,3}$|\\$/, '').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
  try { return JSON.parse(`"${kept}"`) } catch { return m[1] }
}
// A JSON result as an object (`{ o }`), or, when it is not one (a saved long result keeps only its head, cut JSON),
// the first of `keys` that was kept, or the value as ioText reads it (`{ text }`). `{}` for nothing.
function resultObject(value, keys) {
  if (value == null) return {}
  if (typeof value !== 'string') {
    return (typeof value === 'object' && !Array.isArray(value)) ? { o: value } : { text: ioText(value) }
  }
  const t = value.trim()
  if (!t) return {}
  if (!t.startsWith('{')) return { text: ioText(value) }
  try {
    const o = JSON.parse(t)
    return (o && typeof o === 'object' && !Array.isArray(o)) ? { o } : { text: ioText(value) }
  } catch {
    for (const key of keys) {
      const kept = jsonStringAt(t, key)
      if (kept.trim()) return { text: stripBase64(kept.trim()) }
    }
    return { text: ioText(value) }
  }
}

export function subagentResult(value) {
  const { o, text } = resultObject(value, SUBAGENT_TEXT_KEYS)
  if (!o) return text || ''
  for (const key of SUBAGENT_TEXT_KEYS) {
    if (typeof o[key] === 'string' && o[key].trim()) return stripBase64(o[key].trim())
  }
  if (o.status === 'running') return 'Working in the background.'
  return ioText(value)
}

// What a SEND_MESSAGE call (a message to a subagent, or a subagent's to the agent that launched it) came back with, as
// a person reads it: who it went to, whether it was queued, resumed or delivered, and the replies so far; never the
// tool's JSON for the model (`ok, task_id, agent_id, message_id, to{}, ...`, Let's Code live check 2026-12-09). The
// result is the backend's `lets_code_ext.messaging.send` payload. A refusal reads as its `error`.
const MESSAGE_TEXT_KEYS = ['error', 'message', 'note']
export function sentMessageResult(value) {
  const { o, text } = resultObject(value, MESSAGE_TEXT_KEYS)
  if (!o) return text || ''
  if (o.ok === false) return stripBase64(String(o.error || 'The message was not sent.'))
  const to = (o.to && typeof o.to === 'object') ? o.to : {}
  const parent = to.kind === 'parent'
  const who = parent ? 'the agent that launched this one' : (String(to.name || '').trim() || 'the subagent')
  let how = ''
  if (o.delivery === 'resumed') how = 'It had finished, so it was resumed in the background with this message.'
  else if (parent) how = 'Delivered: it is told at its next step.'
  else if (o.state === 'queued') how = 'Queued: it takes this in at its next step.'
  else if (o.state === 'delivered') how = 'Delivered.'
  else if (String(o.state || '').trim()) how = `State: ${o.state}.`
  const lines = [`Sent to ${who}.`]
  if (how) lines.push(how)
  const replies = Array.isArray(o.replies_so_far)
    ? o.replies_so_far.filter((r) => r && typeof r.text === 'string' && r.text.trim()) : []
  if (replies.length) {
    lines.push('', replies.length === 1 ? 'Its reply:' : `Its replies (${replies.length}):`)
    for (const r of replies) lines.push(r.text.trim())
  }
  return stripBase64(lines.join('\n'))
}

// IN or OUT as the text the rail prints: a string as it is (JSON pretty-printed, so a structured result reads line by
// line), anything else as indented JSON. Never cut.
export function ioText(value) {
  if (value == null) return ''
  if (typeof value === 'string') {
    const t = value.trim()
    if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) {
      try { return stripBase64(JSON.stringify(JSON.parse(t), null, 2)) } catch { /* not JSON: as it is */ }
    }
    return stripBase64(value)
  }
  try { return stripBase64(JSON.stringify(value, null, 2)) } catch { return stripBase64(String(value)) }
}

// A workspace tool's result is written for the MODEL (backend `agent/services/sandbox/result_shape.py`): line 1 is a
// JSON object of small fields (ok, exit_code, handles, ids), then each payload as plain text under a `--- name ---`
// line. The person sees what the tool produced, as Claude Code shows it: the payload text, led by the error and the
// exit code only when the call failed. Any other result reads as ioText does. Never cut.
const PAYLOAD_KEYS = ['content', 'stdout', 'output', 'diff', 'report', 'matches', 'files', 'paths', 'entries', 'logs']
function sectionKey(line) {
  const t = String(line || '')
  if (!t.startsWith('--- ') || !t.endsWith(' ---')) return null
  const key = t.slice(4, -4)
  return PAYLOAD_KEYS.includes(key) ? key : null
}
export function outputText(value) {
  if (typeof value !== 'string') return ioText(value)
  const text = value.replace(/^\s+/, '')
  const nl = text.indexOf('\n')
  const first = nl < 0 ? text : text.slice(0, nl)
  let head = null
  try { head = JSON.parse(first) } catch { return ioText(value) }
  if (!head || typeof head !== 'object' || Array.isArray(head)) return ioText(value)
  const lines = nl < 0 ? [] : text.slice(nl + 1).split('\n')
  if (lines.length && sectionKey(lines[0]) == null) return ioText(value)      // a JSON line then prose: not the shape
  // Each payload, in the order the backend writes them: a line reading `--- name ---` opens a section only for a
  // payload that comes after the current one, so printed output that looks like a marker stays output.
  const parts = []
  let cur = null
  for (const line of lines) {
    const key = sectionKey(line)
    if (key && (!cur || PAYLOAD_KEYS.indexOf(key) > PAYLOAD_KEYS.indexOf(cur.key))) {
      cur = { key, lines: [] }
      parts.push(cur)
    } else if (cur) {
      cur.lines.push(line)
    }
  }
  const exit = head.exit_code
  const failed = head.ok === false || (exit != null && Number(exit) !== 0)
  const lead = []
  if (failed && head.error) lead.push(String(head.error))
  if (failed && exit != null && Number(exit) !== 0) lead.push(`Exit code ${exit}`)
  const body = parts.length === 1 ? parts[0].lines.join('\n')
    : parts.map((p) => `${p.key}:\n${p.lines.join('\n')}`).join('\n\n')
  // Nothing produced: a command that printed nothing says so; any other call keeps its small fields as they were.
  if (!body.trim() && !lead.length) return (exit != null && !failed) ? '(No output)' : ioText(first)
  return stripBase64([...lead, body].filter((x) => String(x).trim()).join('\n'))
}

// The text a chat-ui tool card reads (Let's Code, ADM-1568): a result in the shape above stays whole (base64 still
// stripped), because the card reads its summary from the header (`count`, `total_lines`, `exit_code`) and shows each
// section itself; outputText drops that header, and the card then said "No matches" for a search that found 20 files
// (live, 2026-12-16). Any other value reads as outputText makes it.
export function cardText(value) {
  if (typeof value !== 'string') return outputText(value)
  const text = value.replace(/^\s+/, '')
  const nl = text.indexOf('\n')
  let head = null
  try { head = JSON.parse(nl < 0 ? text : text.slice(0, nl)) } catch { return outputText(value) }
  if (!head || typeof head !== 'object' || Array.isArray(head)) return outputText(value)
  // Only the header-and-sections shape: a lone JSON line (no section) reads as outputText makes it, as before.
  if (nl < 0 || !/^--- [A-Za-z0-9_ ]+ ---$/m.test(text.slice(nl + 1))) return outputText(value)
  return stripBase64(text)
}

function inputObject(row) {
  const v = row && row.input
  if (v && typeof v === 'object' && !Array.isArray(v)) return v
  if (typeof v === 'string') {
    try { const o = JSON.parse(v); if (o && typeof o === 'object') return o } catch { /* plain text */ }
  }
  return null
}

function oneLine(text) {
  return stripBase64(String(text || '')).replace(/\s+/g, ' ').trim()
}

// The one line under a tool's name: what it did (the command, the file, the query). A subagent's is its agent type
// and its task. Falls back to the step's own words.
export function toolDescription(row) {
  if (!row) return ''
  const args = inputObject(row)
  if (isSubagent(row) && args) {
    const kind = String(args.subagent_type || '').trim()
    const task = oneLine(args.description || args.prompt || '')
    return [kind, task].filter(Boolean).join(': ')
  }
  if (args) {
    for (const k of DESCRIBE_KEYS) {
      const v = args[k]
      if (v != null && typeof v !== 'object' && String(v).trim()) return oneLine(v)
    }
  }
  return oneLine(row.label || '')
}

// The name in bold: a SHORT name like Claude Code's ("Read", "Edit", "Bash"), never the platform's raw tool name
// (owner, 2026-11-18). The server declares it beside each tool's label (`streaming/labels.display_name`) and sends it
// on the call's frames as `title`; a tool with no short name gets one from its declared label. A row without one
// (its frames never reached this page) reads "Tool".
export function toolName(row) {
  return String((row && row.title) || 'Tool')
}

// The rows a subagent's result names as the tools it used (`delegation_tools._delegate_one`: `tools_used`), nested
// under its row. Empty while it runs and when the result does not say.
export function subagentChildren(row) {
  if (!isSubagent(row) || row.output == null) return []
  let out = row.output
  if (typeof out === 'string') {
    try { out = JSON.parse(out) } catch { return [] }
  }
  const used = out && Array.isArray(out.tools_used) ? out.tools_used : []
  // Named by the short names the server sent with the result (`used_titles`), never the raw tool names.
  const titles = Array.isArray(row.usedTitles) ? row.usedTitles : []
  return used.map((t, i) => ({
    key: `${row.stepId}_c${i}`, name: String(titles[i] || 'Tool'),
    failed: !!(t && typeof t === 'object' && t.ok === false),
  }))
}

// A file edit's diff, from the call's own input: CODE_PATCH_FILE's find/replace edits, CODE_APPLY_PATCH's patch.
// `[{ sign: '+' | '-' | ' ' | '@', text }]`, or [] when the call carries no edit (a write's whole file is its IN).
export function diffLines(row) {
  const args = inputObject(row)
  if (!args) return []
  const tool = String(row.tool || '')
  if (tool === 'CODE_APPLY_PATCH' && typeof args.patch === 'string') {
    return args.patch.split('\n').map((ln) => {
      const c = ln.charAt(0)
      if (ln.startsWith('+++') || ln.startsWith('---')) return { sign: '@', text: ln }
      if (c === '+' || c === '-') return { sign: c, text: ln.slice(1) }
      if (c === '@') return { sign: '@', text: ln }
      return { sign: ' ', text: ln.startsWith(' ') ? ln.slice(1) : ln }
    })
  }
  if (tool === 'CODE_PATCH_FILE') {
    let edits = args.edits
    if (typeof edits === 'string') { try { edits = JSON.parse(edits) } catch { edits = null } }
    if (edits && !Array.isArray(edits) && typeof edits === 'object') edits = [edits]
    if (!edits && 'find' in args) edits = [{ find: args.find, replace: args.replace }]
    if (!Array.isArray(edits)) return []
    const lines = []
    edits.forEach((e, i) => {
      if (!e || typeof e !== 'object') return
      if (edits.length > 1) lines.push({ sign: '@', text: `Edit ${i + 1}` })
      for (const t of String(e.find ?? '').split('\n')) lines.push({ sign: '-', text: t })
      for (const t of String(e.replace ?? '').split('\n')) lines.push({ sign: '+', text: t })
    })
    return lines
  }
  return []
}

// Where a row's dot sits: running (animated), done (green), failed (red), waiting for the person (amber), not run
// (grey). Interrupted reads as not run: the step never finished.
export function dotState(row) {
  const s = String((row && row.status) || '')
  if (s === 'running') return 'running'
  if (s === 'failed') return 'failed'
  if (s === 'waiting') return 'waiting'
  if (s === 'held' || s === 'interrupted') return 'notrun'
  return 'done'
}

function seconds(ms) {
  const s = Math.max(0, Number(ms) || 0) / 1000
  return s < 10 ? `${s.toFixed(1)}s` : `${Math.round(s)}s`
}

// "Thought for 4s", or "Thinking" while it runs.
export function thoughtLabel(row) {
  if (row && row.status === 'running') return 'Thinking'
  return row && row.durationMs != null ? `Thought for ${seconds(row.durationMs)}` : 'Thought'
}

// The rail's rows, in the order they happened.
//  - status phases ("Getting ready", "Generating response") are not rows: they feed the live status line;
//  - a thought, a narration, a steer, a compaction, a plan, a tool or a subagent is one row each;
//  - once the turn has ended with an answer, the answer is the last row, in place of the round's text it is (the
//    saved answer is the authoritative text: cleaned, with its media). While the turn runs, its text is narration.
export function workRows(steps, { finished = false, hasAnswer = false } = {}) {
  const rows = []
  for (const s of Array.isArray(steps) ? steps : []) {
    if (!s) continue
    if (s.isText) {
      if (String(s.text || '').trim()) rows.push({ kind: 'text', key: s.stepId, step: s })
    } else if (s.phase === 'reasoning') {
      if (String(s.reasoningText || '').trim() || s.status === 'running' || s.hiddenThought) {
        rows.push({ kind: 'thought', key: s.stepId, step: s })
      }
    } else if (s.isSteer) {
      rows.push({ kind: 'steer', key: s.stepId, step: s })
    } else if (s.isCompaction) {
      rows.push({ kind: 'compaction', key: s.stepId, step: s })
    } else if (s.isPlan || s.isPhase) {
      // A plan is reviewed on its card and followed on the task list (PLAN_REVIEW_LIKE_CLAUDE_PLAN.md); the plan row
      // a Work turn saved before 2026-11-19 is not drawn.
      continue
    } else {
      rows.push({ kind: isSubagent(s) ? 'subagent' : 'tool', key: s.stepId, step: s })
    }
  }
  if (finished && hasAnswer) {
    let last = -1
    for (let i = rows.length - 1; i >= 0; i--) {
      const k = rows[i].kind
      if (k === 'text') { last = i; break }
      if (k === 'tool' || k === 'subagent' || k === 'steer') break
    }
    if (last >= 0) rows.splice(last, 1)
    rows.push({ kind: 'answer', key: 'answer' })
  }
  return rows
}

// Does a row need its IN or OUT loaded from the server (the saved timeline kept only the ref of a long one)?
export function needsLoad(row) {
  if (!row || !row.ioRef) return false
  return (row.inputChars > 0 && row.input == null) || (row.outputChars > 0 && row.output == null)
}

// A Work snapshot's row: a long IN or OUT that the server holds under the row's ref is not copied into the saved
// timeline (its length is kept, and the rail loads it again on expand). One without a ref is kept whole.
export function compactIo(row) {
  if (!row || !row.ioRef) return row
  const out = { ...row }
  const inText = row.input == null ? '' : (typeof row.input === 'string' ? row.input : JSON.stringify(row.input))
  const outText = row.output == null ? '' : String(row.output)
  // Its first lines stay as the closed row's preview (Claude Code shows a few faded lines of each); the whole text is
  // loaded by the ref when the row is opened.
  if (inText.length > INLINE_IO_CHARS) { out.inputChars = inText.length; out.inputHead = headOf(ioText(row.input)); delete out.input }
  if (outText.length > INLINE_IO_CHARS) { out.outputChars = outText.length; out.outputHead = cardHeadOf(row.output); delete out.output }
  return out
}

// A file edit's diff as the server sent it on the call's `tool_result` (ADM-1478): each file's `{ path, added, removed,
// unified }` (the protocol's FileDiff, exactly these keys), anything malformed left out.
export function fileDiffs(value) {
  if (!Array.isArray(value)) return []
  const out = []
  for (const d of value) {
    if (!d || typeof d !== 'object' || typeof d.path !== 'string' || !d.path.trim()) continue
    if (typeof d.unified !== 'string' || !d.unified.trim()) continue
    const added = Number(d.added)
    const removed = Number(d.removed)
    if (!Number.isInteger(added) || !Number.isInteger(removed) || added < 0 || removed < 0) continue
    out.push({ path: d.path, added, removed, unified: d.unified })
  }
  return out
}

// A timeline as the page saves it (`persist_turn_meta`), without the edits' diffs (ADM-1478): the server keeps each
// edit's diffs with the conversation's steps and gives them back by call id (`GET /conversations/<id>/file-diffs/`),
// so the saved timeline never carries them. The timeline itself is left as it is.
export function withoutDiffs(timeline) {
  if (!timeline || !Array.isArray(timeline.steps)) return timeline
  return { ...timeline, steps: timeline.steps.map((s) => {
    if (!s || !('diff' in s)) return s
    const { diff: _drop, ...rest } = s
    return rest
  }) }
}

//: How many lines a closed row's IN and OUT preview shows (Claude Code shows a few lines that fade out).
export const PREVIEW_LINES = 3
// The first lines of a long IN or OUT, kept in the saved timeline for the closed row's preview: one line more than
// the preview shows, so its fade still says there is more.
export function headOf(text) {
  return String(text || '').split('\n').slice(0, PREVIEW_LINES + 1).join('\n').slice(0, 600)
}

// The kept head of a long result: its header line and the first lines of its sections, as written (cardText), so a
// card still reads its counts and the timeline still shows its first lines (outputText makes them readable there).
export function cardHeadOf(value) {
  const text = cardText(value)
  if (text === outputText(value)) return headOf(text)
  return text.split('\n').slice(0, PREVIEW_LINES + 8).join('\n').slice(0, 2000)
}

// Does a closed tool row show its IN/OUT preview? Claude Code shows a Read as its path alone (the file is the OUT) and
// a subagent as its task with what it used nested under it; every other call shows the start of what went in and
// what came back. A question shows only its card: its IN would repeat the card as JSON (Claude Code draws the question
// alone). All of them still open to their whole IN and OUT.
const NO_PREVIEW_TOOLS = new Set(['ASK_USER'])
export function showsPreview(row) {
  return !!row && !isSubagent(row) && toolName(row) !== 'Read' && !NO_PREVIEW_TOOLS.has(String(row.tool || ''))
}

// "12s", "1m 05s": the live status line's elapsed time.
export function elapsedText(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
  if (s < 60) return `${s}s`
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
}
