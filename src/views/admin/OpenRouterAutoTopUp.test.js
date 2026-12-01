// @vitest-environment jsdom
// Auto top-up on Admin -> OpenRouter management (backend ADM-1396; owner, 2026-12-01): off by default, the admin sets
// when to buy, how much and the monthly limit; with no payment method the switch cannot be turned on.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const api = vi.hoisted(() => ({ openRouterManagementAutoTopUp: vi.fn(), openRouterManagementSaveAutoTopUp: vi.fn() }))
vi.mock('../../services/api', () => ({ default: api }))
const notifyMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('../../composables/useNotify', () => ({ notify: notifyMock }))
const confirmMock = vi.hoisted(() => vi.fn())
vi.mock('../../composables/useConfirm', () => ({ confirm: confirmMock }))

import OpenRouterAutoTopUp from './OpenRouterAutoTopUp.vue'

const OFF = { enabled: false, below_usd: '20.00', amount_usd: '50.00', monthly_cap_usd: '200.00', updated_at: null,
  payment_method: null, can_turn_on: false, why_off: 'No payment method is connected yet, so auto top-up stays off and buys nothing.', min_purchase_usd: '10.00' }

beforeEach(() => {
  vi.clearAllMocks()
  api.openRouterManagementAutoTopUp.mockResolvedValue({ data: OFF })
  confirmMock.mockResolvedValue(true)
})

describe('auto top-up', () => {
  it('shows the defaults, off, and why it cannot be turned on', async () => {
    const w = mount(OpenRouterAutoTopUp); await flushPromises()
    expect(w.find('[data-test="ort-below_usd"]').element.value).toBe('20.00')
    expect(w.find('[data-test="ort-amount_usd"]').element.value).toBe('50.00')
    expect(w.find('[data-test="ort-monthly_cap_usd"]').element.value).toBe('200.00')
    const sw = w.find('[data-test="ort-switch"]')
    expect(sw.attributes('role')).toBe('switch')
    expect(sw.attributes('aria-checked')).toBe('false')
    expect(sw.attributes('disabled')).toBeDefined()
    expect(w.find('[data-test="ort-why"]').text()).toContain('No payment method')
    await sw.trigger('click')
    expect(api.openRouterManagementSaveAutoTopUp).not.toHaveBeenCalled()
    expect(w.find('[data-test="ort-save"]').attributes('disabled')).toBeDefined()   // nothing changed yet
  })

  it('saves only what changed, after asking', async () => {
    api.openRouterManagementSaveAutoTopUp.mockResolvedValue({ data: { ...OFF, amount_usd: '60.00', updated_at: '2026-12-01T10:00:00Z' } })
    const w = mount(OpenRouterAutoTopUp); await flushPromises()
    await w.find('[data-test="ort-amount_usd"]').setValue('60')
    await w.find('[data-test="ort-form"]').trigger('submit'); await flushPromises()
    expect(confirmMock).toHaveBeenCalled()
    expect(api.openRouterManagementSaveAutoTopUp).toHaveBeenCalledWith({ amount_usd: '60' })
    expect(notifyMock.success).toHaveBeenCalled()
    expect(w.find('[data-test="ort-amount_usd"]').element.value).toBe('60.00')
  })

  it('shows the server\'s reason under the field it refused', async () => {
    api.openRouterManagementSaveAutoTopUp.mockRejectedValue({ response: { status: 400, data: { error: 'invalid', errors: { amount_usd: 'OpenRouter sells at least $10.00 at a time.' } } } })
    const w = mount(OpenRouterAutoTopUp); await flushPromises()
    await w.find('[data-test="ort-amount_usd"]').setValue('5')
    await w.find('[data-test="ort-form"]').trigger('submit'); await flushPromises()
    expect(w.find('#ort-amount_usd-help').text()).toContain('at least $10.00')
    expect(w.find('[data-test="ort-amount_usd"]').attributes('aria-invalid')).toBe('true')
    await w.find('[data-test="ort-amount_usd"]').setValue('50')          // edited: the old reason goes
    expect(w.find('#ort-amount_usd-help').text()).not.toContain('at least $10.00')
    expect(w.find('[data-test="ort-amount_usd"]').attributes('aria-invalid')).toBe('false')
  })

  it('nothing is sent when the admin says no', async () => {
    confirmMock.mockResolvedValue(false)
    const w = mount(OpenRouterAutoTopUp); await flushPromises()
    await w.find('[data-test="ort-below_usd"]').setValue('25')
    await w.find('[data-test="ort-form"]').trigger('submit'); await flushPromises()
    expect(api.openRouterManagementSaveAutoTopUp).not.toHaveBeenCalled()
  })
})
