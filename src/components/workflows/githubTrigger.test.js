// ADM-1548: the GitHub trigger's pure rules (githubTrigger.js), mirroring backend github_events.py.
import { describe, expect, it } from 'vitest'
import {
  actionsFor, connectorEventSummary, eventTypesPatch, githubEventTypes, githubProblems, githubRegistration,
  githubRegistrationOf, groupGithubEvents, isGithub, isRepository,
} from './githubTrigger'

const EVENTS = [
  { event_type: 'push', label: 'Code is pushed', group: 'Code', actions: [] },
  { event_type: 'pull_request', label: 'A pull request', group: 'Pull requests', actions: ['opened', 'closed'] },
  { event_type: 'issues', label: 'An issue', group: 'Issues', actions: ['opened', 'labeled'] },
  { event_type: 'mystery', label: 'Unknown group', group: 'Nope', actions: [] },
]

describe('githubTrigger', () => {
  it('reads the provider, the events (older single event_type too) and writes one list', () => {
    expect(isGithub(' GitHub ')).toBe(true)
    expect(isGithub('jira')).toBe(false)
    expect(githubEventTypes({ event_types: ['push', 'push', ' issues '] })).toEqual(['push', 'issues'])
    expect(githubEventTypes({ event_type: 'push,pull_request' })).toEqual(['push', 'pull_request'])
    expect(eventTypesPatch(['push'])).toEqual({ event_types: ['push'], event_type: undefined })
  })

  it('registration: the saved choice, else dynamic only with a repository (the server rule)', () => {
    expect(githubRegistration({ registration: 'manual', repository: 'a/b' })).toBe('manual')
    expect(githubRegistration({ repository: 'a/b' })).toBe('dynamic')
    expect(githubRegistration({ event_type: 'push' })).toBe('manual')
  })

  it('groups in the server order with a search; an unknown group goes to Other', () => {
    expect(groupGithubEvents(EVENTS).map((g) => [g.id, g.events.length])).toEqual([['Code', 1], ['Pull requests', 1], ['Issues', 1], ['Other', 1]])
    expect(groupGithubEvents(EVENTS, 'pull').map((g) => g.id)).toEqual(['Pull requests'])
  })

  it('offers the actions of the chosen events, keeping a saved one', () => {
    expect(actionsFor(['pull_request', 'issues'], EVENTS)).toEqual(['closed', 'labeled', 'opened'])
    expect(actionsFor(['push'], EVENTS, ['custom'])).toEqual(['custom'])
  })

  it('says the problems the server says', () => {
    expect(githubProblems({ registration: 'dynamic' })).toEqual({
      repository: 'Name the repository AADML adds the webhook to.', event_types: 'Choose the events AADML subscribes the webhook to.',
    })
    expect(githubProblems({ registration: 'dynamic', repository: 'octo/site', event_types: ['push'] })).toEqual({})
    expect(githubProblems({ repository: 'bad repo', registration: 'manual' }).repository).toContain('owner/name')
    expect(isRepository('octo-org/web.site_1')).toBe(true)
    expect(isRepository('octo')).toBe(false)
  })

  it('the webhook state names the hook id; the card names the events', () => {
    expect(githubRegistrationOf({ github_webhook: { state: 'registered', hook_id: 7 } }).label).toBe('Registered on GitHub (hook id 7)')
    expect(githubRegistrationOf({ github_webhook: { state: 'error', error: 'no' } })).toMatchObject({ state: 'error', error: 'no' })
    expect(githubRegistrationOf(null).state).toBe('not_registered')
    expect(connectorEventSummary({ event_types: ['a', 'b', 'c'] })).toBe('a +2')
    expect(connectorEventSummary({ event_type: 'push' })).toBe('push')
    expect(connectorEventSummary({})).toBe('')
  })
})
