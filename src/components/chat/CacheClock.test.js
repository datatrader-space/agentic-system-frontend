// @vitest-environment jsdom
// The prompt cache clock beside the context ring (ADM-1565): whole minutes left from the expiry the server sent, "<1m" in
// the last minute, "cache expired" once past, nothing when the time is not known; it moves on its own.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import CacheClock from './CacheClock.vue'

const NOW = Date.parse('2026-12-15T10:00:00.000Z')
const at = (ms) => new Date(NOW + ms).toISOString()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})
afterEach(() => vi.useRealTimers())

describe('CacheClock', () => {
  it('shows the whole minutes left, with the meaning in words', () => {
    const w = mount(CacheClock, { props: { expiresAt: at(58 * 60000 + 30000) } })
    expect(w.get('[data-test="cache-clock-text"]').text()).toBe('58m')
    const label = w.get('[data-test="cache-clock"]').attributes('aria-label')
    expect(label).toContain('cached for 58 more minutes, so your next message costs less')
    expect(label).toContain('After it expires, the next message costs more.')
  })

  it('shows <1m in the last minute', () => {
    const w = mount(CacheClock, { props: { expiresAt: at(20000) } })
    expect(w.get('[data-test="cache-clock-text"]').text()).toBe('<1m')
  })

  it('says "cache expired" once the time is past', () => {
    const w = mount(CacheClock, { props: { expiresAt: at(-1000) } })
    expect(w.get('[data-test="cache-clock-text"]').text()).toBe('cache expired')
    expect(w.get('[data-test="cache-clock"]').attributes('aria-label')).toContain('next message costs more')
  })

  it('shows nothing when the expiry is not known', () => {
    expect(mount(CacheClock, { props: { expiresAt: null } }).find('[data-test="cache-clock"]').exists()).toBe(false)
    expect(mount(CacheClock, { props: { expiresAt: 'not a time' } }).find('[data-test="cache-clock"]').exists()).toBe(false)
  })

  it('counts down on its own and turns to expired', async () => {
    const w = mount(CacheClock, { props: { expiresAt: at(2 * 60000 + 10000) } })
    expect(w.get('[data-test="cache-clock-text"]').text()).toBe('2m')
    vi.advanceTimersByTime(60000)
    await w.vm.$nextTick()
    expect(w.get('[data-test="cache-clock-text"]').text()).toBe('1m')
    vi.advanceTimersByTime(90000)
    await w.vm.$nextTick()
    expect(w.get('[data-test="cache-clock-text"]').text()).toBe('cache expired')
    w.unmount()
  })
})
