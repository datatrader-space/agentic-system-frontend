// @vitest-environment jsdom
// "Reconnect now" (ADM-1484): one button for every chat that shows its connection, the store's reconnectNow.
import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'

const chat = { reconnectNow: vi.fn() }
vi.mock('@/stores/useChatStore', () => ({ useChatStore: () => chat }))

describe('ReconnectNowButton', () => {
  it('makes the chat socket try now', async () => {
    const Button = (await import('./ReconnectNowButton.vue')).default
    const w = mount(Button)
    expect(w.text()).toBe('Reconnect now')
    await w.trigger('click')
    expect(chat.reconnectNow).toHaveBeenCalledTimes(1)
  })
})
