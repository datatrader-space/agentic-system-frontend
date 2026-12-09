// What the Let's Code `/` commands do on this page (ADM-1485): the handlers `runSlash` calls (lcSlashCommands.js). Each
// reuses what the page already has: the model picker and its model list (AgentModelPicker, /agents/<id>/model-options),
// the effort control's levels (/agents/<id>/reasoning-options, the store's `reasoningEffort`), the context ring's
// measurement and Compact now, each answer's usage, the background tasks list, the conversation rename, the person's
// skills, connectors, schedules and workflows, and the server's /btw, /recap, /goal and /output-style endpoints.
//
// What a command answers is shown in the command panel above the message box (LcCommandPanel.vue): never saved in the
// chat, as AADML Code shows its answers as lines that are not part of the conversation.
import { ref } from 'vue'
import { t } from './messages'
import { helpRows, copyTarget, conversationMarkdown, usageTotals } from './lcSlashCommands'
import { fmtTokens, fmtCost } from '@/composables/tokens'
import { balanceText } from '@/utils/money'

const EFFORTS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
const FAST_BACK_KEY = (agentId) => `aadml.lc.fastBack.${agentId}`

function listOf(data, key) {
  if (Array.isArray(data)) return data
  if (data && Array.isArray(data[key])) return data[key]
  if (data && Array.isArray(data.results)) return data.results
  return []
}
function errorText(e) {
  const d = e?.response?.data
  return String((d && (d.error || d.detail)) || e?.message || 'unknown error')
}
/** The balance `/billing/wallet/` answers (the active organization's wallet, ADM-1418), as the sidebar shows it; null
 * when the answer has none. The balance is under `wallet`: reading `balance_usd` at the top said "could not be read"
 * while the sidebar showed it (production, 2026-12-08). */
function walletBalance(data) {
  const v = data?.wallet?.balance_exact_usd
  return v != null && v !== '' ? balanceText(v) : null
}
function rowOf(item, detailKeys = ['description']) {
  const label = String(item?.name || item?.title || item?.display_name || item?.slug || item?.id || '')
  const detail = detailKeys.map((k) => item?.[k]).find((v) => v != null && v !== '')
  return { label, detail: detail != null ? String(detail) : '' }
}

/**
 * The handlers of the `/` commands and the panel they show their answers in.
 * `deps`: { chat, api, agentId (() => id), conversationId (() => id), project (() => {name?, branch}),
 *           title (() => string), openTasks (), openPicker (), reloadPicker (), sendLine (text) => Promise,
 *           newChat, openHistory, rewindLast, newBranch, viewChanges, openFile (path), go (path), onRenamed (title),
 *           clipboard (text) => Promise, download (name, text), openReport ({kind, args}),
 *           openForked (fork, prompt) => Promise, openPermissions (), openHooks () (ADM-1484) }
 */
