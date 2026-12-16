// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { nextTick } from 'vue'
import { useEditorSettings, clean, monacoOptions, DEFAULTS, EDITOR_SETTINGS_KEY, _reloadEditorSettings } from './useEditorSettings'

beforeEach(() => { localStorage.clear(); _reloadEditorSettings() })

describe('useEditorSettings', () => {
  it('starts at the defaults and keeps a change in this browser', async () => {
    const { settings } = useEditorSettings()
    expect({ ...settings }).toEqual({ ...DEFAULTS })
    settings.fontSize = 16
    settings.minimap = false
    await nextTick()
    expect(JSON.parse(localStorage.getItem(EDITOR_SETTINGS_KEY))).toMatchObject({ fontSize: 16, minimap: false })
    _reloadEditorSettings()
    expect(useEditorSettings().settings.fontSize).toBe(16)
  })

  it('only known values are kept from the store', () => {
    expect(clean({ fontSize: 99, tabSize: 3, lineNumbers: 'interval', wordWrap: 'yes', minimap: false, evil: 1 }))
      .toEqual({ ...DEFAULTS, minimap: false })
    expect(clean(null)).toEqual({ ...DEFAULTS })
  })

  it('format on save is off unless chosen, and only a true/false is kept (ADM-1319)', () => {
    expect(DEFAULTS.formatOnSave).toBe(false)
    expect(clean({ formatOnSave: true }).formatOnSave).toBe(true)
    expect(clean({ formatOnSave: 'yes' }).formatOnSave).toBe(false)
  })

  it('autosave and vim keys are off unless chosen, and only allowed values are kept (ADM-1322)', () => {
    expect([DEFAULTS.autoSave, DEFAULTS.autoSaveDelay, DEFAULTS.vim]).toEqual(['off', 1000, false])
    expect(clean({ autoSave: 'onFocusChange', autoSaveDelay: 2000, vim: true }))
      .toMatchObject({ autoSave: 'onFocusChange', autoSaveDelay: 2000, vim: true })
    expect(clean({ autoSave: 'always', autoSaveDelay: 7, vim: 'yes' }))
      .toMatchObject({ autoSave: 'off', autoSaveDelay: 1000, vim: false })
  })

  it('every editor context item is shared by default, and only a true/false per known item is kept (owner 2026-12-16)', async () => {
    expect(DEFAULTS.share).toEqual({ active: true, selection: true, cursor: true, open_tabs: true, unsaved: true })
    expect(clean({ share: { cursor: false, unsaved: 'no', evil: false } }).share)
      .toEqual({ active: true, selection: true, cursor: false, open_tabs: true, unsaved: true })
    const { settings, reset } = useEditorSettings()
    settings.share.open_tabs = false
    await nextTick()
    expect(JSON.parse(localStorage.getItem(EDITOR_SETTINGS_KEY)).share.open_tabs).toBe(false)
    reset()
    expect(settings.share.open_tabs).toBe(true)
    expect(Object.isFrozen(settings.share)).toBe(false)
  })

  it('reset restores the defaults', () => {
    const { settings, reset } = useEditorSettings()
    settings.lineNumbers = 'off'
    reset()
    expect(settings.lineNumbers).toBe('on')
  })

  it("becomes Monaco's options", () => {
    expect(monacoOptions({ ...DEFAULTS, wordWrap: false, minimap: false, lineNumbers: 'relative', whitespace: 'all', fontSize: 12 }))
      .toEqual({ fontSize: 12, wordWrap: 'off', minimap: { enabled: false }, lineNumbers: 'relative', renderWhitespace: 'all' })
  })
})
