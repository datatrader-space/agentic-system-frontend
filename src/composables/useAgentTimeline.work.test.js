// ADM-1302 — a Work turn's timeline keeps its narration in order with its tool calls, each call's IN and OUT, and a
// snapshot a reload draws the same rows from. A Chat turn's stays as it was.
import { describe, it, expect } from 'vitest'
import { useAgentTimeline } from './useAgentTimeline'
import { workRows, INLINE_IO_CHARS, withoutDiffs, toolName, toolDescription, dotState } from '../components/chat/workRail'

// One Work turn, frame by frame, as the socket sends it: the round's text, then its call (the raw `tool_call` before
// the activity line derived from it), the result, then the next round.
function runTurn(tl, { bigOutput = false } = {}) {
  tl.addText('I will read ', true)
  tl.addText('the file first.')
  tl.ingest({ type: 'agent_status', phase: 'generating', label: 'Generating response' })
  tl.ingest({ type: 'tool_call', tool: 'CODE_READ_FILE', title: 'Read', tool_call_id: 'c1', tool_input: { path: 'src/app.py' } })
  tl.ingest({ type: 'agent_step_started', step_id: 'step_c1', tool_call_id: 'c1', phase: 'reading', label: 'Reading a file' })
  tl.ingest({ type: 'tool_result', tool: 'CODE_READ_FILE', tool_call_id: 'c1', success: true,
              output: bigOutput ? 'z'.repeat(INLINE_IO_CHARS + 10) : 'print(1)', result_ref: 'step:41' })
  tl.ingest({ type: 'agent_step_completed', step_id: 'step_c1', tool_call_id: 'c1', status: 'ok', duration_ms: 1200 })
  tl.addText('The file prints 1.', true)
  tl.ingest({ type: 'agent_turn_summary', final_status: 'completed' })
}

describe('useAgentTimeline — a Work turn', () => {
  it('narration rows sit in order between the tool rows', () => {
    const tl = useAgentTimeline()
    tl.reset('work')
    runTurn(tl)
    const rows = workRows(tl.steps.value)
    expect(rows.map((r) => r.kind)).toEqual(['text', 'tool', 'text'])
    expect(rows[0].step.text).toBe('I will read the file first.')      // the status phase between chunks did not split it
    expect(rows[2].step.text).toBe('The file prints 1.')
  })

  // Live check 2026-12-08: a model that streams reasoning and text interleaved split the answer into one row per chunk
  // ("I / 'll / inspect…", "ident / ify").
  it('a round whose reasoning and text come interleaved keeps its text in ONE row', () => {
    const tl = useAgentTimeline()
    tl.reset('work')
    const chunks = ['I', '’ll', ' inspect the ', 'ident', 'ify function.']
    chunks.forEach((c, i) => {
      tl.ingest({ type: 'reasoning_delta', step_id: `s${i}`, text: 'hmm ' })
      tl.ingest({ type: 'reasoning_done', step_id: `s${i}`, duration_ms: 10 })
      tl.addText(c, i === 0)
    })
    const texts = workRows(tl.steps.value).filter((r) => r.kind === 'text').map((r) => r.step.text)
    expect(texts).toEqual(['I’ll inspect the identify function.'])
  })

  it('a new round or a tool call still starts a new text row after a thought', () => {
    const tl = useAgentTimeline()
    tl.reset('work')
    tl.addText('Reading it.', true)
    tl.ingest({ type: 'tool_call', tool: 'CODE_READ_FILE', title: 'Read', tool_call_id: 'c1', tool_input: { path: 'a.py' } })
    tl.ingest({ type: 'agent_step_started', step_id: 'step_c1', tool_call_id: 'c1', phase: 'reading', label: 'Reading a file' })
    tl.addText('After the call.')
    tl.ingest({ type: 'reasoning_delta', step_id: 'r2', text: 'next round' })
    tl.ingest({ type: 'reasoning_done', step_id: 'r2', duration_ms: 10 })
    tl.addText('Second round.', true)
    expect(workRows(tl.steps.value).map((r) => [r.kind, r.step?.text])).toEqual([
      ['text', 'Reading it.'], ['tool', undefined], ['text', 'After the call.'], ['thought', undefined], ['text', 'Second round.'],
    ])
  })

  it('a call carries its tool, its whole IN and OUT and its ref, even though the raw frame came first', () => {
    const tl = useAgentTimeline()
    tl.reset('work')
    runTurn(tl)
    const row = tl.steps.value.find((s) => s.toolCallId === 'c1')
    expect(row).toMatchObject({ tool: 'CODE_READ_FILE', title: 'Read', input: { path: 'src/app.py' }, output: 'print(1)',
                                ioRef: 'step:41', status: 'ok', durationMs: 1200 })
  })

  it('a result for a row that opens later still lands on it', () => {
    const tl = useAgentTimeline()
    tl.reset('work')
    tl.ingest({ type: 'tool_result', tool: 'A', tool_call_id: 'x', success: false, error: 'boom' })
    tl.ingest({ type: 'agent_step_started', step_id: 'step_x', tool_call_id: 'x', phase: 'using', label: 'Working' })
    expect(tl.steps.value[0]).toMatchObject({ tool: 'A', error: 'boom' })
  })

  it('the snapshot says Work and draws the same rows; a long OUT is kept as its ref', () => {
    const tl = useAgentTimeline()
    tl.reset('work')
    runTurn(tl, { bigOutput: true })
    const live = workRows(tl.steps.value, { finished: true, hasAnswer: true }).map((r) => [r.kind, r.key])
    const snap = JSON.parse(JSON.stringify(tl.snapshot()))           // what persist_turn_meta saves and a reload reads
    expect(snap.mode).toBe('work')
    expect(workRows(snap.steps, { finished: true, hasAnswer: true }).map((r) => [r.kind, r.key])).toEqual(live)
    const row = snap.steps.find((s) => s.toolCallId === 'c1')
    expect(row.output).toBeUndefined()
    expect(row.outputChars).toBe(INLINE_IO_CHARS + 10)
    expect(row.ioRef).toBe('step:41')
    expect(row.input).toEqual({ path: 'src/app.py' })                // short: kept inline
  })

  it('a model that thought in private still shows "Thought for Ns" with no text (its reasoning came encrypted)', () => {
    const tl = useAgentTimeline()
    tl.reset('work')
    tl.ingest({ type: 'reasoning_done', step_id: 'step_h', duration_ms: 2400, hidden: true })
    tl.addText('It is 4.', true)
    const rows = workRows(tl.steps.value)
    expect(rows.map((r) => r.kind)).toEqual(['thought', 'text'])
    expect(rows[0].step.hiddenThought).toBe(true)
    expect(rows[0].step.durationMs).toBe(2400)
    expect(rows[0].step.reasoningText || '').toBe('')
  })

  it('a thought closed with no duration (or 0) keeps its own elapsed time, never "Thought for 0.0s"', () => {
    const tl = useAgentTimeline()
    tl.reset('work')
    tl.ingest({ type: 'reasoning_delta', step_id: 's1', text: 'thinking' })
    const row = tl.steps.value[tl.steps.value.length - 1]
    row.startedAt = Date.now() - 1500
    tl.ingest({ type: 'reasoning_done', step_id: 's1', duration_ms: 0 })
    expect(row.durationMs).toBeGreaterThanOrEqual(1400)
  })

  it('a thought closed with a positive server duration keeps it', () => {
    const tl = useAgentTimeline()
    tl.reset('work')
    tl.ingest({ type: 'reasoning_delta', step_id: 's2', text: 'thinking' })
    tl.ingest({ type: 'reasoning_done', step_id: 's2', duration_ms: 3200 })
    expect(tl.steps.value[tl.steps.value.length - 1].durationMs).toBe(3200)
  })

  it('a reasoning_done without hidden and with no open thought adds nothing', () => {
    const tl = useAgentTimeline()
    tl.reset('work')
    tl.ingest({ type: 'reasoning_done', step_id: 'step_x', duration_ms: 10 })
    expect(workRows(tl.steps.value)).toEqual([])
  })
})

