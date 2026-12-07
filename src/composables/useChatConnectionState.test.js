// @vitest-environment jsdom
// The connection state every chat shows (ADM-1484): offline, lost, or nothing.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { defineComponent, h, reactive } from 'vue'
import { mount } from '@vue/test-utils'
import { useChatConnectionState } from './useChatConnectionState'

let online = true
afterEach(() => { online = true; vi.restoreAllMocks() })

describe('useChatConnectionState', () => {
  it('offline shows the note without Reconnect now; online and lost offers it', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
    const chat = reactive({ connectionLost: false })
    let conn = null
    const w = mount(defineComponent({ setup() { conn = useChatConnectionState(chat); return () => h('i') } }))
    expect([conn.showNote.value, conn.canReconnect.value]).toEqual([false, false])
    online = false
    window.dispatchEvent(new Event('offline'))
    chat.connectionLost = true
    expect([conn.offline.value, conn.showNote.value, conn.canReconnect.value]).toEqual([true, true, false])
    expect(conn.OFFLINE_MESSAGE).toMatch(/^You're offline\./)
    online = true
    window.dispatchEvent(new Event('online'))
    expect([conn.offline.value, conn.showNote.value, conn.canReconnect.value]).toEqual([false, true, true])
    w.unmount()
  })
})
