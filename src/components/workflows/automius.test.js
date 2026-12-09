// @vitest-environment jsdom
// ADM-1520 (Automius gaps): the pure rules of automius.js, against the backend plan's contract
// (AUTOMIUS_WORKFLOW_GAPS_PLAN.md §9): Jira events grouped, the retry connection checked as the server checks it,
// the attempts of a retry loop numbered, code_workspace modes and mapping, the outputs and the dashboard answer read.
import { describe, expect, it } from 'vitest'
import {
  forwardAncestors, groupJiraEvents, jiraEventGroup, mappingProblems, neededRegistration, percentText, previewOf,
  rangeParams, readDashboard, readMapping, readPrefix, readVisualDiff, registrationOf, retryEdgeId, retryEdgeProblem,
  retryLabel, retryPasses, retrySettings, retryTargets, secondsText, splitList, workspaceMode, writeMapping,
} from './automius'
import { ancestorIds } from '@/utils/wfVarExpr'
import { parentIds } from './wfNodeModalModel'

const nodes = [
  { id: 'jira', type: 'trigger.connector' }, { id: 'claim', type: 'logic.claim' }, { id: 'dev', type: 'agent.run' },
  { id: 'qa', type: 'llm.call' }, { id: 'other', type: 'llm.call' },
]
const fwd = [
  { id: 'e1', source: 'jira', target: 'claim' }, { id: 'e2', source: 'claim', target: 'dev', sourceHandle: 'claimed' },
  { id: 'e3', source: 'dev', target: 'qa' },
]
const retry = (over = {}) => ({ id: 'r1', source: 'qa', target: 'dev', type: 'retry', data: { max_retries: 2, when: 'failed' }, ...over })

describe('Jira events', () => {
  it('groups every event by what it is about, in the picker order, and keeps an unknown one under Other', () => {
    const events = ['comment_created', 'jira:issue_created', 'sprint_started', 'jira:version_released', 'issuetype_created',
      'option_voting_changed', 'issuelink_created', 'jira_expression_evaluation_failed', 'issue_property_set']
      .map((event_type) => ({ event_type }))
    const groups = groupJiraEvents(events)
    expect(groups.map((g) => g.id)).toEqual(['issues', 'comments', 'links', 'sprints', 'versions', 'issue_types', 'options', 'other'])
    expect(groups[0].events.map((e) => e.event_type)).toEqual(['jira:issue_created', 'issue_property_set'])
    expect(groups.flatMap((g) => g.events)).toHaveLength(events.length)
  })
  it("takes the server's own group name when it sends one", () => {
    expect(jiraEventGroup({ event_type: 'x', group: 'Issue link' })).toBe('links')
    expect(jiraEventGroup({ event_type: 'x', group: 'Issue type' })).toBe('issue_types')
  })
  it('an admin-only event needs an admin webhook; dynamic ones do not', () => {
    const events = [{ event_type: 'jira:issue_created' }, { event_type: 'worklog_created', registration: 'admin' }]
    expect(neededRegistration(['jira:issue_created'], events)).toBe('dynamic')
    expect(neededRegistration(['jira:issue_created', 'worklog_created'], events)).toBe('admin')
  })
  it('lists are split, trimmed and distinct; the prefix is one @word', () => {
    expect(splitList(' ABC, WEB,,ABC ')).toEqual(['ABC', 'WEB'])
    expect(readPrefix('@automius')).toBe('@automius')
    expect(readPrefix('automius')).toBe('')
    expect(readPrefix('@two words')).toBe('')
  })
  it("reads the binding's webhook state, unknown as Not registered", () => {
    expect(registrationOf({ jira_webhook: { state: 'registered', expires_at: '2027-01-01' } })).toMatchObject({ label: 'Registered', tone: 'ok', expiresAt: '2027-01-01' })
    expect(registrationOf({ config: { jira_webhook: { state: 'error', error: 'No scope' } } })).toMatchObject({ tone: 'bad', error: 'No scope' })
    expect(registrationOf(null).label).toBe('Not registered')
  })
})

