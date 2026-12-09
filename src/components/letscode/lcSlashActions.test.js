// @vitest-environment jsdom
// What the Let's Code / commands do on the page (ADM-1485): each reuses the page's own data and calls (the model picker's
// model list and pick, the effort levels, the context measurement, each answer's usage, the rename, the person's lists)
// and the server's /btw, /recap, /goal and /output-style endpoints. Answers go to the command panel, never the chat.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { reactive } from 'vue'
import { createSlashActions } from './lcSlashActions'

let chat, api, deps, s
beforeEach(() => {
  localStorage.clear()
  chat = reactive({ messages: [], isBusy: false, reasoningEffort: '', turnMode: 'work', connectionLost: false,
                    contextUsage: null, compactNow: vi.fn(), setTurnMode: vi.fn() })
  api = {
    get: vi.fn(), post: vi.fn(), updateConversation: vi.fn(() => Promise.resolve({ data: {} })),
    getAgentModelOptions: vi.fn(), selectAgentModel: vi.fn(), getAgentReasoningOptions: vi.fn(),
    billingWallet: vi.fn(() => Promise.resolve({ data: { wallet: { balance_usd: '12.40', balance_exact_usd: '12.40987' },
                                                         organization: {}, limits: {} } })),
    getConnectors: vi.fn(), listSchedules: vi.fn(), getWorkflowGraphs: vi.fn(), listAssignableAgentTypes: vi.fn(),
  }
  deps = {
    chat, api, agentId: () => 7, conversationId: () => 61, project: () => ({ branch: 'lets-code/61' }), title: () => 'Login work',
    openTasks: vi.fn(), openPicker: vi.fn(), reloadPicker: vi.fn(), sendLine: vi.fn(), newChat: vi.fn(), openHistory: vi.fn(),
    rewindLast: vi.fn(), newBranch: vi.fn(), viewChanges: vi.fn(), openFile: vi.fn(), go: vi.fn(), onRenamed: vi.fn(),
    clipboard: vi.fn(() => Promise.resolve()), download: vi.fn(), openReport: vi.fn(),
    openForked: vi.fn(() => Promise.resolve()),
  }
  s = createSlashActions(deps)
})

describe('the server commands', () => {
  it('/btw and /recap show the answer in the panel; nothing is sent to the chat', async () => {
    api.post.mockResolvedValueOnce({ data: { answer: 'src/login.vue' } })
    await s.ctx.sideQuestion('btw', 'which file?')
    expect(api.post).toHaveBeenCalledWith('/lets-code/conversations/61/side-question/', { kind: 'btw', question: 'which file?' })
    expect(s.panel.value).toMatchObject({ title: 'Side question (not added to the conversation): which file?', text: 'src/login.vue' })
    api.post.mockResolvedValueOnce({ data: { answer: 'Adding tests; next: run them.' } })
    await s.ctx.sideQuestion('recap')
    expect(s.panel.value).toMatchObject({ title: 'Recap', text: 'Adding tests; next: run them.' })
    expect(deps.sendLine).not.toHaveBeenCalled()
  })

  it('a refusal is said in words, and a chat not started yet is asked for', async () => {
    api.post.mockRejectedValueOnce({ response: { data: { error: 'No model is chosen' } } })
    await s.ctx.sideQuestion('btw', 'why?')
    expect(s.panel.value).toMatchObject({ level: 'warning', text: 'It could not be done: No model is chosen' })
    deps.conversationId = () => null
    s = createSlashActions(deps)
    s.ctx.sideQuestion('recap')
    expect(api.post).toHaveBeenCalledTimes(1)
    expect(s.panel.value.text).toMatch(/send a first message/)
  })

  it('/goal alone shows its status, /goal clear clears it', async () => {
    api.get.mockResolvedValueOnce({ data: { text: 'Goal active: all tests pass' } })
    await s.ctx.goalStatus()
    expect(api.get).toHaveBeenCalledWith('/lets-code/conversations/61/goal/')
    expect(s.panel.value.text).toBe('Goal active: all tests pass')
    api.post.mockResolvedValueOnce({ data: { text: 'Goal cleared: all tests pass' } })
    await s.ctx.goalClear()
    expect(api.post).toHaveBeenCalledWith('/lets-code/conversations/61/goal/', { action: 'clear' })
    expect(s.panel.value.text).toBe('Goal cleared: all tests pass')
  })

  it('/output-style lists the styles to press, and switches by name', async () => {
    api.get.mockResolvedValueOnce({ data: { current: 'Default', styles: [{ name: 'Default', description: 'usual' }, { name: 'Concise', description: 'short' }] } })
    await s.ctx.outputStyle('')
    expect(s.panel.value.rows.map((r) => [r.label, !!r.current])).toEqual([['Default', true], ['Concise', false]])
    api.post.mockResolvedValueOnce({ data: { current: 'Concise', styles: [] } })
    await s.panel.value.rows[1].onClick()
    expect(api.post).toHaveBeenCalledWith('/lets-code/conversations/61/output-style/', { style: 'Concise' })
    expect(s.panel.value.text).toBe('Output style: Concise. It applies from your next message.')
  })
})

