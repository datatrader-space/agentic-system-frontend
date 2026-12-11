// ADM-1520 (Automius gaps): the shapes the Automius pieces of the builder read and write, in ONE module. Pure, so
// every rule is tested without a DOM. The backend's contract is agentic-docs/AUTOMIUS_WORKFLOW_GAPS_PLAN.md (section 9,
// "Step contracts for the frontend") in agentic-system-backend; a name that changes there changes here only.
//
//   - the step types (Claim once, Visual diff, Roll back deployment, Smoke check);
//   - a Jira trigger's events, grouped, and its data keys (plan §1.4, §9);
//   - the retry connection ("retry from step X", plan §4): { id, source, target, type: 'retry',
//     data: { max_retries: 1..3, when: 'failed' | 'contract_missed' } };
//   - the AI Agent step's code_workspace (plan §3): a project id, a {{ }} template, or { from, map, default };
//   - what the preview link (plan §5) and the Visual diff step (plan §6) return;
//   - a run attempt's "attempt N of M" in a retry loop;
//   - the dashboard answer (plan §8).

// ── step types ──
export const CLAIM_TYPE = 'logic.claim'
export const VISUAL_DIFF_TYPE = 'action.visual_diff'
export const ROLLBACK_TYPE = 'action.rollback_deployment'
export const SMOKE_CHECK_TYPE = 'action.smoke_check'
export const CLAIM_BRANCHES = Object.freeze(['claimed', 'already_claimed'])

const str = (v) => (typeof v === 'string' ? v : (v == null ? '' : String(v)))

// ── Jira trigger (trigger.connector with provider "jira") ──
export const JIRA_PROVIDER = 'jira'
export const isJira = (provider) => str(provider).trim().toLowerCase() === JIRA_PROVIDER

// The event groups, in the order the picker shows them, each with the Jira event-name prefixes it holds (plan §1.1,
// Atlassian's "Webhooks" page). An event the server sends with its own `group` keeps it.
export const JIRA_EVENT_GROUPS = Object.freeze([
  { id: 'issues', label: 'Issues', prefixes: ['jira:issue_', 'issue_property_'] },
  { id: 'comments', label: 'Comments', prefixes: ['comment_'] },
  { id: 'worklogs', label: 'Worklogs', prefixes: ['worklog_'] },
  { id: 'attachments', label: 'Attachments', prefixes: ['attachment_'] },
  { id: 'links', label: 'Links', prefixes: ['issuelink_'] },
  { id: 'sprints', label: 'Sprints', prefixes: ['sprint_'] },
  { id: 'boards', label: 'Boards', prefixes: ['board_'] },
  { id: 'versions', label: 'Versions', prefixes: ['jira:version_', 'version_'] },
  { id: 'projects', label: 'Projects', prefixes: ['project_'] },
  { id: 'users', label: 'Users', prefixes: ['user_'] },
  { id: 'filters', label: 'Filters', prefixes: ['filter_'] },
  { id: 'issue_types', label: 'Issue types', prefixes: ['issuetype_'] },
  { id: 'options', label: 'Options', prefixes: ['option_'] },
])
const OTHER_GROUP = { id: 'other', label: 'Other events' }
// The server's group names (plan §1.1 table) -> the picker's group ids.
const SERVER_GROUPS = {
  issue: 'issues', 'issue property': 'issues', comment: 'comments', worklog: 'worklogs', attachment: 'attachments',
  'issue link': 'links', sprint: 'sprints', board: 'boards', version: 'versions', project: 'projects', user: 'users',
  options: 'options', filter: 'filters', 'issue type': 'issue_types',
}

/** The group id of one Jira event ({ event_type, group? }). */
export function jiraEventGroup(event) {
  const own = str(event?.group).trim().toLowerCase().replace(/_/g, ' ')
  if (own) {
    const known = SERVER_GROUPS[own] || JIRA_EVENT_GROUPS.find((g) => g.id === own.replace(/ /g, '_') || g.label.toLowerCase() === own)?.id
    if (known) return known
  }
  const name = str(event?.event_type).toLowerCase()
  return JIRA_EVENT_GROUPS.find((g) => g.prefixes.some((p) => name.startsWith(p)))?.id || OTHER_GROUP.id
}

