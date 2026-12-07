// The Let's Code composer's `/` commands (AADML Code plan 9.9, W2; ADM-1485): AADML Code's commands, with its names,
// groups and words (aadml-code chat-core `commands.ts`), fitted to the web, where the project's code is in its own
// sandbox. Each one is carried out by this page or the server, never faked:
// - a command that asks the agent (/init, /code-review, /security-review, /simplify, /goal <condition>, /subtask,
//   /schedule <description>) is SENT as typed; the server gives the model its prompt (lets_code_commands.expand);
// - /btw and /recap are answered by the server outside the conversation; /goal and /output-style are kept on the chat;
// - the rest are this page's own controls (the model picker, the context ring, the background tasks, history, ...);
// - /bug and /feedback file a report through the server, /fork copies the chat on the server (ADM-1482);
// - /permissions and /hooks open the project's Permissions panel (ADM-1484).
// A command AADML Code has that acts on the person's own computer (/cd, /add-dir, /ide, /terminal-setup, /login, ...)
// is left out. The words are in the Let's Code catalogue (messages.js).
import { t } from './messages'

const GROUPS = ['session', 'model', 'context', 'project', 'account']

/** The words that clear a goal (`/goal clear`), as AADML Code and Claude Code accept them. */
export const GOAL_CLEAR_WORDS = new Set(['clear', 'stop', 'off', 'reset', 'none', 'cancel'])
/** The longest goal condition (the server refuses more). */
export const GOAL_MAX_CHARS = 4000

/**
 * name -> { group, aliases?, hint?, run(arg, ctx, line) }; `ctx` is the panel's handlers (lcSlashActions.js). Order here
 * is the menu's order. `line` is the text as typed (a command sent to the agent goes as typed).
 */