describe('the model, the effort and fast mode', () => {
  it('/model alone opens the picker; /model <name> picks it by id or name', async () => {
    s.ctx.model('')
    expect(deps.openPicker).toHaveBeenCalled()
    api.getAgentModelOptions.mockResolvedValueOnce({ data: { models: [{ id: 3, name: 'GPT-5', model_id: 'openai/gpt-5' }] } })
    api.selectAgentModel.mockResolvedValueOnce({ data: { current: { id: 3, name: 'GPT-5' } } })
    await s.ctx.model('openai/GPT-5')
    expect(api.selectAgentModel).toHaveBeenCalledWith(7, 3)
    expect(deps.reloadPicker).toHaveBeenCalled()
    expect(s.panel.value.text).toBe('Model: GPT-5.')
    api.getAgentModelOptions.mockResolvedValueOnce({ data: { models: [] } })
    await s.ctx.model('nope')
    expect(s.panel.value.text).toBe('There is no model "nope" you may use. /model lists them.')
  })

  it('/effort sets the same effort the slider sets, only to a level the model takes', async () => {
    api.getAgentReasoningOptions.mockResolvedValue({ data: { supported: true, enabled: true, levels: ['low', 'high'] } })
    await s.ctx.effort('high')
    expect(chat.reasoningEffort).toBe('high')
    await s.ctx.effort('medium')
    expect(s.panel.value).toMatchObject({ level: 'warning', text: 'This model takes auto, low, high.' })
    expect(chat.reasoningEffort).toBe('high')
    await s.ctx.effort('auto')
    expect(chat.reasoningEffort).toBe('')
  })

  it('/effort offers Extra high and Max where the model takes them, and Off only where it really stops', async () => {
    api.getAgentReasoningOptions.mockResolvedValue({ data: { supported: true, enabled: true, can_turn_off: true,
      default: 'high', levels: ['low', 'medium', 'high', 'xhigh', 'max'] } })
    await s.ctx.effort('')
    expect(s.panel.value.text).toBe('Thinking effort: auto (high). Choose one: /effort auto|off|low|medium|high|xhigh|max.')
    await s.ctx.effort('max')
    expect(chat.reasoningEffort).toBe('max')
    await s.ctx.effort('xhigh')
    expect(chat.reasoningEffort).toBe('xhigh')
    api.getAgentReasoningOptions.mockResolvedValue({ data: { supported: true, enabled: true, can_turn_off: false,
      default: 'high', levels: ['low', 'medium', 'high', 'xhigh', 'max'] } })
    await s.ctx.effort('off')
    expect(s.panel.value).toMatchObject({ level: 'warning', text: 'This model takes auto, low, medium, high, xhigh, max.' })
    expect(chat.reasoningEffort).toBe('xhigh')
  })

  it("/fast switches to the platform's fast model and back to the person's own pick", async () => {
    // Models are named by their UUIDs (ADM-1452): the fast model's id is the one the picker sends back.
    const M3 = '00000000-0000-4000-8000-000000000003'
    const M9 = '00000000-0000-4000-8000-000000000009'
    api.getAgentModelOptions.mockResolvedValueOnce({ data: { current: { id: M3, name: 'GPT-5', yours: true }, fast: { id: M9, name: 'Mini' } } })
    api.selectAgentModel.mockResolvedValueOnce({ data: { current: { id: M9, name: 'Mini' } } })
    await s.ctx.fast('')
    expect(api.selectAgentModel).toHaveBeenLastCalledWith(7, M9)
    api.getAgentModelOptions.mockResolvedValueOnce({ data: { current: { id: M9, name: 'Mini', yours: true }, fast: { id: M9, name: 'Mini' } } })
    api.selectAgentModel.mockResolvedValueOnce({ data: { current: { id: M3, name: 'GPT-5' } } })
    await s.ctx.fast('off')
    expect(api.selectAgentModel).toHaveBeenLastCalledWith(7, M3)
    expect(s.panel.value.text).toBe('Fast mode is off. The chat uses GPT-5 again.')
    api.getAgentModelOptions.mockResolvedValueOnce({ data: { current: { id: M3, name: 'GPT-5' }, fast: {} } })
    await s.ctx.fast('on')
    expect(s.panel.value.level).toBe('warning')
  })
})

