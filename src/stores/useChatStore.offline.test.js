// @vitest-environment jsdom
// The browser offline (ADM-1484): the conversation and a running turn are neither lost nor settled while there is no
// internet; the silence watchdog waits, and the recovery reads the saved answer once the browser is back.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useChatStore } from './useChatStore'

vi.mock('../services/api', () => ({ default: { getAgents: vi.fn(() => Promise.resolve({ data: [] })) } }))

let online = true
beforeEach(() => {
  setActivePinia(createPinia())
  online = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('a running turn while the browser is offline', () => {
  it('the recovery waits for the browser to be back, never settling the turn, then reads the saved answer', async () => {
    const chat = useChatStore()
    chat.conversationId = 'c1'
    chat.messages = [{ id: 'u1', role: 'user', content: 'go', status: 'done' }]
    chat._beginAssistant()
    const refresh = vi.spyOn(chat, '_refreshHistory').mockResolvedValue(true)
    online = false
    const recovering = chat._recover()
    await new Promise((r) => setTimeout(r, 20))
    expect(refresh).not.toHaveBeenCalled()
    expect(chat.isStreaming).toBe(true)
    expect(chat.messages.at(-1).status).not.toBe('error')
    online = true
    window.dispatchEvent(new Event('online'))
    await recovering
    expect(refresh).toHaveBeenCalled()
    expect(chat.isStreaming).toBe(false)
  })

  it('the silence watchdog does not count time offline', () => {
    vi.useFakeTimers()
    const chat = useChatStore()
    chat.conversationId = 'c1'
    chat._beginAssistant()
    const recover = vi.spyOn(chat, '_recoverAfterReconnect').mockResolvedValue()
    chat._startDeafWatchdog()
    online = false
    vi.advanceTimersByTime(chat._DEAF_AFTER_MS + 60000)
    expect(recover).not.toHaveBeenCalled()
    expect(chat.isStreaming).toBe(true)
    online = true
    vi.advanceTimersByTime(chat._DEAF_AFTER_MS + 40000)
    expect(recover).toHaveBeenCalledTimes(1)
    chat._stopDeafWatchdog()
  })
})
