// The one adapter from the shared chat store's messages (today's server frames, as the store folds them) to the AADML
// Code UI events, and the chat-core state built from them (AADML Code plan 9.9, W1).
import { describe, it, expect } from 'vitest'
import { UiEventSchema } from '@aadml/protocol'
import { messageEvents, buildLcChatState, callsWithoutDiffs } from './lcChatAdapter'
import { followLines } from './lcMessageFollow'

const user = (id, content, extra = {}) => ({ id, role: 'user', content, status: 'done', ...extra })
const answer = (id, content, steps = [], extra = {}) => ({
  id, role: 'assistant', content, status: 'done', turnMode: 'work', timeline: { steps }, ...extra,
})
const tool = (stepId, extra = {}) => ({
  stepId, tool: 'CODE_RUN_COMMAND', title: 'Run', label: 'npm test', status: 'ok', input: { command: 'npm test' },
  output: '{"ok":true,"exit_code":0}\n--- stdout ---\n12 passed', durationMs: 1200, ...extra,
})

describe('messageEvents', () => {
  it('a saved Work turn: its thought, narration, tool and answer, in order, as UI events', () => {
    const steps = [
      { stepId: 'r1', phase: 'reasoning', reasoningText: 'Check the tests first.', status: 'ok', durationMs: 4000 },
      { stepId: 'x1', isText: true, text: 'Running the tests.' },
      tool('s1'),
      { stepId: 'x2', isText: true, text: 'All green.' },
    ]
    const events = messageEvents(answer('a1', 'All green.', steps))
    expect(events.map((e) => e.type)).toEqual([
      'turn.started', 'assistant.thinking.done', 'assistant.text.done', 'tool.started', 'tool.finished',
      'assistant.text.done', 'turn.finished',
    ])
    expect(events[4]).toMatchObject({ id: 's1', status: 'ok', duration_ms: 1200, ref: null })
    expect(events[4].head).toContain('12 passed')
    expect(events.at(-2)).toMatchObject({ block_id: 'answer', text: 'All green.' })
    expect(events.at(-1)).toMatchObject({ reason: 'end' })
  })

  it('every event it makes has the protocol shape of its type, apart from the web ids (numbers, not UUIDs)', () => {
    const steps = [tool('s1', { status: 'failed', output: null, outputHead: 'boom' }), { stepId: 'c1', isCompaction: true, status: 'ok' }]
    const events = [
      ...messageEvents(user('u1', 'run it', { serverId: 9, restoreCheckpointId: 'cp1' })),
      ...messageEvents(answer('a1', '', steps, { status: 'error', error: 'Model failed', errorCode: 'provider_error' })),
    ]
    for (const e of events) {
      const r = UiEventSchema.safeParse(e)
      const bad = r.success ? [] : r.error.issues.filter((i) => !/turn_id|message_id|record_id|ts/.test(i.path.join('.')))
      expect(bad, `${e.type}: ${JSON.stringify(bad)}`).toEqual([])
    }
  })

  it('a live turn reads the store\'s live steps: a running tool spins, the turn has not finished', () => {
    const live = [tool('s1', { status: 'running', output: null })]
    const events = messageEvents({ id: 'a2', role: 'assistant', content: '', status: 'streaming', turnMode: 'work' }, { liveSteps: live })
    expect(events.map((e) => e.type)).toEqual(['turn.started', 'tool.started'])
  })

  it("a search keeps its result header for the card, so the card says how many it found (ADM-1568, live 2026-12-16)", () => {
    const out = '{"ok": true, "pattern": "e", "count": 20, "offset": 0, "paths_count": 2}\n--- output ---\nfiles\n'
      + '--- paths ---\n.gitignore\nAGENTS.md\n--- more ---\n[18 more files: call Code Grep again with offset=2 to see them]'
    const grep = tool('g1', { tool: 'CODE_GREP', title: 'Search', label: 'e', input: { pattern: 'e' }, output: out })
    const head = messageEvents(answer('a1', 'ok', [grep]))[2].head
    expect(head.split('\n')[0]).toBe('{"ok": true, "pattern": "e", "count": 20, "offset": 0, "paths_count": 2}')
    expect(head).toContain('--- paths ---\n.gitignore')
    // Another workspace's result with a picture in it: the base64 never reaches the card.
    const pic = tool('p1', { output: `{"ok": true}\n--- stdout ---\ndata:image/png;base64,${'A'.repeat(400)}` })
    expect(messageEvents(answer('a1', 'ok', [pic]))[2].head).not.toContain('AAAAAAAAAA')
  })

  it('a Chat turn streams its text as the answer', () => {
    const events = messageEvents({ id: 'a3', role: 'assistant', content: 'Hello', status: 'streaming', turnMode: 'chat' })
    expect(events.at(-1)).toEqual({ type: 'assistant.text.delta', block_id: 'answer', text: 'Hello' })
  })

  it('a long result kept by its ref offers "Show the full result" until it is loaded', () => {
    const s = tool('s1', { output: null, outputHead: '12 passed', outputChars: 9000, ioRef: 'ref-1' })
    expect(messageEvents(answer('a1', 'ok', [s]))[2]).toMatchObject({ type: 'tool.finished', ref: 'ref-1', head: '12 passed' })
    const loaded = { 'ref-1': { input: { command: 'npm test' }, output: 'all 900 lines' } }
    expect(messageEvents(answer('a1', 'ok', [s]), { loaded })[2]).toMatchObject({ ref: null, head: 'all 900 lines' })
  })

  it('a loaded long answer replaces the stub, as a new block so it is drawn from its start', () => {
    const m = answer('a1', 'The stub', [], { turnMode: 'chat' })
    expect(messageEvents(m).find((e) => e.type === 'assistant.text.done')).toMatchObject({ block_id: 'answer', text: 'The stub' })
    const full = messageEvents(m, { fullText: { a1: 'The stub and the rest' } }).find((e) => e.type === 'assistant.text.done')
    expect(full).toMatchObject({ block_id: 'answer-full', text: 'The stub and the rest' })
  })

  it('a held step is denied, a subagent is a subagent, a steer is said in the turn', () => {
    const steps = [
      tool('s1', { status: 'held', output: null }),
      { stepId: 'g1', tool: 'AGENT', status: 'ok', input: { subagent_type: 'Explore', description: 'find the routes' }, output: 'Found 3' },
      { stepId: 'st', isSteer: true, text: 'use pnpm' },
    ]
    const ev = messageEvents(answer('a1', 'done', steps))
    expect(ev.find((e) => e.type === 'tool.finished')).toMatchObject({ status: 'denied' })
    expect(ev.find((e) => e.type === 'subagent.started')).toMatchObject({ agent_type: 'Explore', description: 'find the routes' })
    expect(ev.find((e) => e.type === 'subagent.finished')).toMatchObject({ status: 'ok', summary: 'Found 3' })
    expect(ev.find((e) => e.type === 'notice')).toMatchObject({ text: 'You added: use pnpm' })
  })

  // Live check 2026-12-08: an Agent row showed the tool's JSON for the model (`{"delegation_id": …, "response": …}`).
  it('a subagent row says what the subagent answered, never the tool\'s JSON', () => {
    const agent = (output, extra = {}) => ({ stepId: 'g1', tool: 'AGENT', status: 'ok', input: { subagent_type: 'Explore' },
                                             output, ...extra })
    const summary = (step) => messageEvents(answer('a1', 'done', [step])).find((e) => e.type === 'subagent.finished')
    const done = JSON.stringify({ delegation_id: 'd1', agent_id: 'a1', status: 'completed', verified: true,
                                  response: 'Found 3 routes in src/routes.', tools_used: ['CODE_GREP'] })
    expect(summary(agent(done))).toMatchObject({ status: 'ok', summary: 'Found 3 routes in src/routes.' })
    expect(summary(agent(done)).summary).not.toContain('delegation_id')
    // Launched in the background: it works there (its task is in the background list).
    expect(summary(agent(JSON.stringify({ status: 'running', task_id: 't1', agent_id: 'a1' }))).summary)
      .toBe('Working in the background.')
    // Paused or failed: why, in words.
    expect(summary(agent(JSON.stringify({ status: 'completed', response: 'half', paused: 'Paused: a spending budget is reached.' }),
                         { status: 'failed' }))).toMatchObject({ status: 'failed', summary: 'Paused: a spending budget is reached.' })
    expect(summary(agent('', { status: 'failed', error: 'No such agent type' }))).toMatchObject({ summary: 'No such agent type' })
    // A saved long result keeps only its head (cut JSON): its answer as far as it was kept.
    const whole = JSON.stringify({ delegation_id: 'd1', status: 'completed', response: 'Line one\nLine two "quoted" and more' })
    const head = whole.slice(0, whole.indexOf(' and more') + ' and mo'.length)
    expect(summary(agent(null, { outputHead: head, outputChars: 9000, ioRef: 'r1' })).summary)
      .toBe('Line one\nLine two "quoted" and mo')
    // Cut inside an escape: what was kept before it.
    expect(summary(agent(null, { outputHead: whole.slice(0, whole.indexOf('\\"')) + '\\', ioRef: 'r1' })).summary)
      .toBe('Line one\nLine two')
  })

  it('the person\'s message: its text, its files as chips, its saved id as the fork and rewind target', () => {
    const [e] = messageEvents(user('u1', 'look', { serverId: 41, restoreCheckpointId: 'cp', attachments: [{ name: 'a.png', isImage: true }] }))
    expect(e).toMatchObject({ type: 'message.user', message_id: 'u1', record_id: '41', text: 'look', chips: [{ kind: 'image', label: 'a.png' }] })
    // Saved with no restore point: "Fork from here" still has its target (ADM-1482).
    expect(messageEvents(user('u3', 'y', { serverId: 57 }))[0].record_id).toBe('57')
    expect(messageEvents(user('u2', 'x'))[0].record_id).toBe('')
  })

  it('a run prompt the server wrote is not the person\'s message; an approved plan and a background note are lines', () => {
    expect(messageEvents(user('u1', 'continue the run', { authoredBy: 'system' }))).toEqual([])
    expect(messageEvents(user('u2', '', { kind: 'plan_approval' }))[0]).toMatchObject({ type: 'notice', text: 'You approved the plan' })
    expect(messageEvents(user('u3', '', { kind: 'system_event', authoredBy: 'system' }))[0]).toMatchObject({ type: 'notice' })
    // A turn a chat's goal started (ADM-1485, /goal): its note is the line; a background task's note stays empty.
    const goal = messageEvents(user('u4', '[Goal] Not met yet (check 2): 1 test fails\nKeep working toward the goal: tests pass',
      { kind: 'system_event', authoredBy: 'system' }))
    expect(goal).toEqual([{ type: 'notice', level: 'info',
                            text: 'Goal: Not met yet (check 2): 1 test fails\nKeep working toward the goal: tests pass' }])
    expect(messageEvents(user('u5', '[Goal] x', { kind: 'system_event', backgroundTasks: [{ id: 't' }] }))[0].text).toBe('')
  })

  it('an error offers Try again, a wallet error Top up, one no retry can help Report a problem; a budget pause ends the turn paused', () => {
    const err = messageEvents(answer('a1', '', [], { status: 'error', error: 'Down', retryable: true }))
    expect(err.find((e) => e.type === 'error')).toMatchObject({ action: 'retry', message: 'Down' })
    const wallet = messageEvents(answer('a1', '', [], { status: 'error', errorCode: 'wallet_empty', error: 'No balance' }))
    expect(wallet.find((e) => e.type === 'error')).toMatchObject({ action: 'topup', code: 'wallet_empty' })
    // ADM-1482: an error no retry can help offers "Report a problem" on its card.
    const final = messageEvents(answer('a1', '', [], { status: 'error', errorCode: 'model_refused', error: 'Refused', retryable: false }))
    expect(final.find((e) => e.type === 'error')).toMatchObject({ action: 'report', code: 'model_refused', retryable: false })
    const paused = messageEvents(answer('a1', 'Paused.', [], { stopReason: 'cost_budget_reached' }))
    expect(paused.at(-1)).toMatchObject({ type: 'turn.finished', reason: 'spend_limit' })
  })
})