const COMMANDS = [
  // ── Session ──
  { name: 'clear', group: 'session', aliases: ['new', 'reset'], run: (_a, c) => c.newChat() },
  { name: 'compact', group: 'session', hint: true, run: (a, c) => c.compact(a) },
  { name: 'resume', group: 'session', aliases: ['history', 'continue'], run: (_a, c) => c.openHistory() },
  { name: 'rewind', group: 'session', aliases: ['checkpoint', 'undo'], run: (_a, c) => c.rewindLast() },
  { name: 'branch', group: 'session', run: (_a, c) => c.newBranch() },
  // ADM-1482 (AADML Code's /fork): a new chat tab holding a copy of this conversation; this one is left as it is.
  { name: 'fork', group: 'session', hint: true, run: (a, c) => c.fork(a) },
  { name: 'subtask', group: 'session', hint: true,
    run: (a, c, line) => (a ? c.sendLine(line) : c.say('subtask', t('slash.subtask.usage'))) },
  { name: 'btw', group: 'session', hint: true, run: (a, c) => c.sideQuestion('btw', a) },
  { name: 'recap', group: 'session', run: (_a, c) => c.sideQuestion('recap') },
  { name: 'goal', group: 'session', hint: true, run: (a, c, line) => {
    if (!a) return c.goalStatus()
    if (GOAL_CLEAR_WORDS.has(a.toLowerCase())) return c.goalClear()
    if (a.length > GOAL_MAX_CHARS) return c.say('goal', t('slash.goal.tooLong', { n: a.length, max: GOAL_MAX_CHARS }), 'warning')
    return c.sendLine(line)
  } },
  { name: 'copy', group: 'session', hint: true, run: (a, c) => c.copy(a) },
  { name: 'rename', group: 'session', hint: true, run: (a, c) => c.rename(a) },
  { name: 'export', group: 'session', run: (_a, c) => c.exportChat() },
  // ── Model ──
  { name: 'model', group: 'model', hint: true, run: (a, c) => c.model(a) },
  { name: 'effort', group: 'model', hint: true, run: (a, c) => c.effort(a) },
  { name: 'chat', group: 'model', run: (_a, c) => c.setMode('chat') },
  { name: 'work', group: 'model', run: (_a, c) => c.setMode('work') },
  { name: 'plan', group: 'model', hint: true, run: (a, c) => { c.setMode('plan'); if (a) c.sendLine(a) } },
  { name: 'fast', group: 'model', hint: true, run: (a, c) => c.fast(a) },
  { name: 'output-style', group: 'model', hint: true, run: (a, c) => c.outputStyle(a) },
  // ── Context and cost ──
  { name: 'context', group: 'context', run: (_a, c) => c.context() },
  { name: 'usage', group: 'context', aliases: ['cost'], run: (_a, c) => c.usage() },
  { name: 'tasks', group: 'context', aliases: ['bashes'], run: (_a, c) => c.tasks() },
  // ── Project ──
  { name: 'changes', group: 'project', aliases: ['diff'], run: (_a, c) => c.viewChanges() },
  { name: 'memory', group: 'project', run: (_a, c) => c.memory() },
  { name: 'init', group: 'project', run: (_a, c, line) => c.sendLine(line) },
  { name: 'code-review', group: 'project', aliases: ['review'], hint: true, run: (_a, c, line) => c.sendLine(line) },
  { name: 'security-review', group: 'project', hint: true, run: (_a, c, line) => c.sendLine(line) },
  { name: 'simplify', group: 'project', hint: true, run: (_a, c, line) => c.sendLine(line) },
  { name: 'mcp', group: 'project', run: (_a, c) => c.mcp() },
  { name: 'skills', group: 'project', run: (_a, c) => c.skills() },
  { name: 'agents', group: 'project', run: (_a, c) => c.agents() },
  // ADM-1484: the project's permission rules (allow / ask / deny) and its hooks, in the Permissions panel.
  { name: 'permissions', group: 'project', run: (_a, c) => c.openPermissions() },
  { name: 'hooks', group: 'project', run: (_a, c) => c.openHooks() },
  // ADM-1483: the project's plugins (AADML Code's /plugin) and the chat's subagents (its /agent-map).
  { name: 'plugin', group: 'project', aliases: ['plugins', 'marketplace'], run: (_a, c) => c.plugins() },
  { name: 'agent-map', group: 'project', aliases: ['agentmap'], run: (_a, c) => c.agentMap() },
  // ── Account and help ──
  { name: 'schedule', group: 'account', aliases: ['routines'], hint: true,
    run: (a, c, line) => (a ? c.sendLine(line) : c.schedules()) },
  { name: 'workflows', group: 'account', run: (_a, c) => c.workflows() },
  { name: 'status', group: 'account', run: (_a, c) => c.status() },
  // ADM-1482 (AADML Code's /bug and /feedback): a report to the AADML team, shown in full before it is sent.
  { name: 'bug', group: 'account', aliases: ['share'], hint: true, run: (a, c) => c.report('bug', a) },
  { name: 'feedback', group: 'account', hint: true, run: (a, c) => c.report('feedback', a) },
  { name: 'help', group: 'account', run: (_a, c) => c.help() },
]

function row(c) {
  return {
    name: c.name,
    description: t(`slash.${c.name}`),
    group: t(`slash.group.${c.group}`),
    ...(c.hint ? { argumentHint: t(`slash.${c.name}.hint`) } : {}),
  }
}

/**
 * The menu's rows: chat-ui `SlashCommand` objects, grouped in AADML Code's order. `custom` (ADM-1483): the commands of
 * the project's files and its plugins (`.aadml/commands`, `.claude/commands`, `<plugin>:<name>`), from the project's
 * extensions, last in their own group. Typed, such a line is sent to the agent as it is, and the server gives the
 * model the command's instructions; a built-in command of the same name stays the built-in one.
 */
export function slashCommands(custom = []) {
  const builtin = GROUPS.flatMap((g) => COMMANDS.filter((c) => c.group === g)).map(row)
  const taken = new Set(COMMANDS.flatMap((c) => [c.name, ...(c.aliases || [])]))
  const extra = (Array.isArray(custom) ? custom : [])
    .filter((c) => c && typeof c.name === 'string' && c.name && !taken.has(c.name.toLowerCase()))
    .map((c) => ({
      name: c.name,
      description: c.description || (c.plugin ? t('slash.ext.source.plugin', { name: c.plugin }) : t('slash.ext.source.project')),
      group: t('slash.group.custom'),
      ...(c.argument_hint ? { argumentHint: c.argument_hint } : {}),
    }))
  return [...builtin, ...extra]
}

