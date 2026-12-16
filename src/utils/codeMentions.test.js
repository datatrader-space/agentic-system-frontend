import { describe, it, expect } from 'vitest'
import { mentionedPaths, codeSelection, textInRange, editorContextOf, bufferAnswer, bufferVersion, effectiveShare,
  editorChipLabel, ALL_SHARED, projectPath } from './codeMentions'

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

  const sel = (sl, sc, el, ec, pl = el, pc = ec) => ({ startLineNumber: sl, startColumn: sc, endLineNumber: el, endColumn: ec,
    positionLineNumber: pl, positionColumn: pc })
  const v1 = (tab) => bufferVersion(tab)

  it('a saved active file with no selection: its path, the cursor and every file tab (no text, no version)', () => {
    const ctx = editorContextOf({ tabs, activeId: 2, selections: { 2: sel(1, 3, 1, 3) } })
    expect(ctx).toEqual({ v: 1, active: { path: 'README.md' }, selection: null, cursor: { path: 'README.md', line: 1, column: 3 },
      open_tabs: [{ path: 'src/app.py', active: false, dirty: true, buffer_version: v1(tabs[0]) },
                  { path: 'README.md', active: true, dirty: false, buffer_version: null }],
      withheld: [] })
    expect(JSON.stringify(ctx)).not.toContain('return 1')        // never another tab's (unsaved) text
  })

  it('a selection goes with its text, its line and column range and whole, and then no cursor', () => {
    const ctx = editorContextOf({ tabs, activeId: 1, selections: { 1: sel(1, 5, 2, 11) } })
    expect(ctx.selection).toEqual({ path: 'src/app.py', start_line: 1, start_column: 5, end_line: 2, end_column: 11,
      text: 'f():\n    return', whole: true })
    expect(ctx.cursor).toBe(null)
  })

  it('several tabs: tab order, the unsaved ones marked with a version that changes with their text', () => {
    const more = [...tabs, { id: 6, type: 'file', path: 'src/b.py', content: 'x = 2', original: 'x = 1' }]
    const a = editorContextOf({ tabs: more, activeId: 1, selections: {} })
    expect(a.open_tabs.map((t) => [t.path, t.dirty])).toEqual([['src/app.py', true], ['README.md', false], ['src/b.py', true]])
    const before = a.open_tabs[2].buffer_version
    more[more.length - 1].content = 'x = 3'
    const b = editorContextOf({ tabs: more, activeId: 1, selections: {} })
    expect(b.open_tabs[2].buffer_version).not.toBe(before)
    expect(b.open_tabs[0].buffer_version).toBe(a.open_tabs[0].buffer_version)
  })

  it('a protected file still has its path listed, never its text', () => {
    const env = { id: 7, type: 'file', path: '.env', content: 'KEY=secret-value', original: 'KEY=old' }
    const ctx = editorContextOf({ tabs: [env], activeId: 7, selections: {} })
    expect(ctx.open_tabs).toEqual([{ path: '.env', active: true, dirty: true, buffer_version: v1(env) }])
    expect(JSON.stringify(ctx)).not.toContain('secret-value')
  })

  it('a switch off leaves its item out and names it in withheld', () => {
    const off = (k) => editorContextOf({ tabs, activeId: 1, selections: { 1: sel(1, 5, 2, 11) }, share: { ...ALL_SHARED, [k]: false } })
    expect(off('active')).toMatchObject({ active: null, withheld: ['active'] })
    const noSel = off('selection')
    expect(noSel.selection).toBe(null)
    expect(noSel.cursor).toEqual({ path: 'src/app.py', line: 2, column: 11 })   // the selection off: where the cursor is
    expect(off('cursor')).toMatchObject({ withheld: ['cursor'] })
    expect(off('open_tabs')).toMatchObject({ open_tabs: [], withheld: ['open_tabs'] })
    expect(off('unsaved').open_tabs.every((t) => t.dirty === false && t.buffer_version === null)).toBe(true)
    const none = editorContextOf({ tabs, activeId: 2, selections: { 2: sel(1, 1, 1, 1) }, share: { ...ALL_SHARED, cursor: false } })
    expect(none.cursor).toBe(null)
  })

  it("the workspace's policy overrides the person's switch", () => {
    expect(effectiveShare({ ...ALL_SHARED }, { ...ALL_SHARED, unsaved: false })).toEqual({ ...ALL_SHARED, unsaved: false })
    expect(effectiveShare({ ...ALL_SHARED, cursor: false }, { ...ALL_SHARED })).toEqual({ ...ALL_SHARED, cursor: false })
    expect(effectiveShare({ ...ALL_SHARED, cursor: true }, { ...ALL_SHARED, cursor: false }).cursor).toBe(false)
    const share = effectiveShare(ALL_SHARED, { ...ALL_SHARED, open_tabs: false })
    expect(editorContextOf({ tabs, activeId: 1, selections: {}, share })).toMatchObject({ open_tabs: [], withheld: ['open_tabs'] })
  })

  it('with no file tab open there is nothing', () => {
    expect(editorContextOf({ tabs: [], activeId: null, selections: {} })).toBe(null)
    expect(editorContextOf({ tabs: [tabs[2], tabs[4]], activeId: 3, selections: {} })).toBe(null)
  })

  it('the chip says what goes', () => {
    expect(editorChipLabel(editorContextOf({ tabs, activeId: 1, selections: { 1: sel(1, 5, 2, 11) } })))
      .toBe('app.py:1-2 · +1 tab · 1 unsaved')
    expect(editorChipLabel(editorContextOf({ tabs, activeId: 2, selections: { 2: sel(4, 1, 4, 1) } }))).toBe('README.md:4 · +1 tab · 1 unsaved')
    expect(editorChipLabel(null)).toBe('')
  })
})

