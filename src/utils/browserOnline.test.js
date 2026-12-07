// @vitest-environment jsdom
// The browser offline (ADM-1484): read from navigator.onLine and the window's online / offline events.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'
import { isBrowserOffline, useBrowserOffline, waitUntilOnline } from './browserOnline'

const setOnline = (on) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(on)
afterEach(() => vi.restoreAllMocks())

describe('browserOnline', () => {
  it('isBrowserOffline follows navigator.onLine', () => {
    setOnline(false)
    expect(isBrowserOffline()).toBe(true)
    setOnline(true)
    expect(isBrowserOffline()).toBe(false)
  })

  it('waitUntilOnline resolves at once when online, else on the online event', async () => {
    setOnline(true)
    await expect(waitUntilOnline()).resolves.toBeUndefined()
    setOnline(false)
    let done = false
    const p = waitUntilOnline().then(() => { done = true })
    await Promise.resolve()
    expect(done).toBe(false)
    setOnline(true)
    window.dispatchEvent(new Event('online'))
    await p
    expect(done).toBe(true)
  })

  it('useBrowserOffline follows the offline and online events while mounted', async () => {
    setOnline(true)
    let offline = null
    const C = defineComponent({ setup() { offline = useBrowserOffline(); return () => h('i') } })
    const w = mount(C)
    expect(offline.value).toBe(false)
    setOnline(false)
    window.dispatchEvent(new Event('offline'))
    expect(offline.value).toBe(true)
    setOnline(true)
    window.dispatchEvent(new Event('online'))
    expect(offline.value).toBe(false)
    w.unmount()
  })
})