describe('useAgentTimeline — a Chat turn keeps today\'s shape', () => {
  it('keeps no narration and no IN/OUT', () => {
    const tl = useAgentTimeline()
    tl.reset('chat')
    runTurn(tl)
    expect(tl.steps.value.some((s) => s.isText)).toBe(false)
    const row = tl.steps.value.find((s) => s.toolCallId === 'c1')
    expect(row.input).toBeUndefined()
    expect(row.output).toBeUndefined()
    expect(tl.snapshot().mode).toBeUndefined()
  })
})

// ADM-1290, phase 8 live 2026-11-19: a call the person turned down on its card never opened a row (it was not about
// to run), so the rail went from the Write straight to the answer. It stays a step, with why, like Claude Code's
// rejected tool row.
describe('useAgentTimeline — a call that was not run stays a step', () => {
  const declined = { type: 'tool_blocked', tool: 'CODE_RUN_COMMAND', reason: 'blocked_by_policy', title: 'Bash',
                     tool_call_id: 'c9', tool_input: { command: 'rm -rf tmp-delete-me' }, outcome: 'declined' }

  it('a call the person did not approve is a row with its name, its command and why', () => {
    const tl = useAgentTimeline()
    tl.reset('work')
    tl.ingest(declined)
    const row = tl.steps.value.find((s) => s.toolCallId === 'c9')
    expect(row).toMatchObject({ status: 'held', title: 'Bash', input: { command: 'rm -rf tmp-delete-me' },
                                reason: "Not run: you didn't approve it" })
    const [r] = workRows(tl.steps.value)
    expect(r.kind).toBe('tool')
    expect(toolName(r.step)).toBe('Bash')
    expect(toolDescription(r.step)).toBe('rm -rf tmp-delete-me')
    expect(dotState(r.step)).toBe('notrun')
  })

  // ADM-1435: production run b59aa94b's card was closed with its run, and the person was told they had declined it.
  it('a call whose card closed before the person answered never says they did not approve it', () => {
    const tl = useAgentTimeline()
    tl.reset('work')
    tl.ingest({ ...declined, tool_call_id: 'c12', outcome: 'closed' })
    const row = tl.steps.value.find((s) => s.toolCallId === 'c12')
    expect(row.reason).toBe('Not run: the approval card closed before you answered')
  })

  it('a call that waits for the person says so; a rule says it blocked it', () => {
    const tl = useAgentTimeline()
    tl.reset('work')
    tl.ingest({ ...declined, tool_call_id: 'c10', outcome: 'waits' })
    tl.ingest({ ...declined, tool_call_id: 'c11', outcome: '' })
    expect(tl.steps.value.find((s) => s.toolCallId === 'c10').reason).toBe('Not run yet: it waits for your approval')
    expect(tl.steps.value.find((s) => s.toolCallId === 'c11').reason).toBe('Not run: blocked by a rule')
  })

  it('a call whose row is open takes the note on that row, found by its id', () => {
    const tl = useAgentTimeline()
    tl.reset('work')
    tl.ingest({ type: 'tool_call', tool: 'CODE_WRITE_FILE', title: 'Write', tool_call_id: 'c12', tool_input: { path: 'a.txt' } })
    tl.ingest({ type: 'agent_step_started', step_id: 'step_c12', tool_call_id: 'c12', phase: 'tool', label: 'Writing a file' })
    tl.ingest({ type: 'tool_blocked', tool: 'CODE_WRITE_FILE', reason: 'plan_mode', tool_call_id: 'c12' })
    const rows = tl.steps.value.filter((s) => s.toolCallId === 'c12')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'held', reason: 'Not run: plan mode only reads', title: 'Write' })
  })

  it('a Chat turn\'s card reads the note once, as the row\'s label, with no IN', () => {
    const tl = useAgentTimeline()
    tl.reset()
    tl.ingest(declined)
    const row = tl.steps.value.find((s) => s.toolCallId === 'c9')
    expect(row).toMatchObject({ status: 'held', label: "Not run: you didn't approve it", reason: '' })
    expect(row.input).toBeUndefined()
  })
})