/** The command a name or an alias names (`new` -> `clear`), or null. */
export function findCommand(name) {
  const n = String(name || '').toLowerCase()
  return COMMANDS.find((c) => c.name === n || (c.aliases || []).includes(n)) || null
}

/** `/name rest of line` -> { name, args }; null when the text is not a command line. */
export function parseSlash(text) {
  const m = /^\/([a-z][a-z-]*)(?:\s+([\s\S]*))?$/i.exec(String(text || '').trim())
  return m ? { name: m[1].toLowerCase(), args: (m[2] || '').trim() } : null
}

/**
 * A message that is one of the commands (`/compact keep the API notes`, an alias `/new` included) is carried out instead
 * of sent as it is; returns true then. Anything else, a path like `/etc/hosts is wrong` included, is an ordinary
 * message (false).
 */
export function runSlash(text, ctx) {
  const p = parseSlash(text)
  if (!p) return false
  const cmd = findCommand(p.name)
  if (!cmd) return false
  cmd.run(p.args, ctx, String(text || '').trim())
  return true
}

/** `/help` (as AADML Code's): every command with its words, by group, each with its aliases. */
export function helpRows() {
  return GROUPS.map((g) => ({
    group: t(`slash.group.${g}`),
    commands: COMMANDS.filter((c) => c.group === g).map((c) => ({
      label: `/${c.name}${c.hint ? ` ${t(`slash.${c.name}.hint`)}` : ''}`,
      description: t(`slash.${c.name}`),
      aliases: (c.aliases || []).map((a) => `/${a}`),
    })),
  }))
}

// ── /copy, /export and /usage: from the store's messages ──

/** The chat's answers, latest first: each finished answer's text. */
export function answerTexts(messages) {
  return (Array.isArray(messages) ? messages : [])
    .filter((m) => m && m.role === 'assistant' && m.status !== 'streaming' && String(m.content || '').trim())
    .map((m) => String(m.content).trim())
    .reverse()
}

/** `/copy [N]`: the Nth latest answer (1 = the last), or why there is none. */
export function copyTarget(messages, args) {
  const a = String(args || '').trim()
  if (a && !/^[1-9]\d*$/.test(a)) return { ok: false, reason: t('slash.copy.notNumber', { a }) }
  const n = a ? Number(a) : 1
  const all = answerTexts(messages)
  if (!all.length) return { ok: false, reason: t('slash.copy.none') }
  const text = all[n - 1]
  if (text === undefined) return { ok: false, reason: t(all.length === 1 ? 'slash.copy.onlyOne' : 'slash.copy.only', { n: all.length }) }
  return { ok: true, text, n }
}

/** `/export`: the conversation as Markdown (the person's messages and the answers, in order). */
export function conversationMarkdown(messages, title) {
  const out = [`# ${title || t('chat.tabChat')}`, '']
  for (const m of Array.isArray(messages) ? messages : []) {
    const text = String(m?.content || '').trim()
    if (!text) continue
    if (m.role === 'user') out.push(`## ${t(m.kind === 'system_event' ? 'slash.export.event' : 'slash.export.you')}`, '', text, '')
    else if (m.role === 'assistant') out.push(`## ${t('slash.export.agent')}`, '', text, '')
  }
  return out.join('\n')
}

/** `/usage`: this chat's tokens and cost, added up from each answer's usage (what each answer's line shows). */
export function usageTotals(messages) {
  const tot = { answers: 0, prompt: 0, completion: 0, cached: 0, cost: 0, priced: 0 }
  for (const m of Array.isArray(messages) ? messages : []) {
    const u = m && m.role === 'assistant' ? m.usage : null
    if (!u || typeof u !== 'object') continue
    tot.answers += 1
    tot.prompt += Number(u.prompt_tokens) || 0
    tot.completion += Number(u.completion_tokens) || 0
    tot.cached += Number(u.cached_tokens) || 0
    const cost = Number(u.cost_usd)
    if (u.cost_usd != null && Number.isFinite(cost)) { tot.cost += cost; tot.priced += 1 }
  }
  return tot
}
