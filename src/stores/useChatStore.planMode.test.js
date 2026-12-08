// @vitest-environment jsdom
// Plan mode (backend phase 4; the plan as a message, owner 2026-11-19): the composer sends `turn_mode: "plan"`, the
// plan comes as the answer's file (`plan_ready`), the person answers it with a message and `plan_reply` says what it
// was, the run's older `plan_approval_required` for the same plan is display-only, and a call plan mode refused
// (`tool_blocked`, reason `plan_mode`) reads "Not run: plan mode only reads", never a failure.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useChatStore } from './useChatStore'
import { usePlanReviewStore } from './usePlanReviewStore'

vi.mock('../services/api', () => ({
  default: {
    uploadConversationFile: vi.fn(() => Promise.resolve({ data: { id: '00000000-0000-4000-8000-000000000001' } })),
    startAgentChat: vi.fn(),
    getAgents: vi.fn(() => Promise.resolve({ data: [] })),
  },
}))

const AGENT = '00000000-0000-4000-8000-000000000007'
const MESSAGE = '00000000-0000-4000-8000-000000000091'

const planReady = (over = {}) => ({
  type: 'plan_ready', message_id: MESSAGE, conversation_id: 'c1',
  plan_file: { path: 'docs/plans/2026-11-19-add-a-login-page-1a2b3c4d.md', surface: 'lets_code',
               content: '# Plan\n\n1. Read', run_id: 'run-9', plan_version_id: 'pv-3' },
  ...over,
})

function withAnswer(chat) {
  chat.conversationId = 'c1'
  chat.messages = [{ id: 'u1', role: 'user', content: 'plan it', status: 'done' },
                   { id: 'a1', serverId: MESSAGE, role: 'assistant', content: 'Two steps.', status: 'done' }]
}

beforeEach(() => {
  setActivePinia(createPinia())
  try { localStorage.clear() } catch (_e) { /* private */ }
})

describe('plan mode: sending', () => {
  it('a pinned Plan is sent as turn_mode "plan" on the chat_message', async () => {
    const chat = useChatStore()
    const sendMessage = vi.fn()
    chat._conn = { sendMessage }
    chat.conversationId = 'c1'
    chat.selectedAgentId = AGENT
    chat.setTurnMode('plan')
    await chat.sendMessage('add a login page')
    expect(sendMessage).toHaveBeenCalledWith('add a login page', AGENT, null, expect.objectContaining({ turnMode: 'plan' }))
    expect(chat._planModeTurn).toBe(true)
  })

  it("Plan is the conversation's, kept by the server like Chat and Work, not by the browser", () => {
    useChatStore().setTurnMode('plan')
    setActivePinia(createPinia())
    expect(useChatStore().turnMode).toBe('chat')    // a fresh page reads the mode from the conversation it opens
  })
})

describe('plan mode: the plan as a message', () => {
  it('the saved answer gets its plan file, and the plan is shown for review with its run', () => {
    const chat = useChatStore()
    withAnswer(chat)
    chat._onEvent(planReady())
    expect(chat.messages[1].planFile.path).toBe('docs/plans/2026-11-19-add-a-login-page-1a2b3c4d.md')
    expect(chat.hitlRequests).toHaveLength(0)
    const review = usePlanReviewStore().forConversation('c1')
    expect(review).toMatchObject({ runId: 'run-9', path: 'docs/plans/2026-11-19-add-a-login-page-1a2b3c4d.md',
                                   content: '# Plan\n\n1. Read' })
  })

  it('opens the plan beside the chat by itself on a wide screen, not on a phone', () => {
    const wide = (on) => vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: on })))
    wide(true)
    const chat = useChatStore()
    withAnswer(chat)
    chat._onEvent(planReady())
    expect(usePlanReviewStore().open).toBe(true)
    setActivePinia(createPinia())
    wide(false)
    const phone = useChatStore()
    withAnswer(phone)
    phone._onEvent(planReady())
    expect(usePlanReviewStore().open).toBe(false)
    expect(usePlanReviewStore().forConversation('c1')).not.toBe(null)   // its file card opens it
    vi.unstubAllGlobals()
  })

  it('a plan of another chat is never taken here', () => {
    const chat = useChatStore()
    withAnswer(chat)
    chat.conversationId = 'c2'
    chat._onEvent(planReady())
    expect(chat.messages[1].planFile).toBeUndefined()
    expect(usePlanReviewStore().forConversation('c1')).toBe(null)
  })

  it('a reloaded answer keeps its plan file (model_info.plan_file)', () => {
    const chat = useChatStore()
    const m = chat._mapServerMessage({ id: MESSAGE, role: 'assistant', content: 'Two steps.',
                                       model_info: { plan_file: { path: 'plans/r.md', content: '# P' } } }, 'c1')
    expect(m.planFile).toEqual({ path: 'plans/r.md', content: '# P' })
  })

  it('a reply that approved the plan leaves Plan mode; a change keeps it', () => {
    const chat = useChatStore()
    chat.conversationId = 'c1'
    chat.setTurnMode('plan')
    chat._onEvent({ type: 'plan_reply', decision: 'change', conversation_id: 'c1' })
    expect(chat.turnMode).toBe('plan')
    chat._onEvent({ type: 'plan_reply', decision: 'approve', conversation_id: 'c2' })
    expect(chat.turnMode).toBe('plan')
    chat._onEvent({ type: 'plan_reply', decision: 'approve', conversation_id: 'c1' })
    expect(chat.turnMode).toBe('chat')
  })

  it('the old plan_approval_required for the plan just given is display-only: no pause', () => {
    const chat = useChatStore()
    withAnswer(chat)
    chat._onEvent(planReady())
    chat._beginAssistant()
    chat._onEvent({ type: 'plan_approval_required', plan: { run_id: 'run-9', plan_version_id: 'pv-3', steps: [] } })
    expect(chat.pendingPlan).toBe(null)
    expect(chat.isStreaming).toBe(true)
  })

  it('arriving in a plan-mode turn before the plan it is display-only too', async () => {
    const chat = useChatStore()
    chat._conn = { sendMessage: vi.fn() }
    chat.conversationId = 'c1'
    chat.selectedAgentId = AGENT
    chat.setTurnMode('plan')
    await chat.sendMessage('plan it')
    chat._onEvent({ type: 'plan_approval_required', plan: { run_id: 'run-9' } })
    expect(chat.pendingPlan).toBe(null)
    expect(chat.isStreaming).toBe(true)
  })

  it('outside plan mode plan_approval_required still pauses the turn on its plan (unchanged)', () => {
    const chat = useChatStore()
    chat.conversationId = 'c1'
    chat._beginAssistant()
    chat._onEvent({ type: 'plan_approval_required', plan: { run_id: 'run-1', steps: [] } })
    expect(chat.pendingPlan).toEqual({ run_id: 'run-1', steps: [] })
    expect(chat.isStreaming).toBe(false)
  })
})

