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

// What the editor gives every Let's Code message by itself (ADM-1568), as the AADML Code extension does in VS Code:
// the path of the file the person works in and its selected text with its line/column range. Whole: nothing is cut.
//   tabs: the editor's tabs ({ id, type, path, content }); activeId: the file tab worked in last;
//   selections: tab id -> Monaco's last selection in it.
// Null when no file is open.
export function editorContextOf({ tabs, activeId, selections }) {
  // As Claude Code's IDE context (code.claude.com/docs/en/vs-code-settings.md, owner 2026-12-16): the active file's
  // path and the selected text, whole, with its range. No cursor, no list of open tabs, no unsaved buffers.
  const act = (tabs || []).find((t) => t && t.id === activeId && t.type === 'file' && t.path)
  if (!act) return null
  const out = { active: { path: act.path }, selection: null }
  const sel = selections && selections[act.id]
  const empty = !sel || (sel.startLineNumber === sel.endLineNumber && sel.startColumn === sel.endColumn)
  if (!empty) {
    const text = textInRange(act.content, sel)
    if (text) {
      out.selection = { path: act.path, start_line: sel.startLineNumber, start_column: sel.startColumn,
                        end_line: sel.endLineNumber, end_column: sel.endColumn, text }
    }
  }
  return out
}
