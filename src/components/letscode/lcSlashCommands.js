// The Let's Code composer's `/` commands (AADML Code plan 9.9, phase W2), listed by chat-ui's composer `/` menu under
// their group. Each one is something this page really does, through the same code as its button or menu; a command
// the web app cannot carry out (fork, model by name, memory, permissions rules, MCP, hooks) is left out rather than
// faked. The words are in the Let's Code catalogue (messages.js).
import { t } from './messages'

/** name -> { group, run(arg, ctx) }; `ctx` is the panel's handlers. Order here is the menu's order. */
const COMMANDS = [
  { name: 'new', group: 'Session', run: (_a, c) => c.newChat() },
  { name: 'clear', group: 'Session', run: (_a, c) => c.newChat() },
  { name: 'history', group: 'Session', run: (_a, c) => c.openHistory() },
  { name: 'compact', group: 'Session', hint: true, run: (a, c) => c.compact(a) },
  { name: 'rewind', group: 'Session', run: (_a, c) => c.rewindLast() },
  { name: 'chat', group: 'Mode', run: (_a, c) => c.setMode('chat') },
  { name: 'work', group: 'Mode', run: (_a, c) => c.setMode('work') },
  { name: 'plan', group: 'Mode', run: (_a, c) => c.setMode('plan') },
  { name: 'changes', group: 'Project', run: (_a, c) => c.viewChanges() },
  { name: 'branch', group: 'Project', run: (_a, c) => c.newBranch() },
]

/** The menu's rows: chat-ui `SlashCommand` objects. */
export function slashCommands() {
  return COMMANDS.map((c) => ({
    name: c.name,
    description: t(`slash.${c.name}`),
    group: t(`slash.group.${c.group.toLowerCase()}`),
    ...(c.hint ? { argumentHint: t(`slash.${c.name}.hint`) } : {}),
  }))
}

/**
 * A message that is one of the commands (`/compact keep the API notes`) is carried out instead of sent; returns
 * true then. Anything else, a path like `/etc/hosts is wrong` included, is an ordinary message (false).
 */
export function runSlash(text, ctx) {
  const m = /^\/([a-z][a-z-]*)(?:\s+([\s\S]*))?$/.exec(String(text || '').trim())
  if (!m) return false
  const cmd = COMMANDS.find((c) => c.name === m[1])
  if (!cmd) return false
  cmd.run((m[2] || '').trim(), ctx)
  return true
}