describe('the retry connection', () => {
  it('is not data flow: ancestors, parents and the forward walk skip it (no loop, no forward reference)', () => {
    const edges = [...fwd, retry()]
    expect([...ancestorIds('dev', edges)].sort()).toEqual(['claim', 'jira'])
    expect([...forwardAncestors('dev', edges)].sort()).toEqual(['claim', 'jira'])
    expect(parentIds('dev', nodes, edges)).toEqual(['claim'])
  })
  it('a valid one has no problem; the step itself is a valid target', () => {
    expect(retryEdgeProblem(retry(), { nodes, edges: [...fwd, retry()] })).toBe('')
    const self = retry({ target: 'qa' })
    expect(retryEdgeProblem(self, { nodes, edges: [...fwd, self] })).toBe('')
  })
  it('refuses a target not before the source, a trigger, a bound outside 1..3, a bad when and a second retry', () => {
    const at = (e, extra = []) => retryEdgeProblem(e, { nodes, edges: [...fwd, e, ...extra] })
    expect(at(retry({ target: 'other' }))).toMatch(/runs before this one/)
    expect(at(retry({ target: 'jira' }))).toMatch(/trigger/)
    expect(at(retry({ data: { max_retries: 4, when: 'failed' } }))).toMatch(/1 to 3/)
    expect(at(retry({ data: { max_retries: 0, when: 'failed' } }))).toMatch(/1 to 3/)
    expect(at(retry({ data: { max_retries: true, when: 'failed' } }))).toMatch(/1 to 3/)
    expect(at(retry({ data: { max_retries: 1, when: 'later' } }))).toMatch(/when/)
    expect(at(retry(), [retry({ id: 'r2', target: 'claim' })])).toMatch(/one retry/)
  })
  it('offers the step itself and the steps before it, never a trigger; clamps and labels the settings', () => {
    expect(retryTargets('qa', nodes, fwd).map((n) => n.id)).toEqual(['claim', 'dev', 'qa'])
    expect(retrySettings({ data: { max_retries: 9, when: 'x' } })).toEqual({ max: 3, when: 'failed' })
    expect(retryLabel(retry())).toBe('Retry up to 2 times on failure')
    expect(retryLabel(retry({ data: { max_retries: 1, when: 'contract_missed' } }))).toBe('Retry once on contract miss')
    expect(retryEdgeId('qa', 'dev', ['retry_qa_dev'])).toBe('retry_qa_dev_2')
  })
  it('numbers the passes of a retry loop from the superseded rows, and a live tick from its retry payload', () => {
    const rows = [
      { node_id: 'dev', superseded: true, superseded_reason: 'retry from dev (1 of 2)' },
      { node_id: 'qa', superseded: true, superseded_reason: 'retry from dev (1 of 2)' },
      { node_id: 'dev', superseded: true, superseded_reason: 'retry from dev (2 of 2)' },
      { node_id: 'qa', superseded: true, superseded_reason: 'retry from dev (2 of 2)' },
      { node_id: 'dev' }, { node_id: 'qa' }, { node_id: 'claim' },
      { node_id: 'x', retry: { attempt: 1, max_retries: 3 } },
      { node_id: 'y', superseded: true, superseded_reason: 'operator rerun' },
    ]
    expect(retryPasses(rows)).toEqual(['attempt 1 of 3', 'attempt 1 of 3', 'attempt 2 of 3', 'attempt 2 of 3',
      'attempt 3 of 3', 'attempt 3 of 3', '', 'attempt 1 of 4', ''])
  })
})

