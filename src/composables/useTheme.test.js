// @vitest-environment jsdom
// The theme choice (ADM-1413 plan §10.1, the builder's Theme menu): light, dark, or the same as the device.
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => { localStorage.clear(); vi.resetModules(); delete window.matchMedia })

function device(dark) {
  const listeners = new Set()
  const mq = { matches: dark, addEventListener: (_e, fn) => listeners.add(fn), removeEventListener: (_e, fn) => listeners.delete(fn) }
  window.matchMedia = vi.fn(() => mq)
  return { mq, flip(next) { mq.matches = next; for (const fn of listeners) fn() } }
}

describe('useTheme', () => {
  it('"system" follows the device and its changes; light and dark are kept as chosen', async () => {
    const d = device(true)
    const { useTheme } = await import('./useTheme')
    const t = useTheme()
    t.setTheme('system')
    expect(t.preference.value).toBe('system')
    expect(t.theme.value).toBe('dark')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem('app-theme')).toBe('system')
    d.flip(false)
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    t.setTheme('dark')
    d.flip(false)
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(t.preference.value).toBe('dark')
  })

  it('a saved "system" is read back on the next visit', async () => {
    device(true)
    localStorage.setItem('app-theme', 'system')
    const { useTheme } = await import('./useTheme')
    const t = useTheme()
    expect(t.preference.value).toBe('system')
    expect(t.theme.value).toBe('dark')
  })
})