describe("the editor's answer when the server asks for a file's buffer", () => {
  const tabs = [
    { id: 1, type: 'file', path: 'src/app.py', content: 'new', original: 'old' },
    { id: 2, type: 'file', path: 'README.md', content: 'same', original: 'same' },
  ]
  it('an unsaved file: its text and version, only when its content is asked for', () => {
    expect(bufferAnswer({ tabs, path: 'src/app.py', want: 'content' }))
      .toEqual({ open: true, dirty: true, buffer_version: bufferVersion(tabs[0]), content: 'new' })
    expect(bufferAnswer({ tabs, path: 'src/app.py', want: 'state' }))
      .toEqual({ open: true, dirty: true, buffer_version: bufferVersion(tabs[0]), content: null })
  })
  it('a saved file sends no text; a file not open says so', () => {
    expect(bufferAnswer({ tabs, path: 'README.md', want: 'content' })).toEqual({ open: true, dirty: false, buffer_version: null, content: null })
    expect(bufferAnswer({ tabs, path: 'gone.py', want: 'content' })).toEqual({ open: false, dirty: false, buffer_version: null, content: null })
  })
  it('the buffer changing between two reads gives a new version and the new text', () => {
    const t = [{ ...tabs[0] }]
    const a = bufferAnswer({ tabs: t, path: 'src/app.py', want: 'content' })
    t[0].content = 'newer'
    const b = bufferAnswer({ tabs: t, path: 'src/app.py', want: 'content' })
    expect(b.buffer_version).not.toBe(a.buffer_version)
    expect(b.content).toBe('newer')
  })
  it('only a clean project path is answered: absolute, "..", ".git", backslash and drive paths get nothing', () => {
    const look = [{ id: 9, type: 'file', path: '../etc/passwd', content: 'x', original: 'y' },
                  { id: 8, type: 'file', path: '.git/config', content: 'x', original: 'y' }, ...tabs]
    for (const p of ['/src/app.py', '../etc/passwd', 'src/../../app.py', '.git/config', 'C:/src/app.py', 'src\\app.py', 'c:x', '', null]) {
      expect(projectPath(p)).toBe(null)
      expect(bufferAnswer({ tabs: look, path: p, want: 'content' })).toEqual({ open: false, dirty: false, buffer_version: null, content: null })
    }
    expect(projectPath('./src//app.py')).toBe('src/app.py')
    expect(bufferAnswer({ tabs: look, path: './src//app.py', want: 'content' })).toMatchObject({ open: true, content: 'new' })
  })
  it('a tab opened after the message was sent is answered too', () => {
    const t = [...tabs]
    const sent = editorContextOf({ tabs: t, activeId: 1, selections: {} })
    t.push({ id: 3, type: 'file', path: 'late.py', content: 'b', original: 'a' })
    expect(sent.open_tabs.map((x) => x.path)).not.toContain('late.py')
    expect(bufferAnswer({ tabs: t, path: 'late.py', want: 'content' })).toMatchObject({ open: true, dirty: true, content: 'b' })
  })
  it('unsaved changes not shared (the person or the policy): no text, said withheld', () => {
    expect(bufferAnswer({ tabs, path: 'src/app.py', want: 'content', share: { ...ALL_SHARED, unsaved: false } }))
      .toEqual({ open: true, dirty: true, buffer_version: bufferVersion(tabs[0]), content: null, withheld: true })
  })
})