export function createSlashActions(deps) {
  const panel = ref(null)
  let seq = 0

  function show(p) { panel.value = { id: ++seq, level: 'info', rows: [], ...p }; return panel.value }
  function say(name, text, level = 'info') { show({ title: `/${name}`, text, level }) }
  function close() { panel.value = null }
  /** Runs `work` with the panel saying it is busy; a failure is said in the panel. */
  async function busy(name, work) {
    const mine = show({ title: `/${name}`, text: t('slash.loading'), loading: true })
    try {
      const out = await work()
      if (out && panel.value && panel.value.id === mine.id) show({ title: `/${name}`, ...out })
      else if (panel.value && panel.value.id === mine.id) close()
    } catch (e) {
      if (panel.value && panel.value.id === mine.id) say(name, t('slash.failed', { why: errorText(e) }), 'warning')
    }
  }
  const cid = () => deps.conversationId() || null
  function needChat(name) {
    if (cid()) return false
    say(name, t('slash.needsChat'), 'warning')
    return true
  }

  // ── the server's commands ──
  function sideQuestion(kind, question = '') {
    if (needChat(kind)) return
    if (kind === 'btw' && !String(question).trim()) {
      say('btw', t('slash.btw.usage'))
      return
    }
    return busy(kind, async () => {
      const { data } = await deps.api.post(`/lets-code/conversations/${cid()}/side-question/`, { kind, question })
      return kind === 'recap'
        ? { title: t('slash.answer.recap'), text: data.answer }
        : { title: t('slash.answer.btw', { q: question }), text: data.answer }
    })
  }
  function goalStatus() {
    if (needChat('goal')) return
    return busy('goal', async () => ({ text: (await deps.api.get(`/lets-code/conversations/${cid()}/goal/`)).data.text }))
  }
  function goalClear() {
    if (needChat('goal')) return
    return busy('goal', async () => ({
      text: (await deps.api.post(`/lets-code/conversations/${cid()}/goal/`, { action: 'clear' })).data.text,
    }))
  }
  function outputStyle(arg) {
    if (needChat('output-style')) return
    const url = `/lets-code/conversations/${cid()}/output-style/`
    const listed = (data) => ({
      text: t('slash.output-style.current', { name: data.current }),
      rows: (data.styles || []).map((s) => ({
        label: s.name, detail: s.description, current: s.name === data.current,
        onClick: () => outputStyle(s.name),
      })),
    })
    if (!arg) return busy('output-style', async () => listed((await deps.api.get(url)).data))
    return busy('output-style', async () => {
      const { data } = await deps.api.post(url, { style: arg })
      return { text: t('slash.output-style.done', { name: data.current }) }
    })
  }

  // ── the model, the effort, fast mode (the picker's own data and calls) ──
  async function modelOptions(withModels = false) {
    const { data } = await deps.api.getAgentModelOptions(deps.agentId(), withModels ? { models: 1 } : undefined)
    return data || {}
  }
  async function selectModel(id) {
    const { data } = await deps.api.selectAgentModel(deps.agentId(), id)
    deps.reloadPicker()
    return data || {}
  }
  function model(arg) {
    if (!deps.agentId()) return
    if (!arg) { close(); deps.openPicker(); return }
    return busy('model', async () => {
      const data = await modelOptions(true)
      const want = arg.toLowerCase()
      const list = Array.isArray(data.models) ? data.models : []
      const hit = list.find((m) => String(m.model_id || '').toLowerCase() === want)
        || list.find((m) => String(m.name || '').toLowerCase() === want)
      if (!hit) return { text: t('slash.model.none', { name: arg }), level: 'warning' }
      const after = await selectModel(hit.id)
      return { text: t('slash.model.done', { name: after.current?.name || hit.name }) }
    })
  }
  function effort(arg) {
    if (!deps.agentId()) return
    return busy('effort', async () => {
      const { data } = await deps.api.getAgentReasoningOptions(deps.agentId())
      const o = data || {}
      if (!o.supported || !o.enabled) return { text: t('slash.effort.noControl') }
      // Off only where the model really stops reasoning (some always reason); then the levels it takes, up to Max.
      const allowed = ['auto', ...EFFORTS.filter((e) => (e === 'off' ? !!o.can_turn_off : (o.levels || []).includes(e)))]
      const want = String(arg || '').toLowerCase()
      if (!want) {
        const now = deps.chat.reasoningEffort || (o.default ? `auto (${o.default})` : 'auto')
        return { text: t('slash.effort.now', { level: now, levels: allowed.join('|') }) }
      }
      if (!allowed.includes(want)) return { text: t('slash.effort.takes', { levels: allowed.join(', ') }), level: 'warning' }
      deps.chat.reasoningEffort = want === 'auto' ? '' : want
      return { text: t('slash.effort.done', { level: want }) }
    })
  }
  function fast(arg) {
    if (!deps.agentId()) return
    const a = String(arg || '').toLowerCase()
    if (a && a !== 'on' && a !== 'off') { say('fast', t('slash.fast.usage'), 'warning'); return }
    return busy('fast', async () => {
      const data = await modelOptions(false)
      const fastModel = data.fast && data.fast.id ? data.fast : null
      const current = data.current || null
      const on = !!(fastModel && current && current.id === fastModel.id)
      const turnOn = a ? a === 'on' : !on
      const key = FAST_BACK_KEY(deps.agentId())
      if (turnOn) {
        if (!fastModel) return { text: t('slash.fast.unavailable'), level: 'warning' }
        if (on) return { text: t('slash.fast.already', { name: fastModel.name }) }
        // The pick to go back to: the person's own model, or none (the platform default).
        try { localStorage.setItem(key, JSON.stringify(current && current.yours ? { id: current.id, name: current.name } : null)) } catch { /* private window */ }
        await selectModel(fastModel.id)
        const back = current ? current.name : (data.platform_default?.model_name || '')
        return { text: t('slash.fast.on', { name: fastModel.name, back }) }
      }
      if (!on) return { text: t('slash.fast.offAlready') }
      let back = null
      try { back = JSON.parse(localStorage.getItem(key) || 'null') } catch { back = null }
      const after = await selectModel(back && back.id ? back.id : null)
      try { localStorage.removeItem(key) } catch { /* private window */ }
      return { text: t('slash.fast.off', { name: after.current?.name || back?.name || '' }) }
    })
  }

  // ── context, usage, tasks ──
  function context() {
    const u = deps.chat.contextUsage
    if (!u) { say('context', t('slash.context.none')); return }
    const lines = [t('slash.context.used', { percent: u.percent, used: fmtTokens(u.used), window: fmtTokens(u.window) })]
    if (u.compactAt) lines.push(t('slash.context.compactAt', { at: u.compactAt }))
    show({ title: '/context', text: lines.join('\n'),
           actions: [{ label: t('slash.context.compactNow'), run: () => { close(); deps.chat.compactNow() } }] })
  }
  function usage() {
    return busy('usage', async () => {
      const tot = usageTotals(deps.chat.messages)
      const lines = [t('slash.usage.answers', { n: tot.answers, prompt: fmtTokens(tot.prompt),
                                                 completion: fmtTokens(tot.completion), cached: fmtTokens(tot.cached) })]
      if (tot.priced) lines.push(t('slash.usage.cost', { cost: fmtCost(tot.cost) }))
      try {
        const bal = walletBalance((await deps.api.billingWallet()).data)
        lines.push(bal != null ? t('slash.usage.balance', { balance: bal }) : t('slash.usage.noBalance'))
      } catch { lines.push(t('slash.usage.noBalance')) }
      return { text: lines.join('\n'), actions: [{ label: t('slash.usage.billing'), run: () => deps.go('/dashboard/billing') }] }
    })
  }
  function tasks() { close(); deps.openTasks() }

  // ── the session ──
  async function copy(arg) {
    const r = copyTarget(deps.chat.messages, arg)
    if (!r.ok) { say('copy', r.reason, 'warning'); return }
    try { await deps.clipboard(r.text); say('copy', t('slash.copy.done', { n: r.n })) }
    catch (e) { say('copy', t('slash.failed', { why: errorText(e) }), 'warning') }
  }
  function rename(arg) {
    if (needChat('rename')) return
    const title = String(arg || '').trim()
    if (!title) { say('rename', t('slash.rename.usage'), 'warning'); return }
    return busy('rename', async () => {
      await deps.api.updateConversation(cid(), { title: title.slice(0, 200) })
      deps.onRenamed(title.slice(0, 200))
      return { text: t('slash.rename.done', { title: title.slice(0, 200) }) }
    })
  }
  function exportChat() {
    if (needChat('export')) return
    return busy('export', async () => {
      // The whole thread (the page may hold only its newest messages).
      let messages = deps.chat.messages
      try {
        const { data } = await deps.api.get(`/conversations/${cid()}/`, { params: { full: 1 } })
        const rows = listOf(data, 'messages')
        if (rows.length) messages = rows
      } catch { /* the page's messages are saved instead */ }
      const name = `${(deps.title() || 'chat').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'chat'}-${cid()}.md`
      deps.download(name, conversationMarkdown(messages, deps.title()))
      return { text: t('slash.export.done', { file: name }) }
    })
  }

  // ── the project and the account ──
  function memory() {
    const files = ['AGENTS.md', 'CLAUDE.md']
    show({ title: '/memory', text: t('slash.memory.text'),
           rows: files.map((f) => ({ label: t('slash.memory.open', { file: f }), onClick: () => { close(); deps.openFile(f) } })),
           actions: [{ label: t('slash.memory.knowledge'), run: () => deps.go('/dashboard/knowledge') }] })
  }
  function listing(name, load, { none, open, path, detail }) {
    return busy(name, async () => {
      const rows = (await load()).map((x) => rowOf(x, detail))
      return { text: rows.length ? '' : t(none), rows, actions: [{ label: t(open), run: () => deps.go(path) }] }
    })
  }
  // ── ADM-1483: the project's, its plugins' and the account's skills and agent types (AADML Code's /skills, /agents),
  // read from the project's extensions; /plugin and /agent-map open their panels. ──
  const extClient = () => (deps.extClient ? Promise.resolve(deps.extClient)
    : import('@/services/lcExtensionsApi').then((m) => m.default))
  function sourceOf(x) {
    if (x.source === 'plugin') return t('slash.ext.source.plugin', { name: x.plugin || '' })
    return t(`slash.ext.source.${x.source}`)
  }
  async function extensions() {
    const c = await extClient()
    const { data } = await c.extensions(deps.repoId(), cid())
    if (deps.onExtensions) deps.onExtensions(data)
    return data || {}
  }
  function notes(data) {
    const lines = []
    if (data.sandbox && data.sandbox !== 'ready') lines.push(t('slash.skills.starting'))
    const w = Array.isArray(data.warnings) ? data.warnings : []
    if (w.length) lines.push(t('slash.ext.problems', { n: w.length, first: w[0] }))
    return lines
  }
  function skills() {
    if (!deps.repoId || !deps.repoId()) {
      return listing('skills', async () => listOf((await deps.api.get('/skills/')).data, 'skills'),
        { none: 'slash.skills.none', open: 'slash.mcp.open', path: '/dashboard/connectors?tab=skills', detail: ['description'] })
    }
    return busy('skills', async () => {
      const data = await extensions()
      const list = Array.isArray(data.skills) ? data.skills : []
      const rows = list.map((x) => ({ label: x.name, detail: `${x.description || ''} (${sourceOf(x)})`.trim() }))
      return { text: [rows.length ? t('slash.skills.text') : t('slash.skills.none'), ...notes(data)].join('\n'), rows,
               actions: [{ label: t('slash.mcp.open'), run: () => deps.go('/dashboard/connectors?tab=skills') }] }
    })
  }
  const mcp = () => listing('mcp', async () => listOf((await deps.api.getConnectors()).data, 'connectors'),
    { none: 'slash.mcp.none', open: 'slash.mcp.open', path: '/dashboard/connectors', detail: ['status', 'category', 'description'] })
  const schedules = () => listing('schedule', async () => listOf((await deps.api.listSchedules()).data, 'schedules'),
    { none: 'slash.schedule.none', open: 'slash.schedule.open', path: '/dashboard/schedules', detail: ['schedule', 'cron', 'status'] })
  const workflows = () => listing('workflows', async () => listOf((await deps.api.getWorkflowGraphs()).data, 'workflows'),
    { none: 'slash.workflows.none', open: 'slash.workflows.open', path: '/dashboard/workflow-builder', detail: ['description', 'status'] })
  function agents() {
    if (!deps.repoId || !deps.repoId()) {
      return busy('agents', async () => {
        const rows = listOf((await deps.api.listAssignableAgentTypes()).data, 'types').map((x) => rowOf(x, ['description', 'when_to_use']))
        return { text: rows.length ? '' : t('slash.agents.none'), rows }
      })
    }
    return busy('agents', async () => {
      const data = await extensions()
      const list = Array.isArray(data.agent_types) ? data.agent_types : []
      const rows = list.map((x) => {
        const tools = x.source === 'built-in' ? '' : ` · ${t('slash.ext.tools', { tools: Array.isArray(x.tools) ? (x.tools.join(', ') || '-') : t('slash.ext.allTools') })}`
        return { label: x.name, detail: `${x.description || ''} (${sourceOf(x)}${tools})`.trim() }
      })
      return { text: [rows.length ? t('slash.agents.text') : t('slash.agents.none'), ...notes(data)].join('\n'), rows }
    })
  }
  function plugins() {
    close()
    deps.openPlugins()
  }
  function agentMap() {
    if (needChat('agent-map')) return
    close()
    deps.openAgentMap()
  }
  function status() {
    return busy('status', async () => {
      const unknown = t('slash.status.unknown')
      const rows = []
      let opts = null
      try { opts = deps.agentId() ? await modelOptions(false) : null } catch { opts = null }
      rows.push({ label: t('slash.status.model'), detail: opts?.current?.name || unknown })
      rows.push({ label: t('slash.status.effort'), detail: deps.chat.reasoningEffort || 'auto' })
      rows.push({ label: t('slash.status.mode'), detail: deps.chat.turnMode || unknown })
      const p = deps.project() || {}
      if (p.name) rows.push({ label: t('slash.status.project'), detail: p.name })
      rows.push({ label: t('slash.status.branch'), detail: p.branch || t('slash.status.sharedCopy') })
      rows.push({ label: t('slash.status.chat'), detail: cid() ? `${deps.title() || ''} (${cid()})`.trim() : t('slash.status.newChat') })
      if (cid()) {
        try {
          const [s, g] = await Promise.all([deps.api.get(`/lets-code/conversations/${cid()}/output-style/`),
                                            deps.api.get(`/lets-code/conversations/${cid()}/goal/`)])
          rows.push({ label: t('slash.status.style'), detail: s.data.current })
          rows.push({ label: t('slash.status.goal'), detail: g.data.goal && g.data.goal.state === 'active' ? g.data.goal.condition : t('slash.status.none') })
        } catch { /* left out when the server cannot say */ }
      }
      try {
        const bal = walletBalance((await deps.api.billingWallet()).data)
        rows.push({ label: t('slash.status.balance'), detail: bal != null ? bal : unknown })
      } catch { rows.push({ label: t('slash.status.balance'), detail: unknown }) }
      rows.push({ label: t('slash.status.connection'), detail: deps.chat.connectionLost ? t('chat.reconnecting') : t('chat.connected') })
      return { text: '', rows }
    })
  }
  function help() {
    show({ title: '/help', text: '', groups: helpRows().map((g) => ({
      group: g.group,
      rows: g.commands.map((c) => ({ label: c.label, detail: c.description + (c.aliases.length ? ` (${t('slash.help.also', { aliases: c.aliases.join(', ') })})` : '') })),
    })) })
  }

  // ── report a problem, fork the chat (ADM-1482) ──
  // /bug and /feedback open the report form (LcReportDialog): the server reads this chat, shows what it will send, and
  // files it. A chat not sent yet has nothing to report on.
  function report(kind, args = '') {
    if (needChat(kind)) return
    close()
    deps.openReport({ kind, args: String(args || '') })
  }
  // /fork [prompt]: the server copies this chat into a new one on the same project; it opens in a new tab (the page
  // says so in a notification, since this panel goes with the chat), and the prompt, when given, is its first message
  // there. Not while an answer is being written (it would not be in the copy).
  // "Fork from here" on a message (ADM-1482) is the same fork, cut at that message: `messageId` is its saved id.
  function fork(prompt = '', { messageId = null } = {}) {
    if (needChat('fork')) return
    if (deps.chat.isBusy) { say('fork', t('slash.busy'), 'warning'); return }
    return busy('fork', async () => {
      const body = messageId ? { message_id: String(messageId) } : {}
      const { data } = await deps.api.post(`/lets-code/conversations/${cid()}/fork/`, body)
      await deps.openForked(data, String(prompt || '').trim())
      return null
    })
  }

  // ── what goes to the agent ──
  // A command line for the agent is sent like any message. Sent while a turn runs, it waits as every message sent then
  // waits (the chat shows it queued), and the server runs it as its own turn when the running one ends: a command is
  // never taken into the running turn (as AADML Code queues it).
  function sendLine(text) {
    close()
    return deps.sendLine(text)
  }
  // The two page commands that change the conversation itself wait for the turn to end, as their buttons do.
  function whenIdle(name, run) {
    if (deps.chat.isBusy) { say(name, t('slash.busy'), 'warning'); return }
    close()
    run()
  }

  const ctx = {
    newChat: () => { close(); deps.newChat() },
    openHistory: () => { close(); deps.openHistory() },
    compact: (a) => whenIdle('compact', () => deps.chat.compactNow(a)),
    rewindLast: () => whenIdle('rewind', () => deps.rewindLast()),
    setMode: (m) => deps.chat.setTurnMode(m),
    viewChanges: () => { close(); deps.viewChanges() },
    newBranch: () => deps.newBranch(),
    openPermissions: () => { close(); deps.openPermissions() },
    openHooks: () => { close(); deps.openHooks() },
    say, sendLine, sideQuestion, goalStatus, goalClear, outputStyle, model, effort, fast, context, usage, tasks,
    copy, rename, exportChat, memory, skills, mcp, schedules, workflows, agents, status, help, report, fork,
    plugins, agentMap,
  }
  return { ctx, panel, close, show }
}