/** Events grouped for the picker: [{ id, label, events }] in JIRA_EVENT_GROUPS order, empty groups left out. Every
 *  event is kept, in the order the server sent it. */
export function groupJiraEvents(events) {
  const groups = [...JIRA_EVENT_GROUPS, OTHER_GROUP].map((g) => ({ id: g.id, label: g.label, events: [] }))
  for (const e of Array.isArray(events) ? events : []) {
    if (!e?.event_type) continue
    groups.find((g) => g.id === jiraEventGroup(e)).events.push(e)
  }
  return groups.filter((g) => g.events.length)
}

/** The `connectorEvents` option list (the registry's Jira `event_types` field): every event of the apps catalog for
 *  `provider`, once per event type, in the catalog's order, as [event_type, label]. */
export function connectorEventOptions(apps, provider) {
  const want = str(provider).trim().toLowerCase()
  if (!want) return []
  const seen = new Set()
  const out = []
  for (const app of Array.isArray(apps) ? apps : []) {
    for (const e of Array.isArray(app?.events) ? app.events : []) {
      if (!e?.event_type || str(e.provider).toLowerCase() !== want || seen.has(e.event_type)) continue
      seen.add(e.event_type)
      out.push([e.event_type, str(e.label) || e.event_type])
    }
  }
  return out
}

/** Whether Jira can register this event as a dynamic webhook: the apps catalog's `registration` ('dynamic' | 'admin',
 *  backend connector_events.jira_events), or a `dynamic` flag; unknown = yes. */
export const isDynamicEvent = (e) => e?.registration !== 'admin' && e?.dynamic !== false

// A Jira trigger's data keys (plan §9), next to provider and connection:
//   event_types: []                 the events (empty = every event)
//   registration: 'dynamic'|'admin' who registers the webhook in Jira
//   projects, issue_types, labels, statuses: []   every list empty = any
//   jql: ''                         dynamic registration only (Jira evaluates it)
//   command_prefix: '@automius'     a comment starting with it gives {{trigger.command}} and {{trigger.command_text}}
//   commands_only: bool             a comment without the prefix does not start the workflow
//   resume_statuses: []             a comment on an issue in one of them starts it again ({{trigger.resumed}} true)
//   one_run_per_issue: bool         default true (absent = true): skip an event for an issue with a running run (ADM-1548)
export const JIRA_FILTER_LISTS = Object.freeze([
  { key: 'projects', label: 'Projects', placeholder: 'ABC, WEB…', help: 'Project keys. Empty: every project.' },
  { key: 'issue_types', label: 'Issue types', placeholder: 'Bug, Story…', help: 'Empty: every issue type.' },
  { key: 'labels', label: 'Labels', placeholder: 'automius…', help: 'The issue has at least one of them. Empty: any labels.' },
  { key: 'statuses', label: 'Statuses', placeholder: 'To Do, Ready for AI…', help: 'Empty: any status.' },
])
export const DEFAULT_PREFIX = '@automius'
export const COMMAND_EVENTS = Object.freeze(['comment_created', 'comment_updated'])
export const REGISTRATIONS = Object.freeze([
  { value: 'dynamic', label: 'AADML registers it' },
  { value: 'admin', label: 'A Jira admin adds it' },
])

/** "ABC, WEB" or ['ABC', ' WEB '] -> ['ABC', 'WEB'] (distinct, in order). */
export function splitList(value) {
  const parts = Array.isArray(value) ? value : str(value).split(',')
  const out = []
  for (const p of parts) {
    const s = str(p).trim()
    if (s && !out.includes(s)) out.push(s)
  }
  return out
}

/** The prefix as typed, checked: one word starting with @ (letters, digits, _ . -). '' when not valid. */
export function readPrefix(value) {
  const s = str(value).trim()
  if (!s) return ''
  return /^@[A-Za-z0-9_.-]{1,40}$/.test(s) ? s : ''
}

