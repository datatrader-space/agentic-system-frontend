// The plan card's answers (ADM-1481): what a card shows, from the plan's own record, and how the server's `plan_reply`
// is put on the card it answers.
import { describe, it, expect } from 'vitest'
import { applyPlanReply, newestPlanMessage, planCardStatus } from './planAnswers'

const plan = (id, vid, state) => ({ id, role: 'assistant', content: 'Plan.',
  planFile: { path: `docs/plans/${id}.md`, plan_version_id: vid, ...(state ? { state } : {}) } })

describe('planCardStatus', () => {
  it('a plan with no recorded state waits only when it is the newest plan of the chat', () => {
    const a = plan('a', 'v1')
    const b = plan('b', 'v2')
    const msgs = [a, { id: 'u', role: 'user', content: 'q' }, b, { id: 'c', role: 'assistant', content: 'no plan' }]
    expect(newestPlanMessage(msgs)).toBe(b)
    expect(planCardStatus(b, msgs)).toBe('waiting')
    expect(planCardStatus(a, msgs)).toBe('closed')
  })

  it("the server's recorded state wins", () => {
    const a = plan('a', 'v1', { status: 'approved', tool_mode: 'manual' })
    expect(planCardStatus(a, [a])).toBe('approved')
  })

  it('an Approve still sending when no turn runs was never recorded: the card is as it was', () => {
    const a = plan('a', 'v1', { status: 'sending', decision: 'approve', was: null })
    expect(planCardStatus(a, [a], { busy: true })).toBe('sending')
    expect(planCardStatus(a, [a], { busy: false })).toBe('waiting')
    const c = plan('c', 'v1', { status: 'sending', decision: 'cancel', was: null })
    expect(planCardStatus(c, [c], { busy: false })).toBe('sending')   // Cancel runs no turn: its answer is awaited
  })
})

describe('applyPlanReply', () => {
  it('puts each decision on the card of the version it names', () => {
    const a = plan('a', 'v1')
    const b = plan('b', 'v2')
    const msgs = [a, b]
    applyPlanReply(msgs, { type: 'plan_reply', decision: 'approve', tool_mode: 'autonomous', plan_version_id: 'v1' })
    expect(a.planFile.state).toEqual({ status: 'approved', tool_mode: 'autonomous' })
    expect(b.planFile.state).toBeUndefined()
    applyPlanReply(msgs, { decision: 'change', plan_version_id: 'v2' })
    expect(b.planFile.state).toEqual({ status: 'changes_requested' })
    applyPlanReply(msgs, { decision: 'cancel', plan_version_id: 'v2' })
    expect(b.planFile.state).toEqual({ status: 'cancelled' })
    applyPlanReply(msgs, { decision: 'stale', plan_version_id: 'v2' })
    expect(b.planFile.state).toEqual({ status: 'closed' })
  })

  it('a typed answer (no version named) answers the newest plan', () => {
    const a = plan('a', 'v1')
    const b = plan('b', 'v2')
    applyPlanReply([a, b], { decision: 'approve', tool_mode: 'manual' })
    expect(b.planFile.state).toEqual({ status: 'approved', tool_mode: 'manual' })
    expect(a.planFile.state).toBeUndefined()
  })

  it('a question or an unread reply records nothing: a card sent from puts back what it was', () => {
    const a = plan('a', 'v1', { status: 'sending', decision: 'approve', was: null })
    applyPlanReply([a], { decision: 'other', plan_version_id: 'v1' })
    expect(a.planFile.state).toBe(null)
    const b = plan('b', 'v2')
    applyPlanReply([b], { decision: '', plan_version_id: 'v2' })
    expect(b.planFile.state).toBeUndefined()
  })

  it('a frame for a plan this chat does not show changes nothing', () => {
    const a = plan('a', 'v1')
    expect(applyPlanReply([a], { decision: 'approve', plan_version_id: 'v9' })).toBe(null)
    expect(a.planFile.state).toBeUndefined()
    expect(applyPlanReply([], { decision: 'approve' })).toBe(null)
  })
})