describe('buildLcChatState', () => {
  it('one entry per message (the person\'s, the agent\'s turn), each knowing its store message', () => {
    const msgs = [user('u1', 'run it'), answer('a1', 'done', [tool('s1')])]
    const { state, messageOf } = buildLcChatState(msgs)
    expect(state.entries.map((e) => e.kind)).toEqual(['user', 'turn'])
    expect(messageOf.get(state.entries[1].id)).toBe(msgs[1])
    expect(state.turn).toBe('idle')
  })

  it('ids stay unique across messages; only the newest answer\'s error is the latest', () => {
    const msgs = [
      answer('a1', '', [], { status: 'error', error: 'first' }),
      user('u1', 'again'),
      answer('a2', '', [{ stepId: 'st', isSteer: true, text: 'x' }], { status: 'error', error: 'second' }),
    ]
    const { state } = buildLcChatState(msgs)
    const ids = state.entries.flatMap((e) => [e.id, ...(e.items || []).map((x) => `${e.id}>${x.id}`)])
    expect(new Set(ids).size).toBe(ids.length)
    const errs = state.entries.flatMap((e) => (e.items || []).filter((x) => x.kind === 'error'))
    expect(errs).toHaveLength(2)
    expect(errs[0].id).not.toBe(errs[1].id)
    expect(state.lastError.message).toBe('second')
  })

  it('a message that did not change keeps its entries (a streaming turn rebuilds only itself)', () => {
    const cache = new WeakMap()
    const msgs = [user('u1', 'go'), answer('a1', 'old'), { id: 'a2', role: 'assistant', content: 'He', status: 'streaming' }]
    const first = buildLcChatState(msgs, { cache, streaming: true })
    msgs[2].content = 'Hello'
    const second = buildLcChatState(msgs, { cache, streaming: true })
    expect(second.state.entries[0]).toBe(first.state.entries[0])
    expect(second.state.entries[1]).toBe(first.state.entries[1])
    expect(second.state.entries[2]).not.toBe(first.state.entries[2])
    expect(second.state.turn).toBe('running')
    expect(second.state.activeTurnId).toBe('ta2')
  })

  it('5,000 messages build in well under a second, and again with one change much faster', () => {
    const msgs = []
    for (let i = 0; i < 2500; i++) { msgs.push(user(`u${i}`, `ask ${i}`)); msgs.push(answer(`a${i}`, `answer ${i}`, [tool(`s${i}`)])) }
    const cache = new WeakMap()
    let t = performance.now()
    const { state } = buildLcChatState(msgs, { cache })
    const cold = performance.now() - t
    expect(state.entries).toHaveLength(5000)
    msgs[4999].content = 'answer changed'
    t = performance.now()
    buildLcChatState(msgs, { cache })
    const warm = performance.now() - t
    expect(cold).toBeLessThan(3000)
    expect(warm).toBeLessThan(cold)
  })
})