/** The registration the step needs: 'admin' as soon as one chosen event is admin-only (Jira's rule, plan §1.2). */
export function neededRegistration(chosen, events) {
  const byType = new Map((events || []).map((e) => [e.event_type, e]))
  return (chosen || []).some((t) => byType.has(t) && !isDynamicEvent(byType.get(t))) ? 'admin' : 'dynamic'
}

// The webhook registration's states (`config.jira_webhook.state` on the binding, read-only), and their words.
export const REGISTRATION_TEXT = Object.freeze({
  registered: { label: 'Registered', tone: 'ok', icon: 'lucide:circle-check' },
  pending: { label: 'Registering…', tone: 'muted', icon: 'lucide:loader-circle' },
  expiring: { label: 'Expires soon', tone: 'warn', icon: 'lucide:clock-alert' },
  expired: { label: 'Expired', tone: 'bad', icon: 'lucide:circle-alert' },
  error: { label: 'Registration failed', tone: 'bad', icon: 'lucide:circle-alert' },
  not_registered: { label: 'Not registered', tone: 'muted', icon: 'lucide:circle-dashed' },
})
/** The binding's registration (a trigger of doc.meta.triggers: its `jira_webhook` or `config.jira_webhook`). */
export function registrationOf(binding) {
  const raw = binding?.jira_webhook || binding?.config?.jira_webhook || null
  const state = raw && REGISTRATION_TEXT[raw.state] ? raw.state : 'not_registered'
  return { state, ...REGISTRATION_TEXT[state], error: str(raw?.error), expiresAt: raw?.expires_at || null }
}

// ── the retry connection (plan §4) ──
export const RETRY_EDGE = 'retry'
export const RETRY_MAX = 3
export const RETRY_WHEN = Object.freeze([
  { value: 'failed', label: 'This step fails' },
  { value: 'contract_missed', label: 'Its output misses the contract' },
])
export const isRetryEdge = (e) => e?.type === RETRY_EDGE
const isTriggerType = (t) => str(t).startsWith('trigger.')

/** A retry connection's settings, clamped: { max: 1..3, when }. */
export function retrySettings(edge) {
  const d = edge?.data && typeof edge.data === 'object' ? edge.data : {}
  const n = Number(d.max_retries)
  const max = Number.isInteger(n) ? Math.min(Math.max(n, 1), RETRY_MAX) : 1
  const when = RETRY_WHEN.some((w) => w.value === d.when) ? d.when : 'failed'
  return { max, when }
}

/** The ids upstream of `nodeId` over the forward connections only (a retry connection is not data flow). */
export function forwardAncestors(nodeId, edges) {
  const parents = new Map()
  for (const e of edges || []) {
    if (isRetryEdge(e)) continue
    if (e.sourceHandle === 'attach' || str(e.targetHandle).startsWith('ai_')) continue
    if (!parents.has(e.target)) parents.set(e.target, [])
    parents.get(e.target).push(e.source)
  }
  const seen = new Set()
  const stack = [...(parents.get(nodeId) || [])]
  while (stack.length) {
    const id = stack.pop()
    if (seen.has(id) || id === nodeId) continue
    seen.add(id)
    stack.push(...(parents.get(id) || []))
  }
  return seen
}

/** What is wrong with a retry connection, in words ('' when nothing), as the server checks it (compile
 *  `_check_retry_edges`): the target is the step itself or one BEFORE it, never a trigger; 1..3; when; one per step. */
export function retryEdgeProblem(edge, { nodes = [], edges = [] } = {}) {
  if (!isRetryEdge(edge)) return ''
  const source = nodes.find((n) => n.id === edge.source)
  const target = nodes.find((n) => n.id === edge.target)
  if (!source || !target) return 'The step to retry from is no longer in this workflow.'
  if (isTriggerType(target.type) || isTriggerType(source.type)) return 'A trigger cannot be retried or retry another step.'
  if (edge.target !== edge.source && !forwardAncestors(edge.source, edges).has(edge.target)) {
    return 'A retry goes back to a step that runs before this one. That step does not any more.'
  }
  const d = edge.data || {}
  const n = Number(d.max_retries)
  if (typeof d.max_retries === 'boolean' || !Number.isInteger(n) || n < 1 || n > RETRY_MAX) return `Retries must be 1 to ${RETRY_MAX}.`
  if (!RETRY_WHEN.some((w) => w.value === d.when)) return 'Choose when the retry happens.'
  if (edges.filter((e) => isRetryEdge(e) && e.source === edge.source).length > 1) return 'A step has one retry. Remove the other one.'
  return ''
}