describe('plan mode: a refused call', () => {
  it('tool_blocked with reason plan_mode is a plain "Not run" step, not a failure', () => {
    const chat = useChatStore()
    chat.conversationId = 'c1'
    chat._beginAssistant()
    chat._onEvent({ type: 'agent_step_started', step_id: 'st1', phase: 'tool', label: 'Writing a file', tool: 'CODE_WRITE_FILE' })
    chat._onEvent({ type: 'tool_blocked', tool: 'CODE_WRITE_FILE', reason: 'plan_mode', conversation_id: 'c1' })
    chat._onEvent({ type: 'agent_step_failed', step_id: 'st1', label: 'Writing a file', reason: 'blocked' })
    const row = chat.liveSteps.find((s) => s.stepId === 'st1')
    expect(row.status).toBe('held')
    expect(row.reason).toBe('Not run: plan mode only reads')
    expect(chat._cur().error || '').toBe('')
  })

  it('without a running row for the call, a "Not run" row is added', () => {
    const chat = useChatStore()
    chat.conversationId = 'c1'
    chat._beginAssistant()
    chat._onEvent({ type: 'tool_blocked', tool: 'CODE_RUN_COMMAND', reason: 'plan_mode', conversation_id: 'c1' })
    const held = chat.liveSteps.filter((s) => s.status === 'held')
    expect(held).toHaveLength(1)
    expect(held[0].label).toBe('Not run: plan mode only reads')
  })

  it('a tool_blocked for another reason is a "Not run" row saying why, never a plan-mode one (ADM-1290)', () => {
    const chat = useChatStore()
    chat.conversationId = 'c1'
    chat._beginAssistant()
    chat._onEvent({ type: 'tool_blocked', tool: 'X', reason: 'not_granted', conversation_id: 'c1' })
    chat._onEvent({ type: 'tool_blocked', tool: 'Y', reason: 'blocked_by_policy', outcome: 'declined', conversation_id: 'c1' })
    expect(chat.liveSteps.filter((s) => s.status === 'held').map((s) => s.label))
      .toEqual(['Not run: blocked by a rule', "Not run: you didn't approve it"])
    expect(chat._cur().error || '').toBe('')
  })
})

