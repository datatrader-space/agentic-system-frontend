import { describe, it, expect } from 'vitest'
import { mentionedPaths, codeSelection, textInRange, editorContextOf } from './codeMentions'

describe('mentionedPaths', () => {
  it('keeps the picked paths still in the text, in pick order, once', () => {
    expect(mentionedPaths('see @src/a.py and @b.js, then @src/a.py', ['src/a.py', 'b.js', 'gone.py', 'src/a.py']))
      .toEqual(['src/a.py', 'b.js'])
    expect(mentionedPaths('see @src/a.pyc', ['src/a.py'])).toEqual([])
  })
})

describe('codeSelection', () => {
  const lines = ['line one', 'line two', 'line three']
  const model = {
    getLineContent: (n) => lines[n - 1],
    getLineMaxColumn: (n) => lines[n - 1].length + 1,
    getValueInRange: (r) => lines.slice(r.startLineNumber - 1, r.endLineNumber).join('\n'),
  }
  const tab = { type: 'file', path: 'src/a.py' }
  it('the selected lines, whole', () => {
    expect(codeSelection(model, { startLineNumber: 1, startColumn: 3, endLineNumber: 2, endColumn: 4 }, tab))
      .toEqual({ path: 'src/a.py', start_line: 1, end_line: 2, text: 'line one\nline two' })
  })
  it('a selection ending at the start of a line does not take that line; no selection is the cursor line', () => {
    expect(codeSelection(model, { startLineNumber: 1, startColumn: 1, endLineNumber: 3, endColumn: 1 }, tab).end_line).toBe(2)
    expect(codeSelection(model, { startLineNumber: 3, startColumn: 2, endLineNumber: 3, endColumn: 2 }, tab))
      .toEqual({ path: 'src/a.py', start_line: 3, end_line: 3, text: 'line three' })
  })
  it('nothing for a diff tab or an empty line', () => {
    expect(codeSelection(model, { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }, { type: 'diff', path: 'x' })).toBeNull()
    expect(codeSelection({ ...model, getLineContent: () => '   ' }, { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }, tab)).toBeNull()
  })
})

describe('the editor context of a chat message (ADM-1568)', () => {
  const tabs = [
    { id: 1, type: 'file', path: 'src/app.py', content: 'def f():\r\n    return 1\r\n', original: 'def f():\r\n    return 0\r\n' },
    { id: 2, type: 'file', path: 'README.md', content: '# hi\n', original: '# hi\n' },
    { id: 3, type: 'diff', path: 'src/app.py' },
    { id: 4, type: 'image', path: 'logo.png' },
    { id: 5, type: 'markdown', path: 'docs/plans/p.md' },
  ]

  it('takes a Monaco range out of the text, columns from 1, "\\r\\n" lines as Monaco counts them', () => {
    const r = (sl, sc, el, ec) => ({ startLineNumber: sl, startColumn: sc, endLineNumber: el, endColumn: ec })
    expect(textInRange('abc\r\ndef\r\nghi', r(1, 2, 1, 4))).toBe('bc')
    expect(textInRange('abc\r\ndef\r\nghi', r(1, 3, 3, 2))).toBe('c\ndef\ng')
  })

  it('names only the file worked in: no cursor, no other tabs, no unsaved text', () => {
    const ctx = editorContextOf({ tabs, activeId: 1,
      selections: { 1: { startLineNumber: 2, startColumn: 5, endLineNumber: 2, endColumn: 5, positionLineNumber: 2, positionColumn: 5 } } })
    expect(ctx).toEqual({ active: { path: 'src/app.py' }, selection: null })
  })

  it('a selection goes with its text and its line and column range', () => {
    const ctx = editorContextOf({ tabs, activeId: 1,
      selections: { 1: { startLineNumber: 1, startColumn: 5, endLineNumber: 2, endColumn: 11, positionLineNumber: 2, positionColumn: 11 } } })
    expect(ctx.selection).toEqual({ path: 'src/app.py', start_line: 1, start_column: 5, end_line: 2, end_column: 11,
      text: 'f():\n    return' })
  })

  it('with no file tab open there is nothing', () => {
    expect(editorContextOf({ tabs: [], activeId: null, selections: {} })).toBe(null)
    expect(editorContextOf({ tabs: [tabs[2], tabs[4]], activeId: 3, selections: {} })).toBe(null)
    const ctx = editorContextOf({ tabs, activeId: 2, selections: {} })
    expect(ctx).toEqual({ active: { path: 'README.md' }, selection: null })
  })
})
