// The `/` menu of a Remote Control chat on aadml.com (ADM-1433), like Claude's web chat for a Claude Code session.
//
// It lists ONLY what really works from here:
//  - the commands the PC's engine answers for a message sent from aadml.com (`turn/send` with origin "remote"): the
//    answer comes back as a notice in the chat with the PC's paths masked, or the agent does the work (the skills);
//  - three the page runs itself, with the person signed in to aadml.com: /bug and /feedback (a report to the AADML
//    team) and /export ("Share a link to this session").
// A command the PC runs only on the computer (the clipboard, the window, its folders, its sign-in, a panel) is left
// out. Anything else typed still goes to the PC as a message, which answers or refuses it with the reason.
//
// Why the list is here and not in @aadml/chat-core: this page uses the published chat packages (1.1.0), whose command
// list has no Remote Control view; the PC sends no command list over Remote Control either.

/** The commands the page runs itself (never sent to the PC). `/share` is `/bug`, as in AADML Code. */
export const PAGE_COMMANDS = Object.freeze({ bug: 'bug', share: 'bug', feedback: 'feedback', export: 'export' })

/** The `/` menu rows (chat-ui `SlashCommand`: name, description, argumentHint, group), grouped as AADML Code groups them. */
export const REMOTE_MENU_COMMANDS = Object.freeze([
  { name: 'compact', description: 'Summarize the conversation so far to free context', argumentHint: '[what to keep]', group: 'Session' },
  { name: 'rename', description: 'Rename this session', argumentHint: '<title>', group: 'Session' },
  { name: 'export', description: 'Share a link to this session', group: 'Session' },
  { name: 'btw', description: 'Ask a side question about this session, kept out of the conversation', argumentHint: '[question]', group: 'Session' },
  { name: 'recap', description: 'A one-line summary of this session', group: 'Session' },
  { name: 'goal', description: 'Keep working across turns until a condition holds (clear: stop)', argumentHint: '[condition|clear]', group: 'Session' },
  { name: 'subtask', description: 'Hand a side task to a subagent that has this conversation', argumentHint: '<task>', group: 'Session' },
  { name: 'fork', description: 'Copy this conversation into a new background session on your PC', argumentHint: '[prompt]', group: 'Session' },
  { name: 'stop', description: 'Stop a background session (this one, or the one named)', argumentHint: '[session]', group: 'Session' },
  { name: 'model', description: 'Show the models, or switch to one', argumentHint: '[model]', group: 'Model' },
  { name: 'effort', description: 'Show or set how hard the model thinks', argumentHint: '[level]', group: 'Model' },
  { name: 'plan', description: 'Plan first, change nothing until you approve', argumentHint: '[what to plan]', group: 'Model' },
  { name: 'fast', description: "Fast mode: switch to the platform's fast model (on or off)", argumentHint: '[on|off]', group: 'Model' },
  { name: 'output-style', description: 'List the output styles or switch to one', argumentHint: '[style]', group: 'Model' },
  { name: 'autocompact', description: 'Set how full the context gets before it is summarized', argumentHint: '[auto|<tokens>]', group: 'Model' },
  { name: 'context', description: 'Show what fills the context window, part by part', group: 'Context and cost' },
  { name: 'usage', description: 'Cost of this session and your balance', group: 'Context and cost' },
  { name: 'balance', description: 'Your AADML balance', group: 'Context and cost' },
  { name: 'top-up', description: 'The link to top up your balance', group: 'Context and cost' },
  { name: 'rate-limit-options', description: 'What to do when a rate or balance limit stopped a request', group: 'Context and cost' },
  { name: 'diff', description: 'Review the working-tree changes, staged and unstaged, file by file', group: 'Project' },
  { name: 'code-review', description: 'Review the current diff (or a branch, commit or pull request) for real bugs', argumentHint: '[target] [focus]', group: 'Project' },
  { name: 'security-review', description: 'Review the changes on this branch for security problems', argumentHint: '[focus]', group: 'Project' },
  { name: 'simplify', description: 'Clean up the changed code and apply the fixes', argumentHint: '[target]', group: 'Project' },
  { name: 'verify', description: 'Build and run the app to confirm a change does what it should', argumentHint: '[what changed]', group: 'Project' },
  { name: 'run', description: "Launch and drive this project's app to see a change working", argumentHint: '[what to run or check]', group: 'Project' },
  { name: 'debug', description: "Turn on this session's debug log and troubleshoot with it", argumentHint: '[description]', group: 'Project' },
  { name: 'init', description: 'Write a first AGENTS.md for this project', group: 'Project' },
  { name: 'loop', description: 'Run a prompt again and again, every interval or at a pace the agent picks', argumentHint: '[interval] [prompt]', group: 'Project' },
  { name: 'batch', description: 'A large change in parallel units, each in its own worktree and pull request', argumentHint: '<instruction>', group: 'Project' },
  { name: 'ship', description: 'Commit, push and open a pull request, then watch it and fix checks and comments (never merges)', argumentHint: '[pr]', group: 'Project' },
  { name: 'steward', description: 'Watch your open pull request and fix failed checks, conflicts and comments (never merges)', argumentHint: '[pr]', group: 'Project' },
  { name: 'deep-research', description: 'Search widely, cross-check sources and write a cited report', argumentHint: '<question>', group: 'Project' },
  { name: 'memory', description: 'Show the instruction and memory files in use', group: 'Project' },
  { name: 'permissions', description: 'Show the allow, ask and deny rules', group: 'Project' },
  { name: 'hooks', description: 'Show the hooks', group: 'Project' },
  { name: 'agents', description: 'Show the subagent types', group: 'Project' },
  { name: 'plugin', description: 'Show the plugin marketplaces and plugins', group: 'Project' },
  { name: 'reload-skills', description: 'Read the skill and command folders again', group: 'Project' },
  { name: 'ide', description: 'The editor linked to AADML Code', group: 'Project' },
  { name: 'config', description: 'Show the settings, or set one: /config key=value', argumentHint: '[key=value]', group: 'Settings' },
  { name: 'privacy-settings', description: 'See what usage data is sent, and turn it on or off', argumentHint: '[on|off]', group: 'Settings' },
  { name: 'bug', description: 'Report a problem to the AADML team', argumentHint: '[what went wrong]', group: 'Account and help' },
  { name: 'feedback', description: 'Send product feedback to the AADML team', argumentHint: '[what to tell us]', group: 'Account and help' },
  { name: 'status', description: 'Version, account, balance, model and connections', group: 'Account and help' },
  { name: 'doctor', description: 'Check the setup of AADML Code on your PC', group: 'Account and help' },
  { name: 'help', description: 'What AADML Code can do and how to use it', group: 'Account and help' },
])