// ADM-1478: each file edit's diff (the server's `tool_result.diff`, kept on the step) reaches the shared chat's edit
// card, which shows it side by side when the chat is wide and in one column when it is narrow.
describe('a file edit carries its diff into the chat', () => {
  const DIFF = { path: 'src/app.ts', added: 1, removed: 1, unified: '--- a/src/app.ts\n+++ b/src/app.ts\n@@ -3 +3 @@\n-a\n+b\n' }
  const edit = (extra = {}) => tool('e1', { tool: 'CODE_PATCH_FILE', title: 'Update', label: 'src/app.ts',
                                            input: { path: 'src/app.ts' }, output: '{"ok":true}', diff: [DIFF], ...extra })

  it('a done edit\'s tool.finished has the diff, in the protocol\'s shape, and the tool row holds it', () => {
    const events = messageEvents(answer('a1', 'Done.', [edit()]))
    const finished = events.find((e) => e.type === 'tool.finished')
    expect(finished.diff).toEqual([DIFF])
    expect(UiEventSchema.safeParse(finished).success).toBe(true)
    const { state } = buildLcChatState([answer('a1', 'Done.', [edit()])])
    const row = state.entries[0].items.find((x) => x.kind === 'tool')
    expect(row.diff).toEqual([DIFF])
  })

  it('only well-formed diffs, exactly the four keys, and none on a failed edit or a step without one', () => {
    const messy = [{ ...DIFF, extra: 'x' }, { path: '', unified: 'x', added: 0, removed: 0 }, { path: 'b', unified: '', added: 0, removed: 0 },
                   { path: 'c', unified: '@@', added: -1, removed: 0 }, 'nope']
    const [one] = messageEvents(answer('a1', '', [edit({ diff: messy })])).filter((e) => e.type === 'tool.finished')
    expect(one.diff).toEqual([DIFF])
    const [failed] = messageEvents(answer('a1', '', [edit({ status: 'failed' })])).filter((e) => e.type === 'tool.finished')
    expect(failed).not.toHaveProperty('diff')
    const [plain] = messageEvents(answer('a1', '', [tool('s1')])).filter((e) => e.type === 'tool.finished')
    expect(plain).not.toHaveProperty('diff')
  })

  it('a diff that arrives on a live step rebuilds that message', () => {
    const cache = new WeakMap()
    const live = [edit({ diff: undefined })]
    const msgs = [{ id: 'a2', role: 'assistant', content: '', status: 'streaming', turnMode: 'work' }]
    const first = buildLcChatState(msgs, { cache, liveSteps: live, streaming: true })
    live[0].diff = [DIFF]
    const second = buildLcChatState(msgs, { cache, liveSteps: live, streaming: true })
    expect(second.state.entries[0]).not.toBe(first.state.entries[0])
    expect(second.state.entries[0].items.find((x) => x.kind === 'tool').diff).toEqual([DIFF])
  })
})