// ADM-1478: a file edit's diff (the server's `tool_result.diff`) lands on the row of its call, in any turn mode, and
// the saved timeline keeps it unless it is very long (the server writes a timeline only up to 1 MB).
describe('useAgentTimeline — a file edit keeps its diff', () => {
  const DIFF = { path: 'a.py', added: 1, removed: 1, unified: '--- a/a.py\n+++ b/a.py\n@@ -1 +1 @@\n-x\n+y\n' }
  const edit = (tl, diff, { resultFirst = false } = {}) => {
    const result = { type: 'tool_result', tool: 'CODE_PATCH_FILE', tool_call_id: 'e1', success: true, output: '{"ok":true}', diff }
    if (resultFirst) tl.ingest(result)
    tl.ingest({ type: 'agent_step_started', step_id: 'step_e1', tool_call_id: 'e1', phase: 'editing', label: 'Editing a file' })
    if (!resultFirst) tl.ingest(result)
    tl.ingest({ type: 'agent_step_completed', step_id: 'step_e1', tool_call_id: 'e1', status: 'ok', duration_ms: 300 })
  }

  it('on a Work turn and on a Chat turn, even when the result came before the row opened', () => {
    for (const [mode, resultFirst] of [['work', false], ['', false], ['work', true]]) {
      const tl = useAgentTimeline()
      tl.reset(mode)
      edit(tl, [DIFF, { path: '', unified: 'x' }], { resultFirst })
      expect(tl.steps.value.find((s) => s.toolCallId === 'e1').diff).toEqual([DIFF])
      expect(JSON.parse(JSON.stringify(tl.snapshot())).steps.find((s) => s.toolCallId === 'e1').diff).toEqual([DIFF])
    }
  })

  it('a 200 kB diff stays whole on the row, and the timeline the page saves carries no diff at all', () => {
    const big = { ...DIFF, unified: `@@ -1 +1 @@\n+${'z'.repeat(200_000)}\n` }
    const tl = useAgentTimeline()
    tl.reset('work')
    edit(tl, [big])
    expect(tl.steps.value.find((s) => s.toolCallId === 'e1').diff).toEqual([big])
    const snap = tl.snapshot()
    expect(snap.steps.find((s) => s.toolCallId === 'e1').diff).toEqual([big])       // the open page keeps it
    const saved = withoutDiffs(JSON.parse(JSON.stringify(snap)))                       // what persist_turn_meta sends
    expect(saved.steps.find((s) => s.toolCallId === 'e1')).not.toHaveProperty('diff')
    expect(JSON.stringify(saved).length).toBeLessThan(5000)
    expect(saved.steps.find((s) => s.toolCallId === 'e1')).toMatchObject({ toolCallId: 'e1', status: 'ok' })
  })
})
