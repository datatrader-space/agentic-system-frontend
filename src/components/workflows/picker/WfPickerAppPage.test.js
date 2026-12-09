// @vitest-environment jsdom
// ADM-1520: an app's page in the picker offers EVERY event of the app as a trigger when the + is the first step: Jira's
// grouped by what they are about, searched with the actions; never when the + is a later step.
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import WfPickerAppPage from './WfPickerAppPage.vue'
import { readApps } from './wfApps'

vi.mock('@/services/api', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }))

const [JIRA] = readApps([{
  key: 'connector.jira', name: 'Jira', provider: 'jira', kind: 'service', connected: true,
  events: [
    { event_type: 'jira:issue_created', label: 'Issue created', provider: 'jira' },
    { event_type: 'comment_created', label: 'Comment created', provider: 'jira' },
    { event_type: 'sprint_started', label: 'Sprint started', provider: 'jira' },
  ],
  sections: [{ title: 'Issues', actions: [{ tool: 'JIRA_CREATEISSUE', label: 'Create issue' }] }],
}])
const mountPage = (props) => mount(WfPickerAppPage, { props: { app: JIRA, ...props }, global: { stubs: { RouterLink: true } } })
const headings = (w) => w.findAll('.wfp-group').map((g) => g.text())

describe('WfPickerAppPage: the app\'s events', () => {
  it('as the first step: every event in its group, before the actions', () => {
    const w = mountPage({ showEvents: true })
    expect(headings(w)).toEqual(['Triggers: Issues', 'Triggers: Comments', 'Triggers: Sprints', 'Issues'])
  })
  it('a pick adds a Jira trigger with that event', async () => {
    const w = mountPage({ showEvents: true })
    await w.findAll('.wfp-list')[1].find('[data-pick-row]').trigger('click')
    const chosen = (w.emitted('choose') || []).flat()[0]
    expect(chosen).toMatchObject({ nodeType: 'trigger.connector', data: { provider: 'jira', event_types: ['comment_created'] } })
  })
  it('the search filters events and actions alike', async () => {
    const w = mountPage({ showEvents: true, initialQuery: 'sprint' })
    expect(headings(w)).toEqual(['Triggers: Sprints'])
  })
  it('a later step sees the actions only', () => {
    expect(headings(mountPage({ showEvents: false }))).toEqual(['Issues'])
  })
})