describe('code_workspace', () => {
  it('tells a project id, a template and a mapping apart', () => {
    expect(workspaceMode('0000-uuid')).toBe('project')
    expect(workspaceMode(null)).toBe('project')
    expect(workspaceMode('{{vars.project}}')).toBe('template')
    expect(workspaceMode({ from: '{{x}}', map: {} })).toBe('mapping')
  })
  it('reads and writes { from, map, default } as rows', () => {
    const v = { from: '{{trigger.issue.fields.project.key}}', map: { ADM: 'p1', WEB: 'p2' }, default: null }
    const m = readMapping(v)
    expect(m.rows).toEqual([{ value: 'ADM', project: 'p1' }, { value: 'WEB', project: 'p2' }])
    expect(writeMapping(m)).toEqual(v)
  })
  it('reports an empty from, a row without value or project, a repeated value and no rows', () => {
    const p = mappingProblems({ from: ' ', map: {} }, [{ value: '', project: 'p1' }, { value: 'A', project: '' }, { value: 'B', project: 'p' }, { value: 'B', project: 'p' }])
    expect(p.from).toMatch(/which value/)
    expect(p.rows).toEqual({ 0: expect.stringMatching(/value/), 1: expect.stringMatching(/project/), 3: expect.stringMatching(/mapped above/) })
    expect(mappingProblems({ from: '{{x}}', map: {} }).empty).toBe(true)
  })
})

describe('outputs', () => {
  it('a preview: its link (http(s) only), when it ends, or why it did not start', () => {
    expect(previewOf({ preview_url: 'https://p.example/x', preview_expires_at: 'T' })).toEqual({ url: 'https://p.example/x', expiresAt: 'T', error: '' })
    expect(previewOf({ preview_url: 'javascript:alert(1)' })).toBeNull()
    expect(previewOf({ preview_error: 'npm failed' })).toMatchObject({ url: '', error: 'npm failed' })
    expect(previewOf({ text: 'done' })).toBeNull()
  })
  it('a visual diff: each page with its images (workflow images or links), its difference and verdict', () => {
    const v = readVisualDiff({
      results: [{ name: 'Home', before_url: 'https://a/', after_url: 'https://b/', before: { kind: 'image', id: 'i1' }, after: 'https://img/after.png', diff: null, diff_percent: 0.42, passed: true }],
      max_diff_percent: 0.42, passed: true,
    })
    expect(v.screens[0]).toMatchObject({ name: 'Home', pageBefore: 'https://a/', percent: 0.42, passed: true, diff: null })
    expect(v.screens[0].before.ref).toEqual({ kind: 'image', id: 'i1' })
    expect(v.screens[0].after.url).toBe('https://img/after.png')
    expect(v.max).toBe(0.42)
    expect(readVisualDiff({ text: 'x' })).toBeNull()
    expect(percentText(0.42)).toMatch(/0[.,]42 %/)
  })
})

describe('the dashboard', () => {
  it('reads the plan §8 answer; missing parts are empty, the QA rate is worked out when not sent', () => {
    const d = readDashboard({
      workflow: { name: 'Automius' },
      runs: { total: 12, active: 2, succeeded: 8, failed: 2 },
      active_runs: [{ id: 'r1', status: 'running', task: 'ADM-12', step: 'dev' }],
      cost: { total_usd: 3.21, per_run_usd: 0.27, per_task_usd: 0.8 },
      tasks: [{ key: 'ADM-12', runs: 3, cost_usd: 1.1, seconds: 5400, status: 'success' }],
      time_per_task: { avg_seconds: 3600, p50_seconds: 3000, max_seconds: 7200, count: 4 },
      qa: { passed: 6, failed: 2 },
      top_failure_reasons: [{ reason: 'b', count: 1 }, { reason: 'a', count: 3 }],
    })
    expect(d.name).toBe('Automius')
    expect(d.runs).toEqual({ total: 12, active: 2, succeeded: 8, failed: 2 })
    expect(d.qa.rate).toBe(0.75)
    expect(d.failures.map((f) => f.reason)).toEqual(['a', 'b'])
    expect(d.time.p50).toBe(3000)
    expect(readDashboard({}).tasks).toEqual([])
    expect(() => readDashboard([])).toThrow(/shape/)
  })
  it('sends a range as since / until', () => {
    const now = Date.parse('2026-12-09T12:00:00Z')
    expect(rangeParams('7d', now)).toEqual({ since: '2026-12-02T12:00:00.000Z', until: '2026-12-09T12:00:00.000Z' })
    expect(rangeParams('nope', now).since).toBe('2026-11-09T12:00:00.000Z')
    expect(secondsText(42)).toBe('42 s')
    expect(secondsText(192)).toBe('3 min 12 s')
    expect(secondsText(7380)).toBe('2 h 3 min')
  })
})