describe('the page commands', () => {
  it('/usage adds up the answers and reads the balance; /context shows the measurement with Compact now', async () => {
    chat.messages = [{ role: 'assistant', content: 'x', usage: { prompt_tokens: 1000, completion_tokens: 200, cost_usd: 0.02 } }]
    await s.ctx.usage()
    expect(s.panel.value.text).toContain('This chat: 1 answers')
    expect(s.panel.value.text).toContain('Balance: $12.40.')
    s.panel.value.actions[0].run()
    expect(deps.go).toHaveBeenCalledWith('/dashboard/billing')
    chat.contextUsage = { used: 50000, window: 200000, percent: 25, compactAt: 80 }
    s.ctx.context()
    expect(s.panel.value.text).toMatch(/^25% of the context used/)
    s.panel.value.actions[0].run()
    expect(chat.compactNow).toHaveBeenCalled()
  })

  it('/copy, /rename and /export act on this chat', async () => {
    chat.messages = [{ role: 'assistant', content: 'the answer', status: 'done' }]
    await s.ctx.copy('')
    expect(deps.clipboard).toHaveBeenCalledWith('the answer')
    await s.ctx.rename('Login page')
    expect(api.updateConversation).toHaveBeenCalledWith(61, { title: 'Login page' })
    expect(deps.onRenamed).toHaveBeenCalledWith('Login page')
    api.get.mockResolvedValueOnce({ data: { messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }] } })
    await s.ctx.exportChat()
    expect(api.get).toHaveBeenCalledWith('/conversations/61/', { params: { full: 1 } })
    const [name, md] = deps.download.mock.calls[0]
    expect(name).toBe('Login-work-61.md')
    expect(md).toContain('## You\n\nhi')
  })

  it('the lists show the person\'s own rows with a link to their page', async () => {
    api.getConnectors.mockResolvedValueOnce({ data: { connectors: [{ name: 'GitHub', status: 'connected' }] } })
    await s.ctx.mcp()
    expect(s.panel.value.rows).toEqual([{ label: 'GitHub', detail: 'connected' }])
    s.panel.value.actions[0].run()
    expect(deps.go).toHaveBeenCalledWith('/dashboard/connectors')
    api.listSchedules.mockResolvedValueOnce({ data: [] })
    await s.ctx.schedules()
    expect(s.panel.value.text).toMatch(/^No schedules yet/)
  })

  it('a command for the agent is sent during a turn too (it waits as a message does); /compact and /rewind wait', () => {
    chat.isBusy = true
    s.ctx.sendLine('/init')
    expect(deps.sendLine).toHaveBeenCalledWith('/init')
    expect(s.panel.value).toBe(null)
    s.ctx.compact('the API')
    s.ctx.rewindLast()
    expect(chat.compactNow).not.toHaveBeenCalled()
    expect(deps.rewindLast).not.toHaveBeenCalled()
    expect(s.panel.value.text).toMatch(/Wait for the turn to end/)
    // Commands that only read or open something run at once.
    s.ctx.help()
    expect(s.panel.value.title).toBe('/help')
    chat.isBusy = false
    s.ctx.compact('the API')
    expect(chat.compactNow).toHaveBeenCalledWith('the API')
  })

  it('/help lists every command by group; /status names the model, branch, style and goal', async () => {
    s.ctx.help()
    expect(s.panel.value.groups.map((g) => g.group)).toEqual(['Session', 'Model', 'Context and cost', 'Project', 'Account and help'])
    api.getAgentModelOptions.mockResolvedValueOnce({ data: { current: { id: 3, name: 'GPT-5' } } })
    api.get.mockImplementation((url) => Promise.resolve({ data: url.endsWith('output-style/')
      ? { current: 'Concise' } : { goal: { state: 'active', condition: 'tests pass' } } }))
    await s.ctx.status()
    const rows = Object.fromEntries(s.panel.value.rows.map((r) => [r.label, r.detail]))
    expect(rows).toMatchObject({ Model: 'GPT-5', Branch: 'lets-code/61', 'Output style': 'Concise', Goal: 'tests pass', Balance: '$12.40' })
  })

  it('/usage and /status read the balance where the wallet answer has it, and say plainly when it has none', async () => {
    // Production 2026-12-08: the sidebar showed $3.12 while /usage said "could not be read" (it read a top-level key).
    api.billingWallet.mockResolvedValueOnce({ data: { wallet: { balance_usd: '3.12', balance_exact_usd: '3.1299' } } })
    await s.ctx.usage()
    expect(s.panel.value.text).toContain('Balance: $3.12.')
    api.billingWallet.mockResolvedValueOnce({ data: { balance_usd: '3.12' } })
    await s.ctx.usage()
    expect(s.panel.value.text).toContain('The balance could not be read.')
    api.getAgentModelOptions.mockResolvedValueOnce({ data: { current: { id: 3, name: 'GPT-5' } } })
    api.billingWallet.mockRejectedValueOnce(new Error('offline'))
    await s.ctx.status()
    expect(Object.fromEntries(s.panel.value.rows.map((r) => [r.label, r.detail])).Balance).toBe('not known')
  })
})

