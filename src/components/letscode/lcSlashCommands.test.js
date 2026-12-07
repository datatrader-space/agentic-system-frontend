// The Let's Code composer's / commands (AADML Code plan W2, ADM-1485): AADML Code's commands, words and groups, each
// carried out by this page or the server; one that asks the agent is sent as typed.
import { describe, it, expect, vi } from 'vitest'
import { slashCommands, runSlash, findCommand, helpRows, copyTarget, conversationMarkdown, usageTotals } from './lcSlashCommands'

const HANDLERS = ['newChat', 'openHistory', 'compact', 'rewindLast', 'setMode', 'viewChanges', 'newBranch', 'say',
  'sendLine', 'sideQuestion', 'goalStatus', 'goalClear', 'outputStyle', 'model', 'effort', 'fast', 'context', 'usage',
  'tasks', 'copy', 'rename', 'exportChat', 'memory', 'skills', 'mcp', 'schedules', 'workflows', 'agents', 'status', 'help',
  'report', 'fork', 'openPermissions', 'openHooks', 'plugins', 'agentMap']
const ctx = () => Object.fromEntries(HANDLERS.map((k) => [k, vi.fn()]))

describe('the / commands', () => {
  it("are AADML Code's, by group in its order, each with words of its own", () => {
    const list = slashCommands()
    const byGroup = {}
    for (const c of list) (byGroup[c.group] ||= []).push(c.name)
    expect(Object.keys(byGroup)).toEqual(['Session', 'Model', 'Context and cost', 'Project', 'Account and help'])
    expect(byGroup.Session).toEqual(['clear', 'compact', 'resume', 'rewind', 'branch', 'fork', 'subtask', 'btw', 'recap',
      'goal', 'copy', 'rename', 'export'])
    expect(byGroup.Model).toEqual(['model', 'effort', 'chat', 'work', 'plan', 'fast', 'output-style'])
    expect(byGroup['Context and cost']).toEqual(['context', 'usage', 'tasks'])
    expect(byGroup.Project).toEqual(['changes', 'memory', 'init', 'code-review', 'security-review', 'simplify', 'mcp',
      'skills', 'agents', 'permissions', 'hooks', 'plugin', 'agent-map'])
    expect(byGroup['Account and help']).toEqual(['schedule', 'workflows', 'status', 'bug', 'feedback', 'help'])
    for (const c of list) {
      expect(c.description).not.toMatch(/^slash\./)
      if (c.argumentHint !== undefined) expect(c.argumentHint).not.toMatch(/^slash\./)
    }
    // The composer's menu shows at most 50 rows: every command fits.
    expect(list.length).toBeLessThanOrEqual(50)
    expect(list.find((c) => c.name === 'compact').argumentHint).toBe('[what to keep]')
    expect(list.find((c) => c.name === 'goal').description).toBe('Keep working across turns until a condition holds (clear: stop)')
    expect(JSON.stringify(list)).not.toMatch(/credit/i)
  })

  it('a command that asks the agent is sent as typed', () => {
    const c = ctx()
    for (const line of ['/init', '/code-review --fix', '/review 1234', '/security-review auth', '/simplify src',
      '/subtask find the callers', '/goal all tests pass', '/schedule every day at 9 run the tests']) {
      expect(runSlash(line, c)).toBe(true)
    }
    expect(c.sendLine.mock.calls.map((x) => x[0])).toEqual(['/init', '/code-review --fix', '/review 1234',
      '/security-review auth', '/simplify src', '/subtask find the callers', '/goal all tests pass',
      '/schedule every day at 9 run the tests'])
  })

  it('a command without what it needs is answered here, never sent', () => {
    const c = ctx()
    runSlash('/subtask', c); runSlash('/goal', c); runSlash('/goal clear', c); runSlash('/goal STOP', c)
    runSlash('/schedule', c); runSlash(`/goal ${'x'.repeat(4001)}`, c)
    expect(c.sendLine).not.toHaveBeenCalled()
    expect(c.goalStatus).toHaveBeenCalledTimes(1)
    expect(c.goalClear).toHaveBeenCalledTimes(2)
    expect(c.schedules).toHaveBeenCalledTimes(1)
    expect(c.say.mock.calls.map((x) => x[0])).toEqual(['subtask', 'goal'])
  })

  it('each runs its handler; aliases run the command they name', () => {
    const c = ctx()
    runSlash('/compact keep the API notes', c)
    expect(c.compact).toHaveBeenCalledWith('keep the API notes')
    runSlash('/plan', c); runSlash('/work', c); runSlash('/chat', c)
    expect(c.setMode.mock.calls.map((x) => x[0])).toEqual(['plan', 'work', 'chat'])
    runSlash('/plan add a login page', c)
    expect(c.sendLine).toHaveBeenCalledWith('add a login page')
    for (const l of ['/clear', '/new', '/reset']) runSlash(l, c)
    expect(c.newChat).toHaveBeenCalledTimes(3)
    for (const l of ['/resume', '/history', '/continue']) runSlash(l, c)
    expect(c.openHistory).toHaveBeenCalledTimes(3)
    runSlash('/undo', c); runSlash('/diff', c); runSlash('/cost', c); runSlash('/bashes', c); runSlash('/branch', c)
    for (const k of ['rewindLast', 'viewChanges', 'usage', 'tasks', 'newBranch']) expect(c[k]).toHaveBeenCalledTimes(1)
    runSlash('/btw what changed?', c); runSlash('/recap', c)
    expect(c.sideQuestion.mock.calls).toEqual([['btw', 'what changed?'], ['recap']])
    runSlash('/model gpt-5', c); runSlash('/effort high', c); runSlash('/fast on', c); runSlash('/output-style Concise', c)
    expect([c.model, c.effort, c.fast, c.outputStyle].map((f) => f.mock.calls[0][0])).toEqual(['gpt-5', 'high', 'on', 'Concise'])
    runSlash('/copy 2', c); runSlash('/rename Login work', c)
    expect([c.copy.mock.calls[0][0], c.rename.mock.calls[0][0]]).toEqual(['2', 'Login work'])
    for (const [line, k] of [['/context', 'context'], ['/export', 'exportChat'], ['/memory', 'memory'], ['/skills', 'skills'],
      ['/mcp', 'mcp'], ['/agents', 'agents'], ['/workflows', 'workflows'], ['/status', 'status'], ['/help', 'help']]) {
      runSlash(line, c)
      expect(c[k]).toHaveBeenCalledTimes(1)
    }
    expect(findCommand('ROUTINES').name).toBe('schedule')
  })

  it("/permissions and /hooks open the project's Permissions panel (ADM-1484)", () => {
    const c = ctx()
    expect(runSlash('/permissions', c)).toBe(true)
    expect(runSlash('/hooks', c)).toBe(true)
    expect(c.openPermissions).toHaveBeenCalledTimes(1)
    expect(c.openHooks).toHaveBeenCalledTimes(1)
  })

  it('anything else is an ordinary message: a path, an unknown command, text', () => {
    const c = ctx()
    for (const x of ['/etc/hosts is wrong', '/frobnicate now', 'fix /compact', 'hello', '/']) expect(runSlash(x, c)).toBe(false)
    expect(Object.values(c).some((f) => f.mock.calls.length)).toBe(false)
  })

  it('/help lists every command with its words and aliases, by group', () => {
    const rows = helpRows()
    expect(rows.map((g) => g.group)).toEqual(['Session', 'Model', 'Context and cost', 'Project', 'Account and help'])
    const clear = rows[0].commands[0]
    expect(clear).toEqual({ label: '/clear', description: expect.stringContaining('new session'), aliases: ['/new', '/reset'] })
    expect(rows.flatMap((g) => g.commands).length).toBe(slashCommands().length)
  })
})

