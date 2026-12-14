// @vitest-environment jsdom
// The budget editor's alert thresholds (ADM-1548): the hint says each share warns, with a notification, at that share of
// the daily or the monthly limit, and that 100 is the limit itself; the shares are saved as fractions of the limit.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
vi.mock('../../services/api', () => ({ default: { getBudgetTargets: vi.fn(() => Promise.resolve({ data: [] })) } }))
import BudgetEditModal from './BudgetEditModal.vue'

const BUDGET = '00000000-0000-4000-8000-000000000001'
let w
afterEach(() => { w?.unmount(); document.body.innerHTML = '' })

describe('BudgetEditModal alert thresholds', () => {
  it('explains the shares warn at the daily or monthly limit, with a notification, and 100 is the limit', () => {
    w = mount(BudgetEditModal, { attachTo: document.body, global: { stubs: { Icon: true } } })
    const hint = document.querySelector('[data-test="bm-alert-hint"]')
    expect(hint).not.toBeNull()
    expect(hint.textContent).toContain('daily or monthly limit')
    expect(hint.textContent).toContain('warning notification')
    expect(hint.textContent).toContain('100 is the limit itself')
    expect(document.querySelector('input[aria-describedby="bm-alert-hint"]')).not.toBeNull()
  })

  it('saves the shares as fractions of the limit, for a daily-only budget too', async () => {
    w = mount(BudgetEditModal, {
      attachTo: document.body,
      props: { budget: { id: BUDGET, scope_type: 'org', name: 'Automius task lane - daily', daily_limit_usd: 20,
        enforcement_action: 'block', alert_thresholds: [0.5, 0.8] } },
      global: { stubs: { Icon: true } },
    })
    const input = document.querySelector('input[aria-describedby="bm-alert-hint"]')
    expect(input.value).toBe('50, 80')
    document.querySelector('.bm-primary').click()
    const saved = w.emitted('save')[0][0]
    expect(saved.alert_thresholds).toEqual([0.5, 0.8])
    expect(saved.daily_limit_usd).toBe(20)
    expect(saved.monthly_limit_usd).toBeNull()
  })
})