/** The steps a retry from `nodeId` may go back to: the step itself, then every non-trigger step before it, in the
 *  workflow's order. */
export function retryTargets(nodeId, nodes, edges) {
  const up = forwardAncestors(nodeId, edges)
  return (nodes || []).filter((n) => (n.id === nodeId || up.has(n.id)) && !isTriggerType(n.type))
}

/** A new retry connection's id (unique among `taken`). */
export function retryEdgeId(source, target, taken = []) {
  const base = `retry_${source}_${target}`
  let id = base
  for (let i = 2; taken.includes(id); i += 1) id = `${base}_${i}`
  return id
}

/** The label a retry connection carries on the canvas. */
export function retryLabel(edge) {
  const { max, when } = retrySettings(edge)
  return `Retry ${max === 1 ? 'once' : `up to ${max} times`}${when === 'contract_missed' ? ' on contract miss' : ' on failure'}`
}

// A retry supersedes the attempts of its steps with the reason "retry from <target> (<k> of <max>)" (executor
// `_retry_from`), and a live tick carries `retry: { attempt, max_retries }`.
const RETRY_REASON = /^retry from .+ \((\d+) of (\d+)\)$/

/**
 * "attempt N of M" for each attempt of a run that ran in a retry loop, by index ('' for the others). `attempts` are the
 * run's timeline rows in order ({ node_id, superseded, superseded_reason, retry? }). A row superseded by retry k of m
 * was pass k of m + 1; the next row of the same step is pass k + 1.
 */
export function retryPasses(attempts) {
  const next = new Map()   // node id -> { pass, total } of its next row
  return (attempts || []).map((a) => {
    const live = a?.retry && typeof a.retry === 'object' ? a.retry : null
    if (live && Number.isInteger(Number(live.attempt)) && Number.isInteger(Number(live.max_retries))) {
      return `attempt ${Number(live.attempt)} of ${Number(live.max_retries) + 1}`
    }
    const m = RETRY_REASON.exec(str(a?.superseded_reason))
    if (a?.superseded && m) {
      const k = Number(m[1])
      const total = Number(m[2]) + 1
      next.set(a.node_id, { pass: k + 1, total })
      return `attempt ${k} of ${total}`
    }
    const n = next.get(a?.node_id)
    return n ? `attempt ${n.pass} of ${n.total}` : ''
  })
}

/** The live tick of a retry (executor `_retry_from`: a `node_finished` frame with status "retrying" and
 *  retry: { source, target, attempt, max_retries, when, steps }), in words for the console's log, or '' for any
 *  other frame. */
export function retryTickText(nodeId, d) {
  const r = d?.status === 'retrying' && d.retry && typeof d.retry === 'object' ? d.retry : null
  const n = Number(r?.attempt)
  const m = Number(r?.max_retries)
  if (!r || !Number.isInteger(n) || !Number.isInteger(m)) return ''
  const ended = r.when === 'contract_missed' ? 'missed its contract' : 'failed'
  return `${nodeId}: ${ended}, retry ${n} of ${m} from ${str(r.target) || nodeId} (attempt ${n + 1} of ${m + 1})`
}