// THE PLAN CARD'S BUTTONS (ADM-1481): the same answer as a typed one. Approve and Ask for changes send the person's
// message with the decision they pressed and the plan version the card shows; Cancel sends `plan_cancel` and starts no
// turn; `plan_reply` puts the recorded answer on the card it answers.
describe('plan mode: the plan card answers', () => {
  function withPlan(chat, state) {
    chat.conversationId = 'c1'
    chat.selectedAgentId = 7
    chat.messages = [{ id: 'u1', role: 'user', content: 'plan it', status: 'done' },
                     { id: 'a1', serverId: 91, role: 'assistant', content: 'Two steps.', status: 'done',
                       planFile: { path: 'docs/plans/p.md', plan_version_id: 'pv-3', ...(state ? { state } : {}) } }]
    return chat.messages[1]
  }

  it('Approve sends the person\'s words with the decision, the mode and the plan version, and leaves the files waiting', async () => {
    const chat = useChatStore()
    const sendMessage = vi.fn()
    chat._conn = { sendMessage }
    const plan = withPlan(chat)
    chat.pendingAttachments = [{ name: 'a.png', isImage: true, url: 'blob:a' }]
    expect(await chat.answerPlan(plan, { decision: 'approve', mode: 'autonomous' })).toBe(true)
    expect(sendMessage).toHaveBeenCalledWith('Approve the plan. Run it on its own.', 7, null, expect.objectContaining({
      planAnswer: { decision: 'approve', mode: 'autonomous', plan_version_id: 'pv-3' }, attachmentIds: [] }))
    expect(chat.pendingAttachments).toHaveLength(1)
    expect(chat.messages[1].planFile.state).toMatchObject({ status: 'sending', decision: 'approve' })
    expect(chat.messages.at(-2)).toMatchObject({ role: 'user', content: 'Approve the plan. Run it on its own.' })
  })

  it('Approve in the Manual mode says so', async () => {
    const chat = useChatStore()
    const sendMessage = vi.fn()
    chat._conn = { sendMessage }
    await chat.answerPlan(withPlan(chat), { decision: 'approve', mode: 'manual' })
    expect(sendMessage.mock.calls[0][0]).toBe('Approve the plan. Ask me before risky changes.')
    expect(sendMessage.mock.calls[0][3].planAnswer).toEqual({ decision: 'approve', mode: 'manual', plan_version_id: 'pv-3' })
  })

  it('Ask for changes sends the note as the message; an empty note sends nothing', async () => {
    const chat = useChatStore()
    const sendMessage = vi.fn()
    chat._conn = { sendMessage }
    const plan = withPlan(chat)
    expect(await chat.answerPlan(plan, { decision: 'change', note: '   ' })).toBe(false)
    expect(sendMessage).not.toHaveBeenCalled()
    await chat.answerPlan(plan, { decision: 'change', note: 'Use Postgres instead' })
    expect(sendMessage).toHaveBeenCalledWith('Use Postgres instead', 7, null, expect.objectContaining({
      planAnswer: { decision: 'change', plan_version_id: 'pv-3' } }))
  })

  it('Cancel sends plan_cancel for the version, starts no turn, and leaves Plan mode when the server says so', async () => {
    const chat = useChatStore()
    const sendPlanCancel = vi.fn()
    const sendMessage = vi.fn()
    chat._conn = { sendPlanCancel, sendMessage }
    chat.setTurnMode('plan')
    const plan = withPlan(chat)
    expect(await chat.answerPlan(plan, { decision: 'cancel' })).toBe(true)
    expect(sendPlanCancel).toHaveBeenCalledWith('pv-3')
    expect(sendMessage).not.toHaveBeenCalled()
    expect(chat.isStreaming).toBe(false)
    chat._onEvent({ type: 'plan_reply', decision: 'cancel', plan_version_id: 'pv-3', conversation_id: 'c1' })
    expect(chat.messages[1].planFile.state).toEqual({ status: 'cancelled' })
    expect(chat.turnMode).toBe('chat')
  })

  it('a plan with no version, or a turn already running, answers nothing', async () => {
    const chat = useChatStore()
    const sendMessage = vi.fn()
    chat._conn = { sendMessage }
    const plan = withPlan(chat)
    chat.isStreaming = true
    expect(await chat.answerPlan(plan, { decision: 'approve' })).toBe(false)
    chat.isStreaming = false
    plan.planFile = { path: 'docs/plans/p.md' }
    expect(await chat.answerPlan(plan, { decision: 'approve' })).toBe(false)
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it("plan_reply puts the recorded answer on the card, typed or pressed", () => {
    const chat = useChatStore()
    withPlan(chat)
    chat._onEvent({ type: 'plan_reply', decision: 'approve', tool_mode: 'manual', plan_version_id: 'pv-3',
                    conversation_id: 'c1' })
    expect(chat.messages[1].planFile.state).toEqual({ status: 'approved', tool_mode: 'manual' })
    withPlan(chat)
    chat._onEvent({ type: 'plan_reply', decision: 'stale', plan_version_id: 'pv-3', conversation_id: 'c1' })
    expect(chat.messages[1].planFile.state).toEqual({ status: 'closed' })
    withPlan(chat)
    chat._onEvent({ type: 'plan_reply', decision: 'approve', plan_version_id: 'pv-3', conversation_id: 'c2' })
    expect(chat.messages[1].planFile.state).toBeUndefined()
  })

  it("a reloaded answer keeps the plan's recorded state (model_info.plan_file.state)", () => {
    const chat = useChatStore()
    const m = chat._mapServerMessage({ id: 91, role: 'assistant', content: 'Two steps.', model_info: {
      plan_file: { path: 'plans/r.md', plan_version_id: 'pv-3', state: { status: 'approved', tool_mode: 'autonomous' } } } }, 'c1')
    expect(m.planFile.state).toEqual({ status: 'approved', tool_mode: 'autonomous' })
  })
})