describe('/copy, /export and /usage read the chat', () => {
  const msgs = [
    { role: 'user', content: 'add a test' },
    { role: 'assistant', content: 'First answer', status: 'done', usage: { prompt_tokens: 100, completion_tokens: 20, cached_tokens: 50, cost_usd: 0.01 } },
    { role: 'user', kind: 'system_event', content: '[Goal] Not met yet' },
    { role: 'assistant', content: 'Second answer', status: 'done', usage: { prompt_tokens: 200, completion_tokens: 30 } },
    { role: 'assistant', content: 'still typing', status: 'streaming' },
  ]
  it('copies the Nth latest finished answer, or says why not', () => {
    expect(copyTarget(msgs, '')).toEqual({ ok: true, text: 'Second answer', n: 1 })
    expect(copyTarget(msgs, '2')).toEqual({ ok: true, text: 'First answer', n: 2 })
    expect(copyTarget(msgs, '3')).toEqual({ ok: false, reason: 'There are only 2 answers in this session.' })
    expect(copyTarget(msgs, 'two').ok).toBe(false)
    expect(copyTarget([], '')).toEqual({ ok: false, reason: 'There is no answer to copy yet.' })
  })
  it('exports the conversation as Markdown, in order', () => {
    const md = conversationMarkdown(msgs, 'Login work')
    expect(md.startsWith('# Login work\n')).toBe(true)
    expect(md.indexOf('## You\n\nadd a test')).toBeLessThan(md.indexOf('## Coding Agent\n\nFirst answer'))
    expect(md).toContain('## Event\n\n[Goal] Not met yet')
  })
  it("adds up the answers' tokens and the cost of those that carry one", () => {
    expect(usageTotals(msgs)).toEqual({ answers: 2, prompt: 300, completion: 50, cached: 50, cost: 0.01, priced: 1 })
  })
})