// ── the AI Agent step's code_workspace (plan §3) ──
// A project id (a UUID string), a template ('{{ … }}', rendered when the step runs), or a mapping:
//   { from: '{{trigger.issue.fields.project.key}}', map: { ADM: <project id>, … }, default: <project id> | null }
export const WORKSPACE_MODES = Object.freeze([
  { value: 'project', label: 'One project' },
  { value: 'mapping', label: 'By Jira project' },
  { value: 'template', label: 'Template' },
])
export const DEFAULT_FROM = '{{trigger.issue.fields.project.key}}'
export function workspaceMode(value) {
  if (value && typeof value === 'object' && !Array.isArray(value) && ('map' in value || 'from' in value)) return 'mapping'
  if (typeof value === 'string' && value.includes('{{')) return 'template'
  return 'project'
}
/** A mapping as rows: { from, rows: [{ value, project }], default }. */
export function readMapping(value) {
  const v = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const map = v.map && typeof v.map === 'object' && !Array.isArray(v.map) ? v.map : {}
  return {
    from: typeof v.from === 'string' ? v.from : DEFAULT_FROM,
    rows: Object.entries(map).map(([value, project]) => ({ value, project: project == null ? '' : String(project) })),
    default: v.default == null || v.default === '' ? null : String(v.default),
  }
}
/** Rows back to the saved mapping. A row with no value is kept as typed ('' key) until it has one: the server refuses
 *  an empty `map`, and the rows say so. Two rows with one value: the first wins and the second is reported. */
export function writeMapping({ from, rows, default: dflt }) {
  const map = {}
  for (const r of rows || []) if (!(r.value in map)) map[r.value] = r.project || ''
  return { from: from ?? DEFAULT_FROM, map, default: dflt || null }
}
/** Problems of a mapping: { from, rows: { i: text }, empty }. */
export function mappingProblems(value, rows = readMapping(value).rows) {
  const m = readMapping(value)
  const out = { from: '', rows: {}, empty: false }
  if (!m.from.trim()) out.from = 'Say which value picks the project, e.g. {{trigger.issue.fields.project.key}}.'
  const seen = new Set()
  rows.forEach((r, i) => {
    const v = str(r.value).trim()
    if (!v) out.rows[i] = 'Write the value, e.g. the Jira project key.'
    else if (!r.project) out.rows[i] = "Choose the Let's Code project."
    else if (seen.has(v)) out.rows[i] = 'This value is mapped above.'
    seen.add(v)
  })
  out.empty = !rows.length
  return out
}

// ── outputs ──
export function safeHttpUrl(u) {
  if (typeof u !== 'string' || !u) return ''
  try {
    const p = new URL(u, window.location.origin)
    return p.protocol === 'https:' || p.protocol === 'http:' ? p.href : ''
  } catch { return '' }
}

/** The AI Agent step's preview (plan §5): { url, expiresAt, error } or null when the output has none. */
export function previewOf(output) {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return null
  const url = safeHttpUrl(output.preview_url)
  const error = str(output.preview_error)
  if (!url && !error) return null
  return { url, expiresAt: output.preview_expires_at || null, error }
}

/** An image of a Visual diff result: a workflow image ref ({ kind: 'image', id }) or an http(s) URL. */
function imageOf(v) {
  if (v && typeof v === 'object' && typeof v.id === 'string' && v.id) return { ref: { kind: 'image', ...v }, url: '' }
  if (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)) return { ref: { kind: 'image', id: v }, url: '' }
  const url = safeHttpUrl(v)
  return url ? { ref: null, url } : null
}

/** A Visual diff step's output (plan §6) as the view reads it: { screens: [{ name, pageBefore, pageAfter, before, after,
 *  diff, percent, passed }], max, passed }, or null when the output is not one. */
export function readVisualDiff(output) {
  if (!output || typeof output !== 'object' || !Array.isArray(output.results)) return null
  const screens = output.results.filter((r) => r && typeof r === 'object').map((r, i) => {
    const percent = Number(r.diff_percent)
    return {
      name: str(r.name) || `Page ${i + 1}`,
      pageBefore: safeHttpUrl(r.before_url),
      pageAfter: safeHttpUrl(r.after_url),
      before: imageOf(r.before),
      after: imageOf(r.after),
      diff: imageOf(r.diff),
      percent: r.diff_percent == null || !Number.isFinite(percent) ? null : percent,
      passed: typeof r.passed === 'boolean' ? r.passed : null,
    }
  })
  if (!screens.length) return null
  const max = Number(output.max_diff_percent)
  return { screens, max: output.max_diff_percent == null || !Number.isFinite(max) ? null : max, passed: typeof output.passed === 'boolean' ? output.passed : null }
}