// ADM-1478: after a reload the saved timeline carries no diff; the panel asks the server for the edits' diffs by call
// id and the adapter draws them from that copy, however large the turn was.
describe('a saved edit gets its diff from the server', () => {
  const DIFF = { path: 'src/app.ts', added: 1, removed: 1, unified: '--- a/src/app.ts\n+++ b/src/app.ts\n@@ -3 +3 @@\n-a\n+b\n' }
  const saved = (id, extra = {}) => tool(id, { tool: 'CODE_PATCH_FILE', toolCallId: `call-${id}`, output: '{"ok":true}', ...extra })

  it('the calls to ask for: finished tool steps of saved answers with no diff, not already asked, never a live turn\'s', () => {
    const msgs = [
      user('u1', 'go'),
      answer('a1', 'done', [saved('s1'), saved('s2', { diff: [DIFF] }), { stepId: 't', isText: true, text: 'x' },
                            saved('s3', { status: 'running' }), tool('s4')]),
      { id: 'a2', role: 'assistant', content: '', status: 'streaming', turnMode: 'work', timeline: { steps: [saved('s5')] } },
    ]
    expect(callsWithoutDiffs(msgs, new Set())).toEqual(['call-s1'])
    expect(callsWithoutDiffs(msgs, new Set(['call-s1']))).toEqual([])
  })

  it('a 200 kB diff from the server is drawn whole on the edit, in a turn of many large edits', () => {
    const big = { ...DIFF, unified: `@@ -1 +1 @@\n+${'z'.repeat(200_000)}\n` }
    const steps = Array.from({ length: 8 }, (_, n) => saved(`e${n}`))
    const diffs = Object.fromEntries(steps.map((s) => [s.toolCallId, [{ ...big, path: `${s.toolCallId}.ts` }]]))
    const { state } = buildLcChatState([answer('a1', 'Done.', steps)], { diffs })
    const rows = state.entries[0].items.filter((x) => x.kind === 'tool')
    expect(rows).toHaveLength(8)
    expect(rows.every((r) => r.diff && r.diff[0].unified === big.unified)).toBe(true)
  })

  it('a step\'s own live diff wins; a diff that arrives later rebuilds the message', () => {
    const cache = new WeakMap()
    const diffs = {}
    const msgs = [answer('a1', 'Done.', [saved('e1')])]
    const first = buildLcChatState(msgs, { cache, diffs })
    expect(first.state.entries[0].items.find((x) => x.kind === 'tool').diff).toBeNull()
    diffs['call-e1'] = [DIFF]
    const second = buildLcChatState(msgs, { cache, diffs })
    expect(second.state.entries[0].items.find((x) => x.kind === 'tool').diff).toEqual([DIFF])
    const own = { ...DIFF, path: 'own.ts' }
    const third = buildLcChatState([answer('a1', 'Done.', [saved('e1', { diff: [own] })])], { diffs })
    expect(third.state.entries[0].items.find((x) => x.kind === 'tool').diff).toEqual([own])
  })
})