// ADM-1482: /bug and /feedback open the report form; /fork asks the server for the copy and opens it in a new tab.
describe('report a problem and fork', () => {
  it('/bug and /feedback open the form with what was typed; a chat not started yet is asked for', () => {
    s.ctx.report('bug', 'the diff is empty')
    s.ctx.report('feedback', '')
    expect(deps.openReport.mock.calls).toEqual([[{ kind: 'bug', args: 'the diff is empty' }], [{ kind: 'feedback', args: '' }]])
    const none = createSlashActions({ ...deps, conversationId: () => null })
    none.ctx.report('bug', 'x')
    expect(deps.openReport).toHaveBeenCalledTimes(2)
    expect(none.panel.value.text).toMatch(/needs a chat/)
  })

  it('/fork posts to the server, opens the copy with the prompt, and says a refusal in words', async () => {
    api.post.mockResolvedValueOnce({ data: { id: 90, title: 'Login work (fork)', working_copy: 'shared', branch: null } })
    await s.ctx.fork('  try the other way ')
    expect(api.post).toHaveBeenCalledWith('/lets-code/conversations/61/fork/', {})
    expect(deps.openForked).toHaveBeenCalledWith({ id: 90, title: 'Login work (fork)', working_copy: 'shared', branch: null },
                                                 'try the other way')
    expect(s.panel.value).toBe(null)
    api.post.mockRejectedValueOnce({ response: { status: 429, data: { error: 'Too many requests.' } } })
    await s.ctx.fork('')
    expect(s.panel.value.text).toMatch(/Too many requests/)
  })

  it('"Fork from here" is the same fork cut at the message, by its saved id', async () => {
    api.post.mockResolvedValueOnce({ data: { id: 91, title: 'Login work (fork)', working_copy: 'shared', branch: null } })
    await s.ctx.fork('', { messageId: 'c9d1c2b4-0000-4000-8000-000000000001' })
    expect(api.post).toHaveBeenCalledWith('/lets-code/conversations/61/fork/',
                                          { message_id: 'c9d1c2b4-0000-4000-8000-000000000001' })
    expect(deps.openForked).toHaveBeenCalledWith(expect.objectContaining({ id: 91 }), '')
  })

  it('/fork waits for the answer being written (it would not be in the copy)', () => {
    chat.isBusy = true
    s.ctx.fork('')
    expect(api.post).not.toHaveBeenCalled()
    expect(s.panel.value.level).toBe('warning')
  })
})