// ADM-1482: AADML Code's /bug (alias /share), /feedback and /fork, with its words.
describe('report a problem and fork', () => {
  it('/bug, /share and /feedback open the report form with what was typed; /fork forks with its prompt', () => {
    const c = ctx()
    runSlash('/bug the diff is empty', c); runSlash('/share', c); runSlash('/feedback love the review tab', c)
    expect(c.report.mock.calls).toEqual([['bug', 'the diff is empty'], ['bug', ''], ['feedback', 'love the review tab']])
    runSlash('/fork', c); runSlash('/fork try the other approach', c)
    expect(c.fork.mock.calls).toEqual([[''], ['try the other approach']])
    expect(c.sendLine).not.toHaveBeenCalled()
    const rows = slashCommands()
    expect(rows.find((r) => r.name === 'bug')).toMatchObject({ description: 'Report a problem to the AADML team',
                                                                argumentHint: '[what went wrong]' })
    expect(rows.find((r) => r.name === 'feedback').description).toBe('Send product feedback to the AADML team (the same form as /bug)')
    expect(rows.find((r) => r.name === 'fork')).toMatchObject({ description: 'Copy this conversation into a new chat; keep working here',
                                                                 argumentHint: '[prompt]' })
    expect(helpRows().flatMap((g) => g.commands).find((x) => x.label.startsWith('/bug')).aliases).toEqual(['/share'])
  })
})

// ADM-1483: the project's and its plugins' commands join the menu in their own group; a built-in name stays built-in.
describe("the project's commands in the menu", () => {
  it('are listed last, in their own group, never over a built-in command', () => {
    const list = slashCommands([{ name: 'ship', description: 'Ship it', argument_hint: '<version>' },
                                { name: 'fmt:check', plugin: 'fmt' }, { name: 'review', description: 'mine' }])
    const custom = list.filter((c) => c.group === 'This project')
    expect(custom.map((c) => c.name)).toEqual(['ship', 'fmt:check'])
    expect(custom[0].argumentHint).toBe('<version>')
    expect(custom[1].description).toBe('plugin fmt')
    expect(list.filter((c) => c.name === 'review').length).toBe(0)
  })
  it('a line of a project command is not run on the page: it goes to the agent', () => {
    const c = ctx()
    expect(runSlash('/fmt:check src', c)).toBe(false)
    expect(runSlash('/plugin', c)).toBe(true)
    expect(c.plugins).toHaveBeenCalled()
    expect(runSlash('/agent-map', c)).toBe(true)
    expect(c.agentMap).toHaveBeenCalled()
  })
})