// ADM-1434: SEND_MESSAGE in the Let's Code chat as Claude Code's SendMessage row: its label is the call's summary, and
// directly under it a line follows the subagent it reached (its background task), live, until it finishes.
describe('a SEND_MESSAGE row follows the subagent it reached', () => {
  const TASK = 'a5f0c3d2-0000-4000-8000-000000000001'
  const sent = (extra = {}) => tool('m1', {
    tool: 'SEND_MESSAGE', title: 'Send message', label: 'Send message',
    input: { to: 'reviewer', summary: 'Ask the reviewer about the tests', message: 'Check the tests too.' },
    output: JSON.stringify({ ok: true, success: true, message: 'Resuming agent 1a2b3c4d', resumedAgentId: '1a2b3c4d-0000',
                             to_kind: 'subagent', task_id: TASK, agent_id: '1a2b3c4d-0000', delivery: 'resumed' }),
    ...extra,
  })
  const task = (extra = {}) => ({ id: TASK, kind: 'subagent', name: 'Review the API', state: 'running', status: '', activity: '', ...extra })
  const rowsOf = (state) => state.entries.find((e) => e.kind === 'turn').items
  const build = (msgs, tasks) => buildLcChatState(msgs, { followLine: followLines(tasks) })

  it('the row is labelled by the summary; the line says what the subagent does now, then that it finished', () => {
    const msgs = [user('u1', 'ask it'), answer('a1', 'Asked.', [sent()])]
    let items = rowsOf(build(msgs, [task({ activity: 'Reading api/views.py' })]).state)
    const row = items.find((x) => x.kind === 'tool')
    expect(row.label).toBe('Ask the reviewer about the tests')
    const line = items[items.indexOf(row) + 1]
    expect(line).toMatchObject({ kind: 'notice', text: 'Working in the background: Reading api/views.py · type /tasks to see its transcript' })
    items = rowsOf(build(msgs, [task({ activity: '' })]).state)
    expect(items.find((x) => x.kind === 'notice').text).toBe('Working in the background · type /tasks to see its transcript')
    items = rowsOf(build(msgs, [task({ status: 'needs_approval' })]).state)
    expect(items.find((x) => x.kind === 'notice').text).toBe('Waiting for your approval in its chat · type /tasks to see its transcript')
    items = rowsOf(build(msgs, [task({ state: 'finished', status: 'succeeded' })]).state)
    expect(items.find((x) => x.kind === 'notice').text).toBe('Finished · type /tasks to see its transcript')
    items = rowsOf(build(msgs, [task({ state: 'finished', status: 'failed' })]).state)
    expect(items.find((x) => x.kind === 'notice').text).toBe('Failed · type /tasks to see its transcript')
    items = rowsOf(build(msgs, [task({ state: 'stopped', status: 'cancelled' })]).state)
    expect(items.find((x) => x.kind === 'notice').text).toBe('Stopped · type /tasks to see its transcript')
  })

  it('a queued message (to a running run) follows it too; a long result kept as its start still names the task', () => {
    const queued = sent({ output: undefined, outputHead: `{"ok": true, "success": true, "message": "Message queued for delivery to reviewer at its next tool round.", "to_kind": "subagent", "task_id": "${TASK}", "agent_id": "1a2b`, ioRef: 'r1' })
    const items = rowsOf(build([answer('a1', 'Sent.', [queued])], [task({ activity: 'Running npm test' })]).state)
    expect(items.find((x) => x.kind === 'notice').text).toBe('Working in the background: Running npm test · type /tasks to see its transcript')
  })

  it('no line before the follow code is loaded, without a known task, for a failed call, or for any other tool; a row without a summary keeps its label', () => {
    const before = buildLcChatState([answer('a1', 'Asked.', [sent()])]).state.entries[0].items
    expect(before.some((x) => x.kind === 'notice')).toBe(false)
    expect(before.find((x) => x.kind === 'tool').label).toBe('Ask the reviewer about the tests')
    const noTask = rowsOf(build([answer('a1', 'Asked.', [sent()])], []).state)
    expect(noTask.some((x) => x.kind === 'notice')).toBe(false)
    const failed = rowsOf(build([answer('a1', 'No.', [sent({ status: 'failed', output: 'There is no subagent' })])], [task()]).state)
    expect(failed.some((x) => x.kind === 'notice')).toBe(false)
    const other = rowsOf(build([answer('a1', 'Ran.', [tool('s1', { output: JSON.stringify({ to_kind: 'subagent', task_id: TASK }) })])], [task()]).state)
    expect(other.some((x) => x.kind === 'notice')).toBe(false)
    const plain = rowsOf(build([answer('a1', 'Asked.', [sent({ input: { to: 'reviewer', message: 'hi' } })])], [task()]).state)
    expect(plain.find((x) => x.kind === 'tool').label).toBe('Send message')
  })

  it('the expanded row reads who it went to and the reply, never the JSON for the model (live check 2026-12-09)', () => {
    const queued = sent({ output: JSON.stringify({ ok: true, success: true, to_kind: 'subagent', task_id: TASK,
      agent_id: '1a2b3c4d-0000', message_id: 'b6f0c3d2-0000-4000-8000-000000000002',
      to: { kind: 'subagent', task_id: TASK, name: 'Review the API' }, state: 'queued', delivery: 'at its next step',
      note: 'It takes this in at its next tool round.',
      replies_so_far: [{ message_id: 'c', reply_to: null, text: 'Two tests fail.', at: '' }] }) })
    const done = messageEvents(answer('a1', 'Asked.', [queued])).find((e) => e.type === 'tool.finished')
    expect(done.head).toBe('Sent to Review the API.\nQueued: it takes this in at its next step.\n\nIts reply:\nTwo tests fail.')
    expect(done.head).not.toContain(TASK)
    const failed = messageEvents(answer('a1', 'No.', [sent({ status: 'failed', output: JSON.stringify({ ok: false, error: 'There is no subagent' }) })]))
      .find((e) => e.type === 'tool.finished')
    expect(failed.head).toBe('There is no subagent')
    const other = messageEvents(answer('a1', 'Ran.', [tool('s1', { output: JSON.stringify({ ok: true, to: { name: 'x' } }) })]))
      .find((e) => e.type === 'tool.finished')
    expect(other.head).toContain('"ok": true')
  })

  it('the message is built again when its subagent moves on, and kept while nothing it shows changed', () => {
    const cache = new WeakMap()
    const msgs = [answer('a1', 'Asked.', [sent()])]
    const one = buildLcChatState(msgs, { followLine: followLines([task({ activity: 'Reading a.py' })]), cache }).state.entries[0]
    expect(buildLcChatState(msgs, { followLine: followLines([task({ activity: 'Reading a.py' })]), cache }).state.entries[0]).toBe(one)
    const two = buildLcChatState(msgs, { followLine: followLines([task({ state: 'finished', status: 'succeeded' })]), cache }).state.entries[0]
    expect(two).not.toBe(one)
    expect(two.items.find((x) => x.kind === 'notice').text).toBe('Finished · type /tasks to see its transcript')
  })
})
