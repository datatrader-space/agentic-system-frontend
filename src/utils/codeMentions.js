// `@` file mentions in the Let's Code chat (ADM-1205 phase E): which picked files the message still mentions when it
// is sent. (The `@word` being typed is found by the chat-ui Composer's own `@` menu.)

// The picked paths the text still mentions as `@path` (a mention the person deleted is not sent), in pick order.
export function mentionedPaths(text, picked) {
  const t = String(text || '')
  return [...new Set(picked || [])].filter((p) => {
    const esc = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(^|\\s)@${esc}(?=$|\\s|[,.;:!?)])`).test(t)
  })
}

// What "Ask the Coding Agent about this" sends from the editor: the selected lines, or the line the cursor is on,
// with the file and the line numbers. Only for a file tab (a diff has no single file). Null when there is no text.
export function codeSelection(model, sel, tab) {
  const s = selectedLines(model, sel, tab)
  return s && String(s.text).trim() ? s : null
}

// The whole lines a selection covers (the cursor's line when nothing is selected), with their text, for a file tab:
// { path, start_line, end_line, text }, or null. The inline edit (Ctrl+K, utils/inlineEdit) takes an empty line too.
export function selectedLines(model, sel, tab) {
  if (!model || !sel || !tab || tab.type !== 'file' || !tab.path) return null
  const start = sel.startLineNumber
  let end = sel.endLineNumber
  if (end > start && sel.endColumn === 1) end -= 1          // a selection ending at a line's start does not take it
  const empty = sel.startLineNumber === sel.endLineNumber && sel.startColumn === sel.endColumn
  const text = empty
    ? model.getLineContent(start)
    : model.getValueInRange({ startLineNumber: start, startColumn: 1, endLineNumber: end, endColumn: model.getLineMaxColumn(end) })
  return { path: tab.path, start_line: start, end_line: end, text }
}

// The text a Monaco range covers in `content` (lines and columns from 1, as Monaco counts them; a "\r\n" file's lines
// are counted without their "\r", as Monaco does), joined with "\n".
export function textInRange(content, r) {
  const lines = String(content ?? '').split(/\r?\n/)
  const s = r.startLineNumber, e = r.endLineNumber
  if (s === e) return (lines[s - 1] ?? '').slice(r.startColumn - 1, r.endColumn - 1)
  const out = [(lines[s - 1] ?? '').slice(r.startColumn - 1)]
  for (let i = s; i < e - 1; i++) out.push(lines[i] ?? '')
  out.push((lines[e - 1] ?? '').slice(0, r.endColumn - 1))
  return out.join('\n')
}

// THE EDITOR CONTEXT OF A CHAT MESSAGE (owner 2026-12-16, replaces "path + selection only"): small metadata on every
// Let's Code message, the same shape AADML Code's protocol package defines (EditorContext v1) and the backend reads
// (agent/services/lets_code_context.py). The active file's path; the selection (path, range, text, whole) when there
// is one, else the cursor (line, column); the open file tabs' paths, which of them have unsaved changes and a buffer
// version per unsaved one. NEVER another tab's text or an unsaved buffer: the server asks this page for an unsaved
// buffer when the agent reads that file (`bufferAnswer`).

// The items a person (Editor settings) or the workspace admin (the editor context policy) can switch off. All on.
export const EDITOR_SHARE_ITEMS = Object.freeze(['active', 'selection', 'cursor', 'open_tabs', 'unsaved'])
export const ALL_SHARED = Object.freeze(Object.fromEntries(EDITOR_SHARE_ITEMS.map((k) => [k, true])))

// What is shared: an item is on only when the person's switch AND the workspace's policy allow it.
export function effectiveShare(person, policy) {
  const out = {}
  for (const k of EDITOR_SHARE_ITEMS) out[k] = (person?.[k] ?? true) !== false && (policy?.[k] ?? true) !== false
  return out
}

const fileTab = (t) => t && t.type === 'file' && t.path
const tabDirty = (t) => t.original !== undefined && t.content !== t.original

// The version of a tab's unsaved text: changes whenever the text changes (FNV-1a over it, with its length and the tab).
export function bufferVersion(tab) {
  const s = String(tab?.content ?? '')
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return `${tab?.id}:${s.length}:${h.toString(16).padStart(8, '0')}`
}

//   tabs: the editor's tabs ({ id, type, path, content, original }); activeId: the file tab worked in last;
//   selections: tab id -> Monaco's last selection in it (with positionLineNumber/positionColumn: the cursor);
//   share: which items go (`effectiveShare`); isDirty: whether a tab has unsaved changes; versions: false leaves the
//   buffer versions out (the chip's live summary, which must not hash every unsaved file on each keystroke).
// Null when no file is open.
export function editorContextOf({ tabs, activeId, selections, share = ALL_SHARED, isDirty = tabDirty, versions = true }) {
  const files = (tabs || []).filter(fileTab)
  if (!files.length) return null
  const on = effectiveShare(share, null)
  const act = files.find((t) => t.id === activeId) || null
  const out = { v: 1, active: null, selection: null, cursor: null, open_tabs: [],
                withheld: EDITOR_SHARE_ITEMS.filter((k) => !on[k]) }
  if (act && on.active) out.active = { path: act.path }
  const sel = act && selections && selections[act.id]
  const empty = !sel || (sel.startLineNumber === sel.endLineNumber && sel.startColumn === sel.endColumn)
  if (act && !empty && on.selection) {
    const text = textInRange(act.content, sel)
    if (text) {
      out.selection = { path: act.path, start_line: sel.startLineNumber, start_column: sel.startColumn,
                        end_line: sel.endLineNumber, end_column: sel.endColumn, text, whole: true }
    }
  }
  if (act && sel && !out.selection && on.cursor) {
    out.cursor = { path: act.path, line: sel.positionLineNumber ?? sel.startLineNumber,
                   column: sel.positionColumn ?? sel.startColumn }
  }
  if (on.open_tabs) {
    out.open_tabs = files.map((t) => {
      const dirty = on.unsaved && !!isDirty(t)
      return { path: t.path, active: !!act && t.id === act.id, dirty, buffer_version: dirty && versions ? bufferVersion(t) : null }
    })
  }
  return out
}

// A path the server may ask about: project-relative and clean, or null. Refused: not text, empty, absolute ("/x"), a
// backslash or a drive letter ("C:"), a ".." segment, or inside ".git". "./a//b" is read as "a/b".
export function projectPath(raw) {
  if (typeof raw !== 'string' || !raw || raw.includes('\\') || raw.includes('\0') || /^[A-Za-z]:/.test(raw) || raw.startsWith('/')) {
    return null
  }
  const parts = raw.split('/').filter((p) => p && p !== '.')
  if (!parts.length || parts.includes('..') || parts[0] === '.git') return null
  return parts.join('/')
}

// The page's answer to the server's `editor_buffer_request` for `path`: is it open, has it unsaved changes, their
// version and (asked for `content`, unsaved, and the `unsaved` item shared) the unsaved text. A file not open: open
// false. Unsaved sharing off: the text is not sent and the answer says it was withheld. Any open tab is answered, also
// one opened after the message was sent (the server asks about any path the agent reads or changes).
export function bufferAnswer({ tabs, path, want, share = ALL_SHARED, isDirty = tabDirty }) {
  // A path that is not a clean project path is answered as not open: no tab's text goes for it, look-alike or not.
  const rel = projectPath(path)
  const tab = rel && (tabs || []).find((t) => fileTab(t) && t.path === rel)
  if (!tab) return { open: false, dirty: false, buffer_version: null, content: null }
  const dirty = !!isDirty(tab)
  const out = { open: true, dirty, buffer_version: dirty ? bufferVersion(tab) : null, content: null }
  if (want === 'content' && dirty) {
    if (effectiveShare(share, null).unsaved) out.content = String(tab.content ?? '')
    else out.withheld = true
  }
  return out
}

// What the message box's editor chip says is shared: "app.py:3-5" (a selection), "app.py:12" (the cursor),
// "+2 tabs", "1 unsaved". Empty when nothing is.
export function editorChipLabel(ctx) {
  if (!ctx) return ''
  const name = (p) => String(p || '').split('/').pop()
  let head = ''
  if (ctx.selection) {
    const s = ctx.selection
    head = `${name(s.path)}:${s.start_line === s.end_line ? s.start_line : `${s.start_line}-${s.end_line}`}`
  } else if (ctx.cursor) head = `${name(ctx.cursor.path)}:${ctx.cursor.line}`
  else if (ctx.active) head = name(ctx.active.path)
  const tabs = ctx.open_tabs || []
  const others = tabs.filter((t) => !t.active).length
  const unsaved = tabs.filter((t) => t.dirty).length
  return [head, others ? `+${others} ${others === 1 ? 'tab' : 'tabs'}` : '', unsaved ? `${unsaved} unsaved` : '']
    .filter(Boolean).join(' · ')
}