/** The page's own command a typed line names (`{ name: 'bug'|'feedback'|'export', args }`), or null (it goes to the PC). */
export function pageCommandOf(text) {
  const m = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(String(text || '').trim())
  if (!m) return null
  const name = PAGE_COMMANDS[m[1].toLowerCase()]
  return name ? { name, args: (m[2] || '').trim() } : null
}

/** The answer text of a turn: its text items (never the thoughts or the tool steps). */
function answerText(items) {
  return items.filter((i) => i.kind === 'text').map((i) => i.text).join('\n\n').trim()
}

/**
 * What a share link shows (`/export`): the person's messages and the agent's answers on this page, oldest first.
 * No thinking, no tool steps, no notices (those carry what the PC said about itself).
 */
export function shareMessages(chat) {
  const out = []
  for (const e of (chat && chat.entries) || []) {
    if (e.kind === 'user' && e.text.trim()) out.push({ role: 'user', content: e.text })
    else if (e.kind === 'turn') {
      const t = answerText(e.items)
      if (t) out.push({ role: 'assistant', content: t })
    }
  }
  return out
}

/** The conversation a report may include (the server's limit is 2 MB; the oldest records go first past it). */
export const REPORT_TRANSCRIPT_MAX = 1_900_000

/**
 * What "Include this conversation" sends with `/bug` or `/feedback`: `{records, omitted}`. Each record is a message,
 * an answer, a tool step (its name and outcome only, never its input or output), a notice or an error.
 */
export function reportTranscript(chat) {
  const records = []
  for (const e of (chat && chat.entries) || []) {
    if (e.kind === 'user') records.push({ role: 'user', text: e.text })
    else if (e.kind === 'event') records.push(itemRecord(e.item))
    else if (e.kind === 'turn') {
      for (const i of e.items) {
        const r = itemRecord(i)
        if (r) records.push(r)
      }
    }
  }
  const kept = records.filter(Boolean)
  let omitted = 0
  while (kept.length && JSON.stringify(kept).length > REPORT_TRANSCRIPT_MAX) {
    kept.shift()
    omitted += 1
  }
  return { records: kept, omitted }
}

function itemRecord(i) {
  if (!i) return null
  if (i.kind === 'text') return i.text.trim() ? { role: 'assistant', text: i.text } : null
  if (i.kind === 'tool') return { role: 'tool', name: i.name, status: i.status }
  if (i.kind === 'subagent') return { role: 'subagent', name: i.agentType, status: i.status }
  if (i.kind === 'notice') return { role: 'notice', text: i.text }
  if (i.kind === 'error') return { role: 'error', code: i.code, text: i.message }
  return null
}

/** Plain words for a failed request to aadml.com (the server's own words when it gave them). */
export function requestErrorText(e, fallback) {
  const r = e && e.response
  if (!r) return `${fallback} Check your connection and try again.`
  const d = r.data || {}
  const said = (d.error && d.error.message) || d.detail
  if (r.status === 429) return said || 'Too many requests. Wait a moment and try again.'
  return said ? String(said) : fallback
}