/** A difference percentage in words: 0.42 -> "0.42 %". */
export function percentText(p) {
  if (p == null || !Number.isFinite(p)) return ''
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: p < 1 ? 2 : 1 }).format(p)} %`
}

// ── the workflow dashboard (plan §8: GET /workflow-graphs/<id>/dashboard/?since=&until=) ──
const num = (v) => (v === null || v === undefined || v === '' || typeof v === 'boolean' ? null : (Number.isFinite(Number(v)) ? Number(v) : null))
const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [])

/** The page's time ranges -> the `since` the server reads (until = now). */
export const DASHBOARD_RANGES = Object.freeze([
  { value: '24h', label: '24 hours', text: 'in the last 24 hours', ms: 24 * 3600e3 },
  { value: '7d', label: '7 days', text: 'in the last 7 days', ms: 7 * 86400e3 },
  { value: '30d', label: '30 days', text: 'in the last 30 days', ms: 30 * 86400e3 },
  { value: '90d', label: '90 days', text: 'in the last 90 days', ms: 90 * 86400e3 },
])
export const DEFAULT_RANGE = '30d'   // the server's own default (plan §8)
export function rangeParams(value, now = Date.now()) {
  const r = DASHBOARD_RANGES.find((x) => x.value === value) || DASHBOARD_RANGES.find((x) => x.value === DEFAULT_RANGE)
  return { since: new Date(now - r.ms).toISOString(), until: new Date(now).toISOString() }
}

/** The dashboard answer in the shape the page reads; throws when it is not an object. Missing parts are empty. */
export function readDashboard(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('The server sent the dashboard in a shape this page does not read.')
  const runs = json.runs && typeof json.runs === 'object' ? json.runs : {}
  const cost = json.cost && typeof json.cost === 'object' ? json.cost : {}
  const qa = json.qa && typeof json.qa === 'object' ? json.qa : {}
  const time = json.time_per_task && typeof json.time_per_task === 'object' ? json.time_per_task : {}
  const passed = num(qa.passed)
  const failed = num(qa.failed)
  let rate = num(qa.pass_rate)
  if (rate === null && passed !== null && failed !== null && passed + failed > 0) rate = passed / (passed + failed)
  const activeList = list(json.active_runs).map((r) => ({ id: str(r.id), status: str(r.status), startedAt: str(r.started_at), task: str(r.task), step: str(r.step) }))
  return {
    name: str(json.workflow?.name),
    runs: { total: num(runs.total), active: num(runs.active) ?? activeList.length, succeeded: num(runs.succeeded), failed: num(runs.failed) },
    activeRuns: activeList,
    cost: { total: num(cost.total_usd), perRun: num(cost.per_run_usd), perTask: num(cost.per_task_usd) },
    tasks: list(json.tasks).map((t) => ({ key: str(t.key) || 'No task', runs: num(t.runs), cost: num(t.cost_usd), seconds: num(t.seconds), status: str(t.status) })),
    time: { avg: num(time.avg_seconds), p50: num(time.p50_seconds), max: num(time.max_seconds), count: num(time.count) },
    qa: { step: str(qa.step), passed, failed, rate: rate === null ? null : Math.min(Math.max(rate, 0), 1) },
    failures: list(json.top_failure_reasons).map((f) => ({ reason: str(f.reason) || 'No reason given', count: num(f.count) ?? 0 }))
      .sort((a, b) => b.count - a.count),
  }
}

/** A duration in seconds in words: 42 -> "42 s", 192 -> "3 min 12 s", 7380 -> "2 h 3 min". */
export function secondsText(s) {
  if (s === null || s === undefined || !Number.isFinite(s)) return ''
  if (s < 60) return `${Math.round(s)} s`
  if (s < 3600) return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`
  return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`
}