// ADM-1483: /skills and /agents read the project's extensions (the project's, its plugins' and the account's); /plugin
// and /agent-map open their panels.
describe("the project's skills, agent types, plugins and agent map", () => {
  const EXT = {
    skills: [{ name: 'deploy', description: 'Deploy the app', source: 'project' },
             { name: 'fmt:style', description: 'Style rules', source: 'plugin', plugin: 'fmt' },
             { name: 'aadml:release', description: 'Ship a release', source: 'account' }],
    agent_types: [{ name: 'Explore', description: 'Reads', source: 'built-in', tools: null },
                  { name: 'reviewer', description: 'Reviews code', source: 'project', tools: ['CODE_READ_FILE'] },
                  { name: 'fmt:fixer', description: 'Fixes', source: 'plugin', plugin: 'fmt', tools: null }],
    commands: [{ name: 'ship', description: 'Ship it', source: 'project' }],
    warnings: ['.claude/agents/x.md: skipped, it has no description'], sandbox: 'ready',
  }
  let ext
  beforeEach(() => {
    ext = { extensions: vi.fn(() => Promise.resolve({ data: EXT })) }
    deps.repoId = () => 14
    deps.extClient = ext
    deps.onExtensions = vi.fn()
    deps.openPlugins = vi.fn()
    deps.openAgentMap = vi.fn()
    s = createSlashActions(deps)
  })

  it('/skills lists every skill with where it comes from', async () => {
    await s.ctx.skills()
    expect(ext.extensions).toHaveBeenCalledWith(14, 61)
    expect(s.panel.value.rows.map((r) => r.label)).toEqual(['deploy', 'fmt:style', 'aadml:release'])
    expect(s.panel.value.rows[1].detail).toContain('plugin fmt')
    expect(s.panel.value.rows[2].detail).toContain('your account')
    expect(s.panel.value.text).toContain('1 file(s) could not be used')
    expect(deps.onExtensions).toHaveBeenCalledWith(EXT)
  })

  it("/agents lists the built-in and the project's types with their tools", async () => {
    await s.ctx.agents()
    const rows = Object.fromEntries(s.panel.value.rows.map((r) => [r.label, r.detail]))
    expect(rows.Explore).toContain('built-in')
    expect(rows.reviewer).toContain('tools: CODE_READ_FILE')
    expect(rows['fmt:fixer']).toContain("the agent's tools")
    expect(api.listAssignableAgentTypes).not.toHaveBeenCalled()
  })

  it('/plugin opens the Plugins panel; /agent-map opens the map, and needs a chat', () => {
    s.ctx.plugins()
    expect(deps.openPlugins).toHaveBeenCalled()
    s.ctx.agentMap()
    expect(deps.openAgentMap).toHaveBeenCalled()
    deps.conversationId = () => null
    s = createSlashActions(deps)
    s.ctx.agentMap()
    expect(deps.openAgentMap).toHaveBeenCalledTimes(1)
    expect(s.panel.value.text).toMatch(/send a first message/)
  })
})
