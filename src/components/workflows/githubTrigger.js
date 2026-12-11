// ADM-1548: a GitHub trigger (trigger.connector with provider "github"), the way n8n's GitHub Trigger and our Jira
// trigger work. Pure, so every rule is tested without a DOM. The server's contract is agentic-system-backend
// agent/services/workflow_graph/github_events.py (the step's keys) and github_webhooks.py (the webhook AADML adds):
//
//   event_types: []                 GitHub's own X-GitHub-Event names (empty = every event the webhook sends)
//   actions: []                     the payload's `action` must be one of them (empty = every action)
//   repository: 'owner/name'        required when AADML adds the webhook
//   registration: 'dynamic'|'manual'  AADML adds the webhook with the owner's GitHub sign-in, or the person does
//
// A step saved before this has one `event_type` (or a comma list from an import): it reads as that list, and the
// first change writes `event_types` and drops `event_type`. The binding's read-only `github_webhook`
// ({ state, hook_id, repository, events, error, url, registered_at }) says what GitHub was told.

const str = (v) => (typeof v === 'string' ? v : (v == null ? '' : String(v)))

export const GITHUB_PROVIDER = 'github'
export const isGithub = (provider) => str(provider).trim().toLowerCase() === GITHUB_PROVIDER
export const PING = 'ping'
// The keys GithubTriggerSettings draws, never twice by the schema form.
export const GITHUB_KEYS = Object.freeze(['event_type', 'event_types', 'actions', 'repository', 'registration'])
// The server's groups (connector_events.GITHUB_EVENT_GROUPS), in the order the picker shows them.
export const GITHUB_EVENT_GROUPS = Object.freeze(['Code', 'Pull requests', 'Issues', 'CI/CD', 'Releases & deployments',
  'Security', 'Repository & admin', 'Projects & discussions', 'Other'])
export const GITHUB_REGISTRATIONS = Object.freeze([
  { value: 'dynamic', label: 'AADML adds the webhook' },
  { value: 'manual', label: 'I add it myself' },
])
const REPOSITORY = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/

/** "a, b" or ['a', ' b '] -> ['a', 'b'] (distinct, in order). */
export function listOf(value) {
  const parts = Array.isArray(value) ? value : str(value).split(',')
  const out = []
  for (const p of parts) {
    const s = str(p).trim()
    if (s && !out.includes(s)) out.push(s)
  }
  return out
}

/** The step's events: `event_types`, else the older single `event_type`. */
export function githubEventTypes(data) {
  const list = listOf(data?.event_types)
  return list.length ? list : listOf(data?.event_type)
}

/** A Connector event step's events in a few words, for its card: "push", "pull_request +2" (Jira and GitHub keep a
 *  list in `event_types`; another provider names one `event_type`). */
export function connectorEventSummary(data) {
  const list = githubEventTypes(data)
  return list.length > 1 ? `${list[0]} +${list.length - 1}` : (list[0] || '')
}

/** The values that write `event_types` (and drop an older `event_type`). */
export const eventTypesPatch = (list) => ({ event_types: listOf(list), event_type: undefined })

export const githubRepository = (data) => str(data?.repository).trim().replace(/^\/+|\/+$/g, '')
export const isRepository = (value) => REPOSITORY.test(str(value).trim())

/** 'dynamic' | 'manual': the saved choice; absent, 'dynamic' when a repository is named (the server's rule). */
export function githubRegistration(data) {
  const v = str(data?.registration).trim().toLowerCase()
  if (v === 'dynamic' || v === 'manual') return v
  return githubRepository(data) ? 'dynamic' : 'manual'
}

/** Events grouped for the picker, filtered by `query` (label, name or description): [{ id, label, events }] in
 *  GITHUB_EVENT_GROUPS order, empty groups left out; an event with an unknown group goes to Other. */
export function groupGithubEvents(events, query = '') {
  const words = str(query).toLowerCase().split(/\s+/).filter(Boolean)
  const hit = (e) => !words.length || words.every((w) => `${str(e.label)} ${e.event_type} ${str(e.description)}`.toLowerCase().includes(w))
  const groups = GITHUB_EVENT_GROUPS.map((label) => ({ id: label, label, events: [] }))
  for (const e of Array.isArray(events) ? events : []) {
    if (!e?.event_type || !hit(e)) continue
    const own = str(e.group)
    ;(groups.find((g) => g.id === own) || groups[groups.length - 1]).events.push(e)
  }
  return groups.filter((g) => g.events.length)
}

/** The actions the chosen events carry, distinct and sorted, plus any saved one the list does not have. */
export function actionsFor(chosen, events, saved = []) {
  const byType = new Map((events || []).map((e) => [e.event_type, e]))
  const out = new Set()
  for (const t of chosen || []) for (const a of byType.get(t)?.actions || []) out.add(a)
  for (const a of listOf(saved)) out.add(a)
  return [...out].sort()
}

/** The step's problems the page says before a save (the server checks the same: github_events.check). */
export function githubProblems(data) {
  const out = {}
  const repo = githubRepository(data)
  if (repo && !isRepository(repo)) out.repository = 'Write it as owner/name, e.g. octo-org/website.'
  if (githubRegistration(data) === 'dynamic') {
    if (!repo) out.repository = 'Name the repository AADML adds the webhook to.'
    if (!githubEventTypes(data).filter((t) => t !== PING).length) out.event_types = 'Choose the events AADML subscribes the webhook to.'
  }
  return out
}

// The webhook's states (`github_webhook.state` on the binding, read-only), and their words.
export const GITHUB_REGISTRATION_TEXT = Object.freeze({
  registered: { label: 'Registered on GitHub', tone: 'ok', icon: 'lucide:circle-check' },
  pending: { label: 'Adding to GitHub…', tone: 'muted', icon: 'lucide:loader-circle' },
  error: { label: 'GitHub refused', tone: 'bad', icon: 'lucide:circle-alert' },
  not_registered: { label: 'Not on GitHub yet', tone: 'muted', icon: 'lucide:circle-dashed' },
})
/** The binding's webhook (a trigger of doc.meta.triggers: its `github_webhook`). */
export function githubRegistrationOf(binding) {
  const raw = binding?.github_webhook || null
  const state = raw && GITHUB_REGISTRATION_TEXT[raw.state] ? raw.state : 'not_registered'
  const hookId = raw?.hook_id ?? null
  const text = GITHUB_REGISTRATION_TEXT[state]
  return {
    state, ...text, label: state === 'registered' && hookId != null ? `${text.label} (hook id ${hookId})` : text.label,
    hookId, repository: str(raw?.repository), error: str(raw?.error),
  }
}
