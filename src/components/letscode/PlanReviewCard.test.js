// @vitest-environment jsdom
// The plan card in Let's Code (ADM-1481), as AADML Code's: Approve with the mode to continue in (Manual / Autonomous),
// Ask for changes with a short note, Cancel. After an answer it says what was chosen and its buttons are gone.
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import PlanReviewCard from './PlanReviewCard.vue'

const planFile = (state) => ({ path: 'docs/plans/2026-12-07-add-a-page-1a2b3c4d.md', plan_version_id: 'pv-3',
  ...(state ? { state } : {}) })
const mountIt = (props = {}) => mount(PlanReviewCard, {
  props: { planFile: planFile(), status: 'waiting', subtitle: 'Plan · docs/plans', ...props },
  global: { stubs: { Icon: true } },
})

describe('PlanReviewCard', () => {
  it('a waiting plan offers Approve (Manual by default), Ask for changes and Cancel, and opens its file', async () => {
    const w = mountIt()
    expect(w.get('[data-test="plan-review-title"]').text()).toBe('The plan is ready')
    expect(w.get('[data-test="plan-mode-manual"]').element.checked).toBe(true)
    expect(w.text()).toContain('Manual')
    expect(w.text()).toContain('Autonomous')
    await w.get('[data-test="plan-approve"]').trigger('click')
    expect(w.emitted('respond')[0]).toEqual([{ decision: 'approve', mode: 'manual' }])
    await w.get('[data-test="plan-file-card"]').trigger('click')
    expect(w.emitted('open')).toBeTruthy()
  })

  it('Approve in the Autonomous mode', async () => {
    const w = mountIt()
    await w.get('[data-test="plan-mode-autonomous"]').setValue(true)
    await w.get('[data-test="plan-approve"]').trigger('click')
    expect(w.emitted('respond')[0]).toEqual([{ decision: 'approve', mode: 'autonomous' }])
  })

  it('Ask for changes asks what should change and sends the note; an empty note cannot be sent', async () => {
    const w = mountIt()
    await w.get('[data-test="plan-revise"]').trigger('click')
    expect(w.text()).toContain('What should change?')
    expect(w.get('[data-test="plan-send-changes"]').attributes('disabled')).toBeDefined()
    await w.get('[data-test="plan-note"]').setValue('  Keep the old page  ')
    await w.get('[data-test="plan-send-changes"]').trigger('click')
    expect(w.emitted('respond')[0]).toEqual([{ decision: 'change', note: 'Keep the old page' }])
    await w.get('[data-test="plan-back"]').trigger('click')
    expect(w.find('[data-test="plan-approve"]').exists()).toBe(true)
  })

  it('says its state to a screen reader when it changes', () => {
    const w = mountIt()
    const live = w.get('[aria-live="polite"]')
    expect(live.attributes('aria-atomic')).toBe('true')
    expect(live.text()).toContain('The plan is ready')
  })

  it('Cancel', async () => {
    const w = mountIt()
    await w.get('[data-test="plan-cancel"]').trigger('click')
    expect(w.emitted('respond')[0]).toEqual([{ decision: 'cancel' }])
  })

  it('while a turn runs nothing can be answered', async () => {
    const w = mountIt({ busy: true })
    for (const b of ['plan-approve', 'plan-revise', 'plan-cancel']) {
      expect(w.get(`[data-test="${b}"]`).attributes('disabled')).toBeDefined()
    }
    await w.get('[data-test="plan-approve"]').trigger('click')
    expect(w.emitted('respond')).toBeUndefined()
    expect(w.text()).toContain('The agent is still working')
  })

  it.each([
    ['approved', { status: 'approved', tool_mode: 'manual' }, 'Plan approved', 'Manual: the agent asks you before risky changes.'],
    ['approved', { status: 'approved', tool_mode: 'autonomous' }, 'Plan approved', 'Autonomous: the agent carries it out on its own.'],
    ['changes_requested', { status: 'changes_requested' }, 'Changes asked for', 'The agent updates the plan'],
    ['cancelled', { status: 'cancelled' }, 'Plan cancelled', 'Your next message starts a new task.'],
    ['closed', { status: 'closed' }, 'No longer waiting for an answer', 'A newer plan replaced it'],
    ['sending', { status: 'sending', decision: 'approve' }, 'Sending your answer…', ''],
  ])('after an answer (%s) it says what was chosen and has no buttons', (status, state, title, detail) => {
    const w = mountIt({ status, planFile: planFile(state) })
    expect(w.get('[data-test="plan-review-title"]').text()).toBe(title)
    if (detail) expect(w.get('[data-test="plan-review-detail"]').text()).toContain(detail)
    for (const b of ['plan-approve', 'plan-revise', 'plan-cancel', 'plan-mode-manual']) {
      expect(w.find(`[data-test="${b}"]`).exists()).toBe(false)
    }
    expect(w.find('[data-test="plan-file-card"]').exists()).toBe(true)
  })
})
